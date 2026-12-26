/* The build injects hashed app-shell paths and a cache version. */
const FILES = __REVERIE_FILES__;
const VERSION = __REVERIE_VERSION__;
const PREFIX = `reverie-${encodeURIComponent(self.registration.scope)}-`;
const CACHE = PREFIX + VERSION;
const shell = new URL("index.html", self.registration.scope).href;
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(path => new URL(path, self.registration.scope).href))));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await (await caches.open(CACHE)).match(shell)) ?? Response.error()));
  } else {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request)).then(hit => hit || fetch(request)));
  }
});
