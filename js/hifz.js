/* ==========================================================================
   hifz.js — الحفظ والتسميع: memorising a range of ayahs, and the mistakes
   that need another look.

   How it works, in short:
   - The surah list carries a card «الحفظ والتسميع». It opens a small screen
     where you choose a surah and a range of ayahs, or start the day's review.
   - A session shows one ayah at a time with its text hidden, so you recite
     from memory first, then tap the card to reveal it and judge yourself:
     «صحيح» or «غلط». You can listen to the ayah with the reciter that is
     already chosen in the reader, repeated 1, 3 or 5 times.
   - Every ayah marked wrong goes into a mistake log with the date and a
     review date. The reviews follow a simple spaced schedule: again later the
     same day, then 1 day, then 3, then 7, then 21. A correct review moves the
     ayah one step forward; a wrong one sends it back to the start.
   - Every ayah marked correct at least once counts as memorised, and the
     surah list shows a small bar of how much of each surah is done.
   - Everything is written to localStorage after every tap, so closing the app
     in the middle of a session loses at most the ayah in front of you.

   Nothing here touches the reader, the audio player, the tafsir, the
   bookmarks or the reciter choice: it only reads the chosen reciter and asks
   js/quran.js for the text of a surah, which is the same request the reader
   makes (and is saved in the same place).
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;
  var surahs = App.data.quran.surahs;

  /* Where this section keeps its data. The key names live in config.js with
     every other key, so they are all in one place. */
  var KEYS = {
    log:      cfg.KEYS.hifzLog,       // the ayahs waiting for a review
    progress: cfg.KEYS.hifzProgress,  // ayahs marked correct at least once
    session:  cfg.KEYS.hifzSession,   // a session that is still open
    pick:     cfg.KEYS.hifzPick      // the surah chosen last time
  };

  var HOUR = 60 * 60 * 1000;
  var DAY = 24 * HOUR;

  /* How long until the next review, indexed by the step the ayah reached.
     Step 0 means "just marked wrong": it comes back later the same day.
     A correct review at the last step means the ayah is settled and it
     leaves the review list. */
  var STEP_DELAY = [3 * HOUR, 1 * DAY, 3 * DAY, 7 * DAY, 21 * DAY];
  var STEP_MAX = STEP_DELAY.length;   // 5 = settled, no more reviews

  var SHORT_SURAH = 20;   // a surah this short is tested whole by default
  var LONG_DEFAULT = 10;  // longer surahs start with the first ten ayahs

  var el = {};

  var state = {
    view: 'list',     // list | hub | session | results
    session: null,    // the session that is open now
    last: null,       // the session that just finished, for the results screen
    progress: null,   // { surahNumber: { ayahNumber: timestamp } }
    texts: {},        // surah number -> { ayahNumber: text }
    loading: {},      // surah number -> the promise of its text
    repeat: 1,        // how many times the ayah is played (1, 3 or 5)
    playing: false
  };

  var audio = null;

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------- dates --- */

  /* The day starts at midnight on this device, which is what "today" means
     to the person using the app. */
  function startOfDay(ms) {
    var d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function endOfDay(ms) {
    return startOfDay(ms) + DAY - 1;
  }

  /* -------------------------------------------------------- saved data --- */

  function loadLog() {
    var saved = store.get(KEYS.log, []);
    return Array.isArray(saved) ? saved : [];
  }

  function saveLog(log) {
    store.set(KEYS.log, log);
  }

  function logAt(log, s, a) {
    for (var i = 0; i < log.length; i++) {
      if (log[i].s === s && log[i].a === a) return i;
    }
    return -1;
  }

  /* The memorised ayahs, as { "2": { "5": 1700000000000 } }. Loaded once and
     kept in memory, because the surah list asks about every surah at once. */
  function progress() {
    if (!state.progress) {
      var saved = store.get(KEYS.progress, {});
      state.progress = (saved && typeof saved === 'object') ? saved : {};
    }
    return state.progress;
  }

  function saveProgress() {
    store.set(KEYS.progress, progress());
  }

  function memorisedIn(surahNumber) {
    var set = progress()[String(surahNumber)];
    return set ? Object.keys(set).length : 0;
  }

  function memorisedTotal() {
    var all = progress();
    var total = 0;
    for (var key in all) {
      if (Object.prototype.hasOwnProperty.call(all, key)) {
        total += Object.keys(all[key] || {}).length;
      }
    }
    return total;
  }

  function rememberCorrect(s, a) {
    var all = progress();
    var set = all[String(s)] || (all[String(s)] = {});
    if (!set[String(a)]) {
      set[String(a)] = Date.now();
      saveProgress();
    }
  }

  /* ------------------------------------------------- the mistake log ----- */

  /* An ayah marked wrong starts again at step 0 and comes back later today.
     An ayah marked correct moves one step forward. At the last step it is
     settled and stops appearing in the review list. */
  function recordWrong(s, a, voiceErrors) {
    var log = loadLog();
    var at = logAt(log, s, a);
    var now = Date.now();
    if (at > -1) {
      log[at].step = 0;
      log[at].due = now + STEP_DELAY[0];
      log[at].wrongAt = now;
      log[at].wrongCount = (log[at].wrongCount || 1) + 1;
    } else {
      log.push({
        s: s,
        a: a,
        step: 0,
        due: now + STEP_DELAY[0],
        wrongAt: now,
        wrongCount: 1,
        okCount: 0
      });
    }
    if (voiceErrors) log[at < 0 ? log.length - 1 : at].voiceErrors = voiceErrors;
    saveLog(log);
  }

  function recordCorrectReview(s, a) {
    var log = loadLog();
    var at = logAt(log, s, a);
    if (at < 0) return;
    var entry = log[at];
    var now = Date.now();
    entry.okCount = (entry.okCount || 0) + 1;
    entry.lastOkAt = now;
    entry.step = (entry.step || 0) + 1;
    if (entry.step >= STEP_MAX) {
      entry.step = STEP_MAX;
      entry.due = null;            // settled: no more reviews
    } else {
      entry.due = now + STEP_DELAY[entry.step];
    }
    saveLog(log);
  }

  /* Everything whose review day has come: today or earlier. The schedule
     works in days, and an ayah marked wrong comes back "later the same day",
     so it appears in today's list at once. Sorted so the ayahs that have been
     waiting longest come first. */
  function dueToday() {
    var stop = endOfDay(Date.now());
    var log = loadLog();
    var due = [];
    for (var i = 0; i < log.length; i++) {
      if (typeof log[i].due === 'number' && log[i].due <= stop) due.push(log[i]);
    }
    due.sort(function (x, y) {
      if (x.due !== y.due) return x.due - y.due;
      if (x.s !== y.s) return x.s - y.s;
      return x.a - y.a;
    });
    return due;
  }

  function stepLabel(step) {
    if (step >= STEP_MAX) return 'تمّت';
    return 'المراجعة ' + (step + 1) + ' من ' + STEP_MAX;
  }

  /* Arabic counts ayahs in three ways: one ayah, two ayahs, then the plural
     for three to ten, and the singular again from eleven up. */
  function ayahCount(n) {
    if (n === 1) return 'آية واحدة';
    if (n === 2) return 'آيتان';
    if (n >= 3 && n <= 10) return n + ' آيات';
    return n + ' آية';
  }

  function memorisedText(n) {
    if (n === 1) return 'آية واحدة محفوظة';
    if (n === 2) return 'آيتان محفوظتان';
    return ayahCount(n) + ' محفوظة';
  }

  /* "You have three ayahs due today", with the adjective agreeing with the
     number the way Arabic does. */
  function dueSentence(n) {
    if (n === 1) return 'عندك آية واحدة مستحقة للمراجعة اليوم.';
    if (n === 2) return 'عندك آيتان مستحقتان للمراجعة اليوم.';
    if (n >= 3 && n <= 10) return 'عندك ' + n + ' آيات مستحقة للمراجعة اليوم.';
    return 'عندك ' + n + ' آية مستحقة للمراجعة اليوم.';
  }

  function dueLabel(due) {
    var now = Date.now();
    if (typeof due !== 'number') return '';
    if (due <= now) return 'مستحقة الآن';
    return 'اليوم';
  }

  /* ------------------------------------------------------------ session --- */

  function saveSession() {
    if (state.session) store.set(KEYS.session, state.session);
  }

  function clearSavedSession() {
    store.remove(KEYS.session);
  }

  function savedSession() {
    var saved = store.get(KEYS.session, null);
    if (!saved || !Array.isArray(saved.items) || !saved.items.length) return null;
    if (typeof saved.i !== 'number' || saved.i < 0) return null;
    return saved;
  }

  function currentItem() {
    var s = state.session;
    if (!s) return null;
    return s.items[s.i] || null;
  }

  function surahInfo(n) {
    for (var i = 0; i < surahs.length; i++) {
      if (surahs[i].n === n) return surahs[i];
    }
    return null;
  }

  /* The text of a surah, from the same place the reader takes it: the copy
     saved in localStorage, or the network. */
  function loadText(s) {
    if (state.texts[s]) return Promise.resolve(state.texts[s]);
    if (state.loading[s]) return state.loading[s];

    var promise = App.quran.load(s).then(function (surah) {
      var map = {};
      for (var i = 0; i < surah.ayahs.length; i++) {
        map[surah.ayahs[i].n] = surah.ayahs[i].text;
      }
      state.texts[s] = map;
      delete state.loading[s];
      return map;
    }).catch(function (error) {
      delete state.loading[s];
      throw error;
    });

    state.loading[s] = promise;
    return promise;
  }

  function textOf(s, a) {
    var map = state.texts[s];
    return map ? (map[a] || '') : '';
  }

  /* -------------------------------------------------------------- audio --- */

  /* Where an ayah sits in the whole Quran (1…6236): the audio files are named
     after that number, exactly as in js/quran.js. */
  var offsets = null;
  function globalNumber(surahNumber, ayahNumber) {
    if (!offsets) {
      offsets = {};
      var running = 0;
      for (var i = 0; i < surahs.length; i++) {
        offsets[surahs[i].n] = running;
        running += surahs[i].ayahs;
      }
    }
    var base = offsets[surahNumber];
    if (typeof base !== 'number') return 0;
    return base + ayahNumber;
  }

  /* The reciter chosen in the reader, so the memorisation uses the same
     voice the user is used to. */
  function currentReciter() {
    var chosen = null;
    if (App.quran && App.quran.getState) {
      var quranState = App.quran.getState();
      chosen = quranState && quranState.reciter;
    }
    for (var i = 0; i < cfg.RECITERS.length; i++) {
      if (cfg.RECITERS[i].id === chosen) return cfg.RECITERS[i];
    }
    return cfg.RECITERS[0];
  }

  function audioUrl(s, a) {
    var reciter = currentReciter();
    var number = globalNumber(s, a);
    if (!number) return '';
    return cfg.AUDIO_CDN + reciter.br + '/' + reciter.id + '/' + number + '.mp3';
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'none';

    audio.addEventListener('ended', function () {
      // Repeat the same ayah as many times as the button says, then stop.
      state.plays = (state.plays || 0) + 1;
      if (state.playing && state.plays < state.repeat) {
        audio.currentTime = 0;
        audio.play().catch(function () { stopAudio(); });
        return;
      }
      stopAudio();
    });

    audio.addEventListener('error', function () {
      // Never pretend a file played when it did not.
      var wasPlaying = state.playing;
      stopAudio();
      if (!wasPlaying) return;
      setStatus('تعذّر تشغيل التلاوة. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.');
    });

    return audio;
  }

  function playCurrent() {
    var item = currentItem();
    if (!item) return;
    var link = audioUrl(item.s, item.a);
    if (!link) {
      setStatus('لا يوجد تسجيل لهذه الآية.');
      return;
    }

    // If the reader was playing something, stop it: one voice at a time.
    if (App.quran && App.quran.getAudio) {
      var other = App.quran.getAudio();
      if (other) {
        try { other.pause(); } catch (e) { /* ignore */ }
      }
    }

    var player = ensureAudio();
    setStatus('');
    player.src = link;
    state.plays = 0;
    state.playing = true;
    paintPlay();

    var attempt = player.play();
    if (attempt && attempt.catch) {
      attempt.catch(function () {
        state.playing = false;
        paintPlay();
        setStatus('تعذّر تشغيل التلاوة. تأكد من اتصال الإنترنت ثم حاول مرة أخرى.');
      });
    }
  }

  function stopAudio() {
    state.playing = false;
    state.plays = 0;
    if (audio) {
      try { audio.pause(); } catch (e) { /* ignore */ }
    }
    paintPlay();
  }

  function paintPlay() {
    if (!el.play) return;
    var on = !!state.playing;
    el.play.classList.toggle('is-on', on);
    el.play.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (el.playLabel) el.playLabel.textContent = on ? 'إيقاف' : 'استمع';
    var icon = el.play.querySelector('path');
    if (icon) {
      icon.setAttribute('d', on ? 'M8 5.5h3.4v13H8zM12.6 5.5H16v13h-3.4z' : 'M8 5.5v13l11-6.5z');
    }
  }

  function paintRepeat() {
    if (el.repeat) {
      el.repeat.innerHTML = '×' + state.repeat;
      el.repeat.setAttribute('aria-label', 'تكرار الآية ' + state.repeat + ' مرة');
    }
  }

  function cycleRepeat() {
    var list = cfg.REPEATS;
    var at = list.indexOf(state.repeat);
    state.repeat = list[(at + 1) % list.length];
    paintRepeat();
    if (state.session) {
      state.session.repeat = state.repeat;
      saveSession();
    }
  }

  /* ------------------------------------------------------------- views --- */

  function setStatus(text) {
    if (!el.status) return;
    el.status.textContent = text || '';
    el.status.hidden = !text;
    if (text && el.retry) el.retry.hidden = true;
  }

  function showView(name) {
    state.view = name;
    if (el.listView) el.listView.hidden = name !== 'list';
    if (el.hubView) el.hubView.hidden = name !== 'hub';
    if (el.sessionView) el.sessionView.hidden = name !== 'session';
    if (el.resultsView) el.resultsView.hidden = name !== 'results';
    if (name !== 'session') { discardMic(); stopAudio(); }
    window.scrollTo(0, 0);
  }

  /* Back to the surah list, with the progress bars refreshed. */
  function showList() {
    showView('list');
    paintList(el.list);
    paintEntry();
  }

  /* ------------------------------------------------------------ the hub --- */

  function paintEntry() {
    if (!el.entrySub) return;
    var total = memorisedTotal();
    var due = dueToday().length;
    var parts = [];
    parts.push(total ? memorisedText(total) : 'ابدأ أول جلسة تسميع');
    if (due) parts.push(ayahCount(due) + ' للمراجعة اليوم');
    el.entrySub.textContent = parts.join(' · ');
  }

  function renderResume() {
    if (!el.resume) return;
    var saved = savedSession();
    if (!saved) {
      el.resume.hidden = true;
      return;
    }
    var item = saved.items[saved.i] || saved.items[0];
    var info = surahInfo(item.s);
    var where = saved.review ? 'المراجعة' : 'سورة ' + (info ? info.name : item.s);
    if (el.resumeText) {
      el.resumeText.textContent = where + ' · الآية ' + (saved.i + 1) + ' من ' + saved.items.length;
    }
    el.resume.hidden = false;
  }

  function renderDue() {
    var due = dueToday();

    if (el.dueLine) {
      if (due.length) {
        el.dueLine.textContent = dueSentence(due.length);
      } else {
        el.dueLine.textContent = 'لا توجد آيات مستحقة اليوم. كل ما أخطأت فيه سيعود في موعده.';
      }
    }

    if (el.reviewStart) {
      el.reviewStart.disabled = !due.length;
      el.reviewStart.textContent = due.length
        ? ('ابدأ المراجعة (' + due.length + ')')
        : 'لا توجد مراجعة اليوم';
    }

    if (!el.dueList) return;
    if (!due.length) {
      el.dueList.innerHTML = '';
      return;
    }
    var html = '';
    for (var i = 0; i < due.length; i++) {
      var entry = due[i];
      var info = surahInfo(entry.s);
      html += '<div class="hifz-due-row">' +
                '<span class="hifz-due-ref">' +
                  '<span class="hifz-due-surah">' + (info ? info.name : 'سورة ' + entry.s) + '</span>' +
                  '<span class="hifz-due-ayah">آية ' + entry.a + '</span>' +
                '</span>' +
                '<span class="hifz-due-meta">' +
                  '<span class="hifz-due-step">' + stepLabel(entry.step || 0) + '</span>' +
                  '<span class="hifz-due-when">' + dueLabel(entry.due) + '</span>' +
                '</span>' +
              '</div>';
    }
    el.dueList.innerHTML = html;
  }

  function renderHub() {
    renderResume();
    renderDue();
    paintEntry();
  }

  /* ------------------------------------------------------- the range pick --- */

  function fillSurahSelect() {
    if (!el.surah || el.surah.options.length) return;
    var html = '';
    for (var i = 0; i < surahs.length; i++) {
      html += '<option value="' + surahs[i].n + '">' + surahs[i].n + ' · ' + surahs[i].name + '</option>';
    }
    el.surah.innerHTML = html;
  }

  function fillAyahSelects(count, from, to) {
    if (!el.from || !el.to) return;
    var options = '';
    for (var a = 1; a <= count; a++) {
      options += '<option value="' + a + '">' + a + '</option>';
    }
    el.from.innerHTML = options;
    el.to.innerHTML = options;
    el.from.value = String(from);
    el.to.value = String(to);
  }

  /* Pick a surah: a short one is tested whole, a long one starts with its
     first ten ayahs. */
  function chooseSurah(n) {
    var info = surahInfo(n);
    if (!info) return;
    var from = 1;
    var to = info.ayahs <= SHORT_SURAH ? info.ayahs : Math.min(LONG_DEFAULT, info.ayahs);
    fillAyahSelects(info.ayahs, from, to);
    store.set(KEYS.pick, n);
    paintCount();
  }

  function rangeOf() {
    var info = surahInfo(parseInt(el.surah && el.surah.value, 10));
    var from = parseInt(el.from && el.from.value, 10);
    var to = parseInt(el.to && el.to.value, 10);
    if (!info || !from || !to) return null;
    return { s: info.n, info: info, from: from, to: to, count: to >= from ? to - from + 1 : 0 };
  }

  function paintCount() {
    var range = rangeOf();
    if (!range) return;
    if (el.err) el.err.hidden = true;
    if (range.count < 1) {
      if (el.count) el.count.textContent = 'آخر آية يجب أن تكون بعد أول آية.';
      if (el.start) el.start.disabled = true;
      return;
    }
    if (el.count) {
      el.count.textContent = 'الجلسة: ' + ayahCount(range.count) + ' من سورة ' + range.info.name +
        ' (من ' + range.from + ' إلى ' + range.to + ')';
    }
    if (el.start) el.start.disabled = false;
  }

  /* ---------------------------------------------------------- a session --- */

  function startSession(items, options) {
    if (!items || !items.length) return;
    state.session = {
      items: items,
      i: 0,
      results: [],
      review: !!(options && options.review),
      repeat: state.repeat,
      startedAt: Date.now(),
      updatedAt: Date.now()
    };
    saveSession();
    showView('session');
    renderAyah();
  }

  /* ------------------------------------------------------- voice practice --- */

  var mic = { mode: 'manual', active: null, message: '', fallback: '' };
  var arDigits = new Intl.NumberFormat('ar-EG', { useGrouping: false });
  var wordLabels = { match: 'مطابقة', missing: 'ناقصة', wrong: 'مختلفة', extra: 'زائدة' };

  function recognitionType() {
    return window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  function decision() {
    return state.session && state.session.voiceDecision;
  }

  function discardMic() {
    var attempt = mic.active;
    mic.active = null;
    if (!attempt) return;
    clearTimeout(attempt.timer);
    try { attempt.recognition.abort(); } catch (e) { /* already stopped */ }
  }

  function clearVoice() {
    if (!el.voice) return;
    el.voiceFeedback.hidden = true;
    el.voiceScore.hidden = true;
    el.voiceHeard.textContent = '';
    el.voiceWords.textContent = '';
  }

  function paintVoice() {
    if (!el.voice) return;
    var on = mic.mode === 'voice';
    var current = decision();
    var active = mic.active;
    var item = currentItem();
    el.voiceMode.setAttribute('aria-pressed', String(on));
    el.manualMode.setAttribute('aria-pressed', String(!on));
    el.manualMode.disabled = !!current;
    el.voice.hidden = !on;
    el.voiceNote.hidden = !on;
    el.voiceNext.hidden = !current;
    el.right.disabled = on && !current;
    el.wrong.disabled = on && !current;
    el.right.removeAttribute('aria-pressed');
    el.wrong.removeAttribute('aria-pressed');
    if (current) {
      el.right.setAttribute('aria-pressed', String(current.ok));
      el.wrong.setAttribute('aria-pressed', String(!current.ok));
      el.voiceNext.textContent = state.session.i === state.session.items.length - 1
        ? 'عرض النتيجة' : 'الآية التالية';
    }
    el.voiceFallback.hidden = !mic.fallback;
    el.voiceFallback.textContent = mic.fallback;
    el.mic.hidden = !!current;
    el.micPrivacy.hidden = !!current || !!active;
    el.mic.disabled = (active && active.stopping) || !item || !textOf(item.s, item.a);
    el.mic.setAttribute('aria-pressed', String(!!active));
    el.micLabel.textContent = active ? (active.stopping ? 'جارٍ إنهاء التسميع…' : 'إيقاف التسميع') : 'ابدأ التسميع';
    el.voiceStatus.textContent = mic.message || (current ? '' : (active
      ? (active.stopping ? 'جارٍ قراءة النتيجة…' : (active.started ? 'أستمع الآن… سمّع آية واحدة.' : 'جارٍ تشغيل الميكروفون…'))
      : 'سمّع آية واحدة، ثم أوقف التسميع لرؤية النتيجة.'));
  }

  function setVoiceMode(mode, reason) {
    if (decision()) return;
    discardMic();
    mic.message = '';
    mic.fallback = reason || '';
    if (mode === 'voice' && !recognitionType()) {
      mode = 'manual';
      mic.fallback = 'متصفحك لا يدعم التعرّف على الكلام. تم الرجوع إلى التسميع اليدوي.';
    }
    var changed = mode !== mic.mode;
    mic.mode = mode;
    clearVoice();
    if (mode === 'voice' || changed) {
      el.veil.hidden = mode === 'voice';
      el.ayahText.hidden = true;
    }
    paintVoice();
    if (mic.fallback) el.manualMode.focus();
  }

  function showWords(report, transcript, complete, ok) {
    el.voiceFeedback.hidden = false;
    el.voiceHeard.parentElement.hidden = complete && !transcript;
    el.voiceHeard.textContent = transcript || (complete ? '' : '…');
    el.voiceWords.textContent = '';
    var next = report.words.findIndex(function (word) { return word.kind === 'pending'; });
    var stopped = next === -1 ? report.words.length - 1 : next - 1;
    if (stopped < 0 || ['missing', 'wrong', 'extra'].indexOf(report.words[stopped].kind) === -1) stopped = -1;
    for (var i = 0; i < report.words.length; i++) {
      var word = report.words[i];
      var chip = document.createElement('span');
      chip.className = 'hifz-voice-word voice-' + word.kind;
      if (word.kind === 'pending') {
        chip.textContent = '•••';
        chip.setAttribute('aria-label', 'كلمة لم تُسمَّع بعد');
      } else {
        chip.textContent = word.expected || word.heard;
        chip.title = wordLabels[word.kind] + (word.heard && word.expected ? ': ' + word.heard : '');
        chip.setAttribute('aria-label', chip.textContent + '، ' + chip.title);
      }
      if (!complete && (stopped === i || (stopped === -1 && next === i))) chip.classList.add('voice-current');
      el.voiceWords.appendChild(chip);
    }
    el.voiceScore.hidden = !complete;
    if (complete) {
      el.voiceScore.textContent = arDigits.format(report.matched) + ' من ' + arDigits.format(report.total) +
        ' كلمة صحيحة · الحكم: ' + (ok ? 'صحيح' : 'غلط');
    } else if (mic.active && !mic.active.stopping) {
      el.voiceStatus.textContent = stopped !== -1
        ? 'توقّف المؤشر عند كلمة غير مطابقة. كمّل التسميع من هنا.'
        : 'أستمع الآن… كمّل التسميع.';
    }
  }

  function showDecision(transcript) {
    var current = decision();
    if (!current) return;
    paintVoice();
    showWords(current.report, transcript, true, current.ok);
  }

  function voiceFailure(error) {
    if (error === 'no-speech') {
      discardMic();
      clearVoice();
      mic.message = 'لم ألتقط كلامًا. حاول مرة أخرى أو اختر التسميع اليدوي.';
      paintVoice();
      return;
    }
    var reason = {
      'not-allowed': 'لم يُسمح باستخدام الميكروفون.',
      'service-not-allowed': 'المتصفح لم يسمح بخدمة التعرّف على الكلام.',
      'audio-capture': 'لم يتمكن المتصفح من الوصول إلى الميكروفون.',
      'language-not-supported': 'المتصفح لا يدعم التعرّف على الكلام بالعربية.',
      'network': 'تعذّر الاتصال بخدمة التعرّف على الكلام.'
    }[error] || 'تعذّر تشغيل التعرّف على الكلام.';
    setVoiceMode('manual', reason + ' تم الرجوع إلى التسميع اليدوي.');
  }

  function endListening(attempt) {
    if (mic.active !== attempt) return;
    discardMic();
    var report = App.hifzMatch.align(attempt.text, attempt.transcript, true);
    if (!report.heard || !report.total) { voiceFailure('no-speech'); return; }
    mic.message = '';
    saveVoiceDecision(report);
    showDecision(attempt.transcript);
    el.voiceNext.focus({ preventScroll: true });
  }

  function startListening() {
    if (mic.mode !== 'voice' || decision()) return;
    if (mic.active) {
      var running = mic.active;
      if (running.stopping) return;
      running.stopping = true;
      clearTimeout(running.timer);
      running.timer = setTimeout(function () {
        if (mic.active === running) voiceFailure('network');
      }, 8000);
      paintVoice();
      try { running.recognition.stop(); } catch (e) { voiceFailure(e.name === 'NotAllowedError' ? 'not-allowed' : 'stopped'); }
      return;
    }
    var item = currentItem();
    var text = item && textOf(item.s, item.a);
    if (!text) return;
    var Type = recognitionType();
    if (!Type) { setVoiceMode('voice'); return; }
    stopAudio();
    if (App.quran && App.quran.getAudio) {
      var readerAudio = App.quran.getAudio();
      if (readerAudio) readerAudio.pause();
    }
    clearVoice();
    mic.message = '';
    var recognition;
    try { recognition = new Type(); } catch (e) { voiceFailure('unavailable'); return; }
    var attempt = { recognition: recognition, text: text, transcript: '', started: false, stopping: false, timer: null };
    mic.active = attempt;
    recognition.lang = 'ar-SA';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = function () {
      if (mic.active !== attempt) return;
      if (!attempt.stopping) clearTimeout(attempt.timer);
      attempt.started = true;
      paintVoice();
    };
    recognition.onresult = function (event) {
      if (mic.active !== attempt) return;
      var segments = [];
      for (var i = 0; i < event.results.length; i++) segments.push(event.results[i][0].transcript);
      // Browsers may revise interim words; use the latest result set so we
      // never duplicate text or permanently mark an unfinished hypothesis.
      attempt.transcript = segments.join(' ').trim().slice(0, 8000);
      showWords(App.hifzMatch.align(text, attempt.transcript, false), attempt.transcript, false);
    };
    recognition.onerror = function (event) {
      if (mic.active === attempt) voiceFailure(event.error);
    };
    recognition.onend = function () { endListening(attempt); };
    paintVoice();
    attempt.timer = setTimeout(function () {
      if (mic.active === attempt && !attempt.started) voiceFailure('unavailable');
    }, 30000);
    try { recognition.start(); } catch (e) { voiceFailure(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'not-allowed' : 'unavailable'); }
  }

  function saveVoiceDecision(report) {
    var session = state.session;
    var item = currentItem();
    if (!item || decision()) return;
    var errors = report.words.filter(function (w) { return w.kind !== 'match'; });
    var log = loadLog();
    var previous = logAt(log, item.s, item.a);
    var memorised = progress()[String(item.s)] || {};
    var ok = errors.length === 0;
    // Apply the automatic verdict now. Keep only this ayah's earlier state
    // so an override can replace the verdict without double-counting a review.
    session.voiceDecision = { ok: ok, report: report, oldLog: previous < 0 ? null : log[previous],
      oldProgress: memorised[String(item.a)] || 0 };
    session.results.push({ s: item.s, a: item.a, ok: ok, voiceErrors: errors });
    applyMark(item, ok, errors);
    session.updatedAt = Date.now();
    saveSession();
  }

  function overrideVoice(ok) {
    var current = decision();
    var item = currentItem();
    if (!current || !item || current.ok === ok) return;
    var log = loadLog();
    var at = logAt(log, item.s, item.a);
    if (at >= 0) log.splice(at, 1);
    if (current.oldLog) log.push(current.oldLog);
    saveLog(log);
    var all = progress();
    var key = String(item.s);
    if (current.oldProgress) {
      var set = all[key] || (all[key] = {});
      set[String(item.a)] = current.oldProgress;
    } else if (all[key]) {
      delete all[key][String(item.a)];
      if (!Object.keys(all[key]).length) delete all[key];
    }
    saveProgress();
    var session = state.session;
    var result = session.results[session.results.length - 1];
    result.ok = current.ok = ok;
    applyMark(item, ok, result.voiceErrors);
    session.updatedAt = Date.now();
    saveSession();
    showDecision(el.voiceHeard.textContent);
  }

  function nextVoice() {
    if (!decision()) return;
    delete state.session.voiceDecision;
    advance();
    if (state.view === 'session') {
      window.scrollTo(0, 0);
      if (!el.mic.disabled) el.mic.focus({ preventScroll: true });
    }
  }

  function paintVoiceSummary(results) {
    if (!el.voiceErrors) return;
    el.voiceErrors.textContent = '';
    el.voiceSummary.hidden = true;
    results.forEach(function (result) {
      if (result.ok || !result.voiceErrors) return;
      var info = surahInfo(result.s);
      var words = result.voiceErrors.length ? result.voiceErrors : [{}];
      words.forEach(function (word) {
        var row = document.createElement('li');
        var ref = document.createElement('p');
        var pair = document.createElement('p');
        ref.className = 'hifz-voice-summary-ref';
        ref.textContent = 'سورة ' + (info ? info.name : result.s) + ' · الآية ' + arDigits.format(result.a);
        pair.textContent = word.kind ? 'المسموع: ' + (word.heard || 'لم تُلتقط كلمة') + ' | الصواب: ' +
          (word.expected || 'لا توجد كلمة هنا') : 'عُدّت الآية غلط بتصحيحك، دون تحديد كلمة بعينها.';
        row.appendChild(ref);
        row.appendChild(pair);
        el.voiceErrors.appendChild(row);
        el.voiceSummary.hidden = false;
      });
    });
  }

  function renderAyah() {
    var session = state.session;
    if (!session) return;
    var item = currentItem();
    if (!item) {
      finishSession();
      return;
    }

    var info = surahInfo(item.s);
    stopAudio();
    discardMic();
    mic.message = '';
    mic.fallback = '';
    clearVoice();
    if (decision()) mic.mode = 'voice';
    else if (mic.mode === 'voice' && !recognitionType()) {
      setVoiceMode('voice');
    }

    if (el.title) {
      el.title.textContent = session.review ? 'المراجعة' : 'سورة ' + (info ? info.name : item.s);
    }
    if (el.progress) {
      el.progress.textContent = 'الآية ' + (session.i + 1) + ' من ' + session.items.length;
    }
    if (el.fill) {
      el.fill.style.width = Math.round(((session.i + 1) / session.items.length) * 100) + '%';
    }
    if (el.ayahNum) el.ayahNum.textContent = item.a;
    if (el.ayahSurah) el.ayahSurah.textContent = info ? info.name : '';

    // The text goes back behind the veil for every new ayah.
    if (el.ayahText) {
      el.ayahText.textContent = '';
      el.ayahText.hidden = true;
      el.ayahText.classList.remove('is-missing');
    }
    if (el.veil) el.veil.hidden = mic.mode === 'voice';
    paintVoice();
    if (decision()) showDecision();

    paintRepeat();
    setStatus('');
    ensureCurrentText();
  }

  /* Ask for the text of the ayah in front of the user, and say so in Arabic
     if it cannot be fetched. */
  function ensureCurrentText() {
    var item = currentItem();
    if (!item) return;
    if (textOf(item.s, item.a)) {
      setStatus('');
      return;
    }

    setStatus('جارٍ تحميل نص الآية…');
    var wanted = { s: item.s, a: item.a };

    loadText(wanted.s).then(function () {
      var now = currentItem();
      if (!now || now.s !== wanted.s || now.a !== wanted.a) return;
      setStatus('');
      paintVoice();
      if (el.ayahText && !el.ayahText.hidden) revealText();
    }).catch(function () {
      var now = currentItem();
      if (!now || now.s !== wanted.s || now.a !== wanted.a) return;
      setStatus('تعذّر تحميل نص الآية. تحقق من اتصال الإنترنت ثم أعد المحاولة.');
      if (el.retry) el.retry.hidden = false;
    });
  }

  function revealText() {
    var item = currentItem();
    if (!item) return;
    var text = textOf(item.s, item.a);
    if (el.veil) el.veil.hidden = true;
    if (!el.ayahText) return;
    el.ayahText.hidden = false;
    el.ayahText.classList.toggle('is-missing', !text);
    if (!text) {
      el.ayahText.textContent =
        'لم يُحمَّل نص هذه الآية بعد. تحقق من اتصال الإنترنت ثم اضغط «إعادة المحاولة».';
      return;
    }

    /* Here the plain text is the default. The tajweed colours appear only
       when the reader's toggle is on, and only for a surah whose tagged text
       has already been fetched; one wrapping span keeps the card's centred
       flex layout working. */
    el.ayahText.innerHTML = '<span class="tj-line">' +
      App.tajweed.markup(item.s, item.a, text) + '</span>';

    if (App.tajweed.isOn() && !App.tajweed.cached(item.s)) {
      App.tajweed.load(item.s).then(function () {
        var now = currentItem();
        if (!now || now.s !== item.s || now.a !== item.a) return;
        if (el.ayahText.hidden || el.ayahText.classList.contains('is-missing')) return;
        revealText();
      }).catch(function () { /* the plain text stays, which is fine here */ });
    }
  }

  /* صحيح / غلط */
  function mark(ok) {
    var session = state.session;
    var item = currentItem();
    if (!session || !item) return;

    if (decision()) { overrideVoice(ok); return; }
    if (mic.mode === 'voice') return;
    session.results.push({ s: item.s, a: item.a, ok: ok });
    session.updatedAt = Date.now();

    applyMark(item, ok);
    advance();
  }

  function applyMark(item, ok, voiceErrors) {
    if (ok) {
      rememberCorrect(item.s, item.a);
      recordCorrectReview(item.s, item.a);
    } else {
      recordWrong(item.s, item.a, voiceErrors);
    }
  }

  function advance() {
    var session = state.session;
    session.i += 1;
    saveSession();

    if (session.i >= session.items.length) {
      finishSession();
      return;
    }
    renderAyah();
  }

  function finishSession() {
    var session = state.session;
    if (!session) return;
    stopAudio();
    state.last = session;
    state.session = null;
    clearSavedSession();

    // Nothing answered: there is no result to show.
    if (!session.results.length) {
      openHub();
      return;
    }
    showResults(session);
  }

  /* ----------------------------------------------------------- results --- */

  function showResults(session) {
    var right = 0;
    var wrong = [];
    for (var i = 0; i < session.results.length; i++) {
      var result = session.results[i];
      if (result.ok) right += 1;
      else wrong.push(result);
    }

    if (el.rRight) el.rRight.textContent = right;
    if (el.rWrong) el.rWrong.textContent = wrong.length;

    if (el.rMeta) {
      var first = session.items[0];
      var last = session.items[session.items.length - 1];
      var info = surahInfo(first.s);
      if (session.review) {
        el.rMeta.textContent = 'مراجعة · ' + ayahCount(session.results.length);
      } else if (info) {
        el.rMeta.textContent = 'سورة ' + info.name + ' · من ' + first.a + ' إلى ' + last.a;
      }
    }

    if (el.wrongCard) el.wrongCard.hidden = !wrong.length;
    if (el.wrongList) {
      var html = '';
      for (var j = 0; j < wrong.length; j++) {
        var w = wrong[j];
        var wInfo = surahInfo(w.s);
        var text = textOf(w.s, w.a);
        html += '<div class="hifz-wrong-row">' +
                  '<div class="hifz-wrong-ref">' +
                    '<span class="hifz-wrong-surah">' + (wInfo ? wInfo.name : 'سورة ' + w.s) + '</span>' +
                    '<span class="hifz-wrong-ayah">آية ' + w.a + '</span>' +
                  '</div>' +
                  '<p class="hifz-wrong-text' + (text ? '' : ' is-missing') + '">' +
                    (text || 'لم يُحمَّل نص هذه الآية.') +
                  '</p>' +
                '</div>';
      }
      el.wrongList.innerHTML = html;
    }

    if (el.rNote) {
      el.rNote.textContent = wrong.length
        ? 'الآيات التي أخطأت فيها محفوظة في سجل الأخطاء، وستعود للمراجعة لاحقًا اليوم ثم بعد يوم وثلاثة وسبعة وواحد وعشرين يومًا.'
        : 'أتممت الجلسة كلها بلا خطأ. بارك الله فيك.';
    }

    paintVoiceSummary(session.results);
    showView('results');
  }

  /* -------------------------------------------------------------- hub ----- */

  function openHub() {
    stopAudio();
    showView('hub');
    fillSurahSelect();
    var saved = parseInt(store.get(KEYS.pick, 0), 10);
    var info = surahInfo(saved) || surahInfo(1);
    if (el.surah && info) el.surah.value = String(info.n);
    chooseSurah(info ? info.n : 1);
    renderHub();
  }

  function startReview() {
    var due = dueToday();
    if (!due.length) return;
    var items = [];
    for (var i = 0; i < due.length; i++) {
      items.push({ s: due[i].s, a: due[i].a });
    }
    startSession(items, { review: true });
  }

  function startRange() {
    var range = rangeOf();
    if (!range || range.count < 1) {
      if (el.err) {
        el.err.textContent = 'اختر سورة، وتأكد أن آخر آية بعد أول آية.';
        el.err.hidden = false;
      }
      return;
    }
    var items = [];
    for (var a = range.from; a <= range.to; a++) items.push({ s: range.s, a: a });
    startSession(items, { review: false });
  }

  /* --------------------------------------------- the bar in the surah list -- */

  /* Draw a small bar inside every surah row that has been worked on, and
     leave the rest of the list exactly as it is. */
  function paintList(list) {
    if (!list) return;
    var rows = list.querySelectorAll('.surah-row');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var n = parseInt(row.getAttribute('data-surah'), 10);
      var info = surahInfo(n);
      if (!info) continue;

      var done = memorisedIn(n);
      var existing = row.querySelector('.hifz-bar');
      if (!done) {
        if (existing) existing.parentNode.removeChild(existing);
        continue;
      }

      var percent = Math.round((done / info.ayahs) * 100);
      var bar = existing;
      if (!bar) {
        bar = document.createElement('span');
        bar.className = 'hifz-bar';
        bar.innerHTML = '<span class="hifz-bar-track"><span class="hifz-bar-fill"></span></span>' +
                        '<span class="hifz-bar-note"></span>';
        var main = row.querySelector('.surah-main');
        if (!main) continue;
        main.appendChild(bar);
      }
      var fill = bar.querySelector('.hifz-bar-fill');
      if (fill) fill.style.width = percent + '%';
      var note = bar.querySelector('.hifz-bar-note');
      if (note) note.textContent = 'محفوظ ' + done + ' من ' + info.ayahs;
      bar.setAttribute('title', 'محفوظ ' + done + ' من ' + info.ayahs + ' آية');
    }
  }

  /* --------------------------------------------------------------- init --- */

  function cacheDom() {
    el.list = $('surah-list');
    el.listView = $('quran-list-view');
    el.entry = $('hifz-open');
    el.entrySub = $('hifz-open-sub');

    el.hubView = $('hifz-setup-view');
    el.hubBack = $('hifz-back');
    el.resume = $('hifz-resume');
    el.resumeText = $('hifz-resume-name');
    el.dueLine = $('hifz-due-line');
    el.dueList = $('hifz-due-list');
    el.reviewStart = $('hifz-review-start');
    el.surah = $('hifz-surah');
    el.from = $('hifz-from');
    el.to = $('hifz-to');
    el.count = $('hifz-count');
    el.err = $('hifz-err');
    el.start = $('hifz-start');

    el.sessionView = $('hifz-session-view');
    el.exit = $('hifz-exit');
    el.title = $('hifz-s-title');
    el.progress = $('hifz-s-progress');
    el.fill = $('hifz-s-fill');
    el.status = $('hifz-s-status');
    el.retry = $('hifz-s-retry');
    el.ayahNum = $('hifz-ayah-num');
    el.ayahSurah = $('hifz-ayah-surah');
    el.veil = $('hifz-veil');
    el.ayahText = $('hifz-ayah-text');
    el.play = $('hifz-play');
    el.playLabel = $('hifz-play-label');
    el.repeat = $('hifz-repeat');
    el.right = $('hifz-right');
    el.wrong = $('hifz-wrong');
    el.end = $('hifz-end');

    el.voiceMode = $('hifz-mode-voice');
    el.manualMode = $('hifz-mode-manual');
    el.voiceFallback = $('hifz-voice-fallback');
    el.voice = $('hifz-voice');
    el.voiceNote = $('hifz-voice-note');
    el.voiceNext = $('hifz-voice-next');
    el.mic = $('hifz-mic');
    el.micPrivacy = $('hifz-voice-privacy');
    el.micLabel = $('hifz-mic-label');
    el.voiceStatus = $('hifz-voice-status');
    el.voiceFeedback = $('hifz-voice-feedback');
    el.voiceHeard = $('hifz-voice-heard');
    el.voiceWords = $('hifz-voice-words');
    el.voiceScore = $('hifz-voice-score');
    el.voiceSummary = $('hifz-voice-summary');
    el.voiceErrors = $('hifz-voice-errors');

    el.resultsView = $('hifz-results-view');
    el.rBack = $('hifz-r-back');
    el.rMeta = $('hifz-r-meta');
    el.rRight = $('hifz-r-right');
    el.rWrong = $('hifz-r-wrong');
    el.wrongCard = $('hifz-wrong-card');
    el.wrongList = $('hifz-wrong-list');
    el.rNote = $('hifz-r-note');
    el.rAgain = $('hifz-r-again');
    el.rDone = $('hifz-r-done');
  }

  function wire() {
    if (el.entry) el.entry.addEventListener('click', openHub);
    if (el.hubBack) el.hubBack.addEventListener('click', showList);
    if (el.rBack) el.rBack.addEventListener('click', function () { openHub(); });
    if (el.rDone) el.rDone.addEventListener('click', function () { openHub(); });

    if (el.resume) {
      el.resume.addEventListener('click', function () {
        var saved = savedSession();
        if (!saved) return;
        state.session = saved;
        state.repeat = saved.repeat || 1;
        showView('session');
        renderAyah();
      });
    }

    if (el.surah) {
      el.surah.addEventListener('change', function () {
        chooseSurah(parseInt(el.surah.value, 10));
      });
    }
    if (el.from) el.from.addEventListener('change', paintCount);
    if (el.to) el.to.addEventListener('change', paintCount);
    if (el.start) el.start.addEventListener('click', startRange);
    if (el.reviewStart) el.reviewStart.addEventListener('click', startReview);

    if (el.voice && App.hifzMatch) {
      el.voiceMode.addEventListener('click', function () { if (mic.mode !== 'voice') setVoiceMode('voice'); });
      el.manualMode.addEventListener('click', function () { setVoiceMode('manual'); });
      el.mic.addEventListener('click', startListening);
      el.voiceNext.addEventListener('click', nextVoice);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && mic.active) interruptVoice();
    });
    window.addEventListener('pagehide', discardMic);

    if (el.veil) el.veil.addEventListener('click', revealText);
    if (el.play) {
      el.play.addEventListener('click', function () {
        if (mic.active) interruptVoice();
        if (state.playing) stopAudio();
        else playCurrent();
      });
    }
    if (el.repeat) el.repeat.addEventListener('click', cycleRepeat);
    if (el.right) el.right.addEventListener('click', function () { mark(true); });
    if (el.wrong) el.wrong.addEventListener('click', function () { mark(false); });
    if (el.end) el.end.addEventListener('click', finishSession);
    if (el.exit) el.exit.addEventListener('click', finishSession);

    if (el.retry) {
      el.retry.addEventListener('click', function () {
        var item = currentItem();
        if (!item) return;
        delete state.texts[item.s];     // ask again, in case the first try failed
        ensureCurrentText();
      });
    }

    if (el.rAgain) {
      el.rAgain.addEventListener('click', function () {
        var session = state.last;
        if (!session) { openHub(); return; }
        var items = [];
        for (var i = 0; i < session.items.length; i++) {
          items.push({ s: session.items[i].s, a: session.items[i].a });
        }
        startSession(items, { review: session.review });
      });
    }
  }

  function interruptVoice() {
    if (!mic.active) return;
    discardMic();
    clearVoice();
    mic.message = 'توقّف التسميع قبل حفظ النتيجة. يمكنك البدء من جديد.';
    paintVoice();
  }

  App.hifz = {

    init: function () {
      cacheDom();
      wire();
      progress();          // load the memorised ayahs once
      paintEntry();
      paintList(el.list);
    },

    /* Called by js/quran.js after the surah list is drawn. */
    paintList: paintList,

    /* Called by app.js when the Quran tab is opened again: like the reader,
       tapping the tab while inside a memorisation screen goes back to the
       list. The session itself is already saved, so nothing is lost. */
    onShow: function (again) {
      if (again && state.view !== 'list') showList();
    },

    /* The tab is being left: stop any recitation. */
    onHide: function () { interruptVoice(); stopAudio(); },

    /* Used by the test script. */
    getState: function () { return state; },
    getAudio: function () { return audio; },
    dueNow: function () { return dueToday(); }
  };
})();
