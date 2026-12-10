// Minimal service worker: it exists so the app can be installed. It deliberately caches
// nothing and has no fetch handler (offline mode is out of scope), so every request goes
// to the network exactly as without it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
