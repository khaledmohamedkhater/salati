/* ==========================================================================
   modes.js — the three modes: العامة / ركن الأطفال / طلاب العلم.

   What a mode does:
   - It is saved in localStorage under salati.mode, so it survives a reload.
   - Its id is copied onto <body data-mode="...">, and the CSS themes in
     styles.css hang off that attribute.
   - It tells the rest of the app which content to show (the library, the
     kids' teacher mushaf, the tafsir comparison button in the reader).

   Nothing here deletes a feature: the five tabs keep working in every mode.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  var el = {};
  var listeners = [];

  function $(id) { return document.getElementById(id); }

  function modeById(id) {
    for (var i = 0; i < cfg.MODES.length; i++) {
      if (cfg.MODES[i].id === id) return cfg.MODES[i];
    }
    return null;
  }

  var current = 'general';
  var selection = null;

  /* ------------------------------------------------------------- painting --- */

  function paintEverything() {
    var mode = modeById(current) || cfg.MODES[0];

    document.body.setAttribute('data-mode', current);

    if (el.tag) {
      el.tag.hidden = current === 'general';
      el.tag.textContent = mode.name;
    }

    // The two mode rows (home + tools) and the first-run picker.
    var rows = [el.rowHome, el.rowTools];
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (!row) continue;
      var buttons = row.querySelectorAll('[data-mode]');
      for (var b = 0; b < buttons.length; b++) {
        var on = buttons[b].getAttribute('data-mode') === current;
        buttons[b].classList.toggle('is-active', on);
        buttons[b].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    if (el.pick) {
      var picks = el.pick.querySelectorAll('[data-mode]');
      for (var p = 0; p < picks.length; p++) {
        picks[p].classList.toggle('is-active', picks[p].getAttribute('data-mode') === current);
      }
    }

    if (el.hint) el.hint.textContent = mode.sub;
  }

  function buildRows() {
    var html = '';
    for (var i = 0; i < cfg.MODES.length; i++) {
      var m = cfg.MODES[i];
      html += '<button class="mode-btn" type="button" data-mode="' + m.id + '" aria-pressed="false">' +
                '<span class="mode-btn-name">' + m.name + '</span>' +
                '<span class="mode-btn-sub">' + m.sub + '</span>' +
              '</button>';
    }
    if (el.rowHome) el.rowHome.innerHTML = html;
    if (el.rowTools) el.rowTools.innerHTML = html;

    var pick = '';
    for (var j = 0; j < cfg.MODES.length; j++) {
      var x = cfg.MODES[j];
      pick += '<button class="mode-option" type="button" data-mode="' + x.id + '">' +
                '<strong>' + x.name + '</strong><span>' + x.sub + '</span>' +
              '</button>';
    }
    if (el.pick) el.pick.innerHTML = pick;
  }

  /* --------------------------------------------------------------- sheet --- */

  function openSheet(firstRun) {
    if (!el.sheet) return;
    el.sheet.dataset.firstRun = firstRun ? '1' : '';
    if (el.sheetClose) el.sheetClose.hidden = !!firstRun;
    el.sheet.hidden = false;
    el.app.inert = true;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    if (!el.sheet) return;
    // The first-run sheet stays until a mode is picked.
    if (el.sheet.dataset.firstRun === '1' && !modeById(store.get(cfg.KEYS.mode, null))) return;
    el.sheet.hidden = true;
    el.app.inert = false;
    document.body.style.overflow = '';
  }

  /* ---------------------------------------------------------------- api --- */

  function applyMode(id) {
    if (!modeById(id)) return;
    current = id;
    store.set(cfg.KEYS.mode, id);
    paintEverything();

    if (el.sheet) {
      el.sheet.hidden = true;
      el.app.inert = false;
      document.body.style.overflow = '';
    }

    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](id); } catch (e) { /* a mode listener must not break the app */ }
    }
  }

  function challenge() {
    var a = 3 + Math.floor(Math.random() * 7);
    var b = 2 + Math.floor(Math.random() * 8);
    var plus = Math.random() < 0.5;
    return { question: a + (plus ? ' + ' : ' × ') + b + ' = ؟', answer: plus ? a + b : a * b };
  }

  function asciiDigits(value) {
    // Both Arabic digit blocks begin at a code point divisible by 16.
    return value.replace(/[٠-٩۰-۹]/g, function (digit) { return String(digit.charCodeAt(0) & 15); });
  }

  function matchesAnswer(value, expected) {
    var digits = asciiDigits(value.trim());
    return /^[0-9]+$/.test(digits) && Number(digits) === expected;
  }

  function closeLock() {
    if (!selection) return;
    var trigger = selection.trigger;
    selection = null;
    el.sheet.inert = false;
    el.lock.hidden = true;
    el.app.inert = !el.sheet.hidden;
    document.body.style.overflow = el.sheet.hidden ? '' : 'hidden';
    if (trigger) trigger.focus();
  }

  function set(id, trigger) {
    if (!modeById(id) || selection) return;
    var toolsApproved = trigger && el.rowTools.contains(trigger) &&
      !document.getElementById('tools-body').hidden && App.tools.isUnlocked();
    if (current !== 'kids' || id === 'kids' || toolsApproved) {
      applyMode(id);
      return;
    }
    selection = { id: id, trigger: trigger, challenge: challenge() };
    el.question.textContent = selection.challenge.question;
    el.answer.value = '';
    el.error.hidden = true;
    if (!el.sheet.hidden) el.sheet.inert = true;
    el.app.inert = true;
    el.lock.hidden = false;
    document.body.style.overflow = 'hidden';
    el.answer.focus();
  }

  App.modes = {

    init: function () {
      el.tag       = $('mode-tag');
      el.rowHome   = $('mode-row');
      el.rowTools  = $('mode-row-tools');
      el.pick      = $('mode-pick');
      el.sheet     = $('mode-sheet');
      el.sheetClose = $('mode-sheet-close');
      el.hint      = $('mode-hint');
      el.app       = document.querySelector('.app');
      el.lock      = $('mode-lock');
      el.question  = $('mode-lock-question');
      el.answer    = $('mode-lock-answer');
      el.error     = $('mode-lock-error');
      $('mode-lock-close').addEventListener('click', closeLock);
      $('mode-lock-backdrop').addEventListener('click', closeLock);
      $('mode-lock-form').addEventListener('submit', function (event) {
        event.preventDefault();
        if (!selection) return;
        if (!matchesAnswer(el.answer.value, selection.challenge.answer)) {
          el.error.hidden = false;
          el.answer.select();
          return;
        }
        var id = selection.id;
        closeLock();
        applyMode(id);
      });
      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') return;
        if (selection) closeLock();
        else if (!el.sheet.hidden) closeSheet();
      });

      buildRows();

      var saved = store.get(cfg.KEYS.mode, null);
      current = modeById(saved) ? saved : 'general';
      paintEverything();

      // Tapping a mode button anywhere.
      var scopes = [el.rowHome, el.rowTools, el.pick];
      for (var s = 0; s < scopes.length; s++) {
        if (!scopes[s]) continue;
        scopes[s].addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-mode]') : null;
          if (!button) return;
          set(button.getAttribute('data-mode'), button);
        });
      }

      if (el.sheetClose) el.sheetClose.addEventListener('click', closeSheet);
      var backdrop = $('mode-backdrop');
      if (backdrop) backdrop.addEventListener('click', closeSheet);

      // Give the default theme and the rest of boot a frame to paint before
      // the first-run sheet brings in its backdrop.
      if (!modeById(saved)) requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (!modeById(store.get(cfg.KEYS.mode, null))) openSheet(true);
        });
      });
    },

    /* Reopen the picker without making it mandatory for an existing mode. */
    ask: function () { openSheet(!modeById(store.get(cfg.KEYS.mode, null))); },

    get: function () { return current; },
    challenge: challenge,
    asciiDigits: asciiDigits,
    matchesAnswer: matchesAnswer,
    isKids: function () { return current === 'kids'; },
    isScholar: function () { return current === 'scholar'; },
    name: function () { var m = modeById(current); return m ? m.name : ''; },

    /* Anything that shows mode-specific content registers here. */
    onChange: function (fn) { listeners.push(fn); }
  };
})();
