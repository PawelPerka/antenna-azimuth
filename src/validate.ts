// Data validation for transmitter files. Only `import type` here so that
// scripts/validate-data.ts can run this file directly with Node's type stripping.
import type { Country } from './countries';
import type { Transmitter } from './transmitter';

/** Margin added around a country's bounding box, degrees. */
export const BBOX_MARGIN_DEG = 0.3;
/** Two records closer than this are reported as likely duplicates, metres. */
export const DUPLICATE_THRESHOLD_M = 100;

const ID_RE = /^[a-z]{2}-[a-z0-9-]+$/;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Distance in metres (haversine); duplicated from geo.ts to keep this file import-free. */
function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Check one country file's parsed JSON. Returns a list of human-readable problems;
 * an empty list means the data is valid.
 */
export function validateCountryData(data: unknown, country: Country): string[] {
  const errors: string[] = [];
  if (!Array.isArray(data)) return [`${country.file}: top level must be an array`];
  if (data.length === 0) errors.push(`${country.file}: no records`);

  const { minLat, maxLat, minLon, maxLon } = country.bbox;
  const m = BBOX_MARGIN_DEG;
  const valid: Transmitter[] = [];

  data.forEach((rec: unknown, i) => {
    const where = `${country.file}[${i}]`;
    if (typeof rec !== 'object' || rec === null || Array.isArray(rec)) {
      errors.push(`${where}: must be an object`);
      return;
    }
    const r = rec as Record<string, unknown>;
    const label = isNonEmptyString(r.id) ? `${where} (${r.id})` : where;
    const before = errors.length;

    for (const key of ['id', 'name', 'country'] as const) {
      if (!isNonEmptyString(r[key])) errors.push(`${label}: "${key}" must be a non-empty string`);
    }
    if (isNonEmptyString(r.id) && !ID_RE.test(r.id)) {
      errors.push(`${label}: "id" must look like "pl-some-site" (lowercase, digits, dashes)`);
    }
    if (isNonEmptyString(r.id) && !r.id.startsWith(`${country.code.toLowerCase()}-`)) {
      errors.push(`${label}: "id" must start with "${country.code.toLowerCase()}-"`);
    }
    if (isNonEmptyString(r.country) && r.country !== country.code) {
      errors.push(`${label}: "country" is "${r.country}", expected "${country.code}"`);
    }
    if (!isFiniteNumber(r.lat)) errors.push(`${label}: "lat" must be a number`);
    if (!isFiniteNumber(r.lon)) errors.push(`${label}: "lon" must be a number`);
    if (isFiniteNumber(r.lat) && isFiniteNumber(r.lon)) {
      const inBox =
        r.lat >= minLat - m && r.lat <= maxLat + m && r.lon >= minLon - m && r.lon <= maxLon + m;
      if (!inBox) {
        const swapped =
          r.lon >= minLat - m && r.lon <= maxLat + m && r.lat >= minLon - m && r.lat <= maxLon + m;
        errors.push(
          `${label}: (${r.lat}, ${r.lon}) is outside ${country.name}` +
            (swapped ? ' — lat and lon look swapped' : ''),
        );
      }
    }
    if (r.channels !== undefined) {
      if (!Array.isArray(r.channels) || !r.channels.every(isNonEmptyString)) {
        errors.push(`${label}: "channels" must be an array of non-empty strings`);
      }
    }
    if (r.polarization !== undefined && r.polarization !== 'H' && r.polarization !== 'V') {
      errors.push(`${label}: "polarization" must be "H" or "V"`);
    }
    if (r.erpKw !== undefined && !(isFiniteNumber(r.erpKw) && r.erpKw > 0)) {
      errors.push(`${label}: "erpKw" must be a positive number`);
    }
    // Heights: the highest ground in PL/CZ/SK is ~2650 m (Gerlachovský štít); masts are < 700 m.
    if (r.groundM !== undefined && !(isFiniteNumber(r.groundM) && r.groundM >= 0 && r.groundM <= 2700)) {
      errors.push(`${label}: "groundM" must be a number between 0 and 2700`);
    }
    if (r.antennaM !== undefined && !(isFiniteNumber(r.antennaM) && r.antennaM > 0 && r.antennaM <= 700)) {
      errors.push(`${label}: "antennaM" must be a number between 0 and 700`);
    }
    const known = new Set([
      'id', 'name', 'lat', 'lon', 'country', 'channels', 'polarization', 'erpKw', 'groundM', 'antennaM',
    ]);
    for (const key of Object.keys(r)) {
      if (!known.has(key)) errors.push(`${label}: unknown field "${key}"`);
    }
    if (errors.length === before) valid.push(r as unknown as Transmitter);
  });

  const seen = new Map<string, number>();
  data.forEach((rec: unknown, i) => {
    const id = (rec as { id?: unknown } | null)?.id;
    if (!isNonEmptyString(id)) return;
    const first = seen.get(id);
    if (first !== undefined) errors.push(`${country.file}[${i}]: duplicate id "${id}" (first at [${first}])`);
    else seen.set(id, i);
  });

  // A few hundred records per country: the O(n²) scan is fine.
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const d = distanceM(valid[i], valid[j]);
      if (d < DUPLICATE_THRESHOLD_M) {
        errors.push(
          `${country.file}: "${valid[i].id}" and "${valid[j].id}" are ${d.toFixed(0)} m apart — likely duplicates`,
        );
      }
    }
  }

  return errors;
}

/** Ids must also be unique across all countries. */
export function findCrossCountryDuplicateIds(files: Array<{ file: string; data: unknown }>): string[] {
  const owner = new Map<string, string>();
  const errors: string[] = [];
  for (const { file, data } of files) {
    if (!Array.isArray(data)) continue;
    for (const rec of data) {
      const id = (rec as { id?: unknown } | null)?.id;
      if (!isNonEmptyString(id)) continue;
      const prev = owner.get(id);
      if (prev && prev !== file) errors.push(`id "${id}" appears in both ${prev} and ${file}`);
      else owner.set(id, file);
    }
  }
  return errors;
}
