import type { Nearby } from '../filter';
import { formatAzimuth, formatDistance } from '../geo';

export type ListState =
  | { kind: 'items'; items: readonly Nearby[]; radiusKm: number; showCountry: boolean }
  | { kind: 'message'; text: string };

export interface ListView {
  render(state: ListState, selectedId: string | null): void;
  /** Highlight a row without re-rendering, and scroll it into view if asked. */
  select(id: string | null, opts?: { scroll?: boolean }): void;
  onSelect(cb: (id: string) => void): void;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Transmitters within the radius, nearest first. Rows are buttons, so they work with a keyboard. */
export function createList(el: HTMLElement): ListView {
  const listeners: Array<(id: string) => void> = [];

  el.addEventListener('click', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (row) listeners.forEach((cb) => cb(row.dataset.id!));
  });

  function select(id: string | null, opts: { scroll?: boolean } = {}): void {
    for (const row of el.querySelectorAll<HTMLElement>('[data-id]')) {
      const on = row.dataset.id === id;
      row.classList.toggle('is-selected', on);
      row.setAttribute('aria-pressed', String(on));
      if (on && opts.scroll) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function render(state: ListState, selectedId: string | null): void {
    if (state.kind === 'message') {
      el.innerHTML = `<p class="list__message">${escapeHtml(state.text)}</p>`;
      return;
    }
    const { items, radiusKm, showCountry } = state;
    const count = `${items.length} transmitter${items.length === 1 ? '' : 's'} within ${radiusKm} km`;
    if (items.length === 0) {
      el.innerHTML = `<p class="list__count">${count}</p>
        <p class="list__message">Try a larger radius, or select another country.</p>`;
      return;
    }
    el.innerHTML = `<p class="list__count">${count}</p><ol class="list__items">${items
      .map(({ transmitter: t, distanceKm, bearingDeg }) => {
        const channels = t.channels?.length
          ? `<span class="list__channels">${escapeHtml(t.channels.join(' · '))}</span>`
          : '';
        const country = showCountry ? `<span class="list__country">${t.country}</span>` : '';
        return `<li><button type="button" class="list__row" data-id="${escapeHtml(t.id)}" aria-pressed="false">
          <span class="list__top">
            <span class="list__name">${escapeHtml(t.name)}</span>${country}
          </span>
          <span class="list__values">
            <span class="list__azimuth">${formatAzimuth(bearingDeg)}</span>
            <span class="list__distance">${formatDistance(distanceKm)}</span>
          </span>
          ${channels}
        </button></li>`;
      })
      .join('')}</ol>`;
    select(selectedId);
  }

  return { render, select, onSelect: (cb) => listeners.push(cb) };
}
