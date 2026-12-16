/* ==========================================================================
   hijri.js — the Hijri date shown in the header.

   Two sources, in this order:
   1. The Hijri date that comes inside the same Aladhan answer we already
      downloaded for the prayer times. Best option: one request, no guessing.
   2. If that is missing, the browser's own Umm al-Qura calendar
      (Intl.DateTimeFormat with the islamic-umalqura calendar).
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;

  function monthName(number) {
    var index = parseInt(number, 10) - 1;
    return cfg.HIJRI_MONTHS[index] || '';
  }

  App.hijri = {

    /* Build "7 رجب 1448 هـ" from the object the API sends. */
    fromApi: function (hijri) {
      if (!hijri) return '';
      var day = parseInt(hijri.day, 10);
      var year = parseInt(hijri.year, 10);
      var month = monthName(hijri.month && hijri.month.number);
      if (!day || !year || !month) return '';
      return day + ' ' + month + ' ' + year + ' هـ';
    },

    /* Fallback: ask the browser. Returns '' if it cannot do it. */
    fromBrowser: function (dateObj) {
      try {
        var date = new Date(dateObj.y, dateObj.m - 1, dateObj.d, 12, 0, 0);
        var fmt = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
          day: 'numeric', month: 'numeric', year: 'numeric'
        });
        var parts = fmt.formatToParts(date);
        var out = {};
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === 'day' || parts[i].type === 'month' || parts[i].type === 'year') {
            out[parts[i].type] = parseInt(parts[i].value, 10);
          }
        }
        var month = monthName(out.month);
        if (!out.day || !out.year || !month) return '';
        return out.day + ' ' + month + ' ' + out.year + ' هـ';
      } catch (e) {
        return '';
      }
    },

    /* The one function the rest of the app calls. */
    label: function (hijriFromApi, dateObj) {
      return App.hijri.fromApi(hijriFromApi) || App.hijri.fromBrowser(dateObj);
    }
  };
})();
