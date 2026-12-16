/* ==========================================================================
   time.js — date and clock helpers.

   Why this file exists:
   The prayer times come from the API already written in the *local* clock of
   the city you chose ("05:11" means 05:11 in Cairo). To know how long is left
   until the next prayer we must turn "05:11 in Cairo" into a real moment in
   time. That is what zonedToTimestamp() does, and it works even if the phone
   is set to a different time zone.
   ========================================================================== */

(function () {
  'use strict';

  var formatterCache = {};

  /* A cached Intl formatter per time zone (creating one is slow). */
  function formatterFor(timeZone) {
    if (formatterCache[timeZone]) return formatterCache[timeZone];
    var fmt;
    try {
      fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone,
        hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    } catch (e) {
      fmt = null;   // unknown time zone name
    }
    formatterCache[timeZone] = fmt;
    return fmt;
  }

  function localParts(date) {
    return {
      y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(),
      h: date.getHours(), mi: date.getMinutes(), s: date.getSeconds()
    };
  }

  /* The wall clock of `timeZone` at the moment `date`. */
  function partsIn(timeZone, date) {
    var fmt = formatterFor(timeZone);
    if (!fmt) return localParts(date);
    var out = {};
    var parts = fmt.formatToParts(date);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.type === 'year') out.y = +p.value;
      else if (p.type === 'month') out.m = +p.value;
      else if (p.type === 'day') out.d = +p.value;
      else if (p.type === 'hour') out.h = +p.value % 24;
      else if (p.type === 'minute') out.mi = +p.value;
      else if (p.type === 'second') out.s = +p.value;
    }
    return out;
  }

  /* How far `timeZone` is from UTC at that moment, in milliseconds. */
  function offsetMs(timeZone, date) {
    var p = partsIn(timeZone, date);
    var asIfUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    var wholeSecond = Math.floor(date.getTime() / 1000) * 1000;
    return asIfUtc - wholeSecond;
  }

  App.time = {

    /* {y, m, d, h, mi, s} of the given moment, read on the clock of timeZone. */
    partsIn: partsIn,

    /* The date today in the chosen city, as {y, m, d}. */
    todayIn: function (timeZone) {
      var p = partsIn(timeZone, new Date());
      return { y: p.y, m: p.m, d: p.d };
    },

    /* "2026-12-16" — used as the key of a day inside the cache. */
    dateKey: function (dateObj) {
      return dateObj.y + '-' + pad(dateObj.m) + '-' + pad(dateObj.d);
    },

    /* Move a plain {y,m,d} by n days without caring about time zones. */
    addDays: function (dateObj, n) {
      var d = new Date(Date.UTC(dateObj.y, dateObj.m - 1, dateObj.d));
      d.setUTCDate(d.getUTCDate() + n);
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
    },

    /* "05:11" or "05:11 (EET)" -> {h:5, mi:11}. Returns null if unreadable. */
    parseClock: function (text) {
      if (!text) return null;
      var m = String(text).match(/(\d{1,2}):(\d{2})/);
      if (!m) return null;
      return { h: parseInt(m[1], 10) % 24, mi: parseInt(m[2], 10) };
    },

    /* Turn "05:11 in Cairo on 16-12-2026" into a real timestamp (ms). */
    zonedToTimestamp: function (dateObj, hour, minute, timeZone) {
      var guess = Date.UTC(dateObj.y, dateObj.m - 1, dateObj.d, hour, minute, 0);
      if (!formatterFor(timeZone)) {
        // Unknown time zone: fall back to the phone's own clock.
        return new Date(dateObj.y, dateObj.m - 1, dateObj.d, hour, minute, 0).getTime();
      }
      var ts = guess - offsetMs(timeZone, new Date(guess));
      // Second pass: catches the hour where daylight saving changes.
      ts = guess - offsetMs(timeZone, new Date(ts));
      return ts;
    },

    /* 5530000 -> "01:32:10" */
    countdown: function (ms) {
      if (ms < 0) ms = 0;
      var total = Math.floor(ms / 1000);
      var h = Math.floor(total / 3600);
      var m = Math.floor((total % 3600) / 60);
      var s = total % 60;
      return pad(h) + ':' + pad(m) + ':' + pad(s);
    },

    /* "16:57" from {h,m} */
    clockText: function (clock) {
      return pad(clock.h) + ':' + pad(clock.mi);
    },

    /* "بعد ساعتين و12 دقيقة" — a human sentence for the countdown. */
    humanLeft: function (ms) {
      if (ms < 0) ms = 0;
      var totalMinutes = Math.floor(ms / 60000);
      var h = Math.floor(totalMinutes / 60);
      var m = totalMinutes % 60;
      if (h === 0 && m === 0) return 'أقل من دقيقة';
      if (h === 0) return 'بعد ' + m + (m === 1 ? ' دقيقة' : ' دقيقة');
      if (m === 0) return 'بعد ' + h + (h === 1 ? ' ساعة' : (h === 2 ? ' ساعتين' : ' ساعات'));
      return 'بعد ' + h + (h === 1 ? ' ساعة' : (h === 2 ? ' ساعتين' : ' ساعات')) + ' و' + m + ' دقيقة';
    },

    /* Milliseconds left until the next local midnight, in the chosen city.
       Used to redraw the screen when the day changes. */
    msToNextMidnight: function (timeZone) {
      var p = partsIn(timeZone, new Date());
      var now = Date.now();
      var tomorrow = App.time.addDays({ y: p.y, m: p.m, d: p.d }, 1);
      return App.time.zonedToTimestamp(tomorrow, 0, 0, timeZone) - now;
    }
  };

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }
})();
