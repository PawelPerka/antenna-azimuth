import type { LatLon } from './types';

/** Mean Earth radius, km (spherical model). */
export const EARTH_RADIUS_KM = 6371;

const toRad = (deg: number): number => (deg * Math.PI) / 180;
const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/** Normalize any angle in degrees to [0, 360). */
export function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  // -1e-15 + 360 === 360 in floating point; fold it back to 0.
  if (d >= 360) d -= 360;
  return d;
}

/** Great-circle distance in km (haversine). */
export function distanceKm(a: LatLon, b: LatLon): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δφ = φ2 - φ1;
  const Δλ = toRad(b.lon - a.lon);
  const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle bearing from `a` to `b`, degrees from true north, in [0, 360). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lon - a.lon);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeDeg(toDeg(Math.atan2(y, x)));
}

export const COMPASS_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

export type CompassPoint = (typeof COMPASS_16)[number];

/**
 * 16-point compass label. Each sector is 22.5° wide and centred on its point;
 * a bearing exactly on a boundary goes to the next sector clockwise
 * (11.25° → NNE, 348.75° → N).
 */
export function compassLabel(deg: number): CompassPoint {
  return COMPASS_16[Math.round(normalizeDeg(deg) / 22.5) % 16];
}

/** e.g. `247° WSW`. Rounds to whole degrees; 359.6° shows as `0° N`. */
export function formatAzimuth(deg: number): string {
  return `${Math.round(normalizeDeg(deg)) % 360}° ${compassLabel(deg)}`;
}

/** e.g. `34.2 km`. */
export function formatDistance(km: number): string {
  return `${km.toFixed(1)} km`;
}

/** e.g. `52.23180° N, 21.00600° E`. */
export function formatLatLon(p: LatLon): string {
  const lat = `${Math.abs(p.lat).toFixed(5)}° ${p.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(p.lon).toFixed(5)}° ${p.lon >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}

/** Point a fraction `f` (0…1) of the way from `a` to `b` along the great circle. */
export function intermediatePoint(a: LatLon, b: LatLon, f: number): LatLon {
  const δ = distanceKm(a, b) / EARTH_RADIUS_KM;
  if (δ === 0) return { lat: a.lat, lon: a.lon };
  const φ1 = toRad(a.lat);
  const λ1 = toRad(a.lon);
  const φ2 = toRad(b.lat);
  const λ2 = toRad(b.lon);
  const A = Math.sin((1 - f) * δ) / Math.sin(δ);
  const B = Math.sin(f * δ) / Math.sin(δ);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return { lat: toDeg(Math.atan2(z, Math.hypot(x, y))), lon: toDeg(Math.atan2(y, x)) };
}
