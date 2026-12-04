export interface DashboardTemplate {
  version: 1;
  width: 1920;
  height: 1080;
  background: string;
  elements: DashboardElement[];
}

export interface TextElement {
  visible?: boolean;
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  color: string;
  align: 'start' | 'middle' | 'end';
}

export interface RectangleElement {
  visible?: boolean;
  id: string;
  type: 'rectangle';
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
}

export interface LineElement {
  visible?: boolean;
  id: string;
  type: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
}

export interface IconElement {
  visible?: boolean;
  id: string;
  type: 'icon';
  x: number;
  y: number;
  name: string;
  size: number;
  color: string;
  strokeWidth: number;
}

export interface CircleElement {
  visible?: boolean;
  id: string;
  type: 'circle';
  x: number;
  y: number;
  radius: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export interface ClockElement {
  visible?: boolean;
  id: string;
  type: 'clock';
  x: number;
  y: number;
  format: '12h' | '24h';
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  color: string;
  align: 'start' | 'middle' | 'end';
}

export interface WeatherElement {
  visible?: boolean;
  id: string;
  type: 'weather';
  x: number;
  y: number;
  width: number;
  height: number;
  unit: 'fahrenheit' | 'celsius';
  color: string;
  background: string;
  fontFamily: string;
}

export interface ImageElement {
  visible?: boolean;
  id: string;
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  assetId: string;
  /** Populated from persistent image storage when a template is loaded for rendering. */
  dataUri?: string;
}

export interface DateElement {
  visible?: boolean;
  id: string;
  type: 'date';
  x: number;
  y: number;
  format: 'long' | 'short' | 'numeric' | 'weekday';
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  color: string;
  align: 'start' | 'middle' | 'end';
}

export type DashboardElement = TextElement | RectangleElement | LineElement | IconElement | CircleElement | ClockElement | DateElement | WeatherElement | ImageElement;
