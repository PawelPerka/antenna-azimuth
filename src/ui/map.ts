import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Transmitter } from '../transmitter';
import type { LatLon } from '../types';

/** Rough centre of PL + CZ, used before the user position is known. */
const DEFAULT_CENTER: L.LatLngExpression = [51.0, 17.5];
const DEFAULT_ZOOM = 6;
const USER_ZOOM = 10;
const SELECT_ZOOM = 9;

const userIcon = L.divIcon({
  className: 'user-marker',
  html: '<span class="user-marker__dot"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const targetIcon = L.divIcon({
  className: 'target-marker',
  html: '<span class="target-marker__ring"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

type MarkerState = 'in' | 'los' | 'out' | 'selected' | 'selected-los';

const MARKER_STYLE: Record<MarkerState, L.CircleMarkerOptions> = {
  in: { radius: 6, color: '#fff', weight: 1.5, fillColor: '#1d3557', fillOpacity: 0.95 },
  out: { radius: 4, color: '#fff', weight: 1, fillColor: '#6c7a8f', fillOpacity: 0.6 },
  selected: { radius: 8, color: '#fff', weight: 2, fillColor: '#e63946', fillOpacity: 1 },
  /** Within the radius and in line of sight. */
  los: { radius: 6, color: '#fff', weight: 1.5, fillColor: '#2a9d4b', fillOpacity: 0.95 },
  /** Selected and in line of sight: red as selected, with a green ring. */
  'selected-los': { radius: 8, color: '#2a9d4b', weight: 3, fillColor: '#e63946', fillOpacity: 1 },
};

export interface MapView {
  /** Place (or move) the user pin. `pan` re-centres the map on it. */
  setUserPosition(pos: LatLon, opts?: { pan?: boolean }): void;
  getUserPosition(): LatLon | null;
  /** Called when the user drops the pin, and continuously while dragging it. */
  onUserMoved(cb: (pos: LatLon) => void): void;
  /** Called for map clicks that did not place the user pin (and did not hit a transmitter). */
  onMapClick(cb: (pos: LatLon) => void): void;
  /** Show the target marker and the user → target line; `null` clears both. */
  setTarget(pos: LatLon | null): void;
  /** Search radius circle around the user pin. */
  setRadius(km: number): void;
  /**
   * Show these transmitters. Markers are rebuilt only when the array changes;
   * otherwise only their style is updated (in radius / outside / selected).
   */
  setTransmitters(
    list: readonly Transmitter[],
    inRadius: ReadonlySet<string>,
    selectedId: string | null,
    /** In-radius transmitters with a clear line of sight: drawn green. */
    lineOfSight?: ReadonlySet<string>,
  ): void;
  onTransmitterClick(cb: (t: Transmitter) => void): void;
  /** Bring a point into view, zooming in if the map is zoomed far out. */
  focus(pos: LatLon): void;
  readonly leaflet: L.Map;
}

const toLatLon = (ll: L.LatLng): LatLon => ({ lat: ll.lat, lon: ll.lng });

export function createMap(container: HTMLElement): MapView {
  const map = L.map(container, { zoomControl: true }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  // Reuse terms of the transmitter data ask for the source and a "processed" note.
  map.attributionControl.addAttribution(
    'TV transmitters: <a href="https://bip.uke.gov.pl/pozwolenia-radiowe/wykaz-pozwolen-radiowych-tresci/stacje-telewizyjne,5.html">UKE</a> (2026-11-26), ' +
      '<a href="https://ctu.gov.cz/vyhledavaci-databaze/prehled-televiznich-vysilacu/opravneni">ČTÚ</a> (2026-12-09), ' +
      '<a href="https://teleoff.gov.sk/urad/odbory-oddelenia/odbor-spravy-frekvencneho-spektra/zoznam-rozhodnuti-oblasti-spravy-frekvencneho-spektra/rozhlasova-televizna-sluzba/televizne-digitalne-pozemske-vysielanie/mux1/rozhodnutia-urceni-podmienok/">RÚ</a> (MUX 1, ' +
      '<a href="https://teleoff.gov.sk/urad/odbory-oddelenia/odbor-spravy-frekvencneho-spektra/zoznam-rozhodnuti-oblasti-spravy-frekvencneho-spektra/rozhlasova-televizna-sluzba/televizne-digitalne-pozemske-vysielanie/miestne-multiplexy/">local</a>), processed; ' +
      'terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> (Mapzen; EU-DEM © Copernicus, SRTM)',
  );

  // Several hundred markers: draw them on one canvas rather than as SVG elements.
  const canvas = L.canvas({ padding: 0.5 });
  const transmitterLayer = L.layerGroup().addTo(map);
  let currentList: readonly Transmitter[] | null = null;
  const markers = new Map<string, { marker: L.CircleMarker; name: string; state?: MarkerState }>();
  const transmitterListeners: Array<(t: Transmitter) => void> = [];

  let userMarker: L.Marker | null = null;
  let targetMarker: L.Marker | null = null;
  let radiusKm = 0;
  const radiusCircle = L.circle([0, 0], {
    radius: 0,
    color: '#1d6fd8',
    weight: 1.5,
    fillColor: '#1d6fd8',
    fillOpacity: 0.06,
    interactive: false,
    className: 'radius-circle',
  });
  const line = L.polyline([], {
    color: '#e63946',
    weight: 3,
    dashArray: '8 6',
    interactive: false,
    className: 'target-line',
  });
  const movedListeners: Array<(pos: LatLon) => void> = [];
  const clickListeners: Array<(pos: LatLon) => void> = [];

  // A straight screen line between the two points. On a Mercator map this is not the
  // exact great circle, but at the 10–150 km scale of this app the difference is negligible.
  function updateOverlays(): void {
    if (userMarker && targetMarker) {
      line.setLatLngs([userMarker.getLatLng(), targetMarker.getLatLng()]);
      if (!map.hasLayer(line)) line.addTo(map);
    } else {
      line.remove();
    }
    if (userMarker && radiusKm > 0) {
      radiusCircle.setLatLng(userMarker.getLatLng()).setRadius(radiusKm * 1000);
      if (!map.hasLayer(radiusCircle)) radiusCircle.addTo(map);
    } else {
      radiusCircle.remove();
    }
  }

  function emitMoved(): void {
    if (!userMarker) return;
    const p = toLatLon(userMarker.getLatLng());
    movedListeners.forEach((cb) => cb(p));
  }

  function setUserPosition(pos: LatLon, opts: { pan?: boolean } = {}): void {
    const ll = L.latLng(pos.lat, pos.lon);
    if (userMarker) {
      userMarker.setLatLng(ll);
    } else {
      userMarker = L.marker(ll, {
        icon: userIcon,
        draggable: true,
        title: 'Your position (drag to adjust)',
        zIndexOffset: 1000,
      }).addTo(map);
      userMarker.bindTooltip('Your position', { direction: 'top', offset: [0, -10] });
      userMarker.on('drag', () => {
        updateOverlays();
        emitMoved();
      });
    }
    updateOverlays();
    if (opts.pan) map.setView(ll, Math.max(map.getZoom(), USER_ZOOM));
  }

  function setTarget(pos: LatLon | null): void {
    if (!pos) {
      targetMarker?.remove();
      targetMarker = null;
    } else if (targetMarker) {
      targetMarker.setLatLng([pos.lat, pos.lon]);
    } else {
      targetMarker = L.marker([pos.lat, pos.lon], {
        icon: targetIcon,
        interactive: false,
        keyboard: false,
      }).addTo(map);
    }
    updateOverlays();
  }

  function setTransmitters(
    list: readonly Transmitter[],
    inRadius: ReadonlySet<string>,
    selectedId: string | null,
    lineOfSight: ReadonlySet<string> = new Set(),
  ): void {
    if (list !== currentList) {
      currentList = list;
      transmitterLayer.clearLayers();
      markers.clear();
      for (const t of list) {
        const marker = L.circleMarker([t.lat, t.lon], { renderer: canvas, ...MARKER_STYLE.out });
        marker.bindTooltip(t.name, { direction: 'top', offset: [0, -6] });
        marker.on('click', (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e); // don't also treat it as a map-point click
          transmitterListeners.forEach((cb) => cb(t));
        });
        marker.addTo(transmitterLayer);
        markers.set(t.id, { marker, name: t.name });
      }
    }
    for (const [id, entry] of markers) {
      const los = inRadius.has(id) && lineOfSight.has(id);
      const state: MarkerState =
        id === selectedId ? (los ? 'selected-los' : 'selected') : los ? 'los' : inRadius.has(id) ? 'in' : 'out';
      if (entry.state === state) continue;
      const wasLos = entry.state === 'los' || entry.state === 'selected-los';
      entry.state = state;
      entry.marker.setStyle(MARKER_STYLE[state]);
      if (los !== wasLos) entry.marker.setTooltipContent(los ? `${entry.name} · line of sight` : entry.name);
      if (state !== 'out') entry.marker.bringToFront();
    }
    markers.get(selectedId ?? '')?.marker.bringToFront();
    // Markers are drawn on a canvas, so expose the highlighted one for tests and tooling.
    if (selectedId && markers.has(selectedId)) container.dataset.selectedTransmitter = selectedId;
    else delete container.dataset.selectedTransmitter;
    container.dataset.transmitterCount = String(markers.size);
    const losIds = [...markers.keys()].filter((id) => inRadius.has(id) && lineOfSight.has(id));
    container.dataset.losTransmitters = losIds.join(' ');
  }

  function focus(pos: LatLon): void {
    const ll = L.latLng(pos.lat, pos.lon);
    if (map.getZoom() < SELECT_ZOOM) map.setView(ll, SELECT_ZOOM);
    else if (!map.getBounds().pad(-0.1).contains(ll)) map.panTo(ll);
  }

  // Until a position is known, a click on the map drops the user pin (manual fallback).
  // Once placed, clicks are forwarded to onMapClick listeners (target selection).
  map.on('click', (e: L.LeafletMouseEvent) => {
    const p = toLatLon(e.latlng);
    if (!userMarker) {
      setUserPosition(p);
      emitMoved();
    } else {
      clickListeners.forEach((cb) => cb(p));
    }
  });

  return {
    setUserPosition,
    getUserPosition: () => (userMarker ? toLatLon(userMarker.getLatLng()) : null),
    onUserMoved: (cb) => movedListeners.push(cb),
    onMapClick: (cb) => clickListeners.push(cb),
    setTarget,
    setRadius(km) {
      radiusKm = km;
      updateOverlays();
    },
    setTransmitters,
    onTransmitterClick: (cb) => transmitterListeners.push(cb),
    focus,
    leaflet: map,
  };
}
