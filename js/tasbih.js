/* ==========================================================================
   tasbih.js — the tap counter (33 / 99).

   Every tap is saved to localStorage, so the count and the lifetime total
   survive closing the app. The ring around the number fills up as you go.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var el = {};
  var state = { count: 0, target: 33, rounds: 0, totalTaps: 0 };
  var resetArmed = false;
  var resetTimer = null;
  var msgTimer = null;

  var RING_LENGTH = 553;   // 2 * pi * 88, the radius used in the SVG

  function $(id) { return document.getElementById(id); }

  function save() {
    App.store.set(cfg.KEYS.tasbih, state);
  }

  function load() {
    var saved = App.store.get(cfg.KEYS.tasbih, null);
    if (saved && typeof saved === 'object') {
      state.count    = Math.max(0, parseInt(saved.count, 10) || 0);
      state.target   = (parseInt(saved.target, 10) === 99) ? 99 : 33;
      state.rounds   = Math.max(0, parseInt(saved.rounds, 10) || 0);
      state.totalTaps = Math.max(0, parseInt(saved.totalTaps, 10) || 0);
    }
  }

  function buzz(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (e) { /* some browsers refuse */ }
    }
  }

  function message(text, ms) {
    if (!el.msg) return;
    el.msg.textContent = text || '\u00A0';
    if (msgTimer) clearTimeout(msgTimer);
    if (text) {
      msgTimer = setTimeout(function () {
        if (el.msg) el.msg.textContent = '\u00A0';
      }, ms || 2200);
    }
  }

  function paint() {
    if (el.count) el.count.textContent = state.count;
    if (el.target) el.target.textContent = 'من ' + state.target;
    if (el.rounds) el.rounds.textContent = state.rounds;
    if (el.total) el.total.textContent = state.totalTaps;

    if (el.ring) {
      var ratio = state.target > 0 ? Math.min(1, state.count / state.target) : 0;
      el.ring.style.strokeDashoffset = (RING_LENGTH * (1 - ratio)).toFixed(1);
    }

    var presets = document.querySelectorAll('.preset');
    for (var i = 0; i < presets.length; i++) {
      var isActive = parseInt(presets[i].getAttribute('data-target'), 10) === state.target;
      presets[i].classList.toggle('is-active', isActive);
      presets[i].setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  App.tasbih = {

    init: function () {
      el.count  = $('beads-count');
      el.target = $('beads-target');
      el.rounds = $('stat-rounds');
      el.total  = $('stat-total');
      el.ring   = $('ring-fill');
      el.msg    = $('beads-msg');
      el.beads  = $('beads');
      el.reset  = $('btn-reset');

      load();
      paint();

      if (el.beads) {
        el.beads.addEventListener('click', function () { App.tasbih.tap(); });
      }

      var presets = document.querySelectorAll('.preset');
      for (var i = 0; i < presets.length; i++) {
        presets[i].addEventListener('click', function (event) {
          App.tasbih.setTarget(parseInt(event.currentTarget.getAttribute('data-target'), 10));
        });
      }

      if (el.reset) {
        el.reset.addEventListener('click', function () {
          if (!resetArmed) {
            resetArmed = true;
            el.reset.textContent = 'اضغط مرة أخرى للتأكيد';
            resetTimer = setTimeout(function () {
              resetArmed = false;
              el.reset.textContent = 'تصفير';
            }, 3000);
            return;
          }
          if (resetTimer) clearTimeout(resetTimer);
          resetArmed = false;
          el.reset.textContent = 'تصفير';
          App.tasbih.reset();
        });
      }
    },

    tap: function () {
      state.count += 1;
      state.totalTaps += 1;
      buzz(15);

      if (state.count >= state.target) {
        state.rounds += 1;
        state.count = 0;
        buzz([35, 60, 35]);
        message('تمت دورة كاملة — تقبّل الله');
      }

      save();
      paint();
    },

    setTarget: function (target) {
      if (target !== 33 && target !== 99) return;
      state.target = target;
      state.count = 0;
      save();
      paint();
      message('');
    },

    reset: function () {
      state.count = 0;
      state.rounds = 0;
      state.totalTaps = 0;
      save();
      paint();
      message('تم التصفير');
    },

    getState: function () { return state; }
  };
})();
