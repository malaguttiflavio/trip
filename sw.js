// Cache only this app's shell; trip data stays out of the service worker.
const CACHE = "trip-v2:" + self.registration.scope;
const SHELL = ["./", "index.html", "app.js", "manifest.webmanifest", "icon.png"].map(path => new URL(path, self.registration.scope).href);
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k === "trip-v1" || (k.startsWith("trip-v") && k.endsWith(":" + self.registration.scope) && k !== CACHE)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !SHELL.includes(e.request.url)) return;
  e.respondWith(fetch(e.request, {cache:"no-cache"}).then(async response => {
    if (response.ok) {
      const copy = response.clone();
      try { await (await caches.open(CACHE)).put(e.request, copy); } catch (_) {}
    }
    return response;
  }).catch(async () => (await (await caches.open(CACHE)).match(e.request)) || Response.error()));
});
