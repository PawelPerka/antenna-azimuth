// One-off conversion of the regulators' exports in data-src/ into public/data/*.json.
// Run with `npm run build-data`, then `npm run validate-data`. See data-src/README.md.
// Slovak data comes from PDFs: this needs `pdftotext` (poppler) on the PATH.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Transmitter } from '../src/transmitter.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const UKE_FILE = 'data-src/pozwolenia_ntc_r_2026-11-26.csv';
const CTU_FILE = 'data-src/ctu_tv_vysilace_2026-12-09.csv';
/** RÚ decisions "o určení podmienok" for the first national multiplex, one PDF per transmitter. */
const RU_MUX1_DIR = 'data-src/sk/mux1/';
/**
 * RÚ decisions for local multiplexes ("miestne multiplexy"): one PDF per transmitter, plus
 * `-predlzenie` (validity extended), `-zmena` (parameters changed) and `-prevod-prav` (new holder)
 * decisions that refer to the original by its decision number.
 */
const RU_LOCAL_DIR = 'data-src/sk/local/';
/**
 * Rows within this distance of a site's first row are merged into that site. The sources
 * list the same hill or mast with coordinates 100–250 m apart (rounding, a second mast);
 * at that scale the antenna direction is the same, so one marker is clearer.
 */
const SITE_RADIUS_M = 300;

/** One emission (multiplex on a channel) at a point, before grouping into sites. */
interface Emission {
  name: string;
  lat: number;
  lon: number;
  channel: string;
  polarization?: 'H' | 'V';
  erpKw?: number;
  /** Ground altitude at the site, m above sea level. */
  groundM?: number;
  /** Antenna height above ground, m. */
  antennaM?: number;
}

/** A positive finite number, or undefined. */
const positive = (n: number): number | undefined => (Number.isFinite(n) && n > 0 ? n : undefined);

// ---------- CSV ----------

/** Minimal RFC 4180 parser: quoted fields, doubled quotes, CRLF. */
function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

function toObjects(rows: string[][]): Array<Record<string, string>> {
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** Look a column up by prefix: the UKE headers vary slightly between exports. */
function col(rec: Record<string, string>, prefix: string): string {
  const key = Object.keys(rec).find((k) => k.startsWith(prefix));
  if (key === undefined) throw new Error(`No column starting with "${prefix}"`);
  return rec[key];
}

// ---------- helpers ----------

const num = (s: string): number => Number(s.replace(',', '.'));

function polarization(p: string): 'H' | 'V' | undefined {
  return p === 'H' || p === 'V' ? p : undefined; // M (mixed) / D → leave out
}

/** `18E34'18"` / `54N24'10"` → decimal degrees. */
function parseUkeDms(s: string): number {
  const m = /^(\d+)([NSEW])(\d+)'(\d+(?:[.,]\d+)?)"$/.exec(s.trim());
  if (!m) throw new Error(`Unparseable coordinate: ${s}`);
  const v = Number(m[1]) + Number(m[3]) / 60 + num(m[4]) / 3600;
  return m[2] === 'S' || m[2] === 'W' ? -v : v;
}

/** `PRAHA - ŽIŽKOV` → `Praha - Žižkov`. */
function titleCase(s: string, locale = 'cs'): string {
  return s
    .toLocaleLowerCase(locale)
    .replace(/(^|[\s\-./(])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase(locale))
    // Short prepositions stay lowercase inside a name: "Nové Mesto nad Váhom", "Ústí nad Labem".
    .replace(/(?<=\s)(Nad|Pod|Pri|Při|Na|Ve|Za|U|V)(?=\s)/gu, (w) => w.toLocaleLowerCase(locale));
}

/** `RYBNIK / Chwałowice` → `Rybnik / Chwałowice`; keeps short abbreviations (`EC`, `DW.`, `PKiN`). */
function fixShouting(s: string): string {
  return s.replace(/\s+/g, ' ').trim().replace(/(?<!\p{L})(\p{Lu})(\p{Lu}{2,})(?!\p{L})/gu, (_m, first: string, rest: string) => first + rest.toLocaleLowerCase('pl'));
}

function slug(s: string): string {
  return s
    .replace(/[łŁ]/g, 'l')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// ---------- sources ----------

/** UKE: latest decision per transmitter, DVB-T/T2 permits, Windows-1250, `;`-separated. */
function readUke(): Emission[] {
  const text = new TextDecoder('windows-1250').decode(readFileSync(root + UKE_FILE));
  const out: Emission[] = [];
  for (const r of toObjects(parseCsv(text, ';'))) {
    const status = col(r, 'Status');
    const mux = col(r, 'Nazwa multipleksu');
    // Skip temporary experimental permits (5G Broadcast / DVB-T2 trials) and revocations.
    if (/eksperym/i.test(status) || /eksperym/i.test(mux) || /uchylenie/i.test(status)) continue;
    // National "MUX 3" → "MUX-3"; local "MUX L3" (multipleks lokalny) → "Local 3", like Czech "Regional 11".
    const muxLabel = mux
      .replace(/^MUX[\s-]*L(\d+)$/i, 'Local $1')
      .replace(/^MUX\s*([A-Z]*\d+)$/i, (_m, n: string) => `MUX-${n.toUpperCase()}`);
    out.push({
      name: fixShouting(col(r, 'Nazwa stacji')),
      lat: parseUkeDms(col(r, 'Sz.geogr')),
      lon: parseUkeDms(col(r, 'Dł.geogr')),
      channel: `${muxLabel} ch ${col(r, 'Kanał')}`,
      polarization: polarization(col(r, 'Polaryzacja')),
      erpKw: num(col(r, 'ERP[kW]')) || undefined,
      groundM: positive(num(col(r, 'Wysokość lokalizacji'))),
      antennaM: positive(num(col(r, 'Wysokość anteny'))),
    });
  }
  return out;
}

/** ČTÚ: TV transmitter overview export, UTF-8, `,`-separated, ERP in W. */
function readCtu(): Emission[] {
  const text = readFileSync(root + CTU_FILE, 'utf8').replace(/^﻿/, '');
  return toObjects(parseCsv(text, ',')).map((r) => {
    const net = r['Program']
      .replace(/^Vysílací síť\s*/i, 'MUX ')
      .replace(/^Regionální síť\s*/i, 'Regional ');
    const erpW = num(r['ERP']);
    return {
      name: titleCase(r['Jméno']),
      lat: num(r['Zeměpisná šířka']),
      lon: num(r['Zeměpisná délka']),
      channel: `${net} ch ${r['Kanál']}`,
      polarization: polarization(r['Polarizace']),
      erpKw: erpW > 0 ? erpW / 1000 : undefined,
      // "Výška nad mořem" is the site's ground altitude (Žižkov 258, Cukrák 399, Kojál 600);
      // the export has no antenna height.
      groundM: positive(num(r['Výška nad mořem'])),
    };
  });
}

const SK_MONTHS = [
  'januára', 'februára', 'marca', 'apríla', 'mája', 'júna',
  'júla', 'augusta', 'septembra', 'októbra', 'novembra', 'decembra',
];
/** Nominative month names, also seen in decisions ("31. júl 2018"). */
const SK_MONTHS_NOM = [
  'január', 'február', 'marec', 'apríl', 'máj', 'jún',
  'júl', 'august', 'september', 'október', 'november', 'december',
];

/** `09. septembra 2029` → Date. */
function parseSkDate(s: string): Date {
  const m = /^(\d{1,2})\.\s*(\p{L}+)\s+(\d{4})$/u.exec(s.trim());
  const month = m ? Math.max(SK_MONTHS.indexOf(m[2]), SK_MONTHS_NOM.indexOf(m[2])) : -1;
  if (!m || month < 0) throw new Error(`Unparseable Slovak date: ${s}`);
  return new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
}

/** `19°07'17"` (or with `''` for seconds) → decimal degrees. */
function parseRuDms(s: string): number {
  const m = /^(\d+)°(\d+)'(\d+(?:[.,]\d+)?)(?:"|'')$/.exec(s.trim());
  if (!m) throw new Error(`Unparseable coordinate: ${s}`);
  return Number(m[1]) + Number(m[2]) / 60 + num(m[3]) / 3600;
}

/**
 * RÚ (Slovak regulator): one decision PDF per transmitter, read through `pdftotext -layout`.
 * Each file has one "Umiestnenie rádiového zariadenia" block; fail loudly if the layout changes.
 */
function pdfText(path: string): string {
  return execFileSync('pdftotext', ['-layout', root + path, '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/** Matcher that throws with the file name when a required field is missing. */
function fieldIn(file: string, text: string) {
  return (re: RegExp): string => {
    const m = re.exec(text);
    if (!m) throw new Error(`${file}: no match for ${re}`);
    return m[1].trim();
  };
}

const SK_NUMBER = '(\\d[\\d ]*)'; // "1 448": space as thousands separator
const skNumber = (s: string) => Number(s.replace(/ /g, '').replace(',', '.'));
const SK_ERP = new RegExp(`Maximálny výkon ERP[^\\n]*\\n\\s*${SK_NUMBER}\\n`);

/** One RÚ decision that assigns a frequency at one site, as an emission on `channel`. */
/** National transmitters: the address is the transmitter's place name ("Krížava", "TVP Čadca I."). */
function nationalSiteName(town: string, place: string): string {
  // "TVP Čadca I." already names the town; "Bralová skala" at Bralová skala needs no repeat.
  return /^TVP\b/.test(place) || place.toLocaleLowerCase('sk') === town.toLocaleLowerCase('sk') ? place : `${town} ${place}`;
}

/**
 * Local transmitters are mostly on buildings in town, with a street address ("SNP 19",
 * "Hurbanova 19, multifunkčný objekt"): name them after the town, and add the address only
 * when it is a place name ("Bankov", "Zámčisko", "TVP Drietoma").
 */
function localSiteName(town: string, place: string): string {
  const first = place.split(',')[0].trim();
  if (town.includes('–') || /\d/.test(first) || first !== place) return town;
  return nationalSiteName(town, first);
}

function parseRuSite(
  file: string,
  text: string,
  channelLabel: (ch: string) => string,
  siteName: (town: string, place: string) => string = nationalSiteName,
): Emission {
  const field = fieldIn(file, text);
  if ((text.match(/Stanovište/g) ?? []).length !== 1) throw new Error(`${file}: expected exactly one site`);
  const town = titleCase(field(/Stanovište\s+(.+)/), 'sk');
  // The address sits between the site and the coordinates; long ones wrap around the "Adresa" label.
  const place = field(/Stanovište.+\n([\s\S]*?)\n\s*LON/)
    .split('\n')
    .map((l) => l.replace(/^\s*Adresa\b/, '').trim())
    .filter(Boolean)
    .join(' ');
  const name = siteName(town, place);
  const pol = field(/Polarizácia\s+(\p{L}+)/u);
  const erpW = skNumber(field(SK_ERP));
  // Older decisions: "Kanál 25" in the table; newer: "Frekvencia (kanál) … K32".
  const channel = field(/(?:Kanál\s+|Frekvencia \(kanál\)[^\n]*?K)(\d+)/);
  return {
    name,
    lat: parseRuDms(field(/LAT – N \(WGS 84\)\s+(\S+)/)),
    lon: parseRuDms(field(/LON – E \(WGS 84\)\s+(\S+)/)),
    channel: channelLabel(channel),
    polarization: pol.startsWith('vertik') ? 'V' : pol.startsWith('horiz') ? 'H' : undefined,
    erpKw: erpW > 0 ? erpW / 1000 : undefined,
    groundM: positive(skNumber(field(new RegExp(`Nadmorská výška \\[m\\.n\\.m\\][ \\t]+${SK_NUMBER}`)))),
    // The label often wraps around its value: "Výška stredu anténov. systému / 80 / nad terénom [m]",
    // "Výška stredu anténového / 46 / systému nad terénom [m]", or "Výška stredu AS nad terénom [m]  40,1".
    antennaM: positive(
      Math.round(
        skNumber(
          field(/Výška stredu (?:anténov\S*(?: systému)?|AS nad terénom \[m\])[ \t]*\n?[ \t]*(\d[\d ]*(?:,\d+)?)/),
        ),
      ),
    ),
  };
}

/** Last day of validity, from "Do 31. decembra 2027" in a decision's validity section. */
const validUntil = (file: string, text: string) =>
  parseSkDate(fieldIn(file, text)(/\bDo\s+(\d{1,2}\.\s*\p{L}+\s+\d{4})/u));

const isValid = (until: Date) => until >= new Date();

function readRu(): Emission[] {
  const out: Emission[] = [];
  for (const file of readdirSync(root + RU_MUX1_DIR).filter((f) => f.endsWith('.pdf')).sort()) {
    const text = pdfText(RU_MUX1_DIR + file);
    if (!isValid(validUntil(file, text))) continue;
    out.push(parseRuSite(file, text, (ch) => `MUX-1 ch ${ch}`));
  }
  return out;
}

/** Slovak local multiplexes, with extensions and changes applied; expired permits skipped. */
function readRuLocal(): Emission[] {
  const files = readdirSync(root + RU_LOCAL_DIR).filter((f) => f.endsWith('.pdf')).sort();
  const texts = new Map(files.map((f) => [f, pdfText(RU_LOCAL_DIR + f)]));
  const decisionNo = (file: string) => fieldIn(file, texts.get(file)!)(/Rozhodnutie č\.:\s*([\d ]*\d)/);
  const amendments = files.filter((f) => /-(predlzenie|zmena|prevod-prav)\.pdf$/.test(f));

  const out: Emission[] = [];
  for (const file of files.filter((f) => !amendments.includes(f))) {
    const text = texts.get(file)!;
    if (!/miestneho multiplexu/.test(text + amendments.filter((a) => decisionNo(a) === decisionNo(file)).map((a) => texts.get(a)).join('')))
      throw new Error(`${file}: not described as a local multiplex`);
    const emission = parseRuSite(file, text, (ch) => `Local ch ${ch}`, localSiteName);
    let until = validUntil(file, text);
    for (const a of amendments.filter((a) => decisionNo(a) === decisionNo(file))) {
      const at = texts.get(a)!;
      const extended = /predlžuje\s+do\s+(\d{1,2}\.\s*\p{L}+\s+\d{4})/u.exec(at);
      if (extended) until = parseSkDate(extended[1]);
      const erp = SK_ERP.exec(at);
      if (erp) emission.erpKw = skNumber(erp[1]) / 1000;
    }
    if (!isValid(until)) {
      console.log(`  skipped ${file}: expired ${until.toISOString().slice(0, 10)}`);
      continue;
    }
    out.push(emission);
  }
  return out;
}

// ---------- grouping ----------

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

function channelSortKey(ch: string): [string, number] {
  const m = /^(.*) ch (\d+)$/.exec(ch);
  return m ? [m[1], Number(m[2])] : [ch, 0];
}

function toSites(emissions: Emission[], country: string): Transmitter[] {
  // Greedy clustering: each emission joins the first site whose first row is within SITE_RADIUS_M.
  const groups: Emission[][] = [];
  for (const e of emissions) {
    // Compare with the group's first row only, so groups cannot chain across a city.
    const g = groups.find((grp) => distanceM(grp[0], e) < SITE_RADIUS_M);
    if (g) g.push(e);
    else groups.push([e]);
  }

  const used = new Map<string, number>();
  const sites = groups.map((g): Transmitter => {
    const name = mostCommon(g.map((e) => e.name));
    let id = `${country.toLowerCase()}-${slug(name)}`;
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    if (n > 1) id += `-${n}`;

    const channels = [...new Set(g.map((e) => e.channel))].sort((a, b) => {
      const [ma, ca] = channelSortKey(a);
      const [mb, cb] = channelSortKey(b);
      // National multiplexes ("MUX …") first, then regional / local ones.
      const na = ma.startsWith('MUX') ? 0 : 1;
      const nb = mb.startsWith('MUX') ? 0 : 1;
      return na - nb || ma.localeCompare(mb, 'en', { numeric: true }) || ca - cb;
    });
    const pols = new Set(g.map((e) => e.polarization));
    const erps = g.map((e) => e.erpKw).filter((v): v is number => v !== undefined);

    const site: Transmitter = {
      id,
      name,
      lat: Number((g.reduce((s, e) => s + e.lat, 0) / g.length).toFixed(5)),
      lon: Number((g.reduce((s, e) => s + e.lon, 0) / g.length).toFixed(5)),
      country,
      channels,
    };
    const [onlyPol] = pols;
    if (pols.size === 1 && onlyPol) site.polarization = onlyPol;
    if (erps.length) site.erpKw = Number(Math.max(...erps).toPrecision(4));
    // Heights from the row with the highest antenna (or just the ground, if that's all there is).
    const tallest = g
      .filter((e) => e.groundM !== undefined)
      .sort((a, b) => b.groundM! + (b.antennaM ?? 0) - (a.groundM! + (a.antennaM ?? 0)))[0];
    if (tallest) {
      site.groundM = Math.round(tallest.groundM!);
      if (tallest.antennaM !== undefined) site.antennaM = Math.round(tallest.antennaM);
    }
    return site;
  });

  return sites.sort((a, b) => a.name.localeCompare(b.name, 'pl') || a.id.localeCompare(b.id));
}

// ---------- main ----------

mkdirSync(root + 'public/data', { recursive: true });
for (const [file, sites] of [
  ['public/data/pl.json', toSites(readUke(), 'PL')],
  ['public/data/cz.json', toSites(readCtu(), 'CZ')],
  // National first, so existing sites keep their first row (and with it their name and id).
  ['public/data/sk.json', toSites([...readRu(), ...readRuLocal()], 'SK')],
] as const) {
  writeFileSync(root + file, JSON.stringify(sites, null, 1) + '\n');
  console.log(`${file}: ${sites.length} sites, ${sites.reduce((s, t) => s + (t.channels?.length ?? 0), 0)} channels`);
}
