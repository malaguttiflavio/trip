// Offline cache for the app shell only. Trip data comes from the GitHub API and is never cached here.
const CACHE = "trip-v2";
const SHELL = ["./", "index.html", "app.js", "manifest.webmanifest", "icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("trip-v") && k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const same = new URL(e.request.url).origin === location.origin;
  if (!same) return; // api.github.com and fonts go straight to the network
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then(res => { if (!res.ok) return res; const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
