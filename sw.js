/* Threadglow service worker.
   Update strategy (stale-build is the known risk, so this is deliberate):
   - Versioned cache: bump VERSION on every deploy that changes any shell file.
   - HTML/navigation and code (js/css/manifest): network-first, cache fallback.
     Online players always get the newest build; offline players get the last
     good copy. A new HTML page can never be paired with stale code online.
   - Images/icons: cache-first (they change rarely; a VERSION bump refreshes).
   - Google Fonts: cache-first runtime cache so offline keeps the real type.
   - No automatic skipWaiting: a new worker waits, pwa.js shows
     "New version — tap to update", and only then do we swap + reload.
     Nobody gets silently swapped mid-game. */
"use strict";

var VERSION = "threadglow-v4-20261211";
var SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/words.js",
  "/app.js",
  "/pwa.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.webp",
  "/icon-maskable-512.webp",
  "/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(VERSION).then(function (cache) {
      return cache.addAll(SHELL);
    })
    /* Deliberately no self.skipWaiting() here. On first install there is no
       old worker, so this activates immediately anyway. On update it waits
       until the player taps the update banner. */
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) { return key !== VERSION; })
            .map(function (key) { return caches.delete(key); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function putInCache(request, response) {
  if (!response || (response.status !== 200 && response.type !== "opaque")) return;
  var copy = response.clone();
  caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
}

function networkFirst(request, fallbackUrl) {
  return fetch(request).then(function (response) {
    putInCache(request, response);
    return response;
  }).catch(function () {
    return caches.match(request, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      if (fallbackUrl) return caches.match(fallbackUrl);
      throw new Error("offline and not cached: " + request.url);
    });
  });
}

function cacheFirst(request) {
  return caches.match(request, { ignoreSearch: true }).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (response) {
      putInCache(request, response);
      return response;
    });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = new URL(request.url);

  /* Cross-origin: only cache Google Fonts; everything else (lobby links,
     share targets) goes straight to the network untouched. */
  if (url.origin !== self.location.origin) {
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
      /* If fonts were never cached and we are offline, answer with empty
         CSS instead of a network error: the game falls back to system
         type quietly rather than logging a failed load. */
      event.respondWith(cacheFirst(request).catch(function () {
        return new Response("", { status: 200, headers: { "Content-Type": "text/css" } });
      }));
    }
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "/index.html"));
    return;
  }

  if (/\.(?:png|jpg|jpeg|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  /* js / css / manifest / anything else same-origin: network-first. */
  event.respondWith(networkFirst(request));
});
