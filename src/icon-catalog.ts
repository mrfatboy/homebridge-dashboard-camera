import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface DashboardIconDefinition {
  name: string;
  label: string;
  category: string;
  keywords: string;
  body: string;
}

const iconDefinitions = JSON.parse(
  readFileSync(join(__dirname, '../homebridge-ui/public/icons.json'), 'utf8'),
) as DashboardIconDefinition[];

export const DASHBOARD_ICONS = new Map(
  iconDefinitions.map(icon => [icon.name, icon]),
);

export function isDashboardIconName(value: unknown): value is string {
  return typeof value === 'string' && DASHBOARD_ICONS.has(value);
}
