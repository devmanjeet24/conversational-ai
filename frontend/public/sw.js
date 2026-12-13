// Tiny service worker. It exists so the app can be installed and so a page that cannot load shows a friendly offline screen.
// It deliberately caches NOTHING else: no API answers, no chats, no scripts. So it can never show somebody old or another
// person's data, and a new version of the app is picked up the moment it is deployed.
const OFFLINE = "/offline.html";
const CACHE = "offline-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return; // everything that is not opening a page goes straight to the network, untouched
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE)));
});
