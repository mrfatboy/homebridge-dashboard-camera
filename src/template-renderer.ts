import { Buffer } from 'node:buffer';
import sharp from 'sharp';

import { resolveDashboardText, type DashboardVariables } from './variable-engine.js';

import { DASHBOARD_ICONS } from './icon-catalog.js';

import type {
  DashboardElement,
  DashboardTemplate,
  CircleElement,
  ClockElement,
  DateElement,
  IconElement,
  LineElement,
  RectangleElement,
  TextElement,
} from './template-types.js';

const DEFAULT_FONT = 'Arial, sans-serif';

export const DEFAULT_DASHBOARD_TEMPLATE: DashboardTemplate = {
  version: 1,
  width: 1920,
  height: 1080,
  background: '#18212f',
  elements: [
    {
      id: 'main-panel',
      type: 'rectangle',
      x: 48,
      y: 48,
      width: 1824,
      height: 984,
      fill: '#26364a',
      radius: 28,
    },
    {
      id: 'header-title',
      type: 'text',
      x: 104,
      y: 178,
      text: 'Dashboard Camera',
      fontFamily: DEFAULT_FONT,
      fontSize: 68,
      fontWeight: 'bold',
      color: '#ffffff',
      align: 'start',
    },
    {
      id: 'header-subtitle',
      type: 'text',
      x: 106,
      y: 238,
      text: 'Template renderer is active',
      fontFamily: DEFAULT_FONT,
      fontSize: 30,
      fontWeight: 'normal',
      color: '#9fc5e8',
      align: 'start',
    },
    {
      id: 'divider',
      type: 'line',
      x1: 104,
      y1: 286,
      x2: 1816,
      y2: 286,
      color: '#52677f',
      strokeWidth: 3,
    },
    {
      id: 'status-card',
      type: 'rectangle',
      x: 104,
      y: 344,
      width: 1712,
      height: 500,
      fill: '#1d2a3b',
      stroke: '#40556d',
      strokeWidth: 2,
      radius: 20,
    },
    {
      id: 'status-heading',
      type: 'text',
      x: 160,
      y: 438,
      text: 'Renderer status',
      fontFamily: DEFAULT_FONT,
      fontSize: 42,
      fontWeight: 'bold',
      color: '#ffffff',
      align: 'start',
    },
    {
      id: 'status-value',
      type: 'text',
      x: 160,
      y: 526,
      text: 'Ready',
      fontFamily: DEFAULT_FONT,
      fontSize: 56,
      fontWeight: 'bold',
      color: '#7dd3a7',
      align: 'start',
    },
    {
      id: 'footer',
      type: 'text',
      x: 160,
      y: 932,
      text: '1920 × 1080 template canvas',
      fontFamily: DEFAULT_FONT,
      fontSize: 24,
      fontWeight: 'normal',
      color: '#9aaec4',
      align: 'start',
    },
  ],
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, character => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&apos;';
    }
  });
}

function safeNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function safeColor(value: string, fallback: string): string {
  return /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(value) ? value : fallback;
}

function renderText(element: TextElement, variables: DashboardVariables): string {
  const align = element.align === 'middle' ? 'middle' : element.align === 'end' ? 'end' : 'start';
  const fontFamily = escapeXml(element.fontFamily || DEFAULT_FONT);
  return [
    '<text',
    ` x="${safeNumber(element.x)}"`,
    ` y="${safeNumber(element.y)}"`,
    ` fill="${safeColor(element.color, '#ffffff')}"`,
    ` font-family="${fontFamily}"`,
    ` font-size="${Math.max(1, safeNumber(element.fontSize, 24))}"`,
    ` font-weight="${element.fontWeight === 'bold' ? 'bold' : 'normal'}"`,
    ` text-anchor="${align}"`,
    '>',
    escapeXml(resolveDashboardText(element.text, variables)),
    '</text>',
  ].join('');
}

function renderRectangle(element: RectangleElement): string {
  const stroke = element.stroke
    ? ` stroke="${safeColor(element.stroke, '#000000')}" stroke-width="${Math.max(0, safeNumber(element.strokeWidth ?? 0))}"`
    : '';
  return [
    '<rect',
    ` x="${safeNumber(element.x)}"`,
    ` y="${safeNumber(element.y)}"`,
    ` width="${Math.max(0, safeNumber(element.width))}"`,
    ` height="${Math.max(0, safeNumber(element.height))}"`,
    ` rx="${Math.max(0, safeNumber(element.radius ?? 0))}"`,
    ` fill="${safeColor(element.fill, '#000000')}"`,
    stroke,
    '/>',
  ].join('');
}

function renderCircle(element: CircleElement): string {
  return [
    '<circle',
    ` cx="${safeNumber(element.x)}"`,
    ` cy="${safeNumber(element.y)}"`,
    ` r="${Math.max(1, safeNumber(element.radius, 50))}"`,
    ` fill="${safeColor(element.fill, '#000000')}"`,
    ` stroke="${safeColor(element.stroke, '#000000')}"`,
    ` stroke-width="${Math.max(0, safeNumber(element.strokeWidth, 0))}"`,
    '/>',
  ].join('');
}

function renderLine(element: LineElement): string {
  return [
    '<line',
    ` x1="${safeNumber(element.x1)}"`,
    ` y1="${safeNumber(element.y1)}"`,
    ` x2="${safeNumber(element.x2)}"`,
    ` y2="${safeNumber(element.y2)}"`,
    ` stroke="${safeColor(element.color, '#ffffff')}"`,
    ` stroke-width="${Math.max(0, safeNumber(element.strokeWidth, 1))}"`,
    ' stroke-linecap="round"/>',
  ].join('');
}

function renderIcon(element: IconElement): string {
  const definition = DASHBOARD_ICONS.get(element.name);
  if (!definition) return '';
  const size = Math.max(1, Math.min(240, safeNumber(element.size, 96)));
  const scale = size / 24;
  return [
    '<g',
    ` transform="translate(${safeNumber(element.x)} ${safeNumber(element.y)}) scale(${scale})"`,
    ` color="${safeColor(element.color, '#ffffff')}"`,
    ` stroke="${safeColor(element.color, '#ffffff')}"`,
    ` stroke-width="${Math.max(0.5, Math.min(8, safeNumber(element.strokeWidth, 2)))}"`,
    ' fill="none" stroke-linecap="round" stroke-linejoin="round">',
    definition.body,
    '</g>',
  ].join('');
}

function formatClockTime(now: Date, format: ClockElement['format']): string {
  return now.toLocaleTimeString('en-US', {
    hour: format === '12h' ? 'numeric' : '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: format === '12h' ? 'h12' : 'h23',
  });
}

function formatDashboardDate(now: Date, format: DateElement['format']): string {
  const options: Intl.DateTimeFormatOptions = format === 'long'
    ? { month: 'long', day: 'numeric', year: 'numeric' }
    : format === 'short'
      ? { month: 'short', day: 'numeric', year: 'numeric' }
      : format === 'numeric'
        ? { month: '2-digit', day: '2-digit', year: 'numeric' }
        : { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
  return now.toLocaleDateString('en-US', options);
}

function renderElement(element: DashboardElement, variables: DashboardVariables, now: Date): string {
  switch (element.type) {
    case 'text':
      return renderText(element, variables);
    case 'rectangle':
      return renderRectangle(element);
    case 'line':
      return renderLine(element);
    case 'icon':
      return renderIcon(element);
    case 'circle':
      return renderCircle(element);
    case 'clock':
      return renderText({ ...element, type: 'text', text: formatClockTime(now, element.format) }, variables);
    case 'date':
      return renderText({ ...element, type: 'text', text: formatDashboardDate(now, element.format) }, variables);
  }
}

export function renderTemplateSvg(
  template: DashboardTemplate,
  variables: DashboardVariables = {},
  now: Date = new Date(),
): string {
  const background = safeColor(template.background, '#18212f');
  const elements = template.elements
    .filter(element => element.visible !== false)
    .map(element => renderElement(element, variables, now))
    .join('');
  return [
    '<svg xmlns="http://www.w3.org/2000/svg"',
    ` width="${template.width}" height="${template.height}"`,
    ` viewBox="0 0 ${template.width} ${template.height}">`,
    `<rect width="${template.width}" height="${template.height}" fill="${background}"/>`,
    elements,
    '</svg>',
  ].join('');
}

export async function renderTemplateSnapshot(
  template: DashboardTemplate,
  width: number,
  height: number,
  variables: DashboardVariables = {},
  now: Date = new Date(),
): Promise<Buffer> {
  const outputWidth = Math.max(1, Math.min(1920, Math.floor(safeNumber(width, 1920))));
  const outputHeight = Math.max(1, Math.min(1080, Math.floor(safeNumber(height, 1080))));
  const svg = Buffer.from(renderTemplateSvg(template, variables, now));

  return sharp(svg)
    .resize(outputWidth, outputHeight, { fit: 'fill' })
    .jpeg({ quality: 85 })
    .toBuffer();
}
