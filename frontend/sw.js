// Makes the site installable. It has no fetch handler on purpose: the browser
// loads every file directly, and the server decides what may be kept.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.clients.claim();
    }),
  );
});
