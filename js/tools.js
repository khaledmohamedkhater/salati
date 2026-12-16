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
  var hijriMap = null;     // { 'y-m-d': {y,m,d}, ... } built from the device

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------- parental lock --- */

  function newQuestion() {
    var a = 3 + Math.floor(Math.random() * 7);      // 3..9
    var b = 2 + Math.floor(Math.random() * 8);      // 2..9
    var plus = Math.random() < 0.5;
    lockAnswer = plus ? a + b : a * b;
    if (el.question) el.question.textContent = a + (plus ? ' + ' : ' × ') + b + ' = ؟';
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
    var value = parseInt((el.answer && el.answer.value || '').trim(), 10);
    if (isNaN(value) || value !== lockAnswer) {
      if (el.error) {
        el.error.textContent = 'الجواب غير صحيح. حاول مرة أخرى.';
        el.error.hidden = false;
      }
      newQuestion();
      return;
    }
    unlocked = true;
    lockGate();
    refreshSummary();
  }

  /* ------------------------------------------------------ Hijri calendar --- */

  function hijriOf(date) {
    try {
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
      return out;
    } catch (e) {
      return null;
    }
  }

  /* 400 days around today is enough for a year of navigation and keeps the
     conversion to one cheap pass. */
  function buildMap() {
    if (hijriMap) return hijriMap;
    var map = {};
    var now = new Date();
    var base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    for (var i = -200; i <= 200; i++) {
      var d = new Date(base + i * 86400000);
      var h = hijriOf(d);
      if (!h || !h.day || !h.month || !h.year) continue;
      map[h.year + '-' + h.month + '-' + h.day] = {
        y: h.year, m: h.month, d: h.day,
        g: { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() },
        weekday: d.getUTCDay()
      };
    }
    hijriMap = map;
    return map;
  }

  function paintHijri() {
    if (!el.hijriGrid) return;
    var map = buildMap();

    var now = new Date();
    var todayH = hijriOf(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    if (!todayH) {
      if (el.hijriMonth) el.hijriMonth.textContent = 'تقويم الجهاز لا يدعم التقويم الهجري.';
      return;
    }

    // Walk the month offset forward or back.
    var total = (todayH.year * 12 + (todayH.month - 1)) + monthOffset;
    var year = Math.floor(total / 12);
    var month = (total % 12) + 1;
    if (month < 1) { month += 12; year -= 1; }

    if (el.hijriMonth) {
      el.hijriMonth.textContent = cfg.HIJRI_MONTHS[month - 1] + ' ' + year + ' هـ';
    }

    var days = [];
    for (var key in map) {
      if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
      if (map[key].y === year && map[key].m === month) days.push(map[key]);
    }
    days.sort(function (a, b) { return a.d - b.d; });

    var html = '';
    if (days.length) {
      // The first cell must sit under its weekday column.
      for (var pad = 0; pad < days[0].weekday; pad++) {
        html += '<span class="hijri-day is-empty"></span>';
      }
      for (var i = 0; i < days.length; i++) {
        var isToday = days[i].y === todayH.year && days[i].m === todayH.month && days[i].d === todayH.day;
        html += '<span class="hijri-day' + (isToday ? ' is-today' : '') + '"' +
                ' title="' + days[i].g.d + '/' + days[i].g.m + '/' + days[i].g.y + '">' +
                days[i].d + '</span>';
      }
    } else {
      html = '<p class="tiny">لا توجد بيانات لهذا الشهر في تقويم الجهاز.</p>';
    }
    el.hijriGrid.innerHTML = html;
  }

  /* ---------------------------------------------------- zakat calculator --- */

  function num(value) {
    var n = parseFloat(String(value || '').replace(',', '.'));
    return isNaN(n) || n < 0 ? 0 : n;
  }

  function money(n) {
    // Two decimals at most, with thousands separators.
    return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function computeZakat() {
    var cash   = num(el.cash && el.cash.value);
    var gold   = num(el.gold && el.gold.value);
    var silver = num(el.silver && el.silver.value);
    var goldPrice   = num(el.goldPrice && el.goldPrice.value);
    var silverPrice = num(el.silverPrice && el.silverPrice.value);
    var goldNisabG  = num(el.goldNisab && el.goldNisab.value) || cfg.ZAKAT.goldNisabGrams;
    var silverNisabG = num(el.silverNisab && el.silverNisab.value) || cfg.ZAKAT.silverNisabGrams;
    var useSilver = el.useSilver ? el.useSilver.checked : true;

    var goldValue = gold * goldPrice;
    var silverValue = silver * silverPrice;
    var total = cash + goldValue + silverValue;

    var goldNisab = goldNisabG * goldPrice;
    var silverNisab = silverNisabG * silverPrice;
    var nisab = useSilver ? silverNisab : goldNisab;

    var notes = [];
    if (gold > 0 && goldPrice === 0) notes.push('اكتب سعر جرام الذهب لتحسب قيمة الذهب.');
    if (silver > 0 && silverPrice === 0) notes.push('اكتب سعر جرام الفضة لتحسب قيمة الفضة.');
    if (nisab === 0) notes.push('اكتب سعر الجرام لتحديد النصاب.');

    var due = (nisab > 0 && total >= nisab) ? total * cfg.ZAKAT.rate : 0;

    if (el.total) el.total.textContent = money(total);
    if (el.nisab) el.nisab.textContent = nisab > 0 ? money(nisab) : '—';
    if (el.due) {
      el.due.textContent = due > 0 ? money(due) : 'لا زكاة';
    }
    if (el.note) {
      if (due === 0 && nisab > 0 && total < nisab) {
        notes.unshift('المال أقل من النصاب، فلا زكاة فيه.');
      }
      notes.push('النصاب: ' + goldNisabG + ' جرام ذهب أو ' + silverNisabG + ' جرام فضة (قابلة للتعديل).');
      el.note.textContent = notes.join(' ');
    }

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

    /* Used by the test script. */
    isUnlocked: function () { return unlocked || !App.modes.isKids(); },
    answer: function () { return lockAnswer; },
    compute: computeZakat
  };
})();
