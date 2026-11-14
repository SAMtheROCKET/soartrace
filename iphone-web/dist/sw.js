const CACHE = "soartrace-web-v12";
const SHELL = [
  "./",
  "./index.html",
  "./app.css",
  "./dialog.css",
  "./account.css",
  "./flight-math.js",
  "./flight-store.js",
  "./gpx-import.js",
  "./phase-analysis.js",
  "./map-view.js",
  "./track3d-view.js",
  "./recording.js",
  "./flight-export.js",
  "./account-views.js",
  "./app.js",
  "./account.js",
  "./supabase-config.js",
  "./icon.png",
  "./manifest.webmanifest",
  "./vendor/maplibre-gl.js",
  "./vendor/maplibre-gl.css",
  "./vendor/supabase.js",
];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key !== CACHE)
              .map((key) => caches.delete(key)),
          ),
        ),
    ]),
  );
});
self.addEventListener("fetch", (event) => {
  if (
    event.request.method !== "GET" ||
    new URL(event.request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request)),
  );
});
