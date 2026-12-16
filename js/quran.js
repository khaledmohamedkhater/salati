/* ==========================================================================
   quran.js — the surah list and the reader.

   How it works, in short:
   - The list of the 114 surahs, the start of every juz and the start of every
     page are bundled in js/data/surahs.js, so the list never needs a network.
   - When a surah is opened we ask api.alquran.cloud for three editions at
     once: the Uthmani text, the simplified tafsir, and the reciter (whose
     answer also carries the audio link of each ayah). That one answer is
     saved in localStorage under the surah's number, so opening the same
     surah again costs nothing.
   - Audio is one <audio> element that is given a different link per ayah.
     While it plays, that ayah carries the .is-playing class.
   - The place the reader stopped is saved as a bookmark and offered back
     on the list screen.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;
  var data = App.data.quran;

  var el = {};
  var audio = null;
  var scrollTimer = null;

  var state = {
    view: 'list',      // 'list' or 'reader'
    surah: null,       // the surah currently open { n, name, ayahs }
    playing: -1,       // index inside surah.ayahs, -1 = nothing playing
    repeat: false,
    loading: false
  };

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------ helpers --- */

  /* The audio link of an ayah, with the smaller copy as a fallback. */
  function audioUrl(ayah) {
    if (!ayah) return '';
    return ayah.audio || ayah.audioAlt || '';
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
        text: clean(ayah.text),
        tafsir: clean(tafsirText),
        audio: audioLink
      });
    }

    return { n: n, savedAt: Date.now(), ayahs: ayahs };
  }

  /* Drop the oldest saved surahs when the browser has no room left. */
  function pruneOldest(howMany) {
    var saved = [];
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key || key.indexOf(cfg.KEYS.quran) !== 0) continue;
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
      return Promise.resolve({ surah: cached, fromCache: true });
    }

    var url = cfg.QURAN_API + '/surah/' + n + '/editions/' + cfg.QURAN_EDITIONS;
    return App.api.getJson(url, 15000).then(function (json) {
      var surah = normalize(json, n);
      saveSurah(surah);
      return { surah: surah, fromCache: false };
    });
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

    showReader();
    setStatus('');
    if (el.title) el.title.textContent = info.full;
    if (el.meta) el.meta.textContent = info.type + ' · ' + info.ayahs + ' آية · السورة ' + info.n;
    if (el.body) el.body.innerHTML = '';
    if (el.basmala) el.basmala.hidden = !info.b;   // every surah except 1 and 9
    if (el.foot) el.foot.hidden = true;

    window.scrollTo(0, 0);
    setStatus('جارٍ تحميل السورة…');
    state.loading = true;

    loadSurah(n).then(function (result) {
      state.loading = false;
      state.surah = result.surah;
      setStatus('');
      renderAyahs(result.surah);
      saveBookmark(n, ayah || 1);
      if (ayah && ayah > 1) scrollToAyah(ayah, true);
    }).catch(function () {
      state.loading = false;
      state.surah = null;
      if (el.body) el.body.innerHTML = '';
      if (el.basmala) el.basmala.hidden = true;   // nothing was read, show nothing
      setStatus('تعذّر تحميل السورة. تأكد من اتصال الإنترنت ثم أعد المحاولة.');
      if (el.retry) el.retry.hidden = false;
      if (el.retry) el.retry.setAttribute('data-surah', String(n));
    });
  }

  /* One block per ayah: the number and the play button, the Uthmani text,
     then the tafsir underneath. */
  function renderAyahs(surah) {
    if (!el.body) return;
    var html = '';
    for (var i = 0; i < surah.ayahs.length; i++) {
      var a = surah.ayahs[i];
      html += '<article class="ayah" id="ayah-' + a.n + '" data-i="' + i + '" data-n="' + a.n + '">' +
                '<div class="ayah-head">' +
                  '<span class="ayah-num">' + a.n + '</span>' +
                  '<button class="ayah-play" type="button" data-play="' + i + '" ' +
                    'aria-label="تشغيل الآية ' + a.n + '">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                      '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>' +
                    '</svg>' +
                  '</button>' +
                '</div>' +
                '<p class="ayah-text">' + a.text + '</p>' +
                (a.tafsir ? '<p class="ayah-tafsir">' + a.tafsir + '</p>' : '') +
              '</article>';
    }
    el.body.innerHTML = html;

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
    if (!node) return;
    var top = node.getBoundingClientRect().top + window.pageYOffset - 70;
    window.scrollTo(0, top > 0 ? top : 0);
    if (flash) {
      node.classList.add('is-target');
      setTimeout(function () { node.classList.remove('is-target'); }, 1600);
    }
  }

  /* ------------------------------------------------------------- audio --- */

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'none';

    audio.addEventListener('ended', function () {
      if (state.repeat) {
        audio.currentTime = 0;
        audio.play().catch(function () { /* nothing to do */ });
        return;
      }
      var next = state.playing + 1;
      if (state.surah && next < state.surah.ayahs.length) {
        playAyah(next, true);
      } else {
        stopAudio();
      }
    });

    audio.addEventListener('error', function () {
      // A broken link or no network: say it, do not pretend it played.
      stopAudio();
      setStatus('تعذّر تشغيل التلاوة. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.');
    });

    return audio;
  }

  function paintPlaying() {
    if (!el.body) return;
    var blocks = el.body.querySelectorAll('.ayah');
    for (var i = 0; i < blocks.length; i++) {
      var isPlaying = parseInt(blocks[i].getAttribute('data-i'), 10) === state.playing;
      blocks[i].classList.toggle('is-playing', isPlaying);
      var button = blocks[i].querySelector('.ayah-play');
      if (button) button.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    }

    // While the player is on screen the reader keeps room for it at the end.
    var readerView = document.getElementById('quran-reader-view');
    if (readerView) {
      readerView.classList.toggle('is-playing-audio', state.playing >= 0 && !!state.surah);
    }

    if (el.player) {
      el.player.hidden = state.playing < 0 || !state.surah;
      if (el.playerLabel) {
        var ayah = state.surah && state.surah.ayahs[state.playing];
        el.playerLabel.textContent = ayah ? ('الآية ' + ayah.n) : '';
      }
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
  }

  function playAyah(index, autoScroll) {
    if (!state.surah) return;
    var ayah = state.surah.ayahs[index];
    if (!ayah) return;

    var link = audioUrl(ayah);
    if (!link) {
      setStatus('لا يوجد تسجيل لهذه الآية.');
      return;
    }

    var player = ensureAudio();
    setStatus('');

    if (state.playing !== index || player.src !== link) {
      player.src = link;
    }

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
    if (audio) {
      try { audio.pause(); } catch (e) { /* ignore */ }
    }
    paintPlaying();
  }

  /* ------------------------------------------------------------ scroll --- */

  /* While reading, the ayah nearest the top of the screen is the bookmark. */
  function onScroll() {
    if (state.view !== 'reader' || !state.surah) return;
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      var blocks = el.body ? el.body.querySelectorAll('.ayah') : [];
      var best = null;
      for (var i = 0; i < blocks.length; i++) {
        var rect = blocks[i].getBoundingClientRect();
        if (rect.bottom > 80) { best = blocks[i]; break; }
      }
      if (!best) return;
      var n = parseInt(best.getAttribute('data-n'), 10);
      if (n) saveBookmark(state.surah.n, n);
    }, 500);
  }

  /* ------------------------------------------------------------- sheets --- */

  function openSheet(sheet) {
    if (!sheet) return;
    sheet.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet(sheet) {
    if (!sheet) return;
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
    el.panel       = $('panel-quran');
    el.listView    = $('quran-list-view');
    el.readerView  = $('quran-reader-view');
    el.list        = $('surah-list');
    el.resume      = $('quran-resume');
    el.resumeName  = $('resume-name');
    el.title       = $('reader-title');
    el.meta        = $('reader-meta');
    el.status      = $('reader-status');
    el.basmala     = $('reader-basmala');
    el.body        = $('reader-body');
    el.foot        = $('reader-foot');
    el.retry       = $('reader-retry');
    el.player      = $('reader-player');
    el.playerLabel = $('player-label');
    el.playerPlay  = $('player-play');
    el.juzSheet    = $('juz-sheet');
    el.juzGrid     = $('juz-grid');
    el.pageSheet   = $('page-sheet');
    el.pageInput   = $('page-input');
    el.pageErr     = $('page-err');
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

    if (el.body) {
      el.body.addEventListener('click', function (event) {
        var play = event.target.closest ? event.target.closest('.ayah-play') : null;
        if (play) {
          var index = parseInt(play.getAttribute('data-play'), 10);
          if (!isNaN(index)) togglePlay(index);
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

    if (el.retry) {
      el.retry.addEventListener('click', function () {
        var n = parseInt(el.retry.getAttribute('data-surah'), 10);
        el.retry.hidden = true;
        if (n) openSurah(n, 1);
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
    var repeat = $('player-repeat');
    if (repeat) repeat.addEventListener('click', function () {
      state.repeat = !state.repeat;
      repeat.classList.toggle('is-on', state.repeat);
      repeat.setAttribute('aria-pressed', state.repeat ? 'true' : 'false');
    });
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
    var sheets = document.querySelectorAll('.sheet');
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
        closeSheet($('name-sheet'));
      }
    });

    window.addEventListener('scroll', onScroll, { passive: true });
  }

  App.quran = {

    init: function () {
      cacheDom();
      renderList();
      wire();
    },

    /* Called by app.js when the Quran tab is opened. Tapping the tab while
       reading goes back to the list, which is how you leave the reader. */
    onShow: function (again) {
      if (again && state.view === 'reader') showList();
      if (state.view === 'list') paintBookmark();
    },

    /* The state and the <audio> element. Nothing in the app uses these; the
       test script does, to check that the recitation really starts. */
    getState: function () { return state; },
    getAudio: function () { return audio; },

    /* Called when another tab is opened: the recitation stops and the player
       goes away, so it never floats over a different screen. */
    onHide: function () { stopAudio(); }
  };
})();
