import { describe, expect, it } from 'vitest';
import {
  bearingDeg,
  compassLabel,
  distanceKm,
  formatAzimuth,
  formatDistance,
  formatLatLon,
  normalizeDeg,
} from '../../src/geo';
import type { LatLon } from '../../src/types';

const p = (lat: number, lon: number): LatLon => ({ lat, lon });

describe('bearingDeg', () => {
  const origin = p(0, 0);

  it('gives cardinal bearings', () => {
    expect(bearingDeg(origin, p(1, 0))).toBeCloseTo(0, 9);
    expect(bearingDeg(origin, p(0, 1))).toBeCloseTo(90, 9);
    expect(bearingDeg(origin, p(-1, 0))).toBeCloseTo(180, 9);
    expect(bearingDeg(origin, p(0, -1))).toBeCloseTo(270, 9);
  });

  it('gives due north / south away from the equator too', () => {
    expect(bearingDeg(p(50, 15), p(51, 15))).toBeCloseTo(0, 9);
    expect(bearingDeg(p(50, 15), p(49, 15))).toBeCloseTo(180, 9);
  });

  it('always returns a value in [0, 360)', () => {
    const pts = [p(52, 21), p(50, 14), p(49.5, 18.2), p(54.4, 18.6), p(0, 0), p(-33, 151), p(52, 20.9999999)];
    for (const a of pts) {
      for (const b of pts) {
        const brg = bearingDeg(a, b);
        expect(brg).toBeGreaterThanOrEqual(0);
        expect(brg).toBeLessThan(360);
      }
    }
  });

  it('returns 0 for the same point', () => {
    expect(bearingDeg(p(52.2, 21), p(52.2, 21))).toBe(0);
  });
});

describe('distanceKm', () => {
  it('is 0 for the same point', () => {
    expect(distanceKm(p(52.2318, 21.006), p(52.2318, 21.006))).toBe(0);
  });

  it('gives ~111.2 km per degree of latitude', () => {
    expect(distanceKm(p(50, 15), p(51, 15))).toBeCloseTo(111.19, 2);
  });

  it('is symmetric', () => {
    const a = p(52.2318, 21.006);
    const b = p(50.0755, 14.4378);
    expect(distanceKm(a, b)).toBeCloseTo(distanceKm(b, a), 9);
  });
});

describe('real PL/CZ pairs vs independent reference', () => {
  // Expected values come from an independent n-vector implementation (Gade 2010)
  // on the same 6371 km sphere, written separately in Python.
  const cases: Array<[string, LatLon, LatLon, number, number]> = [
    ['Warsaw PKiN → Kraków Wawel', p(52.2318, 21.006), p(50.054, 19.9354), 253.408, 197.559],
    ['Prague → Brno', p(50.0755, 14.4378), p(49.1951, 16.6068), 184.332, 121.247],
    ['Warsaw PKiN → Prague', p(52.2318, 21.006), p(50.0755, 14.4378), 516.785, 244.959],
    ['Wrocław → Ostrava', p(51.1079, 17.0385), p(49.8209, 18.2625), 167.284, 148.336],
    ['Gdańsk → Szczecin', p(54.352, 18.6466), p(53.4285, 14.5528), 287.2, 250.716],
  ];

  it.each(cases)('%s', (_name, a, b, km, deg) => {
    expect(Math.abs(distanceKm(a, b) - km)).toBeLessThan(0.1);
    expect(Math.abs(bearingDeg(a, b) - deg)).toBeLessThan(0.1);
  });
});

describe('normalizeDeg', () => {
  it.each([
    [0, 0],
    [360, 0],
    [-90, 270],
    [725, 5],
    [-1e-15, 0],
  ])('%d → %d', (input, expected) => {
    expect(normalizeDeg(input)).toBeCloseTo(expected, 9);
    expect(normalizeDeg(input)).toBeLessThan(360);
  });
});

describe('compassLabel', () => {
  it.each([
    [0, 'N'],
    [90, 'E'],
    [180, 'S'],
    [270, 'W'],
    [247, 'WSW'],
    [359, 'N'],
    [22.5, 'NNE'],
    [45, 'NE'],
    [337.5, 'NNW'],
    [-90, 'W'],
    [720, 'N'],
  ])('%d° → %s', (deg, label) => {
    expect(compassLabel(deg)).toBe(label);
  });

  it('puts sector boundaries into the next sector clockwise', () => {
    expect(compassLabel(11.24)).toBe('N');
    expect(compassLabel(11.25)).toBe('NNE');
    expect(compassLabel(33.74)).toBe('NNE');
    expect(compassLabel(33.75)).toBe('NE');
    expect(compassLabel(348.74)).toBe('NNW');
    expect(compassLabel(348.75)).toBe('N');
  });
});

describe('formatting', () => {
  it('formats azimuth', () => {
    expect(formatAzimuth(247.2)).toBe('247° WSW');
    expect(formatAzimuth(359.6)).toBe('0° N');
    expect(formatAzimuth(0)).toBe('0° N');
  });

  it('formats distance', () => {
    expect(formatDistance(34.249)).toBe('34.2 km');
    expect(formatDistance(0)).toBe('0.0 km');
  });

  it('formats coordinates with hemispheres', () => {
    expect(formatLatLon(p(52.2318, 21.006))).toBe('52.23180° N, 21.00600° E');
    expect(formatLatLon(p(-33.5, -70.25))).toBe('33.50000° S, 70.25000° W');
  });
});
