import { COUNTRIES } from './countries';
import type { Transmitter } from './transmitter';

const cache = new Map<string, Promise<Transmitter[]>>();

/** Load one country's transmitter file (cached; a failed load is retried next time). */
export function loadCountry(code: string): Promise<Transmitter[]> {
  const country = COUNTRIES.find((c) => c.code === code);
  if (!country) return Promise.reject(new Error(`Unknown country: ${code}`));
  let p = cache.get(code);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}${country.file}`).then((res) => {
      if (!res.ok) throw new Error(`Could not load ${country.name} transmitters (HTTP ${res.status})`);
      return res.json() as Promise<Transmitter[]>;
    });
    p.catch(() => cache.delete(code));
    cache.set(code, p);
  }
  return p;
}

/** Load the given countries and concatenate their transmitters. */
export async function loadCountries(codes: Iterable<string>): Promise<Transmitter[]> {
  const lists = await Promise.all([...codes].map(loadCountry));
  return lists.flat();
}
