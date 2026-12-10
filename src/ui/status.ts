export type StatusKind = 'info' | 'warning';

export interface StatusView {
  show(message: string, kind?: StatusKind): void;
  hide(): void;
}

export function createStatus(el: HTMLElement): StatusView {
  return {
    show(message, kind = 'info') {
      el.textContent = message;
      el.dataset.kind = kind;
      el.hidden = false;
    },
    hide() {
      el.hidden = true;
      el.textContent = '';
    },
  };
}
