import L from 'leaflet';

export interface ResultData {
  name: string;
  azimuth: string;
  distance: string;
}

export interface ResultView {
  show(data: ResultData): void;
  hide(): void;
  onClear(cb: () => void): void;
}

/** Overlay panel with the target name, azimuth and distance. */
export function createResultPanel(el: HTMLElement): ResultView {
  el.innerHTML = `
    <button type="button" class="result__clear" aria-label="Clear target" title="Clear target">×</button>
    <div class="result__name"></div>
    <div class="result__values">
      <div><span class="result__label">Azimuth</span><span class="result__azimuth"></span></div>
      <div><span class="result__label">Distance</span><span class="result__distance"></span></div>
    </div>
    <div class="result__note">Bearing from true north</div>
  `;
  const q = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
  const nameEl = q('.result__name');
  const azEl = q('.result__azimuth');
  const distEl = q('.result__distance');
  const clearBtn = q<HTMLButtonElement>('.result__clear');

  // Keep clicks and scrolls on the panel from reaching the map underneath.
  L.DomEvent.disableClickPropagation(el);
  L.DomEvent.disableScrollPropagation(el);

  return {
    show({ name, azimuth, distance }) {
      nameEl.textContent = name;
      azEl.textContent = azimuth;
      distEl.textContent = distance;
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
    },
    onClear(cb) {
      clearBtn.addEventListener('click', cb);
    },
  };
}
