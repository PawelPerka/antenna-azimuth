import './style.css';
import { COUNTRIES } from './countries';
import { loadCountries } from './data';
import { registerServiceWorker } from './pwa';
import { nearby } from './filter';
import { bearingDeg, distanceKm, formatAzimuth, formatDistance, formatLatLon } from './geo';
import { LocationError, requestGeolocation } from './location';
import { computeLos } from './losService';
import { loadSettings, saveSettings, type SavedTarget } from './storage';
import { Terrain } from './terrain';
import type { Transmitter } from './transmitter';
import type { LatLon } from './types';
import { createControls } from './ui/controls';
import { createList } from './ui/list';
import { createMap } from './ui/map';
import { createResultPanel } from './ui/result';
import { createStatus } from './ui/status';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

/** `name` is the transmitter name, or coordinates for a map point. */
type Target = SavedTarget;

// ---------- state ----------

const saved = loadSettings();
let countries: string[] = saved.countries;
let radiusKm = saved.radiusKm;
/** Transmitters of the selected countries. Replaced (new array) only when they change. */
let transmitters: Transmitter[] = [];
let loading = false;
let target: Target | null = saved.target;
/** Line-of-sight results (true = clear) for the user position `losFor`, by transmitter id. */
let losFor: string | null = null;
let losResults = new Map<string, boolean>();

// ---------- views ----------

const mapView = createMap(byId('map'));
const status = createStatus(byId('status'));
const result = createResultPanel(byId('result'));
const list = createList(byId('list'));
const controls = createControls(byId('controls'), COUNTRIES, { countries, radiusKm });
const locateBtn = byId<HTMLButtonElement>('locate-btn');

const MANUAL_HINT = 'Click the map to set your position — you can drag the pin afterwards.';
const TARGET_HINT = 'Pick a transmitter from the list or the map, or click any point on the map.';

// ---------- line of sight ----------

const terrain = new Terrain();
const posKey = (p: LatLon) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
let losTimer: ReturnType<typeof setTimeout> | undefined;
let losToken = 0;
let losWarned = false;

/**
 * Work out line of sight for in-radius transmitters that don't have a result yet.
 * Debounced: while the pin or slider moves, nothing is fetched until it stops for a moment.
 * Results are dropped when the position changes, so green never shows a stale answer.
 */
function scheduleLos(user: LatLon, inRadius: readonly Transmitter[]): void {
  const key = posKey(user);
  if (key !== losFor) {
    losFor = key;
    losResults = new Map();
  }
  const missing = inRadius.filter((t) => !losResults.has(t.id));
  clearTimeout(losTimer);
  if (missing.length === 0) return;
  losTimer = setTimeout(async () => {
    const token = ++losToken;
    try {
      const results = await computeLos(user, missing, terrain);
      if (token !== losToken || key !== losFor) return; // superseded
      for (const [id, r] of results) losResults.set(id, r?.clear ?? false);
      scheduleRender();
    } catch {
      if (!losWarned) {
        losWarned = true;
        status.show('Terrain data could not be loaded, so line of sight is not shown.', 'warning');
      }
    }
  }, 400);
}

// ---------- rendering ----------

let frame = 0;
/** Coalesce updates (e.g. while dragging the pin or the slider) into one per animation frame. */
function scheduleRender(): void {
  if (!frame) frame = requestAnimationFrame(render);
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** Persist settings; debounced so dragging the pin or slider doesn't write on every frame. */
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveSettings({ countries, radiusKm, position: mapView.getUserPosition(), target });
  }, 300);
}

function render(): void {
  frame = 0;
  scheduleSave();
  const user = mapView.getUserPosition();
  const items = user ? nearby(transmitters, user, radiusKm) : [];
  const selectedId = target?.transmitterId ?? null;

  const inRadius = items.map((n) => n.transmitter);
  if (user) scheduleLos(user, inRadius);
  const clear = new Set(
    user && posKey(user) === losFor ? inRadius.filter((t) => losResults.get(t.id)).map((t) => t.id) : [],
  );

  mapView.setRadius(radiusKm);
  mapView.setTransmitters(transmitters, new Set(inRadius.map((t) => t.id)), selectedId, clear);
  mapView.setTarget(target?.pos ?? null);

  if (countries.length === 0) {
    list.render({ kind: 'message', text: 'Select at least one country.' }, null);
  } else if (loading && transmitters.length === 0) {
    list.render({ kind: 'message', text: 'Loading transmitters…' }, null);
  } else if (!user) {
    list.render({ kind: 'message', text: 'Set your position to see transmitters near you.' }, null);
  } else {
    list.render({ kind: 'items', items, radiusKm, showCountry: countries.length > 1 }, selectedId);
  }

  if (!user || !target) {
    result.hide();
  } else {
    result.show({
      name: target.name,
      azimuth: formatAzimuth(bearingDeg(user, target.pos)),
      distance: formatDistance(distanceKm(user, target.pos)),
    });
  }
}

// ---------- actions ----------

function setTarget(next: Target | null): void {
  target = next;
  if (target) status.hide();
  scheduleRender();
}

function selectTransmitter(t: Transmitter, from: 'list' | 'map'): void {
  setTarget({ pos: { lat: t.lat, lon: t.lon }, name: t.name, transmitterId: t.id });
  if (from === 'list') {
    mapView.focus(t);
  } else {
    // The row exists only after the next render.
    requestAnimationFrame(() => requestAnimationFrame(() => list.select(t.id, { scroll: true })));
  }
}

function showTargetHintIfNeeded(): void {
  if (target) status.hide();
  else status.show(TARGET_HINT);
}

let loadToken = 0;
async function setCountries(codes: string[]): Promise<void> {
  countries = codes;
  const token = ++loadToken;
  loading = true;
  scheduleRender();
  try {
    const loaded = await loadCountries(codes);
    if (token !== loadToken) return; // a newer selection superseded this one
    transmitters = loaded;
  } catch (err) {
    if (token !== loadToken) return;
    transmitters = [];
    status.show(`${(err as Error).message}. Check your connection and try again.`, 'warning');
  } finally {
    if (token === loadToken) {
      loading = false;
      scheduleRender();
    }
  }
}

async function locate(): Promise<void> {
  locateBtn.disabled = true;
  status.show('Getting your location…');
  try {
    const pos = await requestGeolocation();
    mapView.setUserPosition(pos, { pan: true });
    showTargetHintIfNeeded();
    scheduleRender();
  } catch (err) {
    const reason = err instanceof LocationError ? err.message : 'Location failed.';
    status.show(
      mapView.getUserPosition() ? `${reason} Drag the pin to adjust your position.` : `${reason} ${MANUAL_HINT}`,
      'warning',
    );
  } finally {
    locateBtn.disabled = false;
  }
}

// ---------- events ----------

mapView.onUserMoved(() => {
  showTargetHintIfNeeded();
  scheduleRender();
});
mapView.onMapClick((pos) => setTarget({ pos, name: formatLatLon(pos) }));
mapView.onTransmitterClick((t) => selectTransmitter(t, 'map'));
list.onSelect((id) => {
  const t = transmitters.find((x) => x.id === id);
  if (t) selectTransmitter(t, 'list');
});
result.onClear(() => setTarget(null));
controls.onCountriesChange((codes) => void setCountries(codes));
controls.onRadiusChange((km) => {
  radiusKm = km;
  scheduleRender();
});
locateBtn.addEventListener('click', () => void locate());

// Write any pending save before the page goes away (reload, tab close, app switch on mobile).
addEventListener('pagehide', () => {
  clearTimeout(saveTimer);
  saveSettings({ countries, radiusKm, position: mapView.getUserPosition(), target });
});

registerServiceWorker();
void setCountries(countries);
if (saved.position) {
  // A saved position (possibly placed by hand) wins over geolocation; "Locate me" refreshes it.
  mapView.setUserPosition(saved.position, { pan: true });
  showTargetHintIfNeeded();
  scheduleRender();
} else {
  void locate();
}
