/* ==========================================================================
   home.js — the home tab, apart from the prayer times themselves.

   prayer.js draws the hero card and the prayer list. This file adds:
   1. آية اليوم / حديث اليوم / دعاء اليوم — chosen by the date, so they change
      every day without any network.
   2. شريط الورد اليومي — reads App.wird and draws seven little units.
   3. مرافق الحالة المزاجية — four feelings, each with an ayah, a hadith and
      a dua from data/moods.js.
   4. Nothing about the mode picker: modes.js owns that.
   ========================================================================== */

(function () {
  'use strict';

  var daily = App.data.daily;
  var moodsData = App.data.moods;
  var nawawi = App.data.nawawi;

  var el = {};
  var moodChosen = '';

  function $(id) { return document.getElementById(id); }

  /* A stable number for today: days since 1 January 2024, on the device's
     own calendar. Two visits on the same day give the same content. */
  function dayIndex() {
    var tz = 'UTC';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { /* ignore */ }
    var today = App.time.todayIn(tz);
    var start = { y: 2024, m: 1, d: 1 };
    var a = Date.UTC(today.y, today.m - 1, today.d);
    var b = Date.UTC(start.y, start.m - 1, start.d);
    return Math.floor((a - b) / 86400000);
  }

  function pick(list, offset) {
    if (!list || !list.length) return null;
    var i = (dayIndex() + (offset || 0)) % list.length;
    if (i < 0) i += list.length;
    return list[i];
  }

  /* ---------------------------------------------------------- daily three --- */

  function paintDaily() {
    var ayah = pick(daily.ayahs, 0);
    if (el.ayahText && ayah) {
      el.ayahText.textContent = ayah.text;
      el.ayahRef.textContent = ayah.ref;
    }

    // The hadith of the day comes from the same verified Nawawi file that the
    // library uses, so there is only one copy of every hadith in the app.
    var hadith = pick(nawawi.list, 3);
    if (el.hadithText && hadith) {
      el.hadithText.textContent = hadith.text;
      el.hadithRef.textContent = 'الأربعون النووية، الحديث ' + hadith.n;
    }

    var dua = pick(daily.duas, 6);
    if (el.duaText && dua) {
      el.duaText.textContent = dua.text;
      el.duaRef.textContent = dua.source;
    }
  }

  /* ------------------------------------------------------------- the wird --- */

  function paintWird(summary) {
    if (!el.wirdCount) return;
    el.wirdCount.textContent = summary.done + ' / ' + summary.total;
    if (el.wirdFill) el.wirdFill.style.width = summary.percent + '%';

    var html = '';
    for (var i = 0; i < summary.items.length; i++) {
      var item = summary.items[i];
      html += '<span class="wird-item' + (item.done ? ' is-done' : '') + '">' +
                (item.done ? '✓ ' : '') + item.label +
              '</span>';
    }
    el.wirdItems.innerHTML = html;
  }

  /* --------------------------------------------------------------- moods --- */

  var ICONS = {
    wind: '<path d="M3 8h11a3 3 0 1 0-3-3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
          '<path d="M3 13h14a3 3 0 1 1-3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
          '<path d="M3 18h7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    drop: '<path d="M12 3.5s6 6.2 6 10a6 6 0 0 1-12 0c0-3.8 6-10 6-10z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    spark: '<path d="M12 3l2 5.6 5.6 2-5.6 2L12 18l-2-5.4L4.4 10.6 10 8.6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    sun: '<circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
         '<path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'
  };

  function paintMoodButtons() {
    var html = '';
    for (var i = 0; i < moodsData.moods.length; i++) {
      var m = moodsData.moods[i];
      html += '<button class="mood-btn" type="button" data-mood="' + m.id + '">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[m.icon] || '') + '</svg>' +
                '<span>' + m.label + '</span>' +
              '</button>';
    }
    el.moodRow.innerHTML = html;
  }

  function showMood(id) {
    var mood = null;
    for (var i = 0; i < moodsData.moods.length; i++) {
      if (moodsData.moods[i].id === id) mood = moodsData.moods[i];
    }
    if (!mood) return;

    moodChosen = id;

    var buttons = el.moodRow.querySelectorAll('[data-mood]');
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].classList.toggle('is-active', buttons[b].getAttribute('data-mood') === id);
    }

    el.moodAyah.textContent = mood.ayah.text;
    el.moodAyahRef.textContent = mood.ayah.ref;
    el.moodHadith.textContent = mood.hadith.text;
    el.moodHadithRef.textContent = mood.hadith.source;
    el.moodDua.textContent = mood.dua.text;
    el.moodDuaRef.textContent = mood.dua.source;
    el.moodResult.hidden = false;
  }

  /* ---------------------------------------------------------------- boot --- */

  App.home = {

    init: function () {
      el.ayahText    = $('daily-ayah-text');
      el.ayahRef     = $('daily-ayah-ref');
      el.hadithText  = $('daily-hadith-text');
      el.hadithRef   = $('daily-hadith-ref');
      el.duaText     = $('daily-dua-text');
      el.duaRef      = $('daily-dua-ref');
      el.wirdCount   = $('wird-count');
      el.wirdFill    = $('wird-fill');
      el.wirdItems   = $('wird-items');
      el.moodRow     = $('mood-row');
      el.moodResult  = $('mood-result');
      el.moodAyah    = $('mood-ayah');
      el.moodAyahRef = $('mood-ayah-ref');
      el.moodHadith  = $('mood-hadith');
      el.moodHadithRef = $('mood-hadith-ref');
      el.moodDua     = $('mood-dua');
      el.moodDuaRef  = $('mood-dua-ref');

      paintDaily();
      paintMoodButtons();
      paintWird(App.wird.summary());

      App.wird.onChange(paintWird);

      if (el.moodRow) {
        el.moodRow.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-mood]') : null;
          if (!button) return;
          showMood(button.getAttribute('data-mood'));
        });
      }
    },

    /* Called every time the home tab is opened: a new day means new content. */
    onShow: function () {
      paintDaily();
      paintWird(App.wird.summary());
    },

    /* Used by the test script: the mood currently on screen, if any. */
    getMood: function () { return moodChosen; },
    showMood: showMood
  };
})();
