/** Countries with bundled transmitter data. Adding a country = one entry here + one JSON file. */
export interface Country {
  /** ISO 3166-1 alpha-2, as used in records' `country` field. */
  code: string;
  name: string;
  /** Data file under `public/`. */
  file: string;
  /** Rough bounding box (degrees) used by data validation to catch swapped lat/lon. */
  bbox: { minLat: number; maxLat: number; minLon: number; maxLon: number };
}

export const COUNTRIES: readonly Country[] = [
  {
    code: 'PL',
    name: 'Poland',
    file: 'data/pl.json',
    bbox: { minLat: 49.0, maxLat: 54.84, minLon: 14.12, maxLon: 24.15 },
  },
  {
    code: 'CZ',
    name: 'Czech Republic',
    file: 'data/cz.json',
    bbox: { minLat: 48.55, maxLat: 51.06, minLon: 12.09, maxLon: 18.86 },
  },
  {
    code: 'SK',
    name: 'Slovakia',
    file: 'data/sk.json',
    bbox: { minLat: 47.73, maxLat: 49.61, minLon: 16.83, maxLon: 22.57 },
  },
];
