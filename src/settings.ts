import { COUNTRIES } from './countries';

export const RADIUS_MIN_KM = 10;
export const RADIUS_MAX_KM = 150;
export const RADIUS_STEP_KM = 5;
export const RADIUS_DEFAULT_KM = 50;

/** All bundled countries are selected by default. */
export const DEFAULT_COUNTRIES: readonly string[] = COUNTRIES.map((c) => c.code);

/** Round to the slider step and clamp to the allowed range; non-numbers give the default. */
export function clampRadius(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return RADIUS_DEFAULT_KM;
  const stepped = Math.round(n / RADIUS_STEP_KM) * RADIUS_STEP_KM;
  return Math.min(RADIUS_MAX_KM, Math.max(RADIUS_MIN_KM, stepped));
}
