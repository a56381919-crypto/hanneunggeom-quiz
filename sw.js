/* 한능검퀴즈 서비스 워커 — 네트워크 우선, 오프라인은 캐시 */
var CACHE = 'hanneunggeom-quiz-v1';
var SHELL = [
  './',
  'index.html',
  'assets/styles.css',
  'assets/app.js',
  'data/lectures.js',
  'data/questions-basic.js',
  'data/questions-advanced.js',
  'data/compare.js',
  'manifest.json',
  'icons/favicon.svg',
  'icons/favicon-32.png',
  'icons/favicon-64.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {})
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf('hanneunggeom-quiz-') === 0) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('index.html');
        return new Response('offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
