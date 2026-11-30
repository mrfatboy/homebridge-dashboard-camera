import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type DashboardVariableValue = string | number | boolean;
export type DashboardVariables = Record<string, DashboardVariableValue>;

interface VariableStoreFile {
  version: 1;
  cameras: Record<string, DashboardVariables>;
}

const CAMERA_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/;
const VARIABLE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/;
const MAX_STORE_BYTES = 2 * 1024 * 1024;
const MAX_VARIABLES_PER_CAMERA = 500;
const MAX_STRING_LENGTH = 4096;

function validateVariableValue(value: unknown, name: string): DashboardVariableValue {
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      throw new Error(`Variable "${name}" exceeds the maximum string length.`);
    }
    return value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  throw new Error(`Variable "${name}" must be a string, finite number, or boolean.`);
}

function validateVariables(input: unknown): DashboardVariables {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Variable values must be supplied as an object.');
  }

  const entries = Object.entries(input);
  if (entries.length > MAX_VARIABLES_PER_CAMERA) {
    throw new Error(`A camera cannot contain more than ${MAX_VARIABLES_PER_CAMERA} variables.`);
  }

  const result: DashboardVariables = {};
  for (const [name, value] of entries) {
    if (!VARIABLE_NAME_PATTERN.test(name) || ['__proto__', 'constructor', 'prototype'].includes(name)) {
      throw new Error(`Invalid variable name: "${name}".`);
    }
    result[name] = validateVariableValue(value, name);
  }

  return result;
}

function splitFilters(expression: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let parentheses = 0;

  for (const character of expression) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }

    if (quote && character === '\\') {
      current += character;
      escaped = true;
      continue;
    }

    if (quote) {
      current += character;
      if (character === quote) {
        quote = undefined;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      current += character;
    } else if (character === '(') {
      parentheses += 1;
      current += character;
    } else if (character === ')') {
      parentheses -= 1;
      current += character;
    } else if (character === '|' && parentheses === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }

  if (quote || parentheses !== 0 || escaped) {
    throw new Error('Invalid placeholder expression.');
  }

  parts.push(current.trim());
  return parts;
}

function parseDefaultArgument(filter: string): string {
  const match = filter.match(/^default\(\s*(["'])(.*)\1\s*\)$/s);
  if (!match) {
    throw new Error('The default filter requires a quoted string, for example default("Unknown").');
  }

  return match[2].replace(/\\(["'\\])/g, '$1');
}

function applyFilter(value: string, filter: string): string {
  if (filter === 'uppercase') {
    return value.toLocaleUpperCase('en-US');
  }
  if (filter === 'lowercase') {
    return value.toLocaleLowerCase('en-US');
  }
  if (filter === 'trim') {
    return value.trim();
  }
  if (filter.startsWith('default(')) {
    return value.trim() === '' ? parseDefaultArgument(filter) : value;
  }

  const fixedMatch = filter.match(/^fixed\((\d)\)$/);
  if (fixedMatch) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return value;
    }
    return number.toFixed(Number(fixedMatch[1]));
  }

  throw new Error(`Unsupported variable filter: "${filter}".`);
}

function resolveExpression(expression: string, variables: DashboardVariables): string {
  const [rawName, ...filters] = splitFilters(expression);
  const name = rawName.trim();

  if (!VARIABLE_NAME_PATTERN.test(name)) {
    throw new Error(`Invalid variable name in placeholder: "${name}".`);
  }

  const storedValue = variables[name];
  let value = storedValue === undefined ? '' : String(storedValue);

  for (const filter of filters) {
    if (!filter) {
      throw new Error('Empty filters are not allowed in placeholders.');
    }
    value = applyFilter(value, filter);
  }

  return value;
}

/**
 * Resolves dashboard placeholders without changing the stored template text.
 *
 * Supported examples:
 *   {{garage_status}}
 *   {{garage_status | uppercase}}
 *   {{garage_status | trim | default("Unknown")}}
 *   {{outside_temperature | fixed(1)}}
 *
 * Missing values resolve to an empty string unless a default filter is supplied.
 */
export function resolveDashboardText(text: string, variables: DashboardVariables): string {
  return text.replace(/\{\{([\s\S]*?)\}\}/g, (_placeholder, expression: string) => {
    try {
      return resolveExpression(expression, variables);
    } catch {
      // Invalid placeholders remain visible so template mistakes are diagnosable.
      return `{{${expression}}}`;
    }
  });
}

export class DashboardVariableStore {
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly storageFile: string) {}

  private async readStore(): Promise<VariableStoreFile> {
    let content: string;
    try {
      content = await readFile(this.storageFile, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { version: 1, cameras: {} };
      }
      throw new Error('Could not read saved dashboard variables.');
    }

    if (Buffer.byteLength(content, 'utf8') > MAX_STORE_BYTES) {
      throw new Error('Saved dashboard variable data exceeds the storage size limit.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('Saved dashboard variable data is invalid JSON; it was not overwritten.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Saved dashboard variable data has an invalid format.');
    }

    const store = parsed as Partial<VariableStoreFile>;
    if (store.version !== 1 || !store.cameras || typeof store.cameras !== 'object' || Array.isArray(store.cameras)) {
      throw new Error('Saved dashboard variable data has an unsupported format; it was not overwritten.');
    }

    return {
      version: 1,
      cameras: Object.fromEntries(
        Object.entries(store.cameras).map(([cameraId, values]) => {
          if (!CAMERA_ID_PATTERN.test(cameraId)) {
            throw new Error('Saved dashboard variable data contains an invalid Camera ID.');
          }
          return [cameraId, validateVariables(values)];
        }),
      ),
    };
  }

  async get(cameraId: string): Promise<DashboardVariables> {
    if (!CAMERA_ID_PATTERN.test(cameraId)) {
      throw new Error('A valid Camera ID is required.');
    }

    const store = await this.readStore();
    return { ...(store.cameras[cameraId] ?? {}) };
  }

  async update(cameraId: string, updates: DashboardVariables): Promise<DashboardVariables> {
    if (!CAMERA_ID_PATTERN.test(cameraId)) {
      throw new Error('A valid Camera ID is required.');
    }

    const validatedUpdates = validateVariables(updates);
    const operation = this.writeQueue.then(async () => {
      const store = await this.readStore();
      const current = store.cameras[cameraId] ?? {};
      const merged = validateVariables({ ...current, ...validatedUpdates });
      store.cameras[cameraId] = merged;

      const serialized = JSON.stringify(store, null, 2) + '\n';
      if (Buffer.byteLength(serialized, 'utf8') > MAX_STORE_BYTES) {
        throw new Error('The updated dashboard variables would exceed the storage size limit.');
      }

      const directory = path.dirname(this.storageFile);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporaryFile = `${this.storageFile}.${process.pid}.${randomUUID()}.tmp`;

      try {
        await writeFile(temporaryFile, serialized, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
        await rename(temporaryFile, this.storageFile);
      } catch {
        await rm(temporaryFile, { force: true }).catch(() => {});
        throw new Error('Could not save dashboard variables. Check Homebridge storage permissions.');
      }

      return { ...merged };
    });

    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
