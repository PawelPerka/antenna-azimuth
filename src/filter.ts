import { bearingDeg, distanceKm } from './geo';
import type { Transmitter } from './transmitter';
import type { LatLon } from './types';

export interface Nearby {
  transmitter: Transmitter;
  distanceKm: number;
  bearingDeg: number;
}

/** Keep transmitters whose `country` is selected. No countries selected → empty. */
export function filterByCountries(
  transmitters: readonly Transmitter[],
  countries: Iterable<string>,
): Transmitter[] {
  const selected = new Set(countries);
  return transmitters.filter((t) => selected.has(t.country));
}

/**
 * Transmitters within `radiusKm` of `from` (inclusive), nearest first.
 * A plain loop: a few hundred records per country need no spatial index.
 */
export function nearby(transmitters: readonly Transmitter[], from: LatLon, radiusKm: number): Nearby[] {
  const out: Nearby[] = [];
  for (const t of transmitters) {
    const d = distanceKm(from, t);
    if (d <= radiusKm) out.push({ transmitter: t, distanceKm: d, bearingDeg: bearingDeg(from, t) });
  }
  return out.sort((a, b) => a.distanceKm - b.distanceKm || a.transmitter.name.localeCompare(b.transmitter.name));
}
