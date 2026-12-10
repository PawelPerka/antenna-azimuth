/** One transmitter site, as stored in `public/data/<country>.json`. */
export interface Transmitter {
  /** Unique across all countries, e.g. `pl-warszawa-pkin`. */
  id: string;
  name: string;
  /** WGS84 decimal degrees. */
  lat: number;
  lon: number;
  /** ISO code: `PL`, `CZ`. */
  country: string;
  /** Channels / multiplexes, e.g. `["MUX-1 ch 34"]`. */
  channels?: string[];
  polarization?: 'H' | 'V';
  /** Highest effective radiated power at the site, kW. */
  erpKw?: number;
  /** Ground altitude at the site, m above sea level (from the regulator). */
  groundM?: number;
  /** Antenna height above ground, m (PL, SK; not in the Czech source). */
  antennaM?: number;
}
