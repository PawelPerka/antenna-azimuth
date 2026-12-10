/**
 * Register the service worker in production builds only: in dev it would outlive
 * the dev server and get in the way of hot reload.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Installability is a nice-to-have; the app works without it.
    });
  });
}
