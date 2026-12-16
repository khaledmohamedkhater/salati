/* ==========================================================================
   library.js — the library tab (المكتبة والمعرفة).

   The list of entries changes with the mode, but nothing is hidden away:
     general : the 99 names, the adhkar, short seerah stories
     kids    : prophets' stories, written nasheeds, letter cards, colouring
     scholar : tafsir comparison, the 40 Nawawi hadiths
   The 99 names and the adhkar stay reachable in every mode.

   Everything is drawn from the bundled files in js/data, so this tab works
   with no network at all.
   ========================================================================== */

(function () {
  'use strict';

  var stories = App.data.stories;
  var kidsData = App.data.kids;
  var nawawi = App.data.nawawi;

  var el = {};
  var currentView = '';

  function $(id) { return document.getElementById(id); }

  /* The little icons on the cards. All simple line drawings. */
  var ICONS = {
    names: '<path d="M12 3.5l2.2 5.4 5.8.5-4.4 3.8 1.3 5.7L12 16l-4.9 2.9 1.3-5.7-4.4-3.8 5.8-.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    beads: '<circle cx="12" cy="5" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="18.5" cy="9.5" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="16" cy="17" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="17" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="5.5" cy="9.5" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    story: '<path d="M4 5.5h7.5v13H4zM12.5 5.5H20v13h-7.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    star: '<path d="M12 3.5l2.6 6.3 6.9.6-5.2 4.5 1.6 6.7L12 18l-5.9 3.6 1.6-6.7-5.2-4.5 6.9-.6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    note: '<circle cx="8" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="18" cy="15" r="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M11 17V6l9-2v11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    letters: '<path d="M4 6h16M4 12h10M4 18h13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    brush: '<path d="M5 19c3 0 4-2 4-4 0-1.6 1.4-3 3-3 2 0 5-3 5-6-4 0-7 1-8 3-1 2-1 3-3 4s-3 3-1 6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    tafsir: '<path d="M4 5.5h6.2a1.8 1.8 0 0 1 1.8 1.8V19a2.6 2.6 0 0 0-2.6-2.2H4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M20 5.5h-6.2A1.8 1.8 0 0 0 12 7.3V19a2.6 2.6 0 0 1 2.6-2.2H20z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    hadith: '<path d="M6 4h9l4 4v12H6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M9 11h7M9 15h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'
  };

  function card(id, icon, title, sub) {
    return '<button class="lib-card" type="button" data-view="' + id + '">' +
             '<span class="lib-icon"><svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[icon] || '') + '</svg></span>' +
             '<span class="lib-main"><span class="lib-title">' + title + '</span>' +
             '<span class="lib-sub">' + sub + '</span></span>' +
           '</button>';
  }

  /* ------------------------------------------------------------ the list --- */

  function entries(mode) {
    var list = [];

    if (mode === 'kids') {
      list.push(['kids-prophets', 'story', 'قصص الأنبياء', 'قصص قصيرة من القرآن مع آياتها']);
      list.push(['kids-nasheed', 'note', 'أناشيد وأذكار', 'مكتوبة بلا صوت، بمراجعها']);
      list.push(['kids-cards', 'letters', 'بطاقات الحروف', '٢٨ حرفًا مع كلمة وصورة']);
      list.push(['kids-colour', 'brush', 'رسومات للتلوين', 'أشكال بسيطة للطباعة والتلوين']);
      list.push(['names', 'names', 'أسماء الله الحسنى', '٩٩ اسمًا مع معانيها']);
      list.push(['adhkar', 'beads', 'الأذكار والسبحة', 'أذكار الصباح والمساء والنوم']);
      return list;
    }

    if (mode === 'scholar') {
      list.push(['tafsir', 'tafsir', 'مقارنة التفاسير', 'ابن كثير والطبري والسعدي جنبًا إلى جنب']);
      list.push(['nawawi', 'hadith', 'الأربعون النووية', 'النص العربي ومعناه، ٤٢ حديثًا']);
      list.push(['names', 'names', 'أسماء الله الحسنى', '٩٩ اسمًا مع معانيها']);
      list.push(['adhkar', 'beads', 'الأذكار والسبحة', 'حصن المسلم كاملًا داخل التطبيق']);
      list.push(['seerah', 'story', 'قصص من السيرة', 'خمس قصص قصيرة مع آياتها']);
      return list;
    }

    list.push(['names', 'names', 'أسماء الله الحسنى', '٩٩ اسمًا مع معانيها']);
    list.push(['adhkar', 'beads', 'الأذكار والسبحة', 'أذكار الصباح والمساء والنوم']);
    list.push(['seerah', 'story', 'قصص من السيرة', 'خمس قصص قصيرة مع آياتها']);
    return list;
  }

  function paintHome() {
    var mode = App.modes.get();
    var list = entries(mode);
    var html = '';
    for (var i = 0; i < list.length; i++) {
      html += card(list[i][0], list[i][1], list[i][2], list[i][3]);
    }
    el.grid.innerHTML = html;

    var intro = {
      general: 'مكتبتك: الأسماء الحسنى، والأذكار، وقصص من السيرة.',
      kids: 'ركن الأطفال: قصص وأناشيد وبطاقات ورسومات.',
      scholar: 'مكتبة طالب العلم: مقارنة التفاسير والأربعون النووية.'
    };
    if (el.intro) el.intro.textContent = intro[mode] || intro.general;

    if (el.source) {
      el.source.textContent = 'كل ما في هذه المكتبة محفوظ داخل التطبيق ويعمل بدون إنترنت.';
    }

    el.home.hidden = false;
    el.detail.hidden = true;
    currentView = '';
  }

  /* ----------------------------------------------------------- the views --- */

  function verseBlock(v) {
    return '<p class="story-verse">' + v.text +
             '<span class="verse-ref">' + v.ref + '</span></p>';
  }

  function renderStories(list, withSource) {
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      html += '<article class="story-card">' +
                '<h3 class="story-title">' + s.title + '</h3>' +
                '<p class="story-text">' + s.text + '</p>';
      for (var v = 0; v < s.verses.length; v++) html += verseBlock(s.verses[v]);
      if (withSource && s.source) html += '<p class="story-source">' + s.source + '</p>';
      html += '</article>';
    }
    return html;
  }

  function renderNasheeds() {
    var html = '';
    for (var i = 0; i < kidsData.nasheeds.length; i++) {
      var n = kidsData.nasheeds[i];
      html += '<article class="nasheed-card"><h3 class="nasheed-title">' + n.title + '</h3>';
      for (var l = 0; l < n.lines.length; l++) {
        html += '<p class="nasheed-line">' + n.lines[l] + '</p>';
      }
      html += '<p class="nasheed-note">' + n.note + '</p></article>';
    }
    return html;
  }

  function renderCards() {
    var html = '<div class="kids-cards">';
    for (var i = 0; i < kidsData.cards.length; i++) {
      var c = kidsData.cards[i];
      html += '<div class="kid-card">' +
                '<span class="kid-glyph">' + c.glyph + '</span>' +
                '<span class="kid-emoji">' + c.emoji + '</span>' +
                '<span class="kid-word">' + c.word + '</span>' +
              '</div>';
    }
    return html + '</div>';
  }

  function renderColouring() {
    var html = '<div class="colour-grid">';
    for (var i = 0; i < kidsData.colouring.length; i++) {
      var c = kidsData.colouring[i];
      html += '<div class="colour-card">' + c.svg + '<span>' + c.title + '</span></div>';
    }
    return html + '</div>';
  }

  function renderNawawi() {
    var html = '<p class="taf-intro">النص العربي من كتاب «الأربعين النووية» للإمام النووي (نسخة ويكي مصدر)، ' +
               'ومع كل حديث سطر «المعنى» كتبناه باختصار لهذا التطبيق.</p>';
    for (var i = 0; i < nawawi.list.length; i++) {
      var h = nawawi.list[i];
      html += '<article class="nawawi-card">' +
                '<div class="nawawi-head"><span class="nawawi-num">' + h.n + '</span></div>' +
                '<p class="nawawi-text">' + h.text + '</p>' +
                '<p class="nawawi-meaning"><b>المعنى: </b>' + h.meaning + '</p>' +
              '</article>';
    }
    return html;
  }

  var TITLES = {
    names: ['أسماء الله الحسنى', 'اضغط على أي اسم لمعناه'],
    seerah: ['قصص من السيرة', 'مختصرة، ومع كل قصة آياتها ومرجعها'],
    'kids-prophets': ['قصص الأنبياء', 'من القرآن الكريم، لكل قصة آياتها'],
    'kids-nasheed': ['أناشيد وأذكار', 'مكتوبة، بلا صوت، ومعها مرجعها'],
    'kids-cards': ['بطاقات الحروف', '٢٨ حرفًا، لكل حرف كلمة وصورة'],
    'kids-colour': ['رسومات للتلوين', 'أشكال بسيطة، اطبعها ولوّنها'],
    nawawi: ['الأربعون النووية', '٤٢ حديثًا بالعربية مع معنى مختصر'],
    tafsir: ['مقارنة التفاسير', 'ابن كثير · الطبري · السعدي']
  };

  function openView(view) {
    if (view === 'adhkar') {
      App.showTab('adhkar');
      return;
    }

    var title = TITLES[view] || ['', ''];
    el.title.textContent = title[0];
    el.sub.textContent = title[1];
    el.home.hidden = true;
    el.detail.hidden = false;
    el.namesWrap.hidden = view !== 'names';
    el.body.innerHTML = '';

    currentView = view;
    window.scrollTo(0, 0);

    if (view === 'names') return;
    if (view === 'seerah') { el.body.innerHTML = renderStories(stories.seerah, true); return; }
    if (view === 'kids-prophets') { el.body.innerHTML = renderStories(stories.prophets, false); return; }
    if (view === 'kids-nasheed') { el.body.innerHTML = renderNasheeds(); return; }
    if (view === 'kids-cards') { el.body.innerHTML = renderCards(); return; }
    if (view === 'kids-colour') { el.body.innerHTML = renderColouring(); return; }
    if (view === 'nawawi') { el.body.innerHTML = renderNawawi(); return; }
    if (view === 'tafsir') { App.tafsir.render(el.body); return; }
  }

  App.library = {

    init: function () {
      el.home      = $('library-home');
      el.detail    = $('library-detail');
      el.grid      = $('lib-grid');
      el.intro     = $('library-intro');
      el.source    = $('library-source');
      el.title     = $('lib-title');
      el.sub       = $('lib-sub');
      el.body      = $('lib-body');
      el.namesWrap = $('lib-names-wrap');

      paintHome();

      if (el.grid) {
        el.grid.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-view]') : null;
          if (!button) return;
          openView(button.getAttribute('data-view'));
        });
      }

      var back = $('lib-back');
      if (back) back.addEventListener('click', paintHome);

      // The library content depends on the mode, so it is redrawn when it changes.
      App.modes.onChange(function () { paintHome(); });
    },

    onShow: function (again) {
      if (again && currentView) paintHome();
    },

    open: openView,
    home: paintHome,
    getView: function () { return currentView; }
  };
})();
