import { readFile } from 'node:fs/promises';

import { isDashboardIconName } from './icon-catalog.js';
import type { DashboardElement, DashboardTemplate } from './template-types.js';
import { DEFAULT_DASHBOARD_TEMPLATE } from './template-renderer.js';

interface StoredTemplateFile {
  version: 1;
  cameras: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function validateElement(value: unknown): DashboardElement {
  if (!isRecord(value)
    || typeof value.id !== 'string'
    || !/^[a-zA-Z0-9_-]{1,64}$/.test(value.id)
    || (value.visible !== undefined && typeof value.visible !== 'boolean')) {
    throw new Error('Saved dashboard template contains an invalid element.');
  }

  if (value.type === 'text'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && typeof value.text === 'string' && value.text.length <= 1000
    && typeof value.fontFamily === 'string' && value.fontFamily.length <= 100
    && isFiniteNumber(value.fontSize) && value.fontSize >= 1 && value.fontSize <= 240
    && (value.fontWeight === 'normal' || value.fontWeight === 'bold')
    && isColor(value.color)
    && (value.align === 'start' || value.align === 'middle' || value.align === 'end')) {
    return {
      id: value.id,
      type: 'text',
      x: value.x,
      y: value.y,
      text: value.text,
      fontFamily: value.fontFamily,
      fontSize: value.fontSize,
      fontWeight: value.fontWeight,
      color: value.color,
      align: value.align,
      visible: value.visible !== false,
    };
  }

  if (value.type === 'icon'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && isDashboardIconName(value.name)
    && isFiniteNumber(value.size) && value.size >= 1 && value.size <= 240
    && isColor(value.color)
    && isFiniteNumber(value.strokeWidth) && value.strokeWidth >= 0.5 && value.strokeWidth <= 8) {
    return {
      id: value.id,
      type: 'icon',
      x: value.x,
      y: value.y,
      name: value.name,
      size: value.size,
      color: value.color,
      strokeWidth: value.strokeWidth,
      visible: value.visible !== false,
    };
  }

  if (value.type === 'rectangle'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && isFiniteNumber(value.width) && isFiniteNumber(value.height)
    && isColor(value.fill) && isColor(value.stroke)
    && isFiniteNumber(value.strokeWidth) && isFiniteNumber(value.radius)) {
    return {
      id: value.id,
      type: 'rectangle',
      x: value.x,
      y: value.y,
      width: value.width,
      height: value.height,
      fill: value.fill,
      stroke: value.stroke,
      strokeWidth: value.strokeWidth,
      radius: value.radius,
      visible: value.visible !== false,
    };
  }

  if (value.type === 'clock'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && (value.format === '12h' || value.format === '24h')
    && typeof value.fontFamily === 'string' && value.fontFamily.length >= 1 && value.fontFamily.length <= 100
    && isFiniteNumber(value.fontSize) && value.fontSize >= 12 && value.fontSize <= 240
    && (value.fontWeight === 'normal' || value.fontWeight === 'bold')
    && isColor(value.color)
    && (value.align === 'start' || value.align === 'middle' || value.align === 'end')) {
    return { id: value.id, type: 'clock', x: value.x, y: value.y, format: value.format,
      fontFamily: value.fontFamily, fontSize: value.fontSize, fontWeight: value.fontWeight,
      color: value.color, align: value.align, visible: value.visible !== false };
  }

  if (value.type === 'weather'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && isFiniteNumber(value.width) && value.width >= 180 && value.width <= 1920
    && isFiniteNumber(value.height) && value.height >= 130 && value.height <= 1080
    && (value.unit === 'fahrenheit' || value.unit === 'celsius')
    && isColor(value.color) && isColor(value.background)
    && typeof value.fontFamily === 'string' && value.fontFamily.length >= 1 && value.fontFamily.length <= 100) {
    return { id: value.id, type: 'weather', x: value.x, y: value.y, width: value.width,
      height: value.height, unit: value.unit, color: value.color, background: value.background,
      fontFamily: value.fontFamily, visible: value.visible !== false };
  }

  if (value.type === 'date'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && ['long', 'short', 'numeric', 'weekday'].includes(String(value.format))
    && typeof value.fontFamily === 'string' && value.fontFamily.length >= 1 && value.fontFamily.length <= 100
    && isFiniteNumber(value.fontSize) && value.fontSize >= 12 && value.fontSize <= 240
    && (value.fontWeight === 'normal' || value.fontWeight === 'bold')
    && isColor(value.color)
    && (value.align === 'start' || value.align === 'middle' || value.align === 'end')) {
    return { id: value.id, type: 'date', x: value.x, y: value.y, format: value.format as 'long' | 'short' | 'numeric' | 'weekday',
      fontFamily: value.fontFamily, fontSize: value.fontSize, fontWeight: value.fontWeight,
      color: value.color, align: value.align, visible: value.visible !== false };
  }

  if (value.type === 'circle'
    && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && isFiniteNumber(value.radius) && value.radius >= 1 && value.radius <= 960
    && isColor(value.fill) && isColor(value.stroke)
    && isFiniteNumber(value.strokeWidth) && value.strokeWidth >= 0 && value.strokeWidth <= 30) {
    return {
      id: value.id,
      type: 'circle',
      x: value.x,
      y: value.y,
      radius: value.radius,
      fill: value.fill,
      stroke: value.stroke,
      strokeWidth: value.strokeWidth,
      visible: value.visible !== false,
    };
  }

  if (value.type === 'line'
    && isFiniteNumber(value.x1) && isFiniteNumber(value.y1)
    && isFiniteNumber(value.x2) && isFiniteNumber(value.y2)
    && isColor(value.color) && isFiniteNumber(value.strokeWidth)) {
    return {
      id: value.id,
      type: 'line',
      x1: value.x1,
      y1: value.y1,
      x2: value.x2,
      y2: value.y2,
      color: value.color,
      strokeWidth: value.strokeWidth,
      visible: value.visible !== false,
    };
  }

  throw new Error('Saved dashboard template contains invalid element properties.');
}

/**
 * Loads the UI's saved template format and restores the fixed 1920x1080
 * canvas dimensions, which are implicit in the Config UI storage format.
 */
export async function loadDashboardTemplate(
  storageFile: string,
  cameraId: string,
): Promise<DashboardTemplate> {
  let content: string;
  try {
    content = await readFile(storageFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return DEFAULT_DASHBOARD_TEMPLATE;
    }
    throw new Error('Could not read saved dashboard templates.');
  }

  if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
    throw new Error('Saved dashboard template data exceeds the storage size limit.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('Saved dashboard template data is invalid JSON; it was not overwritten.');
  }

  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.cameras)) {
    throw new Error('Saved dashboard template data has an unsupported format.');
  }

  const store = parsed as unknown as StoredTemplateFile;
  if (!Object.hasOwn(store.cameras, cameraId)) {
    return DEFAULT_DASHBOARD_TEMPLATE;
  }

  const saved = store.cameras[cameraId];
  if (!isRecord(saved) || !isColor(saved.background) || !Array.isArray(saved.elements)
    || saved.elements.length > 500) {
    throw new Error('Saved dashboard template has an invalid format.');
  }

  const ids = new Set<string>();
  const elements = saved.elements.map(element => {
    const validated = validateElement(element);
    if (ids.has(validated.id)) {
      throw new Error('Saved dashboard template contains duplicate element IDs.');
    }
    ids.add(validated.id);
    return validated;
  });

  return {
    version: 1,
    width: 1920,
    height: 1080,
    background: saved.background,
    elements,
  };
}
