import type { Country } from '../countries';
import { clampRadius, RADIUS_MAX_KM, RADIUS_MIN_KM, RADIUS_STEP_KM } from '../settings';

export interface ControlsView {
  onCountriesChange(cb: (codes: string[]) => void): void;
  onRadiusChange(cb: (km: number) => void): void;
}

/** Country checkboxes and the radius slider + number input, rendered into `el`. */
export function createControls(
  el: HTMLElement,
  countries: readonly Country[],
  initial: { countries: readonly string[]; radiusKm: number },
): ControlsView {
  const range = `min="${RADIUS_MIN_KM}" max="${RADIUS_MAX_KM}" step="${RADIUS_STEP_KM}"`;
  el.innerHTML = `
    <fieldset class="controls__countries">
      <legend>Countries</legend>
      ${countries
        .map(
          (c) => `
        <label><input type="checkbox" name="country" value="${c.code}"
          ${initial.countries.includes(c.code) ? 'checked' : ''} /> ${c.name}</label>`,
        )
        .join('')}
    </fieldset>
    <div class="controls__radius">
      <label for="radius-range">Radius</label>
      <input id="radius-range" type="range" ${range} value="${initial.radiusKm}" />
      <input id="radius-number" type="number" ${range} value="${initial.radiusKm}"
        inputmode="numeric" aria-label="Radius in km" />
      <span aria-hidden="true">km</span>
    </div>
  `;

  const boxes = [...el.querySelectorAll<HTMLInputElement>('input[name="country"]')];
  const slider = el.querySelector<HTMLInputElement>('#radius-range')!;
  const number = el.querySelector<HTMLInputElement>('#radius-number')!;
  const countryListeners: Array<(codes: string[]) => void> = [];
  const radiusListeners: Array<(km: number) => void> = [];

  for (const box of boxes) {
    box.addEventListener('change', () => {
      const codes = boxes.filter((b) => b.checked).map((b) => b.value);
      countryListeners.forEach((cb) => cb(codes));
    });
  }

  const emitRadius = (km: number) => radiusListeners.forEach((cb) => cb(km));

  // Slider: live updates while dragging.
  slider.addEventListener('input', () => {
    number.value = slider.value;
    emitRadius(Number(slider.value));
  });
  // Number box: live while typing if the value is valid; snapped to range/step on commit.
  number.addEventListener('input', () => {
    const v = Number(number.value);
    if (number.value !== '' && v >= RADIUS_MIN_KM && v <= RADIUS_MAX_KM) {
      slider.value = String(clampRadius(v));
      emitRadius(clampRadius(v));
    }
  });
  number.addEventListener('change', () => {
    const km = clampRadius(number.value === '' ? Number(slider.value) : number.value);
    number.value = slider.value = String(km);
    emitRadius(km);
  });

  return {
    onCountriesChange: (cb) => countryListeners.push(cb),
    onRadiusChange: (cb) => radiusListeners.push(cb),
  };
}
