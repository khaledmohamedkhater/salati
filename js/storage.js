/* ==========================================================================
   storage.js — a tiny safe wrapper around localStorage.
   localStorage can be switched off (private mode, some browsers). If that
   happens the app still works: values are kept in memory for this visit.
   ========================================================================== */

(function () {
  'use strict';

  var memory = {};       // used when localStorage is not available
  var available = true;

  try {
    var probe = '__salati_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
  } catch (e) {
    available = false;
  }

  App.store = {
    available: available,

    /* Read a value. Returns `fallback` if it is missing or broken. */
    get: function (key, fallback) {
      var raw;
      try {
        raw = available ? window.localStorage.getItem(key) : memory[key];
      } catch (e) {
        raw = memory[key];
      }
      if (raw === null || raw === undefined) return fallback;
      try {
        return JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },

    /* Save any value that can be turned into JSON. */
    set: function (key, value) {
      var raw;
      try {
        raw = JSON.stringify(value);
      } catch (e) {
        return false;
      }
      memory[key] = raw;
      if (!available) return true;
      try {
        window.localStorage.setItem(key, raw);
        return true;
      } catch (e) {
        // Storage full or blocked: keep going with the in-memory copy.
        return false;
      }
    },

    remove: function (key) {
      delete memory[key];
      if (!available) return;
      try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    }
  };
})();
