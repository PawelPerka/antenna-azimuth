import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../src/countries';
import { findCrossCountryDuplicateIds, validateCountryData } from '../../src/validate';

const PL = COUNTRIES.find((c) => c.code === 'PL')!;

const good = (over: Record<string, unknown> = {}) => ({
  id: 'pl-warszawa-pkin',
  name: 'Warszawa PKiN',
  lat: 52.2318,
  lon: 21.006,
  country: 'PL',
  channels: ['MUX-1 ch 34'],
  polarization: 'H',
  erpKw: 100,
  ...over,
});

describe('validateCountryData', () => {
  it('accepts a valid record', () => {
    expect(validateCountryData([good()], PL)).toEqual([]);
  });

  it('accepts a record with only required fields', () => {
    expect(validateCountryData([{ id: 'pl-a', name: 'A', lat: 52, lon: 21, country: 'PL' }], PL)).toEqual([]);
  });

  it('rejects a non-array and an empty file', () => {
    expect(validateCountryData({}, PL)).toHaveLength(1);
    expect(validateCountryData([], PL)[0]).toMatch(/no records/);
  });

  it.each(['id', 'name', 'country'])('requires non-empty "%s"', (key) => {
    expect(validateCountryData([good({ [key]: '  ' })], PL).join()).toMatch(`"${key}"`);
    expect(validateCountryData([good({ [key]: undefined })], PL).join()).toMatch(`"${key}"`);
  });

  it('requires numeric coordinates', () => {
    expect(validateCountryData([good({ lat: '52.2' })], PL).join()).toMatch(/"lat"/);
    expect(validateCountryData([good({ lon: Number.NaN })], PL).join()).toMatch(/"lon"/);
  });

  it('flags points outside the country and spots swapped lat/lon', () => {
    expect(validateCountryData([good({ lat: 48.0 })], PL).join()).toMatch(/outside Poland/);
    const swapped = validateCountryData([good({ lat: 21.006, lon: 52.2318 })], PL).join();
    expect(swapped).toMatch(/swapped/);
  });

  it('allows a small margin around the bounding box', () => {
    expect(validateCountryData([good({ lat: 54.9 })], PL)).toEqual([]);
  });

  it('checks the country code and id prefix', () => {
    expect(validateCountryData([good({ country: 'CZ' })], PL).join()).toMatch(/expected "PL"/);
    expect(validateCountryData([good({ id: 'cz-praha' })], PL).join()).toMatch(/start with "pl-"/);
    expect(validateCountryData([good({ id: 'pl-Warszawa PKiN' })], PL).join()).toMatch(/lowercase/);
  });

  it('checks optional fields', () => {
    expect(validateCountryData([good({ channels: 'MUX-1' })], PL).join()).toMatch(/channels/);
    expect(validateCountryData([good({ channels: [''] })], PL).join()).toMatch(/channels/);
    expect(validateCountryData([good({ polarization: 'D' })], PL).join()).toMatch(/polarization/);
    expect(validateCountryData([good({ erpKw: 0 })], PL).join()).toMatch(/erpKw/);
    expect(validateCountryData([good({ groundM: 112, antennaM: 226 })], PL)).toEqual([]);
    expect(validateCountryData([good({ groundM: -5 })], PL).join()).toMatch(/groundM/);
    expect(validateCountryData([good({ groundM: 9000 })], PL).join()).toMatch(/groundM/);
    expect(validateCountryData([good({ antennaM: 0 })], PL).join()).toMatch(/antennaM/);
    expect(validateCountryData([good({ antennaM: 2000 })], PL).join()).toMatch(/antennaM/);
  });

  it('rejects unknown fields (catches typos)', () => {
    expect(validateCountryData([good({ erp: 10 })], PL).join()).toMatch(/unknown field "erp"/);
  });

  it('rejects duplicate ids', () => {
    const errs = validateCountryData([good(), good({ lat: 50 })], PL);
    expect(errs.join()).toMatch(/duplicate id/);
  });

  it('flags records closer than the duplicate threshold', () => {
    const near = good({ id: 'pl-warszawa-2', lat: 52.2318 + 0.0005 }); // ~56 m north
    expect(validateCountryData([good(), near], PL).join()).toMatch(/likely duplicates/);
    const far = good({ id: 'pl-warszawa-2', lat: 52.2318 + 0.002 }); // ~220 m north
    expect(validateCountryData([good(), far], PL)).toEqual([]);
  });
});

describe('findCrossCountryDuplicateIds', () => {
  it('reports the same id in two files', () => {
    const errs = findCrossCountryDuplicateIds([
      { file: 'data/pl.json', data: [{ id: 'pl-x' }] },
      { file: 'data/cz.json', data: [{ id: 'pl-x' }] },
    ]);
    expect(errs).toHaveLength(1);
  });
});
