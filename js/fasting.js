/* ==========================================================================
   fasting.js — the fasting screen: today's imsak and iftar, a live countdown
   to iftar, and where we are in Ramadan.

   Nothing new is downloaded for this. The Aladhan calendar we already keep
   for the prayer times carries Imsak and Maghrib for every day of the month,
   so the fasting times come from the same saved answer (see js/api.js).

   The Ramadan line is worked out from the Hijri date the same answer brings.
   When it is not Ramadan yet, the number of days left is counted with the
   browser's own Umm al-Qura calendar and shown as an estimate, because the
   real start of Ramadan is a sighting, not a calculation.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var el = {};
  var model = null;        // everything the screen needs, worked out once
  var timer = null;
  var loading = false;

  function $(id) { return document.getElementById(id); }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* "16:57" from an Aladhan timing such as "16:57 (EET)". */
  function clockOf(text) {
    var clock = App.time.parseClock(text);
    return clock ? App.time.clockText(clock) : '—';
  }

  /* Milliseconds -> "11 ساعة و56 دقيقة" */
  function lengthText(ms) {
    if (ms <= 0) return '';
    var minutes = Math.round(ms / 60000);
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    var out = '';
    if (h) out += h + (h === 1 ? ' ساعة' : (h === 2 ? ' ساعتين' : ' ساعات'));
    if (m) out += (out ? ' و' : '') + m + ' دقيقة';
    return out || 'أقل من دقيقة';
  }

  /* The next 1 Ramadan after `from`, counted with the Umm al-Qura calendar
     that ships with the browser. Returns null if the browser cannot do it. */
  function nextRamadan(from) {
    var fmt;
    try {
      fmt = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
        day: 'numeric', month: 'numeric', year: 'numeric'
      });
    } catch (e) {
      return null;
    }

    var day = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12, 0, 0);
    for (var i = 1; i <= 400; i++) {
      day.setDate(day.getDate() + 1);
      var parts = fmt.formatToParts(day);
      var got = {};
      for (var p = 0; p < parts.length; p++) {
        if (parts[p].type === 'day' || parts[p].type === 'month' || parts[p].type === 'year') {
          got[parts[p].type] = parseInt(parts[p].value, 10);
        }
      }
      if (got.month === 9 && got.day === 1) {
        return { days: i, date: new Date(day.getTime()), year: got.year };
      }
    }
    return null;
  }

  /* "8 فبراير 2027" — a plain date on the device's own calendar. */
  function dateText(date) {
    var months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    return date.getDate() + ' ' + months[date.getMonth()] + ' ' + date.getFullYear();
  }

  /* ------------------------------------------------------------- compute --- */

  function compute() {
    var settings = App.state && App.state.settings;
    if (!settings) return Promise.reject(new Error('no-settings'));

    var tzGuess = Intl.DateTimeFormat().resolvedOptions().timeZone;
    var todayObj = App.time.todayIn(tzGuess);

    return App.api.day(settings.lat, settings.lng, settings.method, todayObj)
      .then(function (today) {
        var tz = today.timezone || tzGuess;
        var dateObj = today.timezone ? App.time.todayIn(tz) : todayObj;

        var imsak = App.time.parseClock(today.timings.Imsak);
        var iftar = App.time.parseClock(today.timings.Maghrib);
        if (!imsak || !iftar) throw new Error('no-times');

        var imsakTs = App.time.zonedToTimestamp(dateObj, imsak.h, imsak.mi, tz);
        var iftarTs = App.time.zonedToTimestamp(dateObj, iftar.h, iftar.mi, tz);

        return {
          settings: settings,
          timezone: tz,
          dateObj: dateObj,
          imsak: imsak,
          iftar: iftar,
          imsakTs: imsakTs,
          iftarTs: iftarTs,
          lengthMs: iftarTs - imsakTs,
          hijri: today.hijri,
          stale: !!today.stale
        };
      });
  }

  /* Tomorrow's imsak, only needed after today's iftar has passed. */
  function computeTomorrow() {
    var settings = App.state.settings;
    var tz = model ? model.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;
    var tomorrow = App.time.addDays(model.dateObj, 1);
    return App.api.day(settings.lat, settings.lng, settings.method, tomorrow)
      .then(function (day) {
        var clock = App.time.parseClock(day.timings.Imsak);
        if (!clock) return null;
        return {
          clock: clock,
          ts: App.time.zonedToTimestamp(tomorrow, clock.h, clock.mi, tz)
        };
      })
      .catch(function () { return null; });
  }

  /* --------------------------------------------------------------- paint --- */

  function paint(m) {
    if (el.imsak) el.imsak.textContent = App.time.clockText(m.imsak);
    if (el.iftar) el.iftar.textContent = App.time.clockText(m.iftar);
    if (el.length) el.length.textContent = 'مدة الصيام ' + lengthText(m.lengthMs);

    if (el.day) {
      var hijri = App.hijri.label(m.hijri, m.dateObj);
      el.day.textContent = hijri || '';
    }

    paintRamadan(m);
    tick();
  }

  function paintRamadan(m) {
    var hijri = m.hijri || {};
    var monthNumber = parseInt(hijri.month && hijri.month.number, 10);
    var monthDays = parseInt(hijri.month && hijri.month.days, 10);
    var dayNumber = parseInt(hijri.day, 10);

    if (monthNumber === 9) {
      if (el.ramadanTitle) el.ramadanTitle.textContent = 'رمضان ' + (hijri.year || '');
      if (el.ramadanBody) {
        el.ramadanBody.textContent = 'اليوم ' + dayNumber +
          (monthDays ? ' من ' + monthDays : '') + ' من رمضان. تقبّل الله صيامك وقيامك.';
      }
      if (el.ramadanNote) el.ramadanNote.textContent = 'التاريخ الهجري من نفس مصدر المواقيت.';
      return;
    }

    var next = nextRamadan(new Date());
    if (el.ramadanTitle) el.ramadanTitle.textContent = 'رمضان القادم';
    if (!next) {
      if (el.ramadanBody) el.ramadanBody.textContent = 'تعذّر حساب عدد الأيام المتبقية على هذا المتصفح.';
      if (el.ramadanNote) el.ramadanNote.textContent = '';
      return;
    }
    if (el.ramadanBody) {
      el.ramadanBody.textContent = 'باقي ' + next.days + (next.days === 1 ? ' يوم' : ' يومًا') +
        ' على أول رمضان ' + (next.year || '') + '، في ' + dateText(next.date) + ' تقريبًا.';
    }
    if (el.ramadanNote) {
      el.ramadanNote.textContent = 'تقديري: بداية رمضان تُعلن بالرؤية، وقد تختلف بيوم.';
    }
  }

  /* Runs once a second while the screen is open. */
  function tick() {
    if (!model || !el.countdown) return;
    // The fasting card lives inside the home panel in this version.
    var host = el.panel || document.getElementById('panel-home');
    if (!host || !host.classList.contains('is-active')) return;

    var now = Date.now();
    var left;
    var label;

    if (now < model.imsakTs) {
      left = model.imsakTs - now;
      label = 'الوقت المتبقي للإمساك';
    } else if (now < model.iftarTs) {
      left = model.iftarTs - now;
      label = 'الوقت المتبقي للإفطار';
    } else {
      if (!model.tomorrow) {
        // Ask once for tomorrow's imsak, then keep the answer.
        model.tomorrow = 'asking';
        computeTomorrow().then(function (tomorrow) {
          model.tomorrow = tomorrow;
          tick();
        });
        if (el.countLabel) el.countLabel.textContent = 'انتهى صيام اليوم';
        el.countdown.textContent = '00:00:00';
        if (el.countHint) el.countHint.textContent = 'أفطر هنيئًا. جارٍ حساب إمساك الغد…';
        return;
      }
      if (model.tomorrow === 'asking') return;
      if (!model.tomorrow) {
        if (el.countLabel) el.countLabel.textContent = 'انتهى صيام اليوم';
        el.countdown.textContent = '00:00:00';
        if (el.countHint) el.countHint.textContent = 'أفطر هنيئًا. تعذّر حساب إمساك الغد.';
        return;
      }
      left = model.tomorrow.ts - now;
      label = 'الوقت المتبقي لإمساك الغد';
    }

    if (el.countLabel) el.countLabel.textContent = label;
    el.countdown.textContent = App.time.countdown(left);
    if (el.countHint) el.countHint.textContent = 'إفطار اليوم ' + App.time.clockText(model.iftar) +
      ' بتوقيت ' + model.timezone.replace('_', ' ');
  }

  function showError() {
    if (el.countLabel) el.countLabel.textContent = 'مواقيت الصيام';
    if (el.countdown) el.countdown.textContent = '';
    if (el.countHint) {
      el.countHint.textContent = 'تعذّر تحميل مواقيت اليوم. تأكد من اتصال الإنترنت، ' +
        'أو اختر مدينتك من قسم الصلاة.';
    }
    if (el.imsak) el.imsak.textContent = '—';
    if (el.iftar) el.iftar.textContent = '—';
    if (el.length) el.length.textContent = '';
  }

  App.fasting = {

    init: function () {
      el.panel        = $('panel-home');
      el.imsak        = $('fast-imsak');
      el.iftar        = $('fast-iftar');
      el.day          = $('fast-day');
      el.length       = $('fast-length');
      el.countLabel   = $('fast-count-label');
      el.countdown    = $('fast-countdown');
      el.countHint    = $('fast-count-hint');
      el.ramadanTitle = $('ramadan-title');
      el.ramadanBody  = $('ramadan-body');
      el.ramadanNote  = $('ramadan-note');

      if (timer) clearInterval(timer);
      timer = setInterval(tick, 1000);
    },

    /* Loaded the first time the tab is opened, and again whenever the city
       or the calculation method changes. */
    refresh: function () {
      if (loading) return Promise.resolve(model);
      loading = true;
      return compute()
        .then(function (m) {
          model = m;
          paint(m);
          return m;
        })
        .catch(function () {
          model = null;
          showError();
          return null;
        })
        .then(function (m) {
          loading = false;
          return m;
        });
    },

    onShow: function () {
      App.fasting.refresh();
      tick();
    },

    reset: function () {
      model = null;
    },

    getModel: function () { return model; }
  };
})();
