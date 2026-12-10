import { describe, expect, it } from 'vitest';
import { RADIUS_DEFAULT_KM, RADIUS_MAX_KM } from '../../src/settings';
import {
  defaultSettings,
  loadSettings,
  saveSettings,
  STORAGE_KEY,
  type KeyValueStore,
  type Settings,
} from '../../src/storage';

function memoryStore(initial?: string): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(STORAGE_KEY, initial);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const full: Settings = {
  countries: ['CZ'],
  radiusKm: 85,
  position: { lat: 49.7488, lon: 18.6324 },
  target: { pos: { lat: 49.68, lon: 18.85 }, name: 'Ustroń g. Czantoria', transmitterId: 'pl-ustron-g-czantoria' },
};

const stored = (obj: unknown) => memoryStore(JSON.stringify(obj));

describe('settings round-trip', () => {
  it('saves and loads every field', () => {
    const store = memoryStore();
    saveSettings(full, store);
    expect(loadSettings(store)).toEqual(full);
  });

  it('round-trips a map-point target without a transmitter id', () => {
    const store = memoryStore();
    const s = { ...full, target: { pos: { lat: 50, lon: 15 }, name: '50.00000° N, 15.00000° E' } };
    saveSettings(s, store);
    expect(loadSettings(store)).toEqual(s);
  });

  it('round-trips "no countries" and "no position / target"', () => {
    const store = memoryStore();
    const s: Settings = { countries: [], radiusKm: 10, position: null, target: null };
    saveSettings(s, store);
    expect(loadSettings(store)).toEqual(s);
  });
});

describe('fallback to defaults', () => {
  it('uses defaults when nothing is stored', () => {
    expect(loadSettings(memoryStore())).toEqual(defaultSettings());
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['a number', '42'],
    ['null', 'null'],
    ['an array', '[]'],
  ])('uses defaults for %s', (_label, text) => {
    expect(loadSettings(memoryStore(text))).toEqual(defaultSettings());
  });

  it('ignores data from another version', () => {
    expect(loadSettings(stored({ ...full, v: 999 }))).toEqual(defaultSettings());
    expect(loadSettings(stored(full))).toEqual(defaultSettings()); // no version at all
  });

  it('keeps valid fields when others are broken', () => {
    const s = loadSettings(stored({ v: 1, countries: 'PL', radiusKm: 85, position: { lat: 'x' }, target: 7 }));
    expect(s).toEqual({ ...defaultSettings(), radiusKm: 85 });
  });

  it('clamps and snaps the radius', () => {
    expect(loadSettings(stored({ v: 1, radiusKm: 9999 })).radiusKm).toBe(RADIUS_MAX_KM);
    expect(loadSettings(stored({ v: 1, radiusKm: 52 })).radiusKm).toBe(50);
    expect(loadSettings(stored({ v: 1, radiusKm: 'far' })).radiusKm).toBe(RADIUS_DEFAULT_KM);
  });

  it('drops unknown and duplicate country codes', () => {
    expect(loadSettings(stored({ v: 1, countries: ['XX', 'CZ', 'CZ', 'PL'] })).countries).toEqual(['PL', 'CZ']);
  });

  it('rejects out-of-range positions', () => {
    expect(loadSettings(stored({ v: 1, position: { lat: 91, lon: 0 } })).position).toBeNull();
    expect(loadSettings(stored({ v: 1, position: { lat: 50, lon: Number.NaN } })).position).toBeNull();
  });

  it('rejects a target without a name or position', () => {
    expect(loadSettings(stored({ v: 1, target: { pos: { lat: 50, lon: 15 }, name: '' } })).target).toBeNull();
    expect(loadSettings(stored({ v: 1, target: { name: 'X' } })).target).toBeNull();
  });

  it('does not crash when storage throws', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadSettings(broken)).toEqual(defaultSettings());
    expect(() => saveSettings(full, broken)).not.toThrow();
  });

  it('works with no storage at all', () => {
    expect(loadSettings(undefined)).toEqual(defaultSettings());
    expect(() => saveSettings(full, undefined)).not.toThrow();
  });
});
