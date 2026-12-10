import { COUNTRIES } from './countries';
import { clampRadius, DEFAULT_COUNTRIES, RADIUS_DEFAULT_KM } from './settings';
import type { LatLon } from './types';

export const STORAGE_KEY = 'antenna-azimuth:settings';
/** Bump when the stored shape changes incompatibly; older data is then ignored. */
const VERSION = 1;

export interface SavedTarget {
  pos: LatLon;
  name: string;
  transmitterId?: string;
}

export interface Settings {
  countries: string[];
  radiusKm: number;
  position: LatLon | null;
  target: SavedTarget | null;
}

export function defaultSettings(): Settings {
  return { countries: [...DEFAULT_COUNTRIES], radiusKm: RADIUS_DEFAULT_KM, position: null, target: null };
}

/** The subset of Storage we use, so tests can pass a fake. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

function isLatLon(v: unknown): v is LatLon {
  if (typeof v !== 'object' || v === null) return false;
  const { lat, lon } = v as Record<string, unknown>;
  return (
    typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    typeof lon === 'number' && Number.isFinite(lon) && Math.abs(lon) <= 180
  );
}

function parseCountries(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const known = new Set(COUNTRIES.map((c) => c.code));
  // Keep known codes only, in the canonical order, without duplicates.
  // An empty array is a valid choice ("no countries"), so it is kept.
  return COUNTRIES.map((c) => c.code).filter((code) => known.has(code) && v.includes(code));
}

function parseTarget(v: unknown): SavedTarget | null {
  if (typeof v !== 'object' || v === null) return null;
  const { pos, name, transmitterId } = v as Record<string, unknown>;
  if (!isLatLon(pos) || typeof name !== 'string' || name.trim() === '') return null;
  const target: SavedTarget = { pos: { lat: pos.lat, lon: pos.lon }, name };
  if (typeof transmitterId === 'string' && transmitterId !== '') target.transmitterId = transmitterId;
  return target;
}

/**
 * Read settings. Each field is validated on its own: a missing or broken field falls back
 * to its default without discarding the others. Never throws.
 */
export function loadSettings(store: KeyValueStore | undefined = safeLocalStorage()): Settings {
  const settings = defaultSettings();
  let raw: unknown;
  try {
    const text = store?.getItem(STORAGE_KEY);
    if (!text) return settings;
    raw = JSON.parse(text);
  } catch {
    return settings;
  }
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== VERSION) return settings;
  const r = raw as Record<string, unknown>;

  settings.countries = parseCountries(r.countries) ?? settings.countries;
  if (r.radiusKm !== undefined) settings.radiusKm = clampRadius(r.radiusKm);
  if (isLatLon(r.position)) settings.position = { lat: r.position.lat, lon: r.position.lon };
  settings.target = parseTarget(r.target);
  return settings;
}

/** Write settings. Storage can be full or disabled (private mode): failures are ignored. */
export function saveSettings(settings: Settings, store: KeyValueStore | undefined = safeLocalStorage()): void {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify({ v: VERSION, ...settings }));
  } catch {
    // Not worth bothering the user about; the app works without persistence.
  }
}

/** `localStorage` can throw on access (e.g. blocked cookies). */
function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
