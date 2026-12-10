# TV Antenna Azimuth Finder — Plan

A small PWA that shows the azimuth (and distance) from the user's location to a selected
TV broadcast transmitter or to any point on the map, and lists known transmitters within
an adjustable radius.

## Scope

In scope:
- Map view with user position, transmitter markers, line to the selected target.
- List of transmitters within the radius, sorted by distance.
- Azimuth (true north, degrees + compass label, e.g. `247° WSW`) and distance (km).
- Country selector, multi-select. Initial countries: Poland, Czech Republic.
- Adjustable radius (default 50 km).
- Settings persisted in browser storage.
- Installable PWA.
- Bonus (last milestone, optional): live compass arrow on phones.

Out of scope:
- Backend / server, Overpass / live OSM queries.
- Magnetic north / declination.
- Offline mode.
- Share / export.
- Elevation angle, signal strength. (Line of sight was added later — see below.)

## Features

1. **Map view**
   - User position from browser geolocation, or a manually dropped / dragged pin
     (fallback when geolocation is denied or unavailable).
   - Markers for transmitters of the selected countries.
   - Click a transmitter marker or any point on the map → it becomes the target; draw a
     line from the user to the target.
   - Translucent circle showing the current search radius.
2. **Result panel** (overlay on the map)
   - Azimuth in degrees (true north) + 16-point compass label.
   - Distance in km.
   - Target name (transmitter name, or coordinates for a map point).
3. **Transmitter list**
   - Transmitters within the radius, sorted by distance.
   - Row: name, distance, azimuth, channels/multiplexes (if available).
   - Click a row → select it as target, highlight marker, pan map to it.
4. **Country selector** (header)
   - Multi-select checkboxes: Poland, Czech Republic (more can be added later).
   - Only selected countries' data is loaded and searched (useful near borders).
5. **Radius control**
   - Slider + number input, 10–150 km, step 5 km, default 50 km.
   - List and map circle update live.
6. **Live compass arrow (bonus)**
   - Uses `DeviceOrientationEvent`; arrow points to the target.
   - iOS requires an explicit permission request triggered by a user tap.
   - UI note that phone compasses can be off by several degrees.

## Calculations

- **Distance:** haversine formula, Earth radius 6371 km.
- **Azimuth:** initial great-circle bearing
  `θ = atan2(sin Δλ · cos φ₂, cos φ₁ · sin φ₂ − sin φ₁ · cos φ₂ · cos Δλ)`,
  converted to degrees and normalized to `[0, 360)`.
- **Compass label:** 16-point (N, NNE, NE, …, NNW), sector width 22.5°.
- **Radius filter:** plain loop over loaded transmitters (a few hundred per country —
  no spatial index needed), keep `distance <= radius`, sort ascending by distance.

## Data

One static JSON file per country, bundled with the app:

```
data/pl.json
data/cz.json
```

Record format (same for all countries):

| field        | type     | required | notes                               |
|--------------|----------|----------|-------------------------------------|
| id           | string   | yes      | unique, e.g. `pl-warszawa-pkin`     |
| name         | string   | yes      | site name                           |
| lat          | number   | yes      | WGS84 decimal degrees               |
| lon          | number   | yes      | WGS84 decimal degrees               |
| country      | string   | yes      | ISO code: `PL`, `CZ`                |
| channels     | string[] | no       | channels / multiplexes, e.g. `["MUX-1 ch 34"]` |
| polarization | string   | no       | `H` / `V`                           |
| erpKw        | number   | no       | effective radiated power, kW        |

Sources (verify availability and licence terms before compiling):
- **Poland:** UKE (regulator — radio permits data), Emitel (main operator — published
  transmitter lists).
- **Czech Republic:** ČTÚ (regulator), České Radiokomunikace (main operator —
  transmitter lists).

Compile once (by hand or with a one-off conversion script), spot-check coordinates on the
map. Adding a country = add one JSON file + one entry in the country list.

## Tech stack

- Vite + TypeScript, static build, no backend.
- UI: plain TypeScript or Svelte (small app — no heavy framework needed).
- Map: Leaflet + OpenStreetMap tiles (with required attribution).
- Storage: `localStorage` — selected countries, radius, last position, last target.
- PWA: web app manifest + icons + minimal service worker (installability only, no offline).
- Hosting: any static host (GitHub Pages, Netlify, …).

## Suggested structure

```
src/
  geo.ts          bearing, distance, compass label (pure functions)
  filter.ts       radius filter + sort, country filter
  data.ts         load country JSON files
  storage.ts      load/save settings with defaults + validation
  location.ts     geolocation + manual pin
  compass.ts      device orientation (bonus)
  ui/             map, list, result panel, header (country selector, radius)
  main.ts
public/
  data/pl.json
  data/cz.json
  manifest.webmanifest
  icons/
tests/
  unit/
  e2e/
scripts/
  validate-data.ts
```

## Layout

- Desktop: map on the left, list on the right; header with country selector and radius.
- Mobile: map on top, list below; result panel overlays the map.

## Tests

Tools: **Vitest** (unit), **Playwright** (end-to-end, with mocked geolocation),
a **data validation script**. Run all in CI (e.g. GitHub Actions) on every push.

1. **Unit — geo math**
   - Cardinal bearings: due N → 0°, due E (on equator) → 90°, due S → 180°, due W → 270°.
   - Result always in `[0, 360)`, never negative.
   - Distance: same point → 0 km; 1° of latitude ≈ 111.2 km.
   - A few real PL/CZ point pairs compared against an independent calculator
     (tolerance ~0.1° and ~0.1 km).
   - Compass labels: 0° → N, 247° → WSW, 359° → N, sector boundaries.
2. **Unit — filter & sort**
   - With 50 km radius: transmitter at 49.9 km included, at 50.1 km excluded.
   - Changing the radius changes the result.
   - Sorted ascending by distance.
   - Only selected countries included; no countries selected → empty list.
3. **Data validation** (runs on every build)
   - Every record matches the schema; required fields present and non-empty.
   - Coordinates inside a rough bounding box of the country (with margin) — catches
     swapped lat/lon.
   - Unique IDs.
   - No two records closer than a small threshold (likely duplicates).
4. **Unit — storage**
   - Settings round-trip (countries, radius, last position, last target).
   - Missing or corrupted values fall back to defaults without crashing.
5. **End-to-end (Playwright)**
   - Mocked location (e.g. central Warsaw) → list shows the expected nearby transmitters.
   - Click list row → marker highlighted, azimuth shown.
   - Click arbitrary map point → line, azimuth and distance shown.
   - Toggle PL only / CZ only / both → list updates.
   - Move radius slider → list and circle update.
   - Geolocation denied → app prompts for a manual pin.
   - Settings persist after reload.
   - Mobile viewport smoke test.
   - Map tiles stubbed in tests (no dependency on the live tile server).
6. **Manual**
   - Live compass arrow on a real Android phone and iPhone (iOS permission flow).
   - Spot-check a few azimuths against a real compass / known landmarks.

## Milestones

1. Project setup (Vite + TS, Leaflet), map, user position (geolocation + manual pin).
2. Geo math with unit tests; click on map → line, azimuth, distance.
3. Compile `pl.json` and `cz.json`; data validation script.
4. Country selector, radius control, transmitter list, list ↔ marker selection sync.
5. Persist settings in `localStorage`; PWA manifest and icons; e2e tests; CI.
6. Bonus: live compass arrow.

## Added after the plan: line of sight

Transmitters within the radius that have a clear line of sight from the user are drawn green.

- Terrain: "Terrain Tiles" open dataset (Mapzen, AWS Open Data; EU-DEM / SRTM), Terrarium PNG
  tiles read in the browser. Zoom 10 (~100 m/pixel), or zoom 9 when that would need over 120 tiles.
- Geometry: straight line between antennas vs terrain + Earth curvature with k = 4/3 refraction.
  No Fresnel zone, buildings or trees. Samples within 300 m of either end are ignored (less on
  short paths), because the terrain model is least accurate at summits and at the user's spot.
- Heights: user antenna 10 m above ground; transmitter ground + antenna height from the data,
  30 m antenna when unknown (Czech data).
- Computed after the pin, radius or countries stop changing for 0.4 s; results are dropped when
  the position changes. If terrain can't load, a warning says so and nothing is marked.
