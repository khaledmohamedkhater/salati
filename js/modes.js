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
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    if (!el.sheet) return;
    // The first-run sheet stays until a mode is picked.
    if (el.sheet.dataset.firstRun === '1' && !store.get(cfg.KEYS.mode, null)) return;
    el.sheet.hidden = true;
    document.body.style.overflow = '';
  }

  /* ---------------------------------------------------------------- api --- */

  function set(id, silent) {
    if (!modeById(id)) return;
    current = id;
    store.set(cfg.KEYS.mode, id);
    paintEverything();

    if (el.sheet) {
      el.sheet.hidden = true;
      document.body.style.overflow = '';
    }

    if (!silent) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](id); } catch (e) { /* a mode listener must not break the app */ }
      }
    }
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
          set(button.getAttribute('data-mode'));
        });
      }

      if (el.sheetClose) el.sheetClose.addEventListener('click', closeSheet);
      var backdrop = $('mode-backdrop');
      if (backdrop) backdrop.addEventListener('click', closeSheet);

      // First open: the user must pick one before using the app.
      if (!modeById(saved)) openSheet(true);
    },

    /* Called when the first-run sheet needs to be shown again. */
    ask: function () { openSheet(true); },

    get: function () { return current; },
    isKids: function () { return current === 'kids'; },
    isScholar: function () { return current === 'scholar'; },
    name: function () { var m = modeById(current); return m ? m.name : ''; },

    /* Anything that shows mode-specific content registers here. */
    onChange: function (fn) { listeners.push(fn); }
  };
})();
