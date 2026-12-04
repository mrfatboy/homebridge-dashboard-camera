import { Buffer } from 'node:buffer';
import sharp from 'sharp';

import { resolveDashboardText, type DashboardVariables } from './variable-engine.js';

import { DASHBOARD_ICONS } from './icon-catalog.js';
import type { WeatherSnapshot } from './weather-service.js';

import type {
  DashboardElement,
  DashboardTemplate,
  CircleElement,
  ClockElement,
  DateElement,
  WeatherElement,
  IconElement,
  ImageElement,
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
  const x = safeNumber(element.x);
  const fontSize = Math.max(1, safeNumber(element.fontSize, 24));
  const lineHeight = fontSize * 1.2;
  const lines = resolveDashboardText(element.text, variables).split(/\r\n|\r|\n/);
  const tspans = lines.map((line, index) =>
    `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`
  ).join('');
  return [
    '<text',
    ` x="${x}"`,
    ` y="${safeNumber(element.y)}"`,
    ` fill="${safeColor(element.color, '#ffffff')}"`,
    ` font-family="${fontFamily}"`,
    ` font-size="${fontSize}"`,
    ` font-weight="${element.fontWeight === 'bold' ? 'bold' : 'normal'}"`,
    ` text-anchor="${align}"`,
    '>',
    tspans,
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

function renderImage(element: ImageElement): string {
  if (!element.dataUri || !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(element.dataUri)) return '';
  return `<image x="${safeNumber(element.x)}" y="${safeNumber(element.y)}" width="${Math.max(1, safeNumber(element.width, 1))}" height="${Math.max(1, safeNumber(element.height, 1))}" href="${element.dataUri}" preserveAspectRatio="xMidYMid meet"/>`;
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

function renderWeather(element: WeatherElement, weather: WeatherSnapshot | undefined): string {
  const x = safeNumber(element.x);
  const y = safeNumber(element.y);
  const width = Math.max(300, safeNumber(element.width, 520));
  const height = Math.max(180, safeNumber(element.height, 260));
  const background = safeColor(element.background, '#26364a');
  const color = safeColor(element.color, '#ffffff');
  const text = (value: string, tx: number, ty: number, size: number, weight = 'normal', anchor = 'start') =>
    `<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="${color}" font-family="${escapeXml(element.fontFamily || DEFAULT_FONT)}" font-size="${size}" font-weight="${weight}">${escapeXml(value)}</text>`;
  const rect = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="24" fill="${background}"/>`;
  if (!weather || weather.status === 'location-unavailable') {
    return rect + text('Weather location unavailable', x + 24, y + 48, 36, 'bold')
      + text('Allow location access in the dashboard editor', x + 24, y + 88, 25.5);
  }
  if (weather.status !== 'ready' || weather.temperatureC === undefined) {
    return rect + text(weather.description || 'Weather unavailable', x + 24, y + 52, 39, 'bold')
      + text('Check your internet connection or location settings', x + 24, y + 92, 24);
  }
  const convert = (value: number) => element.unit === 'fahrenheit' ? value * 9 / 5 + 32 : value;
  const suffix = element.unit === 'fahrenheit' ? '°F' : '°C';
  const temperature = `${Math.round(convert(weather.temperatureC))}${suffix}`;
  const high = weather.highC === undefined ? '--' : `${Math.round(convert(weather.highC))}${suffix}`;
  const low = weather.lowC === undefined ? '--' : `${Math.round(convert(weather.lowC))}${suffix}`;
  const icon = weather.weatherCode !== undefined && weather.weatherCode <= 2
    ? `<g transform="translate(${x + width - 118} ${y + 48})" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"><circle cx="34" cy="34" r="15"/><path d="M34 2 V10 M34 58 V66 M2 34 H10 M58 34 H66 M11 11 L17 17 M51 51 L57 57 M57 11 L51 17 M17 51 L11 57"/></g>`
    : `<g transform="translate(${x + width - 126} ${y + 48})" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 48 H84 A18 18 0 0 0 84 12 A27 27 0 0 0 32 19 A16 16 0 0 0 14 48 Z"/>${weather.weatherCode !== undefined && weather.weatherCode >= 51 ? '<path d="M34 58 L29 70 M58 58 L53 70 M78 58 L73 70"/>' : ''}</g>`;
  const updated = weather.updatedAt ? `${weather.stale ? 'Last good' : 'Updated'} ${new Date(weather.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '';
  return rect + icon
    + text(temperature, x + 24, y + 76, Math.min(76, height * 0.31), 'bold')
    + text(weather.description, x + 24, y + 112, Math.min(40.5, height * 0.18), 'bold')
    + text('High', x + 24, y + height - 90, Math.min(60, height * 0.27, width * 0.105))
    + text(high.replace(suffix, ''), x + 260, y + height - 90, Math.min(60, height * 0.27, width * 0.105), 'normal', 'end')
    + text(suffix, x + 270, y + height - 90, Math.min(60, height * 0.27, width * 0.105))
    + text('Low', x + 24, y + height - 40, Math.min(60, height * 0.27, width * 0.105))
    + text(low.replace(suffix, ''), x + 260, y + height - 40, Math.min(60, height * 0.27, width * 0.105), 'normal', 'end')
    + text(suffix, x + 270, y + height - 40, Math.min(60, height * 0.27, width * 0.105))
    + text(updated, x + width - 145, y + height - 14, 18);
}

function renderElement(element: DashboardElement, variables: DashboardVariables, now: Date, weather?: WeatherSnapshot): string {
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
    case 'weather':
      return renderWeather(element, weather);
    case 'image':
      return renderImage(element);
  }
}

export function renderTemplateSvg(
  template: DashboardTemplate,
  variables: DashboardVariables = {},
  now: Date = new Date(),
  weather?: WeatherSnapshot,
): string {
  const background = safeColor(template.background, '#18212f');
  const elements = template.elements
    .filter(element => element.visible !== false)
    .map(element => renderElement(element, variables, now, weather))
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
  weather?: WeatherSnapshot,
): Promise<Buffer> {
  const outputWidth = Math.max(1, Math.min(1920, Math.floor(safeNumber(width, 1920))));
  const outputHeight = Math.max(1, Math.min(1080, Math.floor(safeNumber(height, 1080))));
  const svg = Buffer.from(renderTemplateSvg(template, variables, now, weather));

  return sharp(svg)
    .resize(outputWidth, outputHeight, { fit: 'fill' })
    .jpeg({ quality: 85 })
    .toBuffer();
}
