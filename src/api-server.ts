import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';

import type { Logging } from 'homebridge';

import { DashboardVariableStore, type DashboardVariableValue, type DashboardVariables } from './variable-engine.js';

interface ApiServerOptions {
  bindAddress: string;
  port: number;
  token: string;
}

class ApiRequestError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

const CAMERA_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/;
const VARIABLE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/;
const RESERVED_VARIABLE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_VARIABLES = 500;
const MAX_STRING_LENGTH = 4096;

function sendJson(response: ServerResponse, statusCode: number, value: unknown): void {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function validateVariableName(name: string): void {
  if (!VARIABLE_NAME_PATTERN.test(name) || RESERVED_VARIABLE_NAMES.has(name)) {
    throw new ApiRequestError(400, `Invalid variable name: "${name}".`);
  }
}

function validateVariables(input: unknown): DashboardVariables {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ApiRequestError(400, 'Variable values must be supplied as a JSON object.');
  }

  const entries = Object.entries(input);
  if (entries.length === 0 || entries.length > MAX_VARIABLES) {
    throw new ApiRequestError(400, `Supply between 1 and ${MAX_VARIABLES} variables.`);
  }

  const result: DashboardVariables = Object.create(null) as DashboardVariables;
  for (const [name, value] of entries) {
    validateVariableName(name);
    if (typeof value === 'string') {
      if (value.length > MAX_STRING_LENGTH) {
        throw new ApiRequestError(400, `Variable "${name}" exceeds the maximum string length.`);
      }
    } else if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new ApiRequestError(400, `Variable "${name}" must be a finite number.`);
      }
    } else if (typeof value !== 'boolean') {
      throw new ApiRequestError(400, `Variable "${name}" must be a string, finite number, or boolean.`);
    }
    result[name] = value as DashboardVariableValue;
  }
  return result;
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const contentType = request.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new ApiRequestError(415, 'Content-Type must be application/json.');
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_REQUEST_BYTES) {
      throw new ApiRequestError(413, 'Request body exceeds the 16 KB limit.');
    }
    chunks.push(buffer);
  }

  if (totalBytes === 0) {
    throw new ApiRequestError(400, 'A JSON request body is required.');
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new ApiRequestError(400, 'Request body is not valid JSON.');
  }
}

export class DashboardCameraApiServer {
  private server?: Server;

  constructor(
    private readonly log: Logging,
    private readonly options: ApiServerOptions,
    private readonly getCameraIds: () => string[],
    private readonly variableStore: DashboardVariableStore,
  ) {}

  async start(): Promise<void> {
    if (!this.options.token || this.options.token.length < 32 || this.options.token.length > 512) {
      throw new Error('API bearer token must contain between 32 and 512 characters.');
    }
    if (!Number.isInteger(this.options.port) || this.options.port < 1 || this.options.port > 65535) {
      throw new Error('API port must be an integer between 1 and 65535.');
    }
    if (isIP(this.options.bindAddress) === 0) {
      throw new Error('API bind address must be an IPv4 or IPv6 address.');
    }
    if (this.options.bindAddress === '0.0.0.0' || this.options.bindAddress === '::') {
      throw new Error('API bind address must be a specific interface address, not a wildcard address.');
    }

    const server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => reject(error);
      server.once('error', onError);
      server.listen(this.options.port, this.options.bindAddress, () => {
        server.off('error', onError);
        resolve();
      });
    });

    server.on('error', error => {
      this.log.error('Dashboard Camera API server error:', error.message);
    });
    this.log.info(`Dashboard Camera API listening on ${this.options.bindAddress}:${this.options.port}.`);
  }

  stop(): void {
    if (this.server?.listening) {
      this.server.close();
      this.log.info('Dashboard Camera API stopped.');
    }
    this.server = undefined;
  }

  private isAuthorized(request: IncomingMessage): boolean {
    const authorization = request.headers.authorization ?? '';
    const suppliedToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const expectedHash = createHash('sha256').update(this.options.token).digest();
    const suppliedHash = createHash('sha256').update(suppliedToken).digest();
    return timingSafeEqual(expectedHash, suppliedHash);
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.isAuthorized(request)) {
      sendJson(response, 401, { error: 'Unauthorized.' });
      return;
    }

    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      let segments: string[];
      try {
        segments = url.pathname.split('/').filter(Boolean).map(segment => decodeURIComponent(segment));
      } catch {
        throw new ApiRequestError(400, 'URL path contains invalid encoding.');
      }

      if (segments.length === 2 && segments[0] === 'api' && segments[1] === 'cameras'
        && request.method === 'GET') {
        sendJson(response, 200, { cameras: this.getCameraIds().map(cameraId => ({ cameraId })) });
        return;
      }

      if (segments.length < 3 || segments[0] !== 'api' || segments[1] !== 'cameras') {
        throw new ApiRequestError(404, 'API endpoint not found.');
      }

      const cameraId = segments[2];
      if (!CAMERA_ID_PATTERN.test(cameraId) || !this.getCameraIds().includes(cameraId)) {
        throw new ApiRequestError(404, 'Camera not found.');
      }

      if (segments.length === 3 && request.method === 'GET') {
        sendJson(response, 200, { cameraId });
        return;
      }

      if (segments.length === 4 && segments[3] === 'variables' && request.method === 'GET') {
        const variables = await this.variableStore.get(cameraId);
        sendJson(response, 200, { cameraId, variables });
        return;
      }

      if (segments.length === 5 && segments[3] === 'variables' && request.method === 'GET') {
        const name = segments[4];
        validateVariableName(name);
        const variables = await this.variableStore.get(cameraId);
        if (!Object.hasOwn(variables, name)) {
          throw new ApiRequestError(404, 'Variable not found.');
        }
        sendJson(response, 200, { cameraId, name, value: variables[name] });
        return;
      }

      if (segments.length === 4 && segments[3] === 'variables' && request.method === 'POST') {
        const updates = validateVariables(await readJsonBody(request));
        const variables = await this.variableStore.update(cameraId, updates);
        sendJson(response, 200, { cameraId, variables });
        return;
      }

      if (segments.length === 5 && segments[3] === 'variables' && request.method === 'POST') {
        const name = segments[4];
        validateVariableName(name);
        const body = await readJsonBody(request);
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'value')) {
          throw new ApiRequestError(400, 'Supply a JSON object containing only a "value" property.');
        }
        const updates = validateVariables({ [name]: (body as { value: unknown }).value });
        const variables = await this.variableStore.update(cameraId, updates);
        sendJson(response, 200, { cameraId, name, value: variables[name] });
        return;
      }

      throw new ApiRequestError(405, 'Method or API endpoint not supported.');
    } catch (error) {
      if (error instanceof ApiRequestError) {
        sendJson(response, error.statusCode, { error: error.message });
        return;
      }
      this.log.error('Dashboard Camera API request failed:', error instanceof Error ? error.message : String(error));
      sendJson(response, 500, { error: 'Internal server error.' });
    }
  }
}
