/* ==========================================================================
   wird.js — the daily wird (وردي اليوم).

   Seven small units, all inside this app:
   - five prayers (the user taps «صليت» on a prayer row),
   - the adhkar (finished when a whole adhkar set is counted through),
   - Quran reading (marked automatically when a surah is opened).

   Everything is stored under salati.wird with the day's date, so a new day
   starts from zero on its own. No server, no account.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  var PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];   // Sunrise is not a prayer
  var TOTAL = PRAYERS.length + 2;

  var listeners = [];
  var data = { date: '', prayers: {}, quran: false, adhkar: false };

  function todayKey() {
    var tz = 'UTC';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { /* ignore */ }
    return App.time.dateKey(App.time.todayIn(tz));
  }

  function load() {
    var saved = store.get(cfg.KEYS.wird, null);
    var today = todayKey();
    if (saved && saved.date === today) {
      data = {
        date: today,
        prayers: saved.prayers || {},
        quran: !!saved.quran,
        adhkar: !!saved.adhkar
      };
    } else {
      data = { date: today, prayers: {}, quran: false, adhkar: false };
    }
  }

  function save() {
    data.date = todayKey();
    store.set(cfg.KEYS.wird, data);
  }

  function doneCount() {
    var n = 0;
    for (var i = 0; i < PRAYERS.length; i++) {
      if (data.prayers[PRAYERS[i]]) n++;
    }
    if (data.quran) n++;
    if (data.adhkar) n++;
    return n;
  }

  function notify() {
    save();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](App.wird.summary()); } catch (e) { /* never break the screen */ }
    }
  }

  /* A star for a finished prayer, in the kids mode only. */
  function reward() {
    if (App.stars && App.modes && App.modes.isKids()) App.stars.add(1, 'ورد');
  }

  App.wird = {

    init: function () {
      load();
    },

    /* Called by the home screen to draw the bar again. */
    onChange: function (fn) { listeners.push(fn); },

    summary: function () {
      var items = [];
      for (var i = 0; i < PRAYERS.length; i++) {
        var key = PRAYERS[i];
        var def = null;
        for (var j = 0; j < cfg.PRAYERS.length; j++) {
          if (cfg.PRAYERS[j].key === key) def = cfg.PRAYERS[j];
        }
        items.push({ id: key, label: def ? def.ar : key, done: !!data.prayers[key] });
      }
      items.push({ id: 'adhkar', label: 'الأذكار', done: data.adhkar });
      items.push({ id: 'quran', label: 'القراءة', done: data.quran });

      var done = doneCount();
      return {
        items: items,
        done: done,
        total: TOTAL,
        percent: Math.round((done / TOTAL) * 100)
      };
    },

    isPrayerDone: function (key) { return !!data.prayers[key]; },

    togglePrayer: function (key) {
      if (PRAYERS.indexOf(key) === -1) return;
      data.prayers[key] = !data.prayers[key];
      if (data.prayers[key]) reward();
      notify();
    },

    markQuran: function () {
      if (data.quran) return;
      data.quran = true;
      notify();
    },

    markAdhkar: function () {
      if (data.adhkar) return;
      data.adhkar = true;
      reward();
      notify();
    },

    /* The date the saved wird belongs to, for the tests and for app.js. */
    day: function () { return data.date; }
  };
})();
