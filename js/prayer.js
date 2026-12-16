/* ==========================================================================
   prayer.js — the home screen: today's prayer times and the live countdown.

   How it works, in short:
   - Ask for the day's timings (api.js caches them, so this is cheap).
   - Turn every "05:11" into a real moment in time (time.js does that).
   - Find the first moment that is still in the future -> that is the next prayer.
   - A timer ticks once a second and only rewrites the countdown text.
   - When the next prayer arrives, everything is worked out again.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;

  var ICONS = {
    Fajr:    '<path d="M3 18.5h18"/><path d="M7 18.5a5 5 0 0 1 10 0"/><path d="M12 5.5v2.6M5.4 8.8l1.5 1.5M18.6 8.8l-1.5 1.5"/>',
    Sunrise: '<path d="M3 19h18"/><path d="M7 19a5 5 0 0 1 10 0"/><path d="M12 4v4.2M9.4 6.6L12 4l2.6 2.6"/>',
    Dhuhr:   '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/>',
    Asr:     '<circle cx="12" cy="13" r="3.6"/><path d="M12 4.5v2M4.8 6.6l1.4 1.4M19.2 6.6l-1.4 1.4M3 20h18"/>',
    Maghrib: '<path d="M3 19h18"/><path d="M7 19a5 5 0 0 1 10 0"/><path d="M12 4.2v4.6M9.4 6.4L12 9l2.6-2.6"/>',
    Isha:    '<path d="M20 14.6A8 8 0 0 1 9.4 4a8 8 0 1 0 10.6 10.6z"/>'
  };

  function icon(key) {
    return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
           'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
           (ICONS[key] || '') + '</svg>';
  }

  var el = {};
  var model = null;         // everything the screen needs, worked out once
  var loading = false;
  var timer = null;

  function $(id) { return document.getElementById(id); }

  function cacheDom() {
    el.hijriText   = $('hijri-text');
    el.nextLabel   = $('next-label');
    el.nextName    = $('next-name');
    el.nextAt      = $('next-at');
    el.countdown   = $('countdown');
    el.nextFoot    = $('next-foot');
    el.barFill     = $('bar-fill');
    el.list        = $('prayer-list');
    el.sourceNote  = $('source-note');
  }

  /* Every visible prayer of one day, as real timestamps. */
  function buildRows(timings, dateObj, tz) {
    var rows = [];
    for (var i = 0; i < cfg.PRAYERS.length; i++) {
      var def = cfg.PRAYERS[i];
      var clock = App.time.parseClock(timings[def.key]);
      if (!clock) continue;
      rows.push({
        key: def.key,
        ar: def.ar,
        clock: clock,
        ts: App.time.zonedToTimestamp(dateObj, clock.h, clock.mi, tz)
      });
    }
    return rows;
  }

  /* Work out the whole screen state from the settings. */
  function compute(settings) {
    var tzGuess = Intl.DateTimeFormat().resolvedOptions().timeZone;
    var todayObj = App.time.todayIn(tzGuess);

    return App.api.day(settings.lat, settings.lng, settings.method, todayObj)
      .then(function (today) {
        var tz = today.timezone || tzGuess;
        // The API's time zone may differ from the phone's, so the day is
        // recalculated on the city's clock.
        var dateObj = today.timezone ? App.time.todayIn(tz) : todayObj;
        var rows = buildRows(today.timings, dateObj, tz);

        if (!rows.length) throw new Error('no-rows');

        var now = Date.now();
        var nextIndex = -1;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i].ts > now) { nextIndex = i; break; }
        }

        var carryOver = null;   // set when all of today's prayers have passed
        var chain;
        if (nextIndex === -1) {
          var tomorrowObj = App.time.addDays(dateObj, 1);
          chain = App.api.day(settings.lat, settings.lng, settings.method, tomorrowObj)
            .then(function (tomorrow) {
              var tomorrowRows = buildRows(tomorrow.timings, tomorrowObj, tz);
              carryOver = tomorrowRows[0] || null;    // Fajr of tomorrow
              return tomorrowRows;
            })
            .catch(function () {
              // Tomorrow could not be loaded: invent nothing, just say so.
              return [];
            });
        } else {
          chain = Promise.resolve([]);
        }

        return chain.then(function () {
          var next = carryOver || rows[nextIndex];
          if (!next) throw new Error('no-next');

          var prevTs;
          if (carryOver) {
            prevTs = rows[rows.length - 1].ts;          // today's Isha
          } else if (nextIndex > 0) {
            prevTs = rows[nextIndex - 1].ts;
          } else {
            prevTs = next.ts - 6 * 60 * 60 * 1000;      // a calm guess for Fajr
          }

          return {
            settings: settings,
            timezone: tz,
            dateObj: dateObj,
            dateKey: App.time.dateKey(dateObj),
            rows: rows,
            next: next,
            nextIsTomorrow: !!carryOver,
            prevTs: prevTs,
            stale: !!today.stale,
            hijri: today.hijri
          };
        });
      });
  }

  function paint(m) {
    // Leaving the error state (if we were in it).
    var card = document.getElementById('next-card');
    if (card) card.classList.remove('is-empty');
    if (el.list) el.list.hidden = false;

    // --- Hijri chip ---
    var hijriLabel = App.hijri.label(m.hijri, m.dateObj);
    if (el.hijriText) el.hijriText.textContent = hijriLabel || '—';

    // --- Next prayer card ---
    if (el.nextLabel) el.nextLabel.textContent = m.nextIsTomorrow ? 'الصلاة القادمة (غدًا)' : 'الصلاة القادمة';
    if (el.nextName) el.nextName.textContent = m.next.ar;
    if (el.nextAt) el.nextAt.textContent = App.time.clockText(m.next.clock);

    // --- The list ---
    renderRows(m);

    // --- Small honest note under the list ---
    if (el.sourceNote) {
      var bits = [];
      if (m.stale) bits.push('يتم عرض نسخة محفوظة من المواقيت — تعذّر تحديثها من الإنترنت.');
      bits.push('المصدر: api.aladhan.com · التوقيت: ' + m.timezone);
      el.sourceNote.textContent = bits.join(' ');
      el.sourceNote.hidden = false;
    }

    updateClock();
  }

  /* The prayer list. Every prayer also has a «صليت» button, which is what
     feeds the daily wird bar on the home screen. Sunrise is not a prayer, so
     it gets no button. */
  function renderRows(m) {
    if (!el.list) return;
    var now = Date.now();
    var html = '';
    for (var i = 0; i < m.rows.length; i++) {
      var row = m.rows[i];
      var isNext = !m.nextIsTomorrow && row.key === m.next.key;
      var isPast = row.ts <= now && !isNext;
      var prayed = App.wird && App.wird.isPrayerDone(row.key);
      var canMark = row.key !== 'Sunrise';

      html += '<li class="prayer-row' + (isNext ? ' is-next' : '') +
                (isPast ? ' is-past' : '') + (prayed ? ' is-prayed' : '') + '">' +
                icon(row.key) +
                '<span class="prayer-name">' + row.ar +
                  (isNext ? '<span class="badge-next">القادمة</span>' : '') +
                '</span>' +
                '<span class="prayer-time">' + App.time.clockText(row.clock) + '</span>' +
                (canMark
                  ? '<button class="prayer-check' + (prayed ? ' is-done' : '') + '" type="button" ' +
                    'data-prayer="' + row.key + '" aria-pressed="' + (prayed ? 'true' : 'false') + '" ' +
                    'aria-label="تسجيل صلاة ' + row.ar + '">' + (prayed ? 'صليت ✓' : 'صليت') + '</button>'
                  : '') +
              '</li>';
    }
    el.list.innerHTML = html;
  }

  /* Runs once a second: only the countdown, the bar and the sentence change. */
  function updateClock() {
    if (!model) return;
    var now = Date.now();
    var left = model.next.ts - now;

    if (el.countdown) el.countdown.textContent = App.time.countdown(left);
    if (el.nextFoot) el.nextFoot.textContent = App.time.humanLeft(left) + ' · ' + model.next.ar;

    if (el.barFill) {
      var span = model.next.ts - model.prevTs;
      var done = span > 0 ? (now - model.prevTs) / span : 0;
      var pct = Math.max(0, Math.min(100, done * 100));
      el.barFill.style.width = pct.toFixed(1) + '%';
    }

    // Prayer time reached, or the day rolled over: rebuild everything.
    if (left <= 0 || App.time.dateKey(App.time.todayIn(model.timezone)) !== model.dateKey) {
      App.prayer.refresh();
    }
  }

  App.prayer = {

    init: function () {
      cacheDom();
      if (timer) clearInterval(timer);
      timer = setInterval(updateClock, 1000);

      // Tapping «صليت» marks the prayer in the daily wird.
      if (el.list) {
        el.list.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-prayer]') : null;
          if (!button) return;
          App.wird.togglePrayer(button.getAttribute('data-prayer'));
        });
      }

      // When the wird changes from anywhere, the ticks follow.
      App.wird.onChange(function () {
        if (model) renderRows(model);
      });
    },

    /* Load the day and draw it. Safe to call at any time. */
    refresh: function () {
      if (loading) return Promise.resolve(model);
      var settings = App.state && App.state.settings;
      if (!settings) return Promise.resolve(null);

      loading = true;
      return compute(settings)
        .then(function (m) {
          model = m;
          paint(m);
          App.qibla.setLocation(settings.lat, settings.lng);
          App.hideNotice('network');
          return m;
        })
        .catch(function (err) {
          App.showNotice(
            'تعذّر تحميل مواقيت الصلاة. تأكد من اتصال الإنترنت، أو اختر مدينة أخرى من القائمة.',
            'إعادة المحاولة',
            function () { App.prayer.refresh(); },
            'network'
          );
          if (!model) {
            // Nothing to show at all. Rather than fake numbers, the card says so.
            var card = document.getElementById('next-card');
            if (card) card.classList.add('is-empty');
            if (el.nextLabel) el.nextLabel.textContent = 'مواقيت الصلاة';
            if (el.nextAt) el.nextAt.textContent = '';
            if (el.nextName) el.nextName.textContent = '';
            if (el.countdown) el.countdown.textContent = '';
            if (el.nextFoot) el.nextFoot.textContent = 'لا توجد بيانات بعد — اضغط «إعادة المحاولة» أو اختر مدينة.';
            if (el.list) { el.list.innerHTML = ''; el.list.hidden = true; }
            if (el.sourceNote) el.sourceNote.hidden = true;
          }
          return model;
        })
        .then(function (m) {
          loading = false;
          return m;
        });
    },

    /* Used by app.js after the location or the method changes. */
    reset: function () {
      model = null;
      return App.prayer.refresh();
    },

    getModel: function () { return model; }
  };
})();
