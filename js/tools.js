/* ==========================================================================
   tools.js — the tools tab (الأدوات والإعدادات).

   Four things:
   1. قفل الأهل — in the kids mode, the settings behind a simple maths question.
   2. التقويم الهجري — a month grid built from the device's Umm al-Qura
      calendar (Intl), with today marked.
   3. حاسبة الزكاة — money, gold and silver. The nisab weights and the gold
      and silver prices are all typed by the user: the app never invents a
      price.
   4. الإعدادات — where the app gets its numbers, and shortcuts to the
      location and calculation-method controls on the home screen.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  var el = {};
  var unlocked = false;
  var lockAnswer = null;

  /* The Hijri month on screen: an offset in months from the current one. */
  var monthOffset = 0;
  var hijriFormatter = null;
  var DAY = 86400000;

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------- parental lock --- */

  function newQuestion() {
    var challenge = App.modes.challenge();
    lockAnswer = challenge.answer;
    if (el.question) el.question.textContent = challenge.question;
    if (el.answer) el.answer.value = '';
    if (el.error) el.error.hidden = true;
  }

  function lockGate() {
    var kids = App.modes.isKids();
    if (el.lock) el.lock.hidden = !kids || unlocked;
    if (el.body) el.body.hidden = kids && !unlocked;
    if (kids && !unlocked) {
      newQuestion();
      if (el.answer) el.answer.focus();
    }
  }

  function submitLock() {
    if (!App.modes.matchesAnswer(el.answer ? el.answer.value : '', lockAnswer)) {
      if (el.error) {
        el.error.textContent = 'الجواب غير صحيح. حاول مرة أخرى.';
        el.error.hidden = false;
      }
      if (el.answer) el.answer.select();
      return;
    }
    unlocked = true;
    lockGate();
    refreshSummary();
  }

  /* ------------------------------------------------------ Hijri calendar --- */

  function hijriOf(date) {
    try {
      if (!hijriFormatter) {
        hijriFormatter = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
          timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric'
        });
      }
      if (hijriFormatter.resolvedOptions().calendar !== 'islamic-umalqura') return null;
      var parts = hijriFormatter.formatToParts(date);
      var out = {};
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'day' || parts[i].type === 'month' || parts[i].type === 'year') {
          out[parts[i].type] = parseInt(parts[i].value, 10);
        }
      }
      return out;
    } catch (e) {
      return null;
    }
  }

  function monthStart(today, todayH) {
    var first = today - (todayH.day - 1) * DAY;
    for (var offset = 0; offset < Math.abs(monthOffset); offset++) {
      if (monthOffset < 0) {
        // The Gregorian day before a month starts is day 29 or 30 of the previous month.
        var last = hijriOf(new Date(first - DAY));
        first -= last.day * DAY;
      } else {
        // The day 29 days after day 1 is either day 30 or the next month’s day 1.
        first += 29 * DAY;
        if (hijriOf(new Date(first)).day !== 1) first += DAY;
      }
    }
    return first;
  }

  function paintHijri() {
    if (!el.hijriGrid) return;
    var now = new Date();
    var today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var todayH = hijriOf(new Date(today));
    if (!todayH) {
      if (el.hijriMonth) el.hijriMonth.textContent = 'تقويم الجهاز لا يدعم التقويم الهجري.';
      return;
    }

    // Anchor at the actual first day, then walk to the next month boundary.
    var start = monthStart(today, todayH);
    var first = new Date(start);
    var month = hijriOf(first);
    if (el.hijriMonth) el.hijriMonth.textContent = cfg.HIJRI_MONTHS[month.month - 1] + ' ' + month.year + ' هـ';

    var days = [];
    for (var offset = 0; offset < 30; offset++) {
      var date = new Date(start + offset * DAY);
      var h = hijriOf(date);
      if (!h || h.month !== month.month) break;
      days.push({ d: h.day, date: date, isToday: date.getTime() === today });
    }

    var html = '';
    if (days.length) {
      // The first cell must sit under its weekday column.
      for (var pad = 0; pad < (first.getUTCDay() + 1) % 7; pad++) {
        html += '<span class="hijri-day is-empty" aria-hidden="true"></span>';
      }
      for (var i = 0; i < days.length; i++) {
        var cell = days[i];
        var d = cell.date;
        html += '<span class="hijri-day' + (cell.isToday ? ' is-today' : '') + '"' +
                ' title="' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + '">' +
                days[i].d + '</span>';
      }
    } else {
      html = '<p class="tiny">لا توجد بيانات لهذا الشهر في تقويم الجهاز.</p>';
    }
    el.hijriGrid.innerHTML = html;
  }

  /* ---------------------------------------------------- zakat calculator --- */

  // Keep decimal input as integer units and a scale. Do not round individual
  // assets or the threshold before comparing them and calculating 2.5%.
  var zero = { units: 0n, places: 0 };

  function num(value) {
    var text = App.modes.asciiDigits(String(value).trim());
    if (!text) return zero;
    if (text.length > 100) return null;
    // Thousands may use , or ٬; decimals may use . or ٫, or an unambiguous comma.
    var parts = /^(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)(?:[.٫][0-9]+)?$/.test(text)
      ? text.replace(/[,٬]/g, '').split(/[.٫]/)
      : /^(?:[0-9]*[.٫,][0-9]+)$/.test(text) ? text.split(/[.٫,]/) : null;
    if (!parts) return null;
    var fraction = parts[1] || '';
    return { units: BigInt(parts[0] + fraction), places: fraction.length };
  }

  function align(n, places) { return n.units * 10n ** BigInt(places - n.places); }
  function plus(a, b) {
    var places = Math.max(a.places, b.places);
    return { units: align(a, places) + align(b, places), places: places };
  }
  function times(a, b) { return { units: a.units * b.units, places: a.places + b.places }; }
  function hasNisab(total, nisab) {
    var places = Math.max(total.places, nisab.places);
    return align(total, places) >= align(nisab, places);
  }

  function money(n) {
    var cents;
    if (n.places <= 2) {
      cents = align(n, 2);
    } else {
      var divisor = 10n ** BigInt(n.places - 2);
      cents = (n.units + divisor / 2n) / divisor;  // exact round half up
    }
    return (cents / 100n).toLocaleString('en-US') + '.' + String(cents % 100n).padStart(2, '0');
  }

  function amount(n) {
    var digits = String(n.units).padStart(n.places + 1, '0');
    return n.places ? digits.slice(0, -n.places) + '.' + digits.slice(-n.places) : digits;
  }

  function computeZakat() {
    var fields = [el.cash, el.gold, el.silver, el.goldPrice, el.silverPrice, el.goldNisab, el.silverNisab];
    var invalid = [];
    var numbers = fields.map(function (field) {
      var n = num(field ? field.value : '');
      if (field) {
        if (n) field.removeAttribute('aria-invalid');
        else {
          field.setAttribute('aria-invalid', 'true');
          invalid.push(field.parentNode.querySelector('span').textContent);
        }
      }
      return n;
    });
    var useSilver = el.useSilver ? el.useSilver.checked : true;
    var metal = useSilver ? 'الفضة' : 'الذهب';
    var weight = numbers[useSilver ? 6 : 5];
    if (weight && weight.units === 0n) {
      weight = num(useSilver ? cfg.ZAKAT.silverNisabGrams : cfg.ZAKAT.goldNisabGrams);
    }
    if (el.basis) el.basis.textContent = 'نصاب ' + metal + (weight ? ' (' + amount(weight) + ' جم)' : '');
    if (el.errorZakat) {
      el.errorZakat.hidden = !invalid.length;
      el.errorZakat.textContent = invalid.length ? 'اكتب رقمًا غير سالب في: ' + invalid.join('، ') + '.' : '';
    }
    if (invalid.length) {
      el.total.textContent = el.nisab.textContent = el.due.textContent = '—';
      el.note.textContent = '';
      return;
    }

    var cash = numbers[0], gold = numbers[1], silver = numbers[2];
    var goldPrice = numbers[3], silverPrice = numbers[4];
    var total = plus(cash, plus(times(gold, goldPrice), times(silver, silverPrice)));
    var nisab = times(weight, useSilver ? silverPrice : goldPrice);
    var rate = num(cfg.ZAKAT.rate);

    var notes = [];
    if (gold.units > 0n && goldPrice.units === 0n) notes.push('اكتب سعر جرام الذهب لتحسب قيمة الذهب.');
    if (silver.units > 0n && silverPrice.units === 0n) notes.push('اكتب سعر جرام الفضة لتحسب قيمة الفضة.');
    var missingAssetPrice = notes.length > 0;
    if (nisab.units === 0n) notes.push('اكتب سعر جرام ' + metal + ' لتحديد النصاب.');

    var canCalculate = !missingAssetPrice && nisab.units > 0n;
    var due = canCalculate && hasNisab(total, nisab) ? times(total, rate) : zero;
    if (canCalculate && due.units === 0n) notes.push('المال أقل من النصاب، فلا زكاة فيه.');

    if (el.total) el.total.textContent = missingAssetPrice ? '—' : money(total);
    if (el.nisab) el.nisab.textContent = nisab.units > 0n ? money(nisab) : '—';
    if (el.due) el.due.textContent = !canCalculate ? '—' : due.units > 0n ? money(due) : 'لا زكاة';
    if (el.note) el.note.textContent = notes.join(' ');

    store.set(cfg.KEYS.zakat, {
      cash: el.cash ? el.cash.value : '',
      gold: el.gold ? el.gold.value : '',
      silver: el.silver ? el.silver.value : '',
      goldPrice: el.goldPrice ? el.goldPrice.value : '',
      silverPrice: el.silverPrice ? el.silverPrice.value : '',
      goldNisab: el.goldNisab ? el.goldNisab.value : '',
      silverNisab: el.silverNisab ? el.silverNisab.value : '',
      useSilver: useSilver
    });
  }

  function loadZakat() {
    var saved = store.get(cfg.KEYS.zakat, null);
    if (!saved) return;
    if (el.cash && saved.cash !== undefined) el.cash.value = saved.cash;
    if (el.gold && saved.gold !== undefined) el.gold.value = saved.gold;
    if (el.silver && saved.silver !== undefined) el.silver.value = saved.silver;
    if (el.goldPrice && saved.goldPrice !== undefined) el.goldPrice.value = saved.goldPrice;
    if (el.silverPrice && saved.silverPrice !== undefined) el.silverPrice.value = saved.silverPrice;
    if (el.goldNisab && saved.goldNisab) el.goldNisab.value = saved.goldNisab;
    if (el.silverNisab && saved.silverNisab) el.silverNisab.value = saved.silverNisab;
    if (el.useSilver && typeof saved.useSilver === 'boolean') el.useSilver.checked = saved.useSilver;
  }

  /* ------------------------------------------------------------- settings --- */

  function refreshSummary() {
    var settings = App.state && App.state.settings;
    if (el.settingsLoc) el.settingsLoc.textContent = settings ? settings.label : '—';
    if (el.settingsMethod) {
      var id = settings ? settings.method : cfg.DEFAULT_METHOD;
      el.settingsMethod.textContent = cfg.METHOD_AR[id] || ('طريقة ' + id);
    }
  }

  App.tools = {

    init: function () {
      el.lock        = $('tools-lock');
      el.body        = $('tools-body');
      el.question    = $('lock-question');
      el.answer      = $('lock-answer');
      el.error       = $('lock-error');
      el.submit      = $('lock-submit');
      el.hijriMonth  = $('hijri-month');
      el.hijriGrid   = $('hijri-grid');
      el.hijriWeek   = $('hijri-week');
      el.cash        = $('z-cash');
      el.gold        = $('z-gold');
      el.silver      = $('z-silver');
      el.goldPrice   = $('z-gold-price');
      el.silverPrice = $('z-silver-price');
      el.goldNisab   = $('z-gold-nisab');
      el.silverNisab = $('z-silver-nisab');
      el.useSilver   = $('z-use-silver');
      el.total       = $('z-total');
      el.nisab       = $('z-nisab');
      el.due         = $('z-due');
      el.note        = $('z-note');
      el.basis       = $('z-basis');
      el.errorZakat  = $('z-error');
      el.settingsLoc = $('settings-loc');
      el.settingsMethod = $('settings-method');

      // Weekday headers, starting on Saturday (the usual Arabic week).
      if (el.hijriWeek) {
        el.hijriWeek.innerHTML = '<span>سبت</span><span>أحد</span><span>اثن</span>' +
                                 '<span>ثلا</span><span>أرب</span><span>خمي</span><span>جمع</span>';
      }

      if (el.submit) el.submit.addEventListener('click', submitLock);
      if (el.answer) {
        el.answer.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') submitLock();
        });
      }

      var prev = $('hijri-prev');
      var next = $('hijri-next');
      if (prev) prev.addEventListener('click', function () { monthOffset -= 1; paintHijri(); });
      if (next) next.addEventListener('click', function () { monthOffset += 1; paintHijri(); });

      var inputs = [el.cash, el.gold, el.silver, el.goldPrice, el.silverPrice, el.goldNisab, el.silverNisab];
      for (var i = 0; i < inputs.length; i++) {
        if (inputs[i]) inputs[i].addEventListener('input', computeZakat);
      }
      if (el.useSilver) el.useSilver.addEventListener('change', computeZakat);

      loadZakat();
      computeZakat();

      var changeLoc = $('settings-change-loc');
      if (changeLoc) {
        changeLoc.addEventListener('click', function () {
          var btn = $('btn-loc');
          if (btn) btn.click();
        });
      }

      var changeMethod = $('settings-change-method');
      if (changeMethod) {
        changeMethod.addEventListener('click', function () {
          App.showTab('home');
          var select = $('method-select');
          if (select) select.focus();
        });
      }

      App.modes.onChange(function () {
        // Leaving the kids mode unlocks the settings again.
        if (!App.modes.isKids()) unlocked = false;
        lockGate();
      });
    },

    onShow: function () {
      lockGate();
      refreshSummary();
      paintHijri();
      computeZakat();
    },

    onHide: function () {
      if (App.modes.isKids()) {
        unlocked = false;
        if (el.body) el.body.hidden = true;
      }
    },

    isUnlocked: function () { return unlocked || !App.modes.isKids(); },
    compute: computeZakat
  };
})();
