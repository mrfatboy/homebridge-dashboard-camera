import { readFile } from 'node:fs/promises';

export interface WeatherSnapshot {
  status: 'ready' | 'location-unavailable' | 'unavailable';
  temperatureC?: number;
  highC?: number;
  lowC?: number;
  weatherCode?: number;
  description: string;
  updatedAt?: number;
  stale?: boolean;
}

interface WeatherLocation {
  latitude: number;
  longitude: number;
}

interface WeatherCacheEntry {
  snapshot: WeatherSnapshot;
  expiresAt: number;
  request?: Promise<WeatherSnapshot>;
}

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
const FAILURE_RETRY_MS = 5 * 60 * 1000;
const cache = new Map<string, WeatherCacheEntry>();

function describeWeather(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain showers';
  if (code <= 86) return 'Snow showers';
  if (code <= 99) return 'Thunderstorm';
  return 'Weather unavailable';
}

function unavailable(description: string): WeatherSnapshot {
  return { status: 'unavailable', description };
}

async function readLocation(locationFile: string): Promise<WeatherLocation | null> {
  let content: string;
  try {
    content = await readFile(locationFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }

  const value: unknown = JSON.parse(content);
  if (!value || typeof value !== 'object') return null;
  const location = value as Partial<WeatherLocation>;
  if (typeof location.latitude !== 'number' || !Number.isFinite(location.latitude)
    || location.latitude < -90 || location.latitude > 90
    || typeof location.longitude !== 'number' || !Number.isFinite(location.longitude)
    || location.longitude < -180 || location.longitude > 180) return null;
  return { latitude: location.latitude, longitude: location.longitude };
}

async function requestWeather(location: WeatherLocation, previous?: WeatherSnapshot): Promise<WeatherSnapshot> {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min',
    temperature_unit: 'celsius',
    timezone: 'auto',
    forecast_days: '1',
  });
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Weather service returned HTTP ${response.status}.`);
    const data = await response.json() as {
      current?: { temperature_2m?: number; weather_code?: number };
      daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
    };
    const temperatureC = data.current?.temperature_2m;
    const weatherCode = data.current?.weather_code;
    const highC = data.daily?.temperature_2m_max?.[0];
    const lowC = data.daily?.temperature_2m_min?.[0];
    if (typeof temperatureC !== 'number' || !Number.isFinite(temperatureC)
      || typeof weatherCode !== 'number' || !Number.isFinite(weatherCode)
      || typeof highC !== 'number' || !Number.isFinite(highC)
      || typeof lowC !== 'number' || !Number.isFinite(lowC)) {
      throw new Error('Weather service returned incomplete forecast data.');
    }
    return {
      status: 'ready',
      temperatureC,
      highC,
      lowC,
      weatherCode,
      description: describeWeather(weatherCode),
      updatedAt: Date.now(),
    };
  } catch {
    if (previous?.status === 'ready') return { ...previous, stale: true };
    return unavailable('Weather unavailable');
  }
}

/**
 * Returns cached weather for the saved browser-detected location.
 * All camera delegates share this module-level cache and in-flight request.
 */
export async function getWeatherSnapshot(locationFile: string): Promise<WeatherSnapshot> {
  let location: WeatherLocation | null;
  try {
    location = await readLocation(locationFile);
  } catch {
    return { status: 'location-unavailable', description: 'Location unavailable' };
  }
  if (!location) {
    return { status: 'location-unavailable', description: 'Location unavailable' };
  }

  const key = `${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`;
  const now = Date.now();
  const existing = cache.get(key);
  if (existing && existing.expiresAt > now) return existing.snapshot;
  if (existing?.request) return existing.request;

  const request = requestWeather(location, existing?.snapshot).then(snapshot => {
    const succeeded = snapshot.status === 'ready';
    cache.set(key, {
      snapshot,
      expiresAt: Date.now() + (succeeded && !snapshot.stale ? REFRESH_INTERVAL_MS : FAILURE_RETRY_MS),
    });
    return snapshot;
  });
  cache.set(key, {
    snapshot: existing?.snapshot ?? unavailable('Weather unavailable'),
    expiresAt: now,
    request,
  });
  return request;
}
