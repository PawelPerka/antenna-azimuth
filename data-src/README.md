# Transmitter data sources

`public/data/pl.json`, `cz.json` and `sk.json` are generated from the files in this folder
by `npm run build-data` (`scripts/build-data.ts`) and checked by `npm run validate-data`.
Do not edit the JSON by hand: change the script or replace the source file and rebuild.

The source files themselves are not in the repository (they are large, and the Slovak permits
have no stated reuse licence). To rebuild the data, download them from the pages below into
this folder under the names given (`sk/mux1/*.pdf`, `sk/local/*.pdf` for Slovakia).
The site and its tests only need the generated JSON.

## Poland — UKE (Urząd Komunikacji Elektronicznej)

- Page: <https://bip.uke.gov.pl/pozwolenia-radiowe/wykaz-pozwolen-radiowych-tresci/stacje-telewizyjne,5.html>
  (radio permits for digital terrestrial TV: DVB-T, DVB-T2, 5G Broadcast).
- Used: `pozwolenia_ntc_r_2026-11-26.csv` — the latest decision per transmitter.
  Downloaded 2026-12-10. Windows-1250, `;`-separated, coordinates in WGS84 DMS (`18E34'18"`).
- Kept for reference: `pozwolenia_ntc_h_2026-11-26.csv` — all valid permits and decisions.
- Reuse terms (<https://bip.uke.gov.pl/informacja-publiczna/ponowne-wykorzystanie-informacji/>):
  state the source, when the information was created and obtained from UKE, and that it
  has been processed. The app's map credit says "UKE, processed"; this file has the dates.

## Czech Republic — ČTÚ (Český telekomunikační úřad)

- Page: <https://ctu.gov.cz/vyhledavaci-databaze/prehled-televiznich-vysilacu/opravneni>
  ("Přehled platných individuálních oprávnění – televizní vysílače", updated 2026-12-09).
- Used: `ctu_tv_vysilace_2026-12-09.csv` — the page's "all records" CSV export.
  Downloaded 2026-12-10. UTF-8, `,`-separated, decimal coordinates (datum not stated; they
  match the DMS columns and line up with known sites, so WGS84 is assumed). ERP is in watts.
- No licence is stated for this export. ČTÚ's general open-data terms:
  <https://data.ctu.gov.cz/podminky-uziti-dat-osobni-udaje>. Credited as "ČTÚ, processed".

## Slovakia — RÚ (Úrad pre reguláciu elektronických komunikácií a poštových služieb)

- Page: <https://teleoff.gov.sk/urad/odbory-oddelenia/odbor-spravy-frekvencneho-spektra/zoznam-rozhodnuti-oblasti-spravy-frekvencneho-spektra/rozhlasova-televizna-sluzba/televizne-digitalne-pozemske-vysielanie/mux1/rozhodnutia-urceni-podmienok/>
  ("Rozhodnutia o určení podmienok", first national multiplex, page dated 2025-08-12/18).
- Used: `sk/mux1/*.pdf` — 27 decisions, one per transmitter, downloaded 2026-12-10. Each has the
  site, WGS84 coordinates (DMS), channel, max ERP (W) and polarization. Read with `pdftotext -layout`
  (poppler), so `npm run build-data` needs poppler installed (`brew install poppler`).
- **Only MUX 1 is included.** The MUX 2 and MUX 4 pages on the same site link only to permits for
  whole frequency allotment areas (channel per region, no transmitter sites or coordinates), and
  no single transmitter table was found (teleoff.gov.sk, its e-services portal, data.slovensko.sk).
  Most MUX 2/4 transmitters share the MUX 1 main sites, so the directions are still useful;
  only the channel list per site is incomplete.
- Local multiplexes: <https://teleoff.gov.sk/urad/odbory-oddelenia/odbor-spravy-frekvencneho-spektra/zoznam-rozhodnuti-oblasti-spravy-frekvencneho-spektra/rozhlasova-televizna-sluzba/televizne-digitalne-pozemske-vysielanie/miestne-multiplexy/>
  ("Miestne multiplexy", files dated 2025-08-20). Used: `sk/local/*.pdf` — all 43 decisions,
  downloaded 2026-12-10: 25 permits with one site each (every one says it is for a "miestny
  multiplex", in the permit or its extension), 14 `-predlzenie` extensions, 1 `-zmena` (Michalovce
  K28: ERP lowered to 500 W) and 1 `-prevod-prav` (Trnava K33: new holder only). Amendments are
  matched to their permit by decision number; the latest extension date is the expiry.
  Channels are labelled `Local ch 44`. Permits expired by build time are skipped: on 2026-12-10
  Bardejov K34, Holíč K48, Skalica K35, Trnava K33, Trnava K36 and Žilina K25 (19 sites remain).
  Most local transmitters stand on buildings in town, so sites are named after the town, plus the
  address only when it is a place name (Košice Bankov, Poprad Zámčisko, TVP Drietoma).
- No reuse licence is stated; the decisions are published under § 7 písm. f) of Act 452/2021 Z. z.
  Credited as "RÚ, processed".

## Processing

- One record per site: rows within 300 m of a site's first row are merged (the sources list
  the same hill or mast with coordinates 100–250 m apart). Site position is the mean.
- `channels`: national / local or regional multiplexes — PL `MUX-1 ch 37` / `Local 3 ch 36`,
  CZ `MUX 21 ch 26` / `Regional 11 ch 38`, SK `MUX-1 ch 47` / `Local ch 44`. Deduplicated and
  sorted, national multiplexes first.
- `polarization`: set only when every row at the site agrees on H or V.
- `erpKw`: the highest ERP at the site.
- `groundM` / `antennaM`: site ground altitude (m above sea level) and antenna height above ground,
  from the row with the highest antenna. PL: "Wysokość lokalizacji" / "Wysokość anteny";
  SK: "Nadmorská výška" / "Výška stredu anténového systému"; CZ: "Výška nad mořem" is the ground
  altitude only (Žižkov 258, Cukrák 399, Kojál 600), so Czech sites have no `antennaM`.
  Checked against the terrain model: median difference 8 m.
- Skipped: UKE experimental permits (5G Broadcast and DVB-T2 trials) and revocations.
- Polish names: all-caps words of 3+ letters are title-cased (`RYBNIK / Chwałowice` →
  `Rybnik / Chwałowice`); short abbreviations (`EC`, `DW.`) are kept.
- Czech names come uppercase without diacritics in the source; they are title-cased
  (`PRAHA MESTO` → `Praha Mesto`), diacritics are not restored. Short prepositions stay
  lowercase (`Bystrice nad Pernstejnem`, `Nové Mesto nad Váhom`).
- Slovak names: `<town> <place>` from "Stanovište" and "Adresa" (`Bratislava Kamzík`); places
  named `TVP …` already include the town and are used as they are.
- ČTÚ labels every row `DVB-T` although networks 21–24 broadcast in DVB-T2; the column is ignored.
