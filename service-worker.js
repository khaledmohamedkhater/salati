/* ==========================================================================
   service-worker.js — what makes the app work offline and installable.

   It only runs when the app is served from https (or localhost).
   Opening index.html straight from the disk skips all of this, and the app
   still works — it just cannot cache itself for offline use.

   Strategy:
   - The app's own files: answer from the cache, update the cache in the
     background. That is why the app opens instantly the second time.
   - Prayer times (api.aladhan.com) and the Quran service (api.alquran.cloud):
     always go to the network. The app itself already keeps a copy of what it
     downloaded in localStorage, so nothing is lost offline.
   - The recitation files (cdn.islamic.network): left to the browser, they are
     far too big for a cache.
   ========================================================================== */

/* Invalidate the old app shell so fixes and the matching markup ship together. */
var CACHE_NAME = 'noor-v2-hifz-tajweed-study';

var SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/config.js',
  './js/storage.js',
  './js/time.js',
  './js/api.js',
  './js/hijri.js',
  './js/data/surahs.js',
  './js/data/adhkar.js',
  './js/data/names.js',
  './js/data/daily.js',
  './js/data/moods.js',
  './js/data/tafsir.js',
  './js/data/nawawi.js',
  './js/data/stories.js',
  './js/data/kids.js',
  './js/prayer.js',
  './js/qibla.js',
  './js/tasbih.js',
  './js/tajweed.js',
  './js/quran.js',
  './js/study.js',
  './js/hifz-match.js',
  './js/hifz.js',
  './js/adhkar.js',
  './js/names.js',
  './js/fasting.js',
  './js/modes.js',
  './js/wird.js',
  './js/home.js',
  './js/library.js',
  './js/tafsir.js',
  './js/kids.js',
  './js/tools.js',
  './js/app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name !== CACHE_NAME) return caches.delete(name);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);

  // Prayer times and the Quran always come fresh from the network.
  if (url.hostname === 'api.aladhan.com') return;
  if (url.hostname === 'api.alquran.cloud') return;
  if (url.hostname === 'api.quran.com') return;
  if (url.hostname === 'cdn.islamic.network') return;

  // Anything that is not our own file: leave it to the browser.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) {
        // Refresh the copy in the background, without making the user wait.
        fetch(request).then(function (response) {
          if (response && response.ok) {
            caches.open(CACHE_NAME).then(function (cache) { cache.put(request, response.clone()); });
          }
        }).catch(function () { /* offline: the cached copy is fine */ });
        return cached;
      }

      return fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        // A page opened while offline: show the cached home screen.
        if (request.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
