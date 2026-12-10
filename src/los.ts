import { distanceKm, EARTH_RADIUS_KM, intermediatePoint } from './geo';
import type { Transmitter } from './transmitter';
import type { LatLon } from './types';

/**
 * Line of sight over terrain, geometric (no Fresnel zone, no buildings or trees).
 * Radio waves bend slightly with the atmosphere; the standard way to model that is to
 * use an Earth radius k = 4/3 times the real one.
 */
export const REFRACTION_K = 4 / 3;
/** Assumed height of the user's antenna above ground: a typical rooftop antenna. */
export const RX_ANTENNA_M = 10;
/** Assumed transmitter antenna height when the source has none (Czech data). Deliberately low. */
export const DEFAULT_TX_ANTENNA_M = 30;
/**
 * Samples closer than this to either end are ignored: the terrain model's ground at a summit
 * transmitter or at the user's position can be off by tens of metres, which would otherwise
 * count as an obstacle right next to the antenna. On short paths the margin shrinks to
 * 20% of the path at each end, so there is always something left to check.
 */
export const END_MARGIN_M = 300;

const endMarginM = (totalM: number) => Math.min(END_MARGIN_M, totalM * 0.2);

/** Ground elevation in metres at a point, or `null` when unknown. */
export type ElevationAt = (p: LatLon) => number | null;

export interface Endpoint {
  pos: LatLon;
  /** Ground altitude, m above sea level. */
  groundM: number;
  /** Antenna height above ground, m. */
  antennaM: number;
}

export interface LosResult {
  clear: boolean;
  /** Smallest gap between the sight line and the terrain, m (negative = blocked). */
  minClearanceM: number;
  /** Distance from the user to the worst point, km. */
  worstAtKm: number;
}

/** How far the Earth's surface rises above the straight chord between two points, m. */
export function earthBulgeM(d1M: number, d2M: number, k = REFRACTION_K): number {
  return (d1M * d2M) / (2 * k * EARTH_RADIUS_KM * 1000);
}

/** Points to sample along the path from `a` to `b`, every `stepM` metres, ends excluded. */
export function samplePath(a: LatLon, b: LatLon, stepM: number): Array<{ pos: LatLon; dM: number }> {
  const totalM = distanceKm(a, b) * 1000;
  const margin = endMarginM(totalM);
  const n = Math.ceil(totalM / stepM);
  const out: Array<{ pos: LatLon; dM: number }> = [];
  for (let i = 1; i < n; i++) {
    const dM = i * stepM;
    if (dM < margin || totalM - dM < margin) continue;
    out.push({ pos: intermediatePoint(a, b, dM / totalM), dM });
  }
  return out;
}

/**
 * Is there a clear straight line from the user's antenna to the transmitter's antenna?
 * Returns `null` when the terrain is unknown somewhere along the path.
 */
export function lineOfSight(rx: Endpoint, tx: Endpoint, elevation: ElevationAt, stepM = 100): LosResult | null {
  const totalM = distanceKm(rx.pos, tx.pos) * 1000;
  const hRx = rx.groundM + rx.antennaM;
  const hTx = tx.groundM + tx.antennaM;
  let minClearanceM = Number.POSITIVE_INFINITY;
  let worstAtKm = 0;
  for (const { pos, dM } of samplePath(rx.pos, tx.pos, stepM)) {
    const ground = elevation(pos);
    if (ground === null) return null;
    const lineM = hRx + ((hTx - hRx) * dM) / totalM;
    const clearance = lineM - (ground + earthBulgeM(dM, totalM - dM));
    if (clearance < minClearanceM) {
      minClearanceM = clearance;
      worstAtKm = dM / 1000;
    }
  }
  // A path shorter than one sampling step has nothing in between: treated as clear.
  if (minClearanceM === Number.POSITIVE_INFINITY) return { clear: true, minClearanceM: 0, worstAtKm: 0 };
  return { clear: minClearanceM >= 0, minClearanceM, worstAtKm };
}

/** Transmitter endpoint from the data, falling back to the terrain model and defaults. */
export function transmitterEndpoint(t: Transmitter, elevation: ElevationAt): Endpoint | null {
  const groundM = t.groundM ?? elevation(t);
  if (groundM === null) return null;
  return { pos: { lat: t.lat, lon: t.lon }, groundM, antennaM: t.antennaM ?? DEFAULT_TX_ANTENNA_M };
}
