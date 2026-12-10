// Validate public/data/*.json. Run with `npm run validate-data` (Node strips the types).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COUNTRIES } from '../src/countries.ts';
import { findCrossCountryDuplicateIds, validateCountryData } from '../src/validate.ts';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const errors: string[] = [];
const loaded: Array<{ file: string; data: unknown }> = [];

for (const country of COUNTRIES) {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(publicDir + country.file, 'utf8'));
  } catch (err) {
    errors.push(`${country.file}: ${(err as Error).message}`);
    continue;
  }
  loaded.push({ file: country.file, data });
  const problems = validateCountryData(data, country);
  errors.push(...problems);
  const count = Array.isArray(data) ? data.length : 0;
  console.log(`${problems.length ? '✗' : '✓'} ${country.file}: ${count} records`);
}
errors.push(...findCrossCountryDuplicateIds(loaded));

if (errors.length) {
  console.error(`\n${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('Data OK');
