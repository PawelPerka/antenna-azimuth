import { describe, expect, it } from 'vitest';
import { filterByCountries, nearby } from '../../src/filter';
import { EARTH_RADIUS_KM, distanceKm } from '../../src/geo';
import { clampRadius, RADIUS_DEFAULT_KM, RADIUS_MAX_KM, RADIUS_MIN_KM } from '../../src/settings';
import type { Transmitter } from '../../src/transmitter';

const origin = { lat: 52, lon: 21 };
const KM_PER_DEG_LAT = (Math.PI * EARTH_RADIUS_KM) / 180;

/** A transmitter `km` due north of `origin`. */
const north = (id: string, km: number, country = 'PL'): Transmitter => ({
  id,
  name: id,
  lat: origin.lat + km / KM_PER_DEG_LAT,
  lon: origin.lon,
  country,
});

describe('nearby', () => {
  it('includes 49.9 km and excludes 50.1 km at a 50 km radius', () => {
    const inside = north('pl-inside', 49.9);
    const outside = north('pl-outside', 50.1);
    expect(distanceKm(origin, inside)).toBeCloseTo(49.9, 6);
    const ids = nearby([inside, outside], origin, 50).map((n) => n.transmitter.id);
    expect(ids).toEqual(['pl-inside']);
  });

  it('includes a transmitter exactly on the radius', () => {
    expect(nearby([north('pl-edge', 50)], origin, 50)).toHaveLength(1);
  });

  it('changes with the radius', () => {
    const ts = [north('pl-a', 8), north('pl-b', 30), north('pl-c', 90), north('pl-d', 140)];
    expect(nearby(ts, origin, 10)).toHaveLength(1);
    expect(nearby(ts, origin, 50)).toHaveLength(2);
    expect(nearby(ts, origin, 150)).toHaveLength(4);
  });

  it('sorts by distance, nearest first', () => {
    const ts = [north('pl-far', 40), north('pl-near', 5), north('pl-mid', 20)];
    expect(nearby(ts, origin, 50).map((n) => n.transmitter.id)).toEqual(['pl-near', 'pl-mid', 'pl-far']);
  });

  it('returns distance and bearing for each result', () => {
    const [n] = nearby([north('pl-a', 20)], origin, 50);
    expect(n.distanceKm).toBeCloseTo(20, 6);
    expect(n.bearingDeg).toBeCloseTo(0, 6);
  });
});

describe('filterByCountries', () => {
  const ts = [north('pl-a', 5, 'PL'), north('cz-b', 6, 'CZ'), north('pl-c', 7, 'PL')];

  it('keeps only selected countries', () => {
    expect(filterByCountries(ts, ['PL']).map((t) => t.id)).toEqual(['pl-a', 'pl-c']);
    expect(filterByCountries(ts, ['CZ']).map((t) => t.id)).toEqual(['cz-b']);
    expect(filterByCountries(ts, new Set(['PL', 'CZ']))).toHaveLength(3);
  });

  it('returns nothing when no country is selected', () => {
    expect(filterByCountries(ts, [])).toEqual([]);
  });
});

describe('clampRadius', () => {
  it.each([
    [50, 50],
    [52, 50],
    [53, 55],
    [0, RADIUS_MIN_KM],
    [1000, RADIUS_MAX_KM],
    ['75', 75],
    ['abc', RADIUS_DEFAULT_KM],
    [Number.NaN, RADIUS_DEFAULT_KM],
    [null, RADIUS_DEFAULT_KM],
  ])('%s → %d', (input, expected) => {
    expect(clampRadius(input)).toBe(expected);
  });
});
