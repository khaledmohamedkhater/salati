/* ==========================================================================
   quran.js — the surah list, the reader, the tafsir, and the bookmarks.

   How it works, in short:
   - The list of the 114 surahs, the start of every juz and the start of every
     page are bundled in js/data/surahs.js, so the list never needs a network.
   - When a surah is opened we ask api.alquran.cloud for three editions at
     once: the Uthmani text, the simplified tafsir, and the reciter (whose
     answer also carries the audio link of each ayah). That one answer is
     saved in localStorage under the surah's number, so opening the same
     surah again costs nothing.
   - Tapping an ayah opens the tafsir of it. Al-Muyassar is already inside
     that saved answer, so it opens at once. The other two tafsirs are asked
     for only when you pick them, then kept for that surah too.
   - Audio is one <audio> element that is given a different link per ayah.
     While it plays, that ayah carries the .is-playing class. Every ayah has
     its own repeat count (1, 3 or 5) for memorising.
   - The reciter is chosen from a searchable list of the voices that were
     checked against the recitation library (see RECITERS in config.js). The
     link of an ayah is built from the chosen edition, so the play button,
     the small player, next/previous and the repeat all follow the choice,
     and switching voice in the middle of a surah carries on from the same
     ayah with the new voice. The choice is kept in localStorage.
   - The place the reader stopped is saved as a bookmark, and any ayah can be
     saved by hand as a mark you can come back to.
   - The font size and the night mode are saved too, so they are still there
     next time.
   - The tajweed toggle paints the same ayahs with the rules of tajweed in
     colour. The tagged text comes from quran.com, one surah at a time, and
     only when the toggle is on (see js/tajweed.js). With it off — or when the
     tagged text cannot be had — the plain Uthmani text is shown as before.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;
  var data = App.data.quran;

  var el = {};
  var audio = null;
  var scrollTimer = null;
  var readerLoad = 0;
  var renderedCount = 0;
  var ayahObserver = null;
  var CHUNK_SIZE = 12;

  var state = {
    view: 'list',      // 'list' or 'reader'
    surah: null,       // the surah currently open { n, ayahs }
    playing: -1,       // index inside surah.ayahs, -1 = nothing playing
    playsDone: 0,      // how many times the current ayah has played
    repeats: {},       // ayah index -> 1, 3 or 5
    loading: false,
    reciter: cfg.RECITER_DEFAULT,   // the chosen edition, e.g. ar.alafasy
    prefs: { size: cfg.FONT_DEFAULT, night: false, tajweed: false },
    marks: [],
    tafsir: { index: -1, edition: cfg.TAFSIRS[0].id }
  };

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------ helpers --- */

  /* ------------------------------------------------------------- reciter --- */

  /* Where an ayah sits in the whole Quran (1…6236). The audio files are named
     after that number, not after the ayah's place inside its surah. The
     running total comes from the ayah counts bundled in js/data/surahs.js, so
     it needs no network and works on a surah that was saved long ago. */
  var offsets = null;
  function globalNumber(surahNumber, ayahNumber) {
    if (!offsets) {
      offsets = {};
      var running = 0;
      for (var i = 0; i < data.surahs.length; i++) {
        offsets[data.surahs[i].n] = running;
        running += data.surahs[i].ayahs;
      }
    }
    var base = offsets[surahNumber];
    if (typeof base !== 'number') return 0;
    return base + ayahNumber;
  }

  function reciterById(id) {
    for (var i = 0; i < cfg.RECITERS.length; i++) {
      if (cfg.RECITERS[i].id === id) return cfg.RECITERS[i];
    }
    return null;
  }

  function currentReciter() {
    return reciterById(state.reciter) || cfg.RECITERS[0];
  }

  function reciterName(id) {
    var reciter = reciterById(id);
    return reciter ? reciter.ar : '';
  }

  /* The audio link of an ayah, built from the chosen reciter's edition.
     If the surah is not open yet, fall back to the link saved with the surah. */
  function audioUrl(ayah) {
    if (!ayah) return '';
    var reciter = currentReciter();
    var number = state.surah ? globalNumber(state.surah.n, ayah.n) : 0;
    if (!reciter || !number) return ayah.audio || ayah.audioAlt || '';
    return cfg.AUDIO_CDN + reciter.br + '/' + reciter.id + '/' + number + '.mp3';
  }

  function loadReciter() {
    var saved = store.get(cfg.KEYS.reciter, null);
    var id = typeof saved === 'string' ? saved : (saved && saved.id);
    if (!reciterById(id)) id = cfg.RECITER_DEFAULT;
    if (!reciterById(id)) id = cfg.RECITERS[0].id;
    state.reciter = id;
  }

  function saveReciter() {
    store.set(cfg.KEYS.reciter, { id: state.reciter, at: Date.now() });
  }

  /* Arabic is written with and without hamza, tashkeel and the alef maqsura,
     and people type a name in the middle of another word, so both the name and
     the search text are flattened before they are compared. */
  function flatten(text) {
    return String(text || '')
      .replace(/[\u0610-\u061A\u064B-\u0652\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function reciterMatches(reciter, query) {
    var q = flatten(query);
    if (!q) return true;
    var packed = q.replace(/ /g, '');
    var fields = [reciter.ar, reciter.en].concat(reciter.alt || []);
    for (var i = 0; i < fields.length; i++) {
      var field = flatten(fields[i]);
      if (field.indexOf(q) > -1) return true;
      if (packed && field.replace(/ /g, '').indexOf(packed) > -1) return true;
    }
    return false;
  }

  function renderReciterList(query) {
    if (!el.reciterList) return;
    var html = '';
    var shown = 0;
    for (var i = 0; i < cfg.RECITERS.length; i++) {
      var reciter = cfg.RECITERS[i];
      if (!reciterMatches(reciter, query)) continue;
      shown += 1;
      var isCurrent = reciter.id === state.reciter;
      html += '<button class="reciter-row' + (isCurrent ? ' is-current' : '') + '" type="button" ' +
                'role="option" aria-selected="' + (isCurrent ? 'true' : 'false') + '" ' +
                'data-reciter="' + reciter.id + '">' +
                '<span class="reciter-tick" aria-hidden="true">' + (isCurrent ? '✓' : '') + '</span>' +
                '<span class="reciter-text">' +
                  '<span class="reciter-name">' + reciter.ar + '</span>' +
                  '<span class="reciter-en" dir="ltr">' + reciter.en + '</span>' +
                '</span>' +
              '</button>';
    }
    el.reciterList.innerHTML = html;
    if (el.reciterEmpty) el.reciterEmpty.hidden = shown > 0;
  }

  /* The name shown on the button that opens the picker. */
  function paintReciter() {
    var reciter = currentReciter();
    if (el.reciterCurrent) el.reciterCurrent.textContent = reciter.ar;
    if (el.reciterBar) el.reciterBar.setAttribute('data-reciter', reciter.id);
  }

  /* Switch voice. If an ayah is playing it starts again with the new voice
     from the same ayah; the highlight and the repeat count stay where they are. */
  function setReciter(id) {
    if (!reciterById(id) || id === state.reciter) return;
    var wasPlaying = state.playing >= 0 && audio && !audio.paused;
    state.reciter = id;
    saveReciter();
    paintReciter();
    renderReciterList(el.reciterSearch ? el.reciterSearch.value : '');
    if (wasPlaying && state.surah) playAyah(state.playing, false);
  }

  /* The API sends a hidden BOM character at the start of some ayahs. */
  function clean(text) {
    return String(text || '').replace(/\uFEFF/g, '').trim();
  }

  function surahInfo(n) {
    for (var i = 0; i < data.surahs.length; i++) {
      if (data.surahs[i].n === n) return data.surahs[i];
    }
    return null;
  }

  function cacheKey(n) { return cfg.KEYS.quran + n; }

  /* -------------------------------------------------------- saved surahs --- */

  // Match only the opening phrase, with optional vowel/Quranic marks on
  // each letter. Keep the untouched original text after the prefix.
  var openingBasmala = new RegExp('^(?:' + ['بسم', '[اٱ]لله', '[اٱ]لرحمن', '[اٱ]لرحيم'].map(function (word) {
    return word.match(/\[[^\]]+\]|./gu).join('[\\p{M}\u0640]*') + '[\\p{M}\u0640]*';
  }).join('\\s+') + '|﷽)\\s+(?=\\S)', 'u');

  function readerText(text, surah, ayah) {
    var cleaned = clean(text);
    if (ayah !== 1 || surah === 1 || surah === 9) return cleaned;
    return cleaned.replace(openingBasmala, '');
  }

  /* One downloaded surah, in the shape the reader wants:
     { n, savedAt, ayahs: [{ n, text, tafsir, audio }] } */
  function normalize(json, n) {
    if (!json || json.code !== 200 || !Array.isArray(json.data) || !json.data.length) {
      throw new Error('bad-response');
    }

    var byId = {};
    for (var i = 0; i < json.data.length; i++) {
      var edition = json.data[i];
      if (edition && edition.edition && edition.edition.identifier) {
        byId[edition.edition.identifier] = edition.ayahs || [];
      }
    }

    var text = byId['quran-uthmani'] || [];
    var tafsir = byId['ar.muyassar'] || [];
    var reciter = byId['ar.alafasy'] || [];

    if (!text.length) throw new Error('bad-response');

    var ayahs = [];
    for (var j = 0; j < text.length; j++) {
      var ayah = text[j];
      var number = ayah.numberInSurah;
      var tafsirText = '';
      var audioLink = '';

      // The three lists should line up, but we check the number anyway
      // rather than trusting the order blindly.
      if (tafsir[j] && tafsir[j].numberInSurah === number) tafsirText = tafsir[j].text;
      if (reciter[j] && reciter[j].numberInSurah === number) {
        audioLink = reciter[j].audio || (reciter[j].audioSecondary && reciter[j].audioSecondary[0]) || '';
      }

      ayahs.push({
        n: number,
        text: readerText(ayah.text, n, number),
        tafsir: clean(tafsirText),
        audio: audioLink
      });
    }

    return { n: n, savedAt: Date.now(), readerTextVersion: 1, ayahs: ayahs };
  }

  /* Drop the oldest saved surahs and tafsirs when the browser has no room. */
  function pruneOldest(howMany) {
    var saved = [];
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key) continue;
        if (key.indexOf(cfg.KEYS.quran) !== 0 && key.indexOf(cfg.KEYS.tafsir) !== 0) continue;
        var value = store.get(key, null);
        saved.push({ key: key, savedAt: (value && value.savedAt) || 0 });
      }
    } catch (e) {
      return;
    }
    saved.sort(function (a, b) { return a.savedAt - b.savedAt; });
    for (var k = 0; k < howMany && k < saved.length; k++) {
      store.remove(saved[k].key);
    }
  }

  function saveSurah(surah) {
    if (store.set(cacheKey(surah.n), surah)) return;
    // Storage full: make room, then try once more.
    pruneOldest(3);
    store.set(cacheKey(surah.n), surah);
  }

  /* The surah from localStorage, or from the network. Never fakes a result:
     if both fail the promise is rejected and the screen says so in Arabic. */
  function loadSurah(n) {
    var cached = store.get(cacheKey(n), null);
    if (cached && cached.ayahs && cached.ayahs.length) {
      if (cached.readerTextVersion !== 1) {
        var first = cached.ayahs[0];
        first.text = readerText(first.text, n, first.n);
        cached.readerTextVersion = 1;
        store.set(cacheKey(n), cached);
      }
      return Promise.resolve({ surah: cached, fromCache: true });
    }

    var url = cfg.QURAN_API + '/surah/' + n + '/editions/' + cfg.QURAN_EDITIONS;
    return App.api.getJson(url, 15000).then(function (json) {
      var surah = normalize(json, n);
      saveSurah(surah);
      return { surah: surah, fromCache: false };
    });
  }

  /* -------------------------------------------------------------- tafsir --- */

  function tafsirKey(n, edition) { return cfg.KEYS.tafsir + n + '.' + edition; }

  /* A tafsir other than al-Muyassar: asked for once per surah, then kept.
     Returns { ayahs: { <ayahNumber>: "text" } }. */
  function loadTafsir(n, edition) {
    var key = tafsirKey(n, edition);
    var cached = store.get(key, null);
    if (cached && cached.ayahs) return Promise.resolve(cached.ayahs);

    var url = cfg.QURAN_API + '/surah/' + n + '/' + edition;
    return App.api.getJson(url, 15000).then(function (json) {
      if (!json || json.code !== 200 || !json.data || !Array.isArray(json.data.ayahs)) {
        throw new Error('bad-response');
      }
      var map = {};
      for (var i = 0; i < json.data.ayahs.length; i++) {
        var ayah = json.data.ayahs[i];
        map[ayah.numberInSurah] = clean(ayah.text);
      }
      var payload = { n: n, edition: edition, savedAt: Date.now(), ayahs: map };
      if (!store.set(key, payload)) {
        pruneOldest(3);
        store.set(key, payload);
      }
      return map;
    });
  }

  /* "التكرار ×3" as the button shows it. The number is wrapped so it keeps
     its own direction and the × stays where it was written. */
  function repeatButtonText(times) {
    return 'التكرار <span dir="ltr">×' + times + '</span>';
  }

  function tafsirName(edition) {
    for (var i = 0; i < cfg.TAFSIRS.length; i++) {
      if (cfg.TAFSIRS[i].id === edition) return cfg.TAFSIRS[i].ar;
    }
    return edition;
  }

  /* -------------------------------------------------- font and night mode --- */

  function loadPrefs() {
    var saved = store.get(cfg.KEYS.reader, null);
    var size = saved && parseInt(saved.size, 10);
    if (!size || size < cfg.FONT_MIN || size > cfg.FONT_MAX) size = cfg.FONT_DEFAULT;
    state.prefs = {
      size: size,
      night: !!(saved && saved.night),
      tajweed: !!(saved && saved.tajweed)
    };
  }

  function savePrefs() {
    store.set(cfg.KEYS.reader, state.prefs);
  }

  function applyPrefs() {
    var view = $('quran-reader-view');
    if (view) view.style.setProperty('--ayah-size', state.prefs.size + 'px');

    document.documentElement.classList.toggle('night', !!state.prefs.night);

    var night = $('night-toggle');
    if (night) night.setAttribute('aria-pressed', state.prefs.night ? 'true' : 'false');
    if (el.fontUp) el.fontUp.disabled = state.prefs.size >= cfg.FONT_MAX;
    if (el.fontDown) el.fontDown.disabled = state.prefs.size <= cfg.FONT_MIN;

    if (el.tjToggle) el.tjToggle.setAttribute('aria-pressed', state.prefs.tajweed ? 'true' : 'false');
    if (el.tjLegend) el.tjLegend.hidden = !state.prefs.tajweed;
    if (!state.prefs.tajweed && el.tjFallback) el.tjFallback.hidden = true;
  }

  function changeFont(direction) {
    var size = state.prefs.size + direction * cfg.FONT_STEP;
    if (size < cfg.FONT_MIN) size = cfg.FONT_MIN;
    if (size > cfg.FONT_MAX) size = cfg.FONT_MAX;
    state.prefs.size = size;
    savePrefs();
    applyPrefs();
  }

  function toggleNight() {
    state.prefs.night = !state.prefs.night;
    savePrefs();
    applyPrefs();
  }

  /* ------------------------------------------------------------ tajweed --- */

  /* The HTML of one ayah's text: plain, or coloured when the toggle is on and
     the tagged text of this surah is already saved. js/tajweed.js owns both
     the parsing and the colours; this only asks it. */
  function ayahMarkup(surah, ayah) {
    var html = App.tajweed.markup(surah.n, ayah.n, ayah.text);
    // كل كلمة تصير قابلة للضغط لتعرض معناها (js/study.js)، والتجويد يبقى كما هو.
    return (App.study && App.study.wrapWords) ? App.study.wrapWords(html) : html;
  }

  /* Repaint the text of every ayah already on the page, without touching the
     cards themselves — so the scroll position, the playing ayah, the marks
     and the tafsir all stay exactly where they are. */
  function paintTajweed() {
    if (!el.body || !state.surah) return;
    var blocks = el.body.querySelectorAll('.ayah');
    for (var i = 0; i < blocks.length; i++) {
      var index = parseInt(blocks[i].getAttribute('data-i'), 10);
      var ayah = state.surah.ayahs[index];
      var paragraph = blocks[i].querySelector('.ayah-text');
      if (!ayah || !paragraph) continue;
      paragraph.innerHTML = ayahMarkup(state.surah, ayah);
    }
  }

  /* Fetch the tagged text of the open surah, then colour it in. If it cannot
     be had, the plain text stays and a short Arabic note says so. */
  function warmTajweed(n) {
    if (!state.prefs.tajweed || !n) return;
    App.tajweed.load(n).then(function () {
      if (!state.prefs.tajweed || !state.surah || state.surah.n !== n) return;
      if (el.tjFallback) el.tjFallback.hidden = true;
      paintTajweed();
    }).catch(function () {
      if (!state.prefs.tajweed || !state.surah || state.surah.n !== n) return;
      if (el.tjFallback) el.tjFallback.hidden = false;
    });
  }

  function toggleTajweed() {
    state.prefs.tajweed = !state.prefs.tajweed;
    savePrefs();
    applyPrefs();
    paintTajweed();
    if (state.prefs.tajweed && state.surah) warmTajweed(state.surah.n);
  }

  /* ------------------------------------------------------------- legend --- */

  var flashTimer = null;

  /* Light every place of one rule in the open surah for a moment, and bring
     the first of them into view when it is off screen. */
  function flashRule(rule) {
    if (!el.body || !state.surah) return;
    var spans = el.body.querySelectorAll('.tj[data-rule="' + rule + '"]');
    if (!spans.length) {
      setStatus('لا يوجد موضع لهذا الحكم في السورة المفتوحة.');
      return;
    }
    setStatus('');
    for (var i = 0; i < spans.length; i++) spans[i].classList.add('is-flash');
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () {
      var lit = el.body.querySelectorAll('.tj.is-flash');
      for (var j = 0; j < lit.length; j++) lit[j].classList.remove('is-flash');
    }, 2000);

    var first = spans[0].getBoundingClientRect();
    if (first.top < 70 || first.bottom > window.innerHeight - 90) {
      var top = first.top + window.pageYOffset - 140;
      window.scrollTo(0, top > 0 ? top : 0);
    }
  }

  function renderLegend() {
    if (el.tjLegend) el.tjLegend.innerHTML = App.tajweed.legendHtml();
  }

  /* --------------------------------------------------------------- marks --- */

  function loadMarks() {
    var saved = store.get(cfg.KEYS.marks, []);
    state.marks = Array.isArray(saved) ? saved : [];
  }

  function saveMarks() {
    store.set(cfg.KEYS.marks, state.marks);
  }

  function markAt(surahNumber, ayahNumber) {
    for (var i = 0; i < state.marks.length; i++) {
      if (state.marks[i].s === surahNumber && state.marks[i].a === ayahNumber) return i;
    }
    return -1;
  }

  /* Save the place, or take the mark away if it is already there. */
  function toggleMark(surahNumber, ayahNumber) {
    var index = markAt(surahNumber, ayahNumber);
    if (index > -1) {
      state.marks.splice(index, 1);
      saveMarks();
      return false;
    }
    state.marks.unshift({ s: surahNumber, a: ayahNumber, at: Date.now() });
    if (state.marks.length > cfg.MARKS_MAX) state.marks.length = cfg.MARKS_MAX;
    saveMarks();
    return true;
  }

  function paintMarkButtons() {
    if (!el.body) return;
    var blocks = el.body.querySelectorAll('.ayah');
    for (var i = 0; i < blocks.length; i++) {
      var n = parseInt(blocks[i].getAttribute('data-n'), 10);
      var saved = state.surah && markAt(state.surah.n, n) > -1;
      blocks[i].classList.toggle('is-marked', !!saved);
      var button = blocks[i].querySelector('.ayah-mark');
      if (button) button.setAttribute('aria-pressed', saved ? 'true' : 'false');
    }
  }

  function renderMarks() {
    if (!el.marksList) return;
    if (!state.marks.length) {
      el.marksList.innerHTML = '<p class="marks-empty">لا توجد علامات بعد. اضغط أيقونة العلامة ' +
        'عند أي آية لتحفظ موضعها.</p>';
      return;
    }

    var html = '';
    for (var i = 0; i < state.marks.length; i++) {
      var mark = state.marks[i];
      var info = surahInfo(mark.s);
      html += '<div class="mark-row">' +
                '<button class="mark-go" type="button" data-s="' + mark.s + '" data-a="' + mark.a + '">' +
                  '<span class="mark-name">' + (info ? info.name : 'سورة ' + mark.s) + '</span>' +
                  '<span class="mark-meta">آية ' + mark.a + '</span>' +
                '</button>' +
                '<button class="mark-del" type="button" data-s="' + mark.s + '" data-a="' + mark.a +
                  '" aria-label="حذف العلامة">' +
                  '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' +
                  '</svg>' +
                '</button>' +
              '</div>';
    }
    el.marksList.innerHTML = html;
  }

  /* ---------------------------------------------------------- the list --- */

  function renderList() {
    var html = '';
    for (var i = 0; i < data.surahs.length; i++) {
      var s = data.surahs[i];
      html += '<li>' +
                '<button class="surah-row" type="button" data-surah="' + s.n + '">' +
                  '<span class="surah-num">' + s.n + '</span>' +
                  '<span class="surah-main">' +
                    '<span class="surah-name">' + s.name + '</span>' +
                    '<span class="surah-meta">' + s.type + ' · ' + s.ayahs + ' آية</span>' +
                  '</span>' +
                  '<svg class="surah-chev" viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" ' +
                    'stroke-linecap="round" stroke-linejoin="round"/>' +
                  '</svg>' +
                '</button>' +
              '</li>';
    }
    if (el.list) el.list.innerHTML = html;
    paintBookmark();
    // الحفظ والتسميع يرسم شريط تقدّمه الصغير داخل كل سورة عمل عليها المستخدم.
    if (App.hifz && App.hifz.paintList) App.hifz.paintList(el.list);
  }

  /* The "continue reading" card, drawn from the saved bookmark. */
  function paintBookmark() {
    var card = el.resume;
    if (!card) return;
    var mark = store.get(cfg.KEYS.bookmark, null);
    if (!mark || !mark.surah) {
      card.hidden = true;
      return;
    }
    var info = surahInfo(mark.surah);
    if (!info) {
      card.hidden = true;
      return;
    }
    if (el.resumeName) el.resumeName.textContent = info.name + ' · آية ' + (mark.ayah || 1);
    card.hidden = false;
    card.setAttribute('data-surah', String(mark.surah));
    card.setAttribute('data-ayah', String(mark.ayah || 1));
  }

  function saveBookmark(surahNumber, ayahNumber) {
    var info = surahInfo(surahNumber);
    if (!info) return;
    store.set(cfg.KEYS.bookmark, {
      surah: surahNumber,
      ayah: ayahNumber || 1,
      at: Date.now()
    });
  }

  /* ---------------------------------------------------------- the views --- */

  function showList() {
    state.view = 'list';
    readerLoad++;
    state.loading = false;
    clearTimeout(scrollTimer);
    if (ayahObserver) ayahObserver.disconnect();
    stopAudio();
    if (el.listView) el.listView.hidden = false;
    if (el.readerView) el.readerView.hidden = true;
    if (el.player) el.player.hidden = true;
    paintBookmark();
  }

  function showReader() {
    state.view = 'reader';
    if (el.listView) el.listView.hidden = true;
    if (el.readerView) el.readerView.hidden = false;
    // مقارنة التفاسير (ابن كثير والطبري والسعدي) تظهر في وضع طالب العلم فقط.
    if (el.compare) el.compare.hidden = !App.modes.isScholar();
  }

  function setStatus(text) {
    if (!el.status) return;
    el.status.textContent = text || '';
    el.status.hidden = !text;
  }

  /* Open one surah and, when asked, jump to a certain ayah inside it. */
  function openSurah(n, ayah) {
    var info = surahInfo(n);
    if (!info) return;

    var load = ++readerLoad;
    clearTimeout(scrollTimer);
    if (ayahObserver) ayahObserver.disconnect();
    if (App.study && App.study.onSurahOpen) App.study.onSurahOpen();
    renderedCount = 0;
    stopAudio();
    state.surah = null;
    showReader();
    setStatus('');
    if (el.title) el.title.textContent = info.full;
    if (el.meta) el.meta.textContent = info.type + ' · ' + info.ayahs + ' آية · السورة ' + info.n;
    if (el.body) el.body.innerHTML = '';
    if (el.basmala) el.basmala.hidden = !info.b;   // every surah except 1 and 9
    if (el.tail) el.tail.hidden = true;
    if (el.more) el.more.hidden = true;
    if (el.foot) el.foot.hidden = true;
    if (el.retry) el.retry.hidden = true;
    if (el.tjFallback) el.tjFallback.hidden = true;

    window.scrollTo(0, 0);
    setStatus('جارٍ تحميل السورة…');
    state.loading = true;

    loadSurah(n).then(function (result) {
      if (load !== readerLoad) return;
      state.loading = false;
      state.surah = result.surah;
      setStatus('');
      appendAyahs(CHUNK_SIZE);
      warmTajweed(n);
      saveBookmark(n, ayah || 1);
      if (App.wird) App.wird.markQuran();
      if (el.compare) el.compare.setAttribute('data-surah', String(n));
      if (ayah && ayah > 1) scrollToAyah(ayah, true);
    }).catch(function () {
      if (load !== readerLoad) return;
      state.loading = false;
      state.surah = null;
      if (el.body) el.body.innerHTML = '';
      if (el.basmala) el.basmala.hidden = true;   // nothing was read, show nothing
      setStatus('تعذّر تحميل السورة. تأكد من اتصال الإنترنت ثم أعد المحاولة.');
      if (el.retry) {
        el.retry.hidden = false;
        el.retry.setAttribute('data-surah', String(n));
      }
    });
  }

  /* One block per ayah: the number, the small controls, the Uthmani text,
     then the tafsir underneath. Tapping the block opens the tafsir. */
  function appendAyahs(through) {
    var surah = state.surah;
    if (!el.body || !surah) return;
    var limit = Math.min(through, surah.ayahs.length);
    if (limit <= renderedCount) return;
    var html = '';
    for (var i = renderedCount; i < limit; i++) {
      var a = surah.ayahs[i];
      var times = state.repeats[i] || 1;
      var marked = markAt(surah.n, a.n) > -1;
      var playing = state.playing === i;
      html += '<article class="ayah' + (marked ? ' is-marked' : '') + (playing ? ' is-playing' : '') + '" id="ayah-' + a.n + '" data-i="' + i + '" data-n="' + a.n + '">' +
                '<div class="ayah-head">' +
                  '<span class="ayah-num">' + a.n + '</span>' +
                  '<div class="ayah-actions">' +
                    '<button class="ayah-btn ayah-repeat" type="button" data-rep="' + i + '" dir="ltr" ' +
                      'aria-label="تكرار الآية ' + times + ' مرة">' +
                      '×' + times +
                    '</button>' +
                    '<button class="ayah-btn ayah-mark" type="button" data-mark="' + i + '" ' +
                      'aria-label="حفظ علامة عند هذه الآية" aria-pressed="' + marked + '">' +
                      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                        '<path d="M7 4h10v16l-5-3.6L7 20z" fill="none" stroke="currentColor" ' +
                        'stroke-width="1.7" stroke-linejoin="round"/>' +
                      '</svg>' +
                    '</button>' +
                    '<button class="ayah-play" type="button" data-play="' + i + '" ' +
                      'aria-label="تشغيل الآية ' + a.n + '" aria-pressed="' + playing + '">' +
                      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                        '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>' +
                      '</svg>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
                '<p class="ayah-text">' + ayahMarkup(surah, a) + '</p>' +
                (a.tafsir ? '<p class="ayah-tafsir">' + a.tafsir + '</p>' : '') +
                '<div class="sim-slot" data-sim-s="' + surah.n + '" data-sim-a="' + a.n + '"></div>' +
              '</article>';
    }
    el.body.insertAdjacentHTML('beforeend', html);
    renderedCount = limit;
    // المتشابهات تُطلب للآية التي يصل إليها القارئ فقط (js/study.js).
    if (App.study && App.study.observe) App.study.observe(el.body);

    var more = renderedCount < surah.ayahs.length;
    if (ayahObserver) {
      ayahObserver.disconnect();
      ayahObserver.takeRecords();
    }
    if (el.tail) {
      el.tail.hidden = !more || !ayahObserver;
      if (!el.tail.hidden) ayahObserver.observe(el.tail);
    }
    if (el.more) el.more.hidden = !more || !!ayahObserver;
    if (more) return;

    // A quiet "next surah" button at the end of the surah.
    if (el.foot) {
      var next = surahInfo(surah.n + 1);
      if (next) {
        el.foot.hidden = false;
        el.foot.innerHTML = '<button class="btn btn-ghost btn-small" type="button" ' +
          'data-surah="' + next.n + '">السورة التالية: ' + next.name + '</button>';
      } else {
        el.foot.hidden = true;
      }
    }
  }

  function scrollToAyah(ayahNumber, flash) {
    var node = document.getElementById('ayah-' + ayahNumber);
    if (!node && state.surah) {
      // Page/juz and bookmark jumps can land past the loaded scroll chunks.
      var index = state.surah.ayahs.findIndex(function (ayah) { return ayah.n === ayahNumber; });
      if (index < 0) return;
      appendAyahs(Math.ceil((index + 1) / CHUNK_SIZE) * CHUNK_SIZE);
      node = document.getElementById('ayah-' + ayahNumber);
    }
    if (!node || !node.getClientRects().length) return;
    var top = node.getBoundingClientRect().top + window.pageYOffset - 70;
    window.scrollTo(0, top > 0 ? top : 0);
    if (flash) {
      node.classList.add('is-target');
      setTimeout(function () { node.classList.remove('is-target'); }, 1600);
    }
  }

  /* ------------------------------------------------------------- audio --- */

  function repeatOf(index) {
    return state.repeats[index] || 1;
  }

  function cycleRepeat(index) {
    var list = cfg.REPEATS;
    var at = list.indexOf(repeatOf(index));
    var next = list[(at + 1) % list.length];
    state.repeats[index] = next;
    return next;
  }

  /* Load a file into a throwaway element just to see whether it exists.
     Used only after a failure, to tell "this voice has no recording of this
     ayah" apart from "the network is down". */
  function probeAudio(url) {
    return new Promise(function (resolve) {
      var probe = new Audio();
      var settled = false;
      var timer = setTimeout(function () { finish(false); }, 6000);
      function finish(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        probe.removeAttribute('src');
        resolve(ok);
      }
      probe.preload = 'auto';
      probe.addEventListener('loadedmetadata', function () { finish(true); });
      probe.addEventListener('canplay', function () { finish(true); });
      probe.addEventListener('error', function () { finish(false); });
      probe.src = url;
    });
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'none';

    audio.addEventListener('ended', function () {
      var index = state.playing;
      if (index < 0) return;

      // Still inside this ayah's repeat count: play it again from the start.
      if (state.playsDone < repeatOf(index)) {
        state.playsDone += 1;
        audio.currentTime = 0;
        audio.play().catch(function () { /* handled by the play button */ });
        return;
      }

      var next = index + 1;
      if (state.surah && next < state.surah.ayahs.length) {
        playAyah(next, true);
      } else {
        stopAudio();
      }
    });

    audio.addEventListener('error', function () {
      // A broken link or no network: say it, do not pretend it played.
      var index = state.playing;
      var ayah = state.surah && index >= 0 ? state.surah.ayahs[index] : null;
      stopAudio();

      var networkMessage = 'تعذّر تشغيل التلاوة. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.';
      if (!ayah) {
        setStatus(networkMessage);
        return;
      }
      if (!navigator.onLine) {
        setStatus(networkMessage);
        return;
      }

      // The library does not carry every ayah in every voice. Ask two files:
      // the one that just failed, and a file that is known to be there. If the
      // known one loads and this one does not, this voice has no recording.
      var failed = audioUrl(ayah);
      var control = cfg.AUDIO_CDN + cfg.RECITERS[0].br + '/' + cfg.RECITERS[0].id + '/1.mp3';
      Promise.all([probeAudio(failed), probeAudio(control)]).then(function (out) {
        if (!out[0] && out[1]) {
          setStatus('لا يوجد تسجيل لهذه الآية (' + ayah.n + ') بصوت ' + reciterName(state.reciter) +
            '. اختر قارئًا آخر من زر القارئ أعلى السورة.');
        } else {
          setStatus(networkMessage);
        }
      });
    });

    return audio;
  }

  function paintPlaying() {
    if (el.body) {
      var blocks = el.body.querySelectorAll('.ayah');
      for (var i = 0; i < blocks.length; i++) {
        var isPlaying = parseInt(blocks[i].getAttribute('data-i'), 10) === state.playing;
        blocks[i].classList.toggle('is-playing', isPlaying);
        var button = blocks[i].querySelector('.ayah-play');
        if (button) button.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
      }
    }

    // While the player is on screen the reader keeps room for it at the end.
    var readerView = $('quran-reader-view');
    if (readerView) {
      readerView.classList.toggle('is-playing-audio', state.playing >= 0 && !!state.surah);
    }

    if (el.player) {
      el.player.hidden = state.playing < 0 || !state.surah;
      if (el.playerLabel) {
        var ayah = state.surah && state.surah.ayahs[state.playing];
        var times = state.playing >= 0 ? repeatOf(state.playing) : 1;
        el.playerLabel.textContent = ayah ? ('الآية ' + ayah.n + (times > 1 ? ' · ×' + times : '')) : '';
      }
      if (el.playerRepeat) el.playerRepeat.textContent = '×' + (state.playing >= 0 ? repeatOf(state.playing) : 1);
      if (el.playerPlay) {
        var paused = !audio || audio.paused;
        var icon = el.playerPlay.querySelector('path');
        el.playerPlay.classList.toggle('is-paused', paused);
        el.playerPlay.setAttribute('aria-label', paused ? 'تشغيل' : 'إيقاف مؤقت');
        if (icon) {
          icon.setAttribute('d', paused
            ? 'M8 5.5v13l11-6.5z'
            : 'M8 5.5h3.4v13H8zM12.6 5.5H16v13h-3.4z');
        }
      }
    }

    if (state.tafsir.index > -1 && !$('tafsir-sheet').hidden) {
      if (el.tafsirRepeat) el.tafsirRepeat.innerHTML = repeatButtonText(repeatOf(state.tafsir.index));
    }
  }

  function playAyah(index, autoScroll) {
    if (!state.surah) return;
    var ayah = state.surah.ayahs[index];
    if (!ayah) return;

    var link = audioUrl(ayah);
    if (!link) {
      setStatus('لا يوجد تسجيل لهذه الآية بصوت ' + reciterName(state.reciter) +
        '. اختر قارئًا آخر من زر القارئ أعلى السورة.');
      return;
    }

    var player = ensureAudio();
    setStatus('');

    if (state.playing !== index || player.src !== link) {
      player.src = link;
    }

    state.playsDone = 1;
    var promise = player.play();
    if (promise && promise.catch) {
      promise.catch(function () {
        // Blocked by the browser, or the file could not be fetched.
        setStatus('تعذّر تشغيل التلاوة. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.');
        state.playing = -1;
        paintPlaying();
      });
    }

    state.playing = index;
    paintPlaying();

    if (autoScroll) scrollToAyah(ayah.n, false);
  }

  function togglePlay(index) {
    if (state.playing === index && audio && !audio.paused) {
      audio.pause();
      paintPlaying();
      return;
    }
    if (state.playing === index && audio && audio.paused && audio.currentTime > 0) {
      audio.play().catch(function () { /* handled above */ });
      paintPlaying();
      return;
    }
    playAyah(index, false);
  }

  function stopAudio() {
    state.playing = -1;
    state.playsDone = 0;
    if (audio) {
      try { audio.pause(); } catch (e) { /* ignore */ }
    }
    paintPlaying();
  }

  /* ------------------------------------------------------- the tafsir sheet */

  function renderTafsirSeg() {
    if (!el.tafsirSeg) return;
    var html = '';
    for (var i = 0; i < cfg.TAFSIRS.length; i++) {
      var tafsir = cfg.TAFSIRS[i];
      html += '<button class="seg-btn' + (tafsir.id === state.tafsir.edition ? ' is-active' : '') +
        '" type="button" data-tafsir="' + tafsir.id + '">' + tafsir.ar + '</button>';
    }
    el.tafsirSeg.innerHTML = html;
  }

  function openTafsir(index) {
    if (!state.surah) return;
    var ayah = state.surah.ayahs[index];
    if (!ayah) return;

    state.tafsir.index = index;
    var info = surahInfo(state.surah.n);

    if (el.tafsirTitle) el.tafsirTitle.textContent = 'التفسير';
    if (el.tafsirSub) {
      el.tafsirSub.textContent = (info ? info.name : '') + ' · الآية ' + ayah.n;
    }
    if (el.tafsirAyah) el.tafsirAyah.textContent = ayah.text;

    renderTafsirSeg();
    paintTafsir(state.tafsir.edition);

    if (el.tafsirMark) {
      var saved = markAt(state.surah.n, ayah.n) > -1;
      el.tafsirMark.textContent = saved ? 'إزالة العلامة' : 'حفظ علامة';
    }
    if (el.tafsirRepeat) el.tafsirRepeat.innerHTML = repeatButtonText(repeatOf(index));

    el.tafsirHint.hidden = true;
    openSheet(el.tafsirSheet);
    el.tafsirCard.scrollTop = 0;
    updateTafsirHint();
  }

  /* Fill the sheet with one tafsir: from the saved surah when it is
     al-Muyassar, from the network (once) for the others. */
  function paintTafsir(edition) {
    if (!el.tafsirBody) return;
    var index = state.tafsir.index;
    var ayah = state.surah && state.surah.ayahs[index];
    if (!ayah) return;

    state.tafsir.edition = edition;
    renderTafsirSeg();

    if (el.tafsirNote) {
      el.tafsirNote.textContent = edition === 'ar.muyassar'
        ? 'تفسير ميسّر مختصر للآية، وليس ترجمة حرفية لها. المصدر: التفسير الميسر عبر api.alquran.cloud.'
        : 'تفسير ' + tafsirName(edition) + '، منقول كما هو من api.alquran.cloud. ارجع إلى الأصل عند الحاجة.';
    }

    if (edition === 'ar.muyassar') {
      el.tafsirBody.textContent = ayah.tafsir || 'لا يوجد تفسير محفوظ لهذه الآية.';
      updateTafsirHint();
      return;
    }

    el.tafsirBody.textContent = 'جارٍ تحميل التفسير…';
    var surah = state.surah;
    loadTafsir(surah.n, edition).then(function (map) {
      // The reader may have moved on while this was loading.
      if (state.tafsir.edition !== edition || state.tafsir.index !== index || state.surah !== surah) return;
      el.tafsirBody.textContent = map[ayah.n] || 'لا يوجد نص لهذا التفسير عند هذه الآية.';
      updateTafsirHint();
    }).catch(function () {
      if (state.tafsir.edition !== edition || state.tafsir.index !== index || state.surah !== surah) return;
      el.tafsirBody.textContent = 'تعذّر تحميل هذا التفسير. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.';
      updateTafsirHint();
    });
  }

  function updateTafsirHint() {
    if (el.tafsirSheet.hidden) return;
    var card = el.tafsirCard;
    var hint = el.tafsirHint;
    // Leave its height in the scroll layout until the sheet is reopened, so
    // hiding the cue never shifts the last line while the reader is there.
    if (hint.hidden && card.scrollHeight > card.clientHeight + 2) hint.hidden = false;
    hint.classList.toggle('is-at-end', card.scrollHeight - card.clientHeight - card.scrollTop <= 2);
  }

  /* ------------------------------------------------------------ scroll --- */

  /* While reading, the ayah nearest the top of the screen is the bookmark. */
  function onScroll() {
    if (state.view !== 'reader' || !state.surah || !$('panel-quran').classList.contains('is-active')) return;
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      if (state.view !== 'reader' || !state.surah || !$('panel-quran').classList.contains('is-active')) return;
      var blocks = el.body.children;
      // The cards are in document order. Find the top one without measuring every ayah.
      var lo = 0, hi = blocks.length;
      while (lo < hi) {
        var mid = (lo + hi) >>> 1;
        if (blocks[mid].getBoundingClientRect().bottom > 80) hi = mid;
        else lo = mid + 1;
      }
      var best = blocks[lo] || blocks[blocks.length - 1];
      if (best) saveBookmark(state.surah.n, Number(best.dataset.n));
    }, 500);
  }

  /* ------------------------------------------------------------- sheets --- */

  function openSheet(sheet) {
    if (!sheet) return;
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet(sheet) {
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    document.body.style.overflow = '';
  }

  function renderJuz() {
    if (!el.juzGrid) return;
    var html = '';
    for (var i = 0; i < data.juz.length; i++) {
      var juz = data.juz[i];
      var info = surahInfo(juz.s);
      html += '<button class="pick-btn" type="button" data-juz="' + juz.j + '">' +
                '<span class="pick-num">' + juz.j + '</span>' +
                '<span class="pick-meta">' + (info ? info.name : '') + ' · ' + juz.a + '</span>' +
              '</button>';
    }
    el.juzGrid.innerHTML = html;
  }

  function goToPage(page) {
    if (!(page >= 1 && page <= data.pages.length)) return false;
    var start = data.pages[page - 1];
    openSurah(start[0], start[1]);
    return true;
  }

  /* --------------------------------------------------------------- init --- */

  function cacheDom() {
    el.panel        = $('panel-quran');
    el.listView     = $('quran-list-view');
    el.readerView   = $('quran-reader-view');
    el.list         = $('surah-list');
    el.resume       = $('quran-resume');
    el.resumeName   = $('resume-name');
    el.title        = $('reader-title');
    el.meta         = $('reader-meta');
    el.status       = $('reader-status');
    el.basmala      = $('reader-basmala');
    el.body         = $('reader-body');
    el.tail         = $('reader-tail');
    el.more         = $('reader-more');
    el.foot         = $('reader-foot');
    el.retry        = $('reader-retry');
    el.player       = $('reader-player');
    el.playerLabel  = $('player-label');
    el.playerPlay   = $('player-play');
    el.playerRepeat = $('player-repeat');
    el.compare      = $('reader-compare');
    el.fontUp       = $('font-up');
    el.fontDown     = $('font-down');
    el.tjToggle     = $('tj-toggle');
    el.tjLegend     = $('tj-legend');
    el.tjFallback   = $('tj-fallback');
    el.juzSheet     = $('juz-sheet');
    el.juzGrid      = $('juz-grid');
    el.pageSheet    = $('page-sheet');
    el.pageInput    = $('page-input');
    el.pageErr      = $('page-err');
    el.tafsirSheet  = $('tafsir-sheet');
    el.tafsirCard   = el.tafsirSheet.querySelector('.sheet-card');
    el.tafsirHint   = $('tafsir-scroll-hint');
    el.tafsirSeg    = $('tafsir-seg');
    el.tafsirTitle  = $('tafsir-title');
    el.tafsirSub    = $('tafsir-sub');
    el.tafsirAyah   = $('tafsir-ayah');
    el.tafsirBody   = $('tafsir-body');
    el.tafsirNote   = $('tafsir-note');
    el.tafsirPlay   = $('tafsir-play');
    el.tafsirRepeat = $('tafsir-repeat');
    el.tafsirMark   = $('tafsir-mark');
    el.marksSheet   = $('marks-sheet');
    el.marksList    = $('marks-list');
    el.reciterBar     = $('reciter-open');
    el.reciterCurrent = $('reciter-current');
    el.reciterSheet   = $('reciter-sheet');
    el.reciterSearch  = $('reciter-search');
    el.reciterClear   = $('reciter-search-clear');
    el.reciterList    = $('reciter-list');
    el.reciterEmpty   = $('reciter-empty');
  }

  function wire() {
    if (el.list) {
      el.list.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('.surah-row') : null;
        if (!button) return;
        var n = parseInt(button.getAttribute('data-surah'), 10);
        if (n) openSurah(n, 1);
      });
    }

    if (el.resume) {
      el.resume.addEventListener('click', function () {
        var n = parseInt(el.resume.getAttribute('data-surah'), 10);
        var a = parseInt(el.resume.getAttribute('data-ayah'), 10);
        if (n) openSurah(n, a || 1);
      });
    }

    // --- one listener for everything inside the ayah list ---
    if (el.body) {
      el.body.addEventListener('click', function (event) {
        var target = event.target;
        var closest = function (selector) {
          return target.closest ? target.closest(selector) : null;
        };

        // كلمة ← معناها، صف متشابه ← الانتقال إليه. التفسير لا يُفتح فوقهما.
        if (App.study && App.study.handleClick && App.study.handleClick(target)) return;

        var play = closest('.ayah-play');
        if (play) {
          var index = parseInt(play.getAttribute('data-play'), 10);
          if (!isNaN(index)) togglePlay(index);
          return;
        }

        var repeat = closest('.ayah-repeat');
        if (repeat) {
          var r = parseInt(repeat.getAttribute('data-rep'), 10);
          if (!isNaN(r)) {
            repeat.textContent = '×' + cycleRepeat(r);
            repeat.setAttribute('aria-label', 'تكرار الآية ' + repeatOf(r) + ' مرة');
            paintPlaying();
          }
          return;
        }

        var mark = closest('.ayah-mark');
        if (mark) {
          var m = parseInt(mark.getAttribute('data-mark'), 10);
          if (!isNaN(m) && state.surah) {
            var ayah = state.surah.ayahs[m];
            toggleMark(state.surah.n, ayah.n);
            paintMarkButtons();
            renderMarks();
          }
          return;
        }

        // Anything else in the block: open the tafsir of that ayah.
        var block = closest('.ayah');
        if (block) {
          var at = parseInt(block.getAttribute('data-i'), 10);
          if (!isNaN(at)) openTafsir(at);
        }
      });
    }

    if (el.foot) {
      el.foot.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-surah]') : null;
        if (!button) return;
        var n = parseInt(button.getAttribute('data-surah'), 10);
        if (n) openSurah(n, 1);
      });
    }

    var back = $('reader-back');
    if (back) back.addEventListener('click', showList);

    if (el.compare) {
      el.compare.addEventListener('click', function () {
        var n = parseInt(el.compare.getAttribute('data-surah'), 10);
        var mark = store.get(cfg.KEYS.bookmark, null);
        var at = (mark && mark.surah === n && mark.ayah) ? mark.ayah : 1;
        App.tafsir.open(n + ':' + at);
      });
    }

    if (el.retry) {
      el.retry.addEventListener('click', function () {
        var n = parseInt(el.retry.getAttribute('data-surah'), 10);
        el.retry.hidden = true;
        if (n) openSurah(n, 1);
      });
    }

    // --- font size and night mode ---
    if (el.fontUp) el.fontUp.addEventListener('click', function () { changeFont(1); });
    if (el.fontDown) el.fontDown.addEventListener('click', function () { changeFont(-1); });
    var night = $('night-toggle');
    if (night) night.addEventListener('click', toggleNight);
    if (el.tjToggle) el.tjToggle.addEventListener('click', toggleTajweed);

    // --- the colour legend: tap a rule to see where it is in the surah ---
    if (el.tjLegend) {
      el.tjLegend.addEventListener('click', function (event) {
        var row = event.target.closest ? event.target.closest('[data-rule]') : null;
        if (row) flashRule(row.getAttribute('data-rule'));
      });
    }

    // --- marks ---
    var marksBtn = $('btn-marks');
    if (marksBtn) marksBtn.addEventListener('click', function () {
      renderMarks();
      openSheet(el.marksSheet);
    });

    if (el.marksList) {
      el.marksList.addEventListener('click', function (event) {
        var del = event.target.closest ? event.target.closest('.mark-del') : null;
        if (del) {
          var s = parseInt(del.getAttribute('data-s'), 10);
          var a = parseInt(del.getAttribute('data-a'), 10);
          var at = markAt(s, a);
          if (at > -1) {
            state.marks.splice(at, 1);
            saveMarks();
            renderMarks();
            paintMarkButtons();
          }
          return;
        }
        var go = event.target.closest ? event.target.closest('.mark-go') : null;
        if (go) {
          var gs = parseInt(go.getAttribute('data-s'), 10);
          var ga = parseInt(go.getAttribute('data-a'), 10);
          closeSheet(el.marksSheet);
          if (gs) openSurah(gs, ga || 1);
        }
      });
    }

    // --- the tafsir sheet ---
    if (el.tafsirSeg) {
      el.tafsirSeg.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-tafsir]') : null;
        if (button) paintTafsir(button.getAttribute('data-tafsir'));
      });
    }

    if (el.tafsirPlay) {
      el.tafsirPlay.addEventListener('click', function () {
        var index = state.tafsir.index;
        if (index < 0) return;
        closeSheet(el.tafsirSheet);
        playAyah(index, true);
      });
    }

    if (el.tafsirRepeat) {
      el.tafsirRepeat.addEventListener('click', function () {
        var index = state.tafsir.index;
        if (index < 0) return;
        el.tafsirRepeat.innerHTML = repeatButtonText(cycleRepeat(index));
      });
    }

    if (el.tafsirMark) {
      el.tafsirMark.addEventListener('click', function () {
        var index = state.tafsir.index;
        if (index < 0 || !state.surah) return;
        var ayah = state.surah.ayahs[index];
        var saved = toggleMark(state.surah.n, ayah.n);
        el.tafsirMark.textContent = saved ? 'إزالة العلامة' : 'حفظ علامة';
        paintMarkButtons();
        renderMarks();
      });
    }

    // --- the reciter picker ---
    if (el.reciterBar) {
      el.reciterBar.addEventListener('click', function () {
        if (el.reciterSearch) el.reciterSearch.value = '';
        if (el.reciterClear) el.reciterClear.hidden = true;
        renderReciterList('');
        openSheet(el.reciterSheet);
        // Put the cursor in the search box so a name can be typed straight away.
        if (el.reciterSearch) setTimeout(function () { el.reciterSearch.focus(); }, 60);
      });
    }

    if (el.reciterSearch) {
      el.reciterSearch.addEventListener('input', function () {
        if (el.reciterClear) el.reciterClear.hidden = !el.reciterSearch.value;
        renderReciterList(el.reciterSearch.value);
      });
    }

    if (el.reciterClear) {
      el.reciterClear.addEventListener('click', function () {
        if (el.reciterSearch) {
          el.reciterSearch.value = '';
          el.reciterSearch.focus();
        }
        el.reciterClear.hidden = true;
        renderReciterList('');
      });
    }

    if (el.reciterList) {
      el.reciterList.addEventListener('click', function (event) {
        var row = event.target.closest ? event.target.closest('[data-reciter]') : null;
        if (!row) return;
        setReciter(row.getAttribute('data-reciter'));
        closeSheet(el.reciterSheet);
      });
    }

    // --- the small player under the reader ---
    if (el.playerPlay) {
      el.playerPlay.addEventListener('click', function () {
        if (state.playing < 0) return;
        togglePlay(state.playing);
      });
    }
    var prev = $('player-prev');
    if (prev) prev.addEventListener('click', function () {
      if (state.playing > 0) playAyah(state.playing - 1, true);
    });
    var next = $('player-next');
    if (next) next.addEventListener('click', function () {
      if (state.surah && state.playing + 1 < state.surah.ayahs.length) {
        playAyah(state.playing + 1, true);
      }
    });
    if (el.playerRepeat) {
      el.playerRepeat.addEventListener('click', function () {
        if (state.playing < 0) return;
        cycleRepeat(state.playing);
        var block = el.body ? el.body.querySelector('.ayah[data-i="' + state.playing + '"]') : null;
        var button = block ? block.querySelector('.ayah-repeat') : null;
        if (button) button.textContent = '×' + repeatOf(state.playing);
        paintPlaying();
      });
    }
    var stop = $('player-stop');
    if (stop) stop.addEventListener('click', stopAudio);

    // --- juz and page ---
    var juzBtn = $('btn-juz');
    if (juzBtn) juzBtn.addEventListener('click', function () {
      renderJuz();
      openSheet(el.juzSheet);
    });

    var pageBtn = $('btn-page');
    if (pageBtn) pageBtn.addEventListener('click', function () {
      if (el.pageErr) el.pageErr.hidden = true;
      if (el.pageInput) el.pageInput.value = '';
      openSheet(el.pageSheet);
    });

    if (el.juzGrid) {
      el.juzGrid.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-juz]') : null;
        if (!button) return;
        var juz = parseInt(button.getAttribute('data-juz'), 10);
        var start = data.juz[juz - 1];
        closeSheet(el.juzSheet);
        if (start) openSurah(start.s, start.a);
      });
    }

    var pageGo = $('page-go');
    if (pageGo) {
      pageGo.addEventListener('click', function () {
        var page = parseInt((el.pageInput && el.pageInput.value || '').trim(), 10);
        if (!page || page < 1 || page > data.pages.length) {
          if (el.pageErr) {
            el.pageErr.textContent = 'اكتب رقم صفحة بين 1 و ' + data.pages.length + '.';
            el.pageErr.hidden = false;
          }
          return;
        }
        closeSheet(el.pageSheet);
        goToPage(page);
      });
    }

    // Closing the sheets: the backdrop and the X button.
    var sheets = [el.juzSheet, el.pageSheet, el.tafsirSheet, el.marksSheet, el.reciterSheet];
    for (var i = 0; i < sheets.length; i++) {
      (function (sheet) {
        var closers = sheet.querySelectorAll('[data-close]');
        for (var c = 0; c < closers.length; c++) {
          closers[c].addEventListener('click', function () { closeSheet(sheet); });
        }
      })(sheets[i]);
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeSheet(el.juzSheet);
        closeSheet(el.pageSheet);
        closeSheet(el.tafsirSheet);
        closeSheet(el.marksSheet);
        closeSheet(el.reciterSheet);
        closeSheet($('name-sheet'));
      }
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    el.tafsirCard.addEventListener('scroll', updateTafsirHint, { passive: true });
    window.addEventListener('resize', updateTafsirHint);
    if ('IntersectionObserver' in window) {
      ayahObserver = new IntersectionObserver(function (entries) {
        if (state.view !== 'reader' || el.tail.hidden || !$('panel-quran').classList.contains('is-active')) return;
        if (entries.some(function (entry) { return entry.isIntersecting; })) appendAyahs(renderedCount + CHUNK_SIZE);
      }, { rootMargin: '0px 0px 640px 0px' });
    }
    el.more.addEventListener('click', function () { appendAyahs(renderedCount + CHUNK_SIZE); });
  }

  App.quran = {

    init: function () {
      cacheDom();
      loadPrefs();
      loadMarks();
      loadReciter();
      applyPrefs();
      paintReciter();
      renderList();
      renderLegend();
      wire();
    },

    /* Called by app.js when the Quran tab is opened. Tapping the tab while
       reading goes back to the list, which is how you leave the reader. */
    onShow: function (again) {
      if (again && state.view === 'reader') showList();
      if (state.view === 'list') paintBookmark();
    },

    /* Called when another tab is opened: the recitation stops and the player
       goes away, so it never floats over a different screen. */
    onHide: function () { stopAudio(); },

    /* Load one surah and hand back the ready object. The kids' teacher mushaf
       uses this, so there is only one place that knows how to fetch a surah. */
    load: function (n) {
      return loadSurah(n).then(function (result) { return result.surah; });
    },

    /* Open a surah (and an ayah inside it) from anywhere: the similar-verses
       card and the per-surah mutashabihat list both jump with this. */
    open: function (n, ayah) {
      if (!n) return;
      openSurah(n, ayah || 1);
    },

    /* The number of the surah on screen, or 0 when the list is showing. */
    currentSurah: function () {
      return state.view === 'reader' && state.surah ? state.surah.n : 0;
    },

    /* The state and the <audio> element. Nothing in the app uses these; the
       test script does, to check that the recitation really starts. */
    getState: function () { return state; },
    getAudio: function () { return audio; }
  };
})();
