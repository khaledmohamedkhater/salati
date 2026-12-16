/* ==========================================================================
   api.js — talking to https://api.aladhan.com

   Two things are downloaded:
   1. The list of calculation methods (rarely changes, saved for a week).
   2. One calendar of prayer times per month, for the chosen coordinates and
      method. That single request gives us every day of the month, so the app
      does not need a new request for tomorrow, and the answer is saved in
      localStorage so opening the app again costs nothing.

   The Quran reader reuses getJson() below for api.alquran.cloud.

   If the network is down we keep using the saved copy and tell the user.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  function friendlyError(kind) {
    var err = new Error(kind);
    err.kind = kind;
    return err;
  }

  /* Coordinates are rounded to 3 decimals (about 100 m). This keeps the cache
     key stable when the GPS moves by a few metres. */
  function coordKey(lat, lng) {
    return Number(lat).toFixed(3) + ',' + Number(lng).toFixed(3);
  }

  function monthKey(lat, lng, method, y, m) {
    return cfg.KEYS.cal + coordKey(lat, lng) + ':' + method + ':' + y + '-' + (m < 10 ? '0' + m : m);
  }

  /* Turn the API answer into the shape the app uses:
     { timezone: 'Africa/Cairo', days: { '2026-12-16': {timings, hijri, gregorian} } } */
  function normalize(json) {
    if (!json || json.code !== 200 || !Array.isArray(json.data)) {
      throw friendlyError('bad-response');
    }
    var days = {};
    var timezone = '';
    for (var i = 0; i < json.data.length; i++) {
      var entry = json.data[i];
      if (!entry || !entry.date) continue;
      if (!timezone && entry.meta && entry.meta.timezone) timezone = entry.meta.timezone;
      // The API writes the date as DD-MM-YYYY.
      var parts = String(entry.date.gregorian.date).split('-');
      if (parts.length !== 3) continue;
      var key = parts[2] + '-' + parts[1] + '-' + parts[0];
      days[key] = {
        timings: entry.timings,
        hijri: entry.date.hijri,
        gregorian: entry.date.gregorian
      };
    }
    return { timezone: timezone, days: days };
  }

  function fetchJson(url, timeoutMs) {
    // AbortController stops a request that hangs, so the UI never waits forever.
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = null;
    if (controller) {
      timer = setTimeout(function () { controller.abort(); }, timeoutMs || 12000);
    }
    return fetch(url, controller ? { signal: controller.signal, cache: 'no-store' } : {})
      .then(function (res) {
        if (!res.ok) throw friendlyError('http-' + res.status);
        return res.json();
      })
      .then(function (json) {
        if (timer) clearTimeout(timer);
        return json;
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        if (err && err.kind) throw err;
        // A network failure, a blocked request, or the timeout above.
        throw friendlyError('network');
      });
  }

  App.api = {

    /* A small shared door to any json endpoint: same timeout, same friendly
       error. Used by the Quran reader, which talks to a different service. */
    getJson: function (url, timeoutMs) {
      return fetchJson(url, timeoutMs);
    },

    /* ---------- calculation methods ---------- */

    methods: function () {
      var cached = store.get(cfg.KEYS.methods, null);
      if (cached && cached.savedAt && (Date.now() - cached.savedAt) < cfg.METHODS_TTL_MS && cached.list) {
        return Promise.resolve(cached.list);
      }
      return fetchJson(cfg.API + '/methods', 10000)
        .then(function (json) {
          if (!json || json.code !== 200 || !json.data) throw friendlyError('bad-response');
          var list = [];
          var seen = {};
          Object.keys(json.data).forEach(function (key) {
            var item = json.data[key] || {};
            var id = item.id;
            if (typeof id !== 'number' || id === 99 || seen[id]) return;   // 99 = custom
            seen[id] = true;
            list.push({ id: id, name: item.name || key });
          });
          list.sort(function (a, b) { return a.id - b.id; });
          if (!list.length) throw friendlyError('bad-response');
          store.set(cfg.KEYS.methods, { savedAt: Date.now(), list: list });
          return list;
        })
        .catch(function () {
          // Offline: use the short list built into config.js.
          return cfg.FALLBACK_METHODS.map(function (id) {
            return { id: id, name: 'Method ' + id };
          });
        });
    },

    /* ---------- prayer times ---------- */

    /* One month of times for one place and one method, with caching. */
    month: function (lat, lng, method, y, m) {
      var key = monthKey(lat, lng, method, y, m);
      var cached = store.get(key, null);
      var fresh = cached && cached.savedAt && (Date.now() - cached.savedAt) < cfg.CAL_TTL_MS;

      if (fresh && cached.days) {
        return Promise.resolve({ timezone: cached.timezone, days: cached.days, fromCache: true });
      }

      var url = cfg.API + '/calendar/' + y + '/' + m +
                '?latitude=' + encodeURIComponent(lat) +
                '&longitude=' + encodeURIComponent(lng) +
                '&method=' + encodeURIComponent(method);

      return fetchJson(url, 12000)
        .then(function (json) {
          var data = normalize(json);
          if (!Object.keys(data.days).length) throw friendlyError('empty');
          store.set(key, {
            savedAt: Date.now(),
            timezone: data.timezone,
            days: data.days
          });
          return { timezone: data.timezone, days: data.days, fromCache: false };
        })
        .catch(function (err) {
          // Network problem but we have an older copy: use it and say so.
          if (cached && cached.days) {
            return { timezone: cached.timezone, days: cached.days, fromCache: true, stale: true };
          }
          throw err;
        });
    },

    /* The timings of one day. Loads the month that contains it if needed. */
    day: function (lat, lng, method, dateObj) {
      return App.api.month(lat, lng, method, dateObj.y, dateObj.m).then(function (month) {
        var key = App.time.dateKey(dateObj);
        var entry = month.days[key];
        if (!entry) {
          // Should not happen, but the API sometimes skips a day at the edges.
          throw friendlyError('no-day');
        }
        return {
          timings: entry.timings,
          hijri: entry.hijri,
          gregorian: entry.gregorian,
          timezone: month.timezone,
          stale: !!month.stale
        };
      });
    }
  };
})();
