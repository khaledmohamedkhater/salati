/* ==========================================================================
   names.js — the 99 names of Allah, as a grid, with the meaning on tap.

   The names and their meanings are bundled in js/data/names.js, so this
   section never touches the network. Tapping a name opens a small sheet
   with the meaning underneath it.
   ========================================================================== */

(function () {
  'use strict';

  var data = App.data.names;
  var el = {};

  function $(id) { return document.getElementById(id); }

  function renderGrid() {
    if (!el.grid) return;
    var html = '';
    for (var i = 0; i < data.list.length; i++) {
      var name = data.list[i];
      html += '<button class="name-card" type="button" data-n="' + name.n + '">' +
                '<span class="name-num">' + name.n + '</span>' +
                '<span class="name-text">' + name.name + '</span>' +
              '</button>';
    }
    el.grid.innerHTML = html;
  }

  function openName(n) {
    var found = null;
    for (var i = 0; i < data.list.length; i++) {
      if (data.list[i].n === n) { found = data.list[i]; break; }
    }
    if (!found || !el.sheet) return;

    if (el.sheetTitle) el.sheetTitle.textContent = found.name;
    if (el.sheetNum) el.sheetNum.textContent = 'الاسم رقم ' + found.n + ' من 99';
    if (el.sheetMeaning) el.sheetMeaning.textContent = found.meaning;
    el.sheet.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    if (!el.sheet) return;
    el.sheet.hidden = true;
    document.body.style.overflow = '';
  }

  function wire() {
    if (el.grid) {
      el.grid.addEventListener('click', function (event) {
        var card = event.target.closest ? event.target.closest('[data-n]') : null;
        if (!card) return;
        openName(parseInt(card.getAttribute('data-n'), 10));
      });
    }

    if (el.sheet) {
      var closers = el.sheet.querySelectorAll('[data-close]');
      for (var i = 0; i < closers.length; i++) {
        closers[i].addEventListener('click', closeSheet);
      }
    }
  }

  App.names = {

    init: function () {
      el.grid        = $('names-grid');
      el.sheet       = $('name-sheet');
      el.sheetTitle  = $('name-sheet-title');
      el.sheetNum    = $('name-sheet-num');
      el.sheetMeaning = $('name-sheet-meaning');
      renderGrid();
      wire();
    },

    onShow: function () {
      closeSheet();
    }
  };
})();
