import { describe, expect, it } from 'vitest';
import { distanceKm, intermediatePoint } from '../../src/geo';
import {
  DEFAULT_TX_ANTENNA_M,
  earthBulgeM,
  END_MARGIN_M,
  lineOfSight,
  samplePath,
  transmitterEndpoint,
  type ElevationAt,
} from '../../src/los';
import type { LatLon } from '../../src/types';

const rxPos = { lat: 52, lon: 21 };
const KM_PER_DEG_LAT = (Math.PI * 6371) / 180;
const northKm = (km: number): LatLon => ({ lat: rxPos.lat + km / KM_PER_DEG_LAT, lon: rxPos.lon });
const flat: ElevationAt = () => 0;

const rx = { pos: rxPos, groundM: 0, antennaM: 10 };
const tx = (km: number, heightM: number) => ({ pos: northKm(km), groundM: 0, antennaM: heightM });

/** Terrain with a ridge of `heightM` between `fromKm` and `toKm` north of the user. */
const ridge = (fromKm: number, toKm: number, heightM: number): ElevationAt => (p) => {
  const km = (p.lat - rxPos.lat) * KM_PER_DEG_LAT;
  return km >= fromKm && km <= toKm ? heightM : 0;
};

describe('earthBulgeM', () => {
  it('is ~147 m at the middle of a 100 km path (k = 4/3)', () => {
    expect(earthBulgeM(50_000, 50_000)).toBeCloseTo(147.2, 1);
  });

  it('is zero at the ends', () => {
    expect(earthBulgeM(0, 80_000)).toBe(0);
    expect(earthBulgeM(80_000, 0)).toBe(0);
  });

  it('is larger without refraction (k = 1)', () => {
    expect(earthBulgeM(50_000, 50_000, 1)).toBeGreaterThan(earthBulgeM(50_000, 50_000));
  });
});

describe('intermediatePoint', () => {
  it('returns the ends at 0 and 1 and the midpoint at 0.5', () => {
    const a = { lat: 52.2318, lon: 21.006 };
    const b = { lat: 50.0755, lon: 14.4378 };
    expect(intermediatePoint(a, b, 0).lat).toBeCloseTo(a.lat, 9);
    expect(intermediatePoint(a, b, 1).lon).toBeCloseTo(b.lon, 9);
    const mid = intermediatePoint(a, b, 0.5);
    expect(distanceKm(a, mid)).toBeCloseTo(distanceKm(a, b) / 2, 6);
    expect(distanceKm(mid, b)).toBeCloseTo(distanceKm(a, b) / 2, 6);
  });
});

describe('samplePath', () => {
  it('samples every step and skips the end margins', () => {
    const samples = samplePath(rxPos, northKm(10), 100);
    expect(samples[0].dM).toBeGreaterThanOrEqual(END_MARGIN_M);
    expect(samples.at(-1)!.dM).toBeLessThanOrEqual(10_000 - END_MARGIN_M);
    expect(samples[1].dM - samples[0].dM).toBe(100);
  });
});

describe('lineOfSight', () => {
  it('is clear over flat ground to a tall nearby mast', () => {
    expect(lineOfSight(rx, tx(40, 300), flat)!.clear).toBe(true);
  });

  it('is blocked by the Earth itself beyond the radio horizon', () => {
    // Horizons with k = 4/3: ~13 km for 10 m, ~29 km for 50 m → ~42 km together.
    expect(lineOfSight(rx, tx(30, 50), flat)!.clear).toBe(true);
    expect(lineOfSight(rx, tx(60, 50), flat)!.clear).toBe(false);
  });

  it('is blocked by a ridge above the sight line', () => {
    const result = lineOfSight(rx, tx(40, 300), ridge(19, 21, 400))!;
    expect(result.clear).toBe(false);
    expect(result.minClearanceM).toBeLessThan(0);
    expect(result.worstAtKm).toBeGreaterThanOrEqual(19);
    expect(result.worstAtKm).toBeLessThanOrEqual(21);
  });

  it('is clear over a ridge below the sight line', () => {
    // Sight line at 20 km is ~155 m, bulge ~24 m → a 100 m ridge stays below it.
    expect(lineOfSight(rx, tx(40, 300), ridge(19, 21, 100))!.clear).toBe(true);
  });

  it('ignores terrain right next to either antenna (model error at summits)', () => {
    const nearEnds: ElevationAt = (p) => {
      const km = (p.lat - rxPos.lat) * KM_PER_DEG_LAT;
      return km < 0.2 || km > 39.8 ? 1000 : 0;
    };
    expect(lineOfSight(rx, tx(40, 300), nearEnds)!.clear).toBe(true);
  });

  it('returns null when the terrain is unknown along the path', () => {
    const holes: ElevationAt = (p) => ((p.lat - rxPos.lat) * KM_PER_DEG_LAT > 10 ? null : 0);
    expect(lineOfSight(rx, tx(40, 300), holes)).toBeNull();
  });

  it('still checks short paths, with smaller end margins', () => {
    // 400 m path: margins shrink to 80 m, so samples at 100–300 m are checked.
    expect(lineOfSight(rx, tx(0.4, 30), flat)!.clear).toBe(true);
    expect(lineOfSight(rx, tx(0.4, 30), () => 5000)!.clear).toBe(false);
  });

  it('treats a path shorter than one step as clear', () => {
    expect(lineOfSight(rx, tx(0.09, 30), () => 5000)!.clear).toBe(true);
  });
});

describe('transmitterEndpoint', () => {
  const t = { id: 'pl-x', name: 'X', lat: 52.1, lon: 21, country: 'PL' };

  it('uses the heights from the data', () => {
    expect(transmitterEndpoint({ ...t, groundM: 116, antennaM: 327 }, () => 0)).toMatchObject({
      groundM: 116,
      antennaM: 327,
    });
  });

  it('falls back to the terrain model and the default mast height', () => {
    expect(transmitterEndpoint(t, () => 250)).toMatchObject({ groundM: 250, antennaM: DEFAULT_TX_ANTENNA_M });
    expect(transmitterEndpoint(t, () => null)).toBeNull();
  });
});
