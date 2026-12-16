/* ==========================================================================
   study.js — المتشابهات · معاني الكلمات · معلومات السورة وأسباب النزول

   كل شيء هنا يأتي من موسوعة قرآنية واحدة:
     https://api.quranpedia.net/v1
   مجانية، بلا مفتاح، وتسمح بالطلبات من أي موقع (CORS). سقفها 120 طلبًا في
   الدقيقة و10,000 في اليوم لكل عنوان، ولذلك:

   - كل نتيجة تُحفظ في localStorage بعد أول طلب، فلا يتكرر الطلب أبدًا.
   - الطلبات تمرّ في طابور واحد بمسافة بينها (config.QP_GAP_MS)، فلو فحصنا
     سورة كاملة لا نتجاوز السقف. وإذا ردّ الخادم بـ 429 نتوقف دقيقة ثم نكمل.
   - لا نخترع شيئًا: إن فشل الطلب ظهرت رسالة عربية قصيرة، وإن جاء الجواب
     فارغًا قلنا ذلك صريحًا.

   المسارات المستخدمة (كلها مُتحقَّق منها في 16 ديسمبر 2026):
     GET /ayah/{surah}/{ayah}/similar          الآيات المتشابهة
     GET /ayah/{surah}/{ayah}/meanings         معاني كلمات الآية (أربعة كتب)
     GET /ayah/{surah}/{ayah}/asbab            الكتب التي فيها سبب نزول هذه الآية
     GET /ayah/{surah}/{ayah}/book/{book_id}   نص سبب النزول (الواحدي = 2919)
     GET /surah/information/{surah}            معلومات السورة
     GET /mushafs/1/{surah}                    لمعرفة أي آيات لها سبب نزول
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  /* كتاب أسباب النزول: الواحدي (2919). تحقّقنا أن نصّه موجود للآيات التي
     يذكرها مسار /asbab، وأن غيره (460) يرجع فارغًا في معظم الآيات. */
  var ASBAB_BOOK = 2919;
  var ASBAB_BOOK_NAME = 'أسباب نزول القرآن — الواحدي';

  /* ------------------------------------------------------------ helpers --- */

  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function surahInfo(n) {
    var list = App.data.quran.surahs;
    for (var i = 0; i < list.length; i++) if (list[i].n === n) return list[i];
    return null;
  }

  function surahName(n) {
    var info = surahInfo(n);
    return info ? info.name : 'سورة ' + n;
  }

  /* HTML من المصدر ← نص عادي بفقرات. نرمي كل وسم، فنضمن ألا يصل إلى الصفحة
     أي شيء منقول كما هو. */
  function plain(value) {
    if (typeof value !== 'string') return '';
    var text = value
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]*>/g, '');
    var box = document.createElement('textarea');
    box.innerHTML = text;
    text = box.value;
    return text
      .replace(/\r/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function paragraphs(text) {
    var lines = String(text || '').split('\n');
    var html = '';
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      html += '<p class="info-p">' + esc(line) + '</p>';
    }
    return html;
  }

  /* تطبيع الكلمة العربية للمقارنة: نطرح الحركات والعلامات، ونوحّد الألف
     والياء والتاء المربوطة، ونبقي الحروف وحدها. */
  function normWord(word) {
    return String(word || '')
      .replace(/[\u0610-\u061A\u064B-\u0652\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .replace(/[^\u0621-\u064A]/g, '')
      .trim();
  }

  /* ------------------------------------------------------------- network --- */

  /* طابور واحد: كل طلب ينتظر دوره، وبين كل طلبين مسافة ثابتة. */
  var gate = Promise.resolve();
  var lastAt = 0;
  var blockedUntil = 0;
  var rateHit = false;

  function paced(run) {
    var job = gate.then(function () {
      var wait = cfg.QP_GAP_MS - (Date.now() - lastAt);
      if (blockedUntil > Date.now()) wait = Math.max(wait, blockedUntil - Date.now());
      if (wait < 0) wait = 0;
      return new Promise(function (resolve) { setTimeout(resolve, wait); }).then(function () {
        lastAt = Date.now();
        return run();
      });
    });
    gate = job.then(function () {}, function () {});
    return job;
  }

  function api(path) {
    return paced(function () {
      return App.api.getJson(cfg.QURANPEDIA_API + path, 20000).catch(function (error) {
        if (error && error.kind === 'http-429') {
          blockedUntil = Date.now() + cfg.QP_COOLDOWN_MS;
          rateHit = true;
        }
        throw error;
      });
    });
  }

  /* الحفظ: إن امتلأ المكان نحذف أقدم مدخلات quranpedia ثم نعيد المحاولة. */
  function pruneQp(keep) {
    var saved = [];
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key || key.indexOf('salati.qp.') !== 0) continue;
        if (key.indexOf(cfg.KEYS.qpHint) === 0) continue;
        var value = store.get(key, null);
        saved.push({ key: key, at: (value && (value.at || value.savedAt)) || 0 });
      }
    } catch (e) { return; }
    saved.sort(function (a, b) { return a.at - b.at; });
    var extra = saved.length - keep;
    for (var k = 0; k < extra; k++) store.remove(saved[k].key);
  }

  function save(key, value) {
    if (store.set(key, value)) return true;
    pruneQp(Math.max(20, Math.floor(cfg.QP_KEEP / 2)));
    return store.set(key, value);
  }

  var pending = {};

  function cached(key) {
    var value = store.get(key, null);
    return value && value.at ? value : null;
  }

  function fetchOnce(key, path, normalize) {
    var hit = cached(key);
    if (hit) return Promise.resolve({ data: hit, fromCache: true });
    if (pending[key]) return pending[key];
    var job = api(path).then(function (json) {
      var data = normalize(json);
      if (!data) throw new Error('bad-response');
      data.at = Date.now();
      save(key, data);
      delete pending[key];
      return { data: data, fromCache: false };
    }).catch(function (error) {
      delete pending[key];
      throw error;
    });
    pending[key] = job;
    return job;
  }

  /* ------------------------------------------------- 1 · المتشابهات --- */

  var SIM_MAX = 40;

  function simKey(s, a) { return cfg.KEYS.qpSim + s + ':' + a; }

  /* الجواب: مصفوفة مجموعات، كل مجموعة {notes, ayahs}. نحذف الآية نفسها،
     ونحذف المكرر بين المجموعات، ونحفظ نصًّا مضغوطًا. */
  function normalizeSimilar(json, selfSurah, selfAyah) {
    if (!Array.isArray(json)) return null;
    var groups = [];
    var seen = {};
    var total = 0;
    var truncated = false;

    for (var g = 0; g < json.length; g++) {
      var group = json[g] || {};
      var list = Array.isArray(group.ayahs) ? group.ayahs : [];
      var rows = [];
      for (var i = 0; i < list.length; i++) {
        var info = list[i] && list[i].info;
        if (!info) continue;
        var s = parseInt(info.surah_id, 10);
        var a = parseInt(info.number, 10);
        if (!s || !a) continue;
        if (s === selfSurah && a === selfAyah) continue;   // الآية نفسها ليست متشابهة مع نفسها
        var id = s + ':' + a;
        if (seen[id]) continue;
        if (total >= SIM_MAX) { truncated = true; continue; }
        seen[id] = true;
        rows.push([s, a, String(info.text || '')]);
        total += 1;
      }
      if (rows.length) groups.push({ note: plain(group.notes || ''), rows: rows });
    }
    return { count: total, truncated: truncated, groups: groups };
  }

  function loadSimilar(s, a) {
    return fetchOnce(simKey(s, a), '/ayah/' + s + '/' + a + '/similar', function (json) {
      return normalizeSimilar(json, s, a);
    });
  }

  /* بطاقة صغيرة تحت الآية: العدد، ثم كل آية متشابهة مع اسمها ورقمها. */
  var SIM_SHOW = 3;

  function cardHtml(s, a, data) {
    if (!data.count) {
      return '<div class="sim-card is-empty">' +
               '<span class="sim-title">المتشابهات</span>' +
               '<span class="sim-none">لا توجد آيات متشابهة محفوظة لهذه الآية.</span>' +
             '</div>';
    }

    var html = '<div class="sim-card">' +
      '<div class="sim-head">' +
        '<span class="sim-title">المتشابهات</span>' +
        '<span class="sim-count">' + data.count + ' آية</span>' +
      '</div>';

    var shown = 0;
    for (var g = 0; g < data.groups.length; g++) {
      var group = data.groups[g];
      if (group.note) html += '<p class="sim-note">' + esc(group.note) + '</p>';
      for (var r = 0; r < group.rows.length; r++) {
        var row = group.rows[r];
        var hidden = shown >= SIM_SHOW;
        html += '<button class="sim-row' + (hidden ? ' is-extra' : '') + '" type="button" ' +
                  'data-s="' + row[0] + '" data-a="' + row[1] + '">' +
                  '<span class="sim-ref">' + esc(surahName(row[0])) + ' · ' + row[1] + '</span>' +
                  '<span class="sim-text">' + esc(row[2]) + '</span>' +
                '</button>';
        shown += 1;
      }
    }

    if (shown > SIM_SHOW) {
      html += '<button class="sim-more" type="button">عرض بقية المتشابهات (' + (shown - SIM_SHOW) + ')</button>';
    }
    if (data.truncated) html += '<p class="sim-more-note">هناك متشابهات أخرى لم تُعرض.</p>';
    return html + '</div>';
  }

  function fillSlot(slot, s, a) {
    loadSimilar(s, a).then(function (result) {
      slot.innerHTML = cardHtml(s, a, result.data);
      slot.setAttribute('data-done', '1');
    }).catch(function () {
      slot.innerHTML = '<div class="sim-card is-error">' +
        '<span class="sim-title">المتشابهات</span>' +
        '<span class="sim-none">تعذّر تحميل المتشابهات. تأكد من اتصال الإنترنت.</span>' +
        '</div>';
      slot.setAttribute('data-done', '1');
    });
  }

  /* الآيات تُرسم على دفعات، فلا نطلب إلا ما وصل إليه القارئ فعلًا. */
  var observer = null;

  function observe(root) {
    if (!root) return;
    var slots = root.querySelectorAll('.sim-slot:not([data-queued])');
    for (var i = 0; i < slots.length; i++) {
      (function (slot) {
        slot.setAttribute('data-queued', '1');
        var s = parseInt(slot.getAttribute('data-sim-s'), 10);
        var a = parseInt(slot.getAttribute('data-sim-a'), 10);
        if (!s || !a) return;
        if (!observer) { fillSlot(slot, s, a); return; }
        slot.setAttribute('data-s', String(s));
        slot.setAttribute('data-a', String(a));
        observer.observe(slot);
      })(slots[i]);
    }
  }

  function makeObserver() {
    if (!('IntersectionObserver' in window)) return null;
    return new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        fillSlot(entry.target,
          parseInt(entry.target.getAttribute('data-s'), 10),
          parseInt(entry.target.getAttribute('data-a'), 10));
      }
    }, { rootMargin: '260px 0px' });
  }

  /* ------------------------------------ فحص سورة كاملة للمتشابهات --- */

  var scan = { surah: 0, running: false, stop: false, checked: {}, found: 0, total: 0 };

  /* ما فُحص من هذه السورة سابقًا: كل مفتاح محفوظ يعني آية سُئل عنها. */
  function scanProgress(surah) {
    var checked = {};
    var found = 0;
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key || key.indexOf(cfg.KEYS.qpSim + surah + ':') !== 0) continue;
        var ayah = parseInt(key.slice((cfg.KEYS.qpSim + surah + ':').length), 10);
        if (!ayah) continue;
        var value = store.get(key, null);
        checked[ayah] = true;
        if (value && value.count > 0) found += 1;
      }
    } catch (e) { /* لا شيء */ }
    return { checked: checked, found: found };
  }

  function renderScan() {
    if (!el.simBody) return;
    var info = surahInfo(scan.surah);
    var done = Object.keys(scan.checked).length;
    if (el.simSub) {
      el.simSub.textContent = (info ? info.name : '') + ' · تم فحص ' + done + ' من ' + scan.total +
        ' آية · وُجدت ' + scan.found + ' آية لها متشابهات';
    }

    var html = '';
    var rows = [];
    for (var a = 1; a <= scan.total; a++) {
      if (!scan.checked[a]) continue;
      var value = store.get(simKey(scan.surah, a), null);
      if (!value || !value.count) continue;
      rows.push({ a: a, count: value.count });
    }

    if (rows.length) {
      html += '<div class="sim-list">';
      for (var i = 0; i < rows.length; i++) {
        html += '<button class="sim-list-row" type="button" data-s="' + scan.surah + '" data-a="' + rows[i].a + '">' +
                  '<span class="sim-list-num">' + rows[i].a + '</span>' +
                  '<span class="sim-list-text">آية ' + rows[i].a + '</span>' +
                  '<span class="sim-list-count">' + rows[i].count + ' متشابهة</span>' +
                '</button>';
      }
      html += '</div>';
    } else if (done >= scan.total) {
      html += '<p class="sim-none-line">لا توجد آيات متشابهة محفوظة في هذه السورة كلها.</p>';
    }

    if (done < scan.total) {
      html += '<p class="sim-progress">' + (scan.running ? 'جارٍ الفحص…' : 'لم يكتمل فحص السورة بعد.') + '</p>';
    }

    el.simBody.innerHTML = html;

    if (el.simScan) {
      if (scan.running) {
        el.simScan.hidden = false;
        el.simScan.textContent = 'إيقاف الفحص';
        el.simScan.setAttribute('data-mode', 'stop');
      } else if (done < scan.total) {
        el.simScan.hidden = false;
        el.simScan.textContent = 'افحص بقية السورة (' + (scan.total - done) + ' آية)';
        el.simScan.setAttribute('data-mode', 'go');
      } else {
        el.simScan.hidden = true;
      }
    }
  }

  function runScan() {
    if (scan.running) return;
    scan.running = true;
    scan.stop = false;
    rateHit = false;
    renderScan();

    function step(a) {
      if (scan.stop || a > scan.total) { finish(); return; }
      if (scan.checked[a]) { step(a + 1); return; }
      loadSimilar(scan.surah, a).then(function (result) {
        scan.checked[a] = true;
        if (result.data.count) scan.found += 1;
        renderScan();
        step(a + 1);
      }).catch(function () {
        scan.running = false;
        if (el.simBody) {
          var note = rateHit
            ? 'توقفنا مؤقتًا لأن الخادم طلب التمهّل (تجاوزنا حد الطلبات). انتظر دقيقة ثم اضغط «افحص بقية السورة».'
            : 'تعذّر إكمال الفحص. تأكد من اتصال الإنترنت ثم اضغط «افحص بقية السورة».';
          el.simBody.insertAdjacentHTML('beforeend', '<p class="sim-error">' + esc(note) + '</p>');
        }
        renderScan();
      });
    }

    function finish() {
      scan.running = false;
      renderScan();
    }

    step(1);
  }

  function openSim() {
    var surah = App.quran.currentSurah();
    if (!surah) return;
    var info = surahInfo(surah);
    scan.surah = surah;
    scan.total = info ? info.ayahs : 0;
    var progress = scanProgress(surah);
    scan.checked = progress.checked;
    scan.found = progress.found;
    scan.running = false;
    scan.stop = false;

    if (el.simTitle) el.simTitle.textContent = 'متشابهات ' + (info ? info.name : '');
    if (el.simHint) {
      el.simHint.textContent = 'الآيات التي لها نظائر في سور أخرى. اضغط أي آية لتقرأها في المصحف، ' +
        'ثم تجد بطاقة المتشابهات تحت الآية.';
    }
    renderScan();
    openSheet(el.simSheet);
    // سورة قصيرة: نكمل الفحص فورًا. الطويلة تُفحص على مراحل حتى لا نطيل الانتظار.
    if (Object.keys(scan.checked).length < scan.total && scan.total <= 20) runScan();
  }

  /* --------------------------------------------- 2 · معاني الكلمات --- */

  function meanKey(s, a) { return cfg.KEYS.qpMean + s + ':' + a; }

  function normalizeMeanings(json) {
    if (!Array.isArray(json)) return null;
    var books = [];
    for (var i = 0; i < json.length; i++) {
      var item = json[i] || {};
      var info = item.book_info || {};
      var words = Array.isArray(item.words) ? item.words : [];
      var rows = [];
      for (var w = 0; w < words.length; w++) {
        var word = words[w] || {};
        var text = String(word.text || '').trim();
        var meaning = plain(word.meaning || '');
        if (!text || !meaning) continue;
        rows.push([text, meaning]);
      }
      if (rows.length) {
        books.push({
          name: String(info.name || ''),
          author: String(info.author || ''),
          words: rows
        });
      }
    }
    return { books: books, empty: books.length === 0 };
  }

  function loadMeanings(s, a) {
    return fetchOnce(meanKey(s, a), '/ayah/' + s + '/' + a + '/meanings', normalizeMeanings);
  }

  /* الكلمة كما كُتبت في الآية ← معناها من أول كتاب يذكرها. */
  function findMeaning(books, word) {
    var target = normWord(word);
    if (!target) return null;
    var i, b, rows, r;

    for (b = 0; b < books.length; b++) {
      rows = books[b].words;
      for (r = 0; r < rows.length; r++) {
        if (normWord(rows[r][0]) === target) {
          return { word: rows[r][0], meaning: rows[r][1], book: books[b] };
        }
      }
    }

    for (b = 0; b < books.length; b++) {
      rows = books[b].words;
      for (r = 0; r < rows.length; r++) {
        var parts = String(rows[r][0]).split(/\s+/);
        if (parts.length < 2) continue;
        for (var p = 0; p < parts.length; p++) {
          if (normWord(parts[p]) === target) {
            return { word: rows[r][0], meaning: rows[r][1], book: books[b] };
          }
        }
      }
    }

    /* عبارة من كلمتين مثل «بسم الله»: الكلمة التي ضغطها هي أولها. */
    if (target.length >= 3) {
      for (b = 0; b < books.length; b++) {
        rows = books[b].words;
        for (r = 0; r < rows.length; r++) {
          var raw = String(rows[r][0]);
          if (raw.indexOf(' ') < 0) continue;
          var joined = normWord(raw);
          if (joined.length > target.length && joined.indexOf(target) === 0) {
            return { word: rows[r][0], meaning: rows[r][1], book: books[b] };
          }
        }
      }
    }
    return null;
  }

  var wordState = { s: 0, a: 0, word: '' };

  function paintWord(payload) {
    if (!el.wordBody) return;
    var info = surahInfo(wordState.s);
    if (el.wordSub) {
      el.wordSub.textContent = (info ? info.name : '') + ' · الآية ' + wordState.a;
    }
    if (el.wordWord) el.wordWord.textContent = payload.word || wordState.word;

    if (payload.kind === 'loading') {
      el.wordBody.innerHTML = '<p class="word-note">جارٍ البحث عن معنى الكلمة…</p>';
      return;
    }
    if (payload.kind === 'error') {
      el.wordBody.innerHTML = '<p class="word-note is-error">تعذّر تحميل معاني هذه الآية. ' +
        'تأكد من اتصال الإنترنت ثم حاول مرة أخرى.</p>';
      return;
    }
    if (payload.kind === 'none') {
      el.wordBody.innerHTML = '<p class="word-note">لا توجد معاني كلمات محفوظة لهذه الآية في المصدر.</p>';
      return;
    }
    if (payload.kind === 'missing') {
      el.wordBody.innerHTML = '<p class="word-note">لا يوجد معنى مسجَّل لهذه الكلمة في كتب المعاني. ' +
        'جرّب كلمة أخرى من الآية.</p>';
      return;
    }

    el.wordBody.innerHTML =
      '<p class="word-meaning">' + esc(payload.meaning) + '</p>' +
      '<p class="word-src">المصدر: ' + esc(payload.book) +
        (payload.author ? ' — ' + esc(payload.author) : '') +
        ' · موسوعة قرآنية (quranpedia.net)</p>';
  }

  function openWord(s, a, word) {
    wordState.s = s;
    wordState.a = a;
    wordState.word = word;
    if (el.wordWord) el.wordWord.textContent = word;
    paintWord({ kind: 'loading' });
    openSheet(el.wordSheet);

    loadMeanings(s, a).then(function (result) {
      if (wordState.s !== s || wordState.a !== a) return;
      var data = result.data;
      if (!data.books.length) { paintWord({ kind: 'none' }); return; }
      var hit = findMeaning(data.books, word);
      if (!hit) { paintWord({ kind: 'missing' }); return; }
      paintWord({
        kind: 'ok',
        word: hit.word,
        meaning: hit.meaning,
        book: hit.book.name,
        author: hit.book.author
      });
    }).catch(function () {
      if (wordState.s !== s || wordState.a !== a) return;
      paintWord({ kind: 'error' });
    });
  }

  /* نغلّف كل كلمة في <span class="w"> لتكون قابلة للضغط، مع الحفاظ على
     وسوم التجويد كما هي (نغلقها ونعيد فتحها عند حدود الكلمة). */
  function wrapWords(html) {
    if (!html) return html;
    var pattern = /(<span\b[^>]*>)|(<\/span>)|([^\s<]+)|(\s+)/g;
    var out = '';
    var stack = [];
    var inWord = false;
    var match;

    function closeWord() {
      if (!inWord) return;
      for (var i = stack.length - 1; i >= 0; i--) out += '</span>';
      out += '</span>';
      for (var j = 0; j < stack.length; j++) out += stack[j];
      inWord = false;
    }

    while ((match = pattern.exec(html))) {
      var open = match[1];
      var close = match[2];
      var word = match[3];
      var space = match[4];

      if (open) {
        stack.push(open);
        out += open;
        continue;
      }
      if (close) {
        stack.pop();
        out += close;
        continue;
      }
      if (word) {
        if (!inWord) { out += '<span class="w">'; inWord = true; }
        out += word;
        continue;
      }
      if (space) {
        closeWord();
        out += space;
      }
    }
    closeWord();
    return out;
  }

  /* ------------------------------- 3 · معلومات السورة وأسباب النزول --- */

  function infoKey(n) { return cfg.KEYS.qpInfo + n; }
  function flagsKey(n) { return cfg.KEYS.qpFlags + n; }
  function asbabKey(s, a) { return cfg.KEYS.qpAsbab + s + ':' + a; }

  /* الحقول التي نعرضها، بالترتيب، من /surah/information/{n}. */
  var INFO_FIELDS = [
    { key: 'asmaoha',      title: 'أسماؤها ومعنى اسمها' },
    { key: 'introduction', title: 'نبذة عن السورة' },
    { key: 'topics',       title: 'موضوعاتها' },
    { key: 'purposes',     title: 'مقاصدها' },
    { key: 'grace',        title: 'فضلها' },
    { key: 'prophet',      title: 'ما تعلّق بها من هدي النبي ﷺ' },
    { key: 'revelation',   title: 'سبب نزول السورة (كما ذكره المصدر)' }
  ];

  function normalizeInfo(json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
    function field(name) {
      var value = json[name];
      if (!value) return '';
      if (typeof value === 'string') return plain(value);
      return plain(value.value);
    }
    function fact(name) {
      var value = json[name];
      if (!value) return '';
      if (typeof value === 'string') return plain(value);
      if (typeof value.value === 'number') return String(value.value);
      return plain(value.value);
    }
    var ayahCounts = [];
    if (Array.isArray(json.ayahs_count)) {
      for (var i = 0; i < json.ayahs_count.length; i++) {
        var row = json.ayahs_count[i] || {};
        if (row.title && row.value) ayahCounts.push(row.title + ': ' + row.value);
      }
    }
    var data = {
      type: fact('surah_type'),
      ayahs: fact('ayahs_count'),
      words: fact('words_count'),
      order: fact('descent'),
      ayahCounts: ayahCounts
    };
    for (var f = 0; f < INFO_FIELDS.length; f++) {
      data[INFO_FIELDS[f].key] = field(INFO_FIELDS[f].key);
    }
    var any = false;
    for (var k in data) { if (typeof data[k] === 'string' && data[k]) any = true; }
    if (!any) return null;
    return data;
  }

  function loadInfo(n) {
    return fetchOnce(infoKey(n), '/surah/information/' + n, normalizeInfo);
  }

  /* أي آيات هذه السورة لها سبب نزول: من أعلام المصدر نفسه. */
  function normalizeFlags(json) {
    if (!Array.isArray(json)) return null;
    var ayahs = [];
    for (var i = 0; i < json.length; i++) {
      var ayah = json[i] || {};
      var options = Array.isArray(ayah.options) ? ayah.options : [];
      if (options.indexOf('asbab') > -1) ayahs.push(parseInt(ayah.number, 10));
    }
    return { ayahs: ayahs };
  }

  function loadFlags(n) {
    return fetchOnce(flagsKey(n), '/mushafs/1/' + n, normalizeFlags);
  }

  function normalizeAsbab(json) {
    if (!json || typeof json !== 'object') return null;
    var content = Array.isArray(json.content) ? json.content : [];
    var parts = [];
    for (var i = 0; i < content.length; i++) {
      var text = plain(content[i] && content[i].text);
      if (text) parts.push(text);
    }
    if (!parts.length) return null;
    return { text: parts.join('\n\n'), book: (json.book && json.book.name) || ASBAB_BOOK_NAME };
  }

  function loadAsbab(s, a) {
    return fetchOnce(asbabKey(s, a), '/ayah/' + s + '/' + a + '/book/' + ASBAB_BOOK, normalizeAsbab);
  }

  var infoState = { surah: 0, flags: null, openAyah: 0 };

  function infoFacts(n, data) {
    var bundled = surahInfo(n);
    var rows = [];
    var type = (data && data.type) || (bundled ? bundled.type : '');
    if (type) rows.push(['نوعها', type]);
    rows.push(['عدد آياتها', bundled ? String(bundled.ayahs) : (data && data.ayahs) || '']);
    if (data && data.order) rows.push(['ترتيب نزولها', data.order]);
    if (data && data.words) rows.push(['عدد كلماتها', data.words]);

    var html = '<div class="info-facts">';
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i][1]) continue;
      html += '<div class="info-fact"><span class="info-fact-label">' + esc(rows[i][0]) + '</span>' +
                '<span class="info-fact-value">' + esc(rows[i][1]) + '</span></div>';
    }
    return html + '</div>';
  }

  function renderInfo() {
    if (!el.infoBody) return;
    var n = infoState.surah;
    var info = surahInfo(n);
    if (el.infoTitle) el.infoTitle.textContent = 'عن سورة ' + (info ? info.name : n);
    if (el.infoSub) {
      el.infoSub.textContent = (info ? info.full : '') + ' — من موسوعة قرآنية (quranpedia.net)';
    }

    var html = '<p class="info-note">جارٍ تحميل معلومات السورة…</p>';
    el.infoBody.innerHTML = html;

    loadInfo(n).then(function (result) {
      if (infoState.surah !== n) return;
      var data = result.data;
      var out = infoFacts(n, data);
      for (var f = 0; f < INFO_FIELDS.length; f++) {
        var field = INFO_FIELDS[f];
        var text = data[field.key];
        if (!text) continue;
        out += '<section class="info-section">' +
                 '<h3 class="info-h">' + esc(field.title) + '</h3>' +
                 paragraphs(text) +
               '</section>';
      }
      out += asbabBox(n);
      el.infoBody.innerHTML = out;
      paintAsbab(n);
    }).catch(function () {
      if (infoState.surah !== n) return;
      el.infoBody.innerHTML = infoFacts(n, null) +
        '<p class="info-note is-error">تعذّر تحميل معلومات السورة. تأكد من اتصال الإنترنت ثم أعد فتح اللوحة.</p>' +
        asbabBox(n);
      paintAsbab(n);
    });
  }

  /* أسباب النزول: زر يجلب قائمة الآيات، ثم كل آية تُفتح بنصّها عند الضغط. */
  function asbabBox(n) {
    var bundled = surahInfo(n);
    return '<section class="info-section" id="asbab-box" data-surah="' + n + '">' +
             '<h3 class="info-h">أسباب النزول لآيات السورة</h3>' +
             '<p class="info-p" id="asbab-hint">أسباب النزول تُذكر لآيات بعينها. اضغط الزر لنعرف آيات هذه السورة التي لها سبب نزول.</p>' +
             '<button class="btn btn-ghost btn-small" id="asbab-load" type="button">اعرض آيات أسباب النزول</button>' +
             '<div id="asbab-list"></div>' +
           '</section>';
  }

  var ASBAB_CHIPS = 24;

  function paintAsbab(n) {
    var box = $('asbab-box');
    if (!box || !el.infoBody) return;
    var load = $('asbab-load');
    var list = $('asbab-list');
    if (!load || !list) return;

    if (!infoState.flags) {
      load.hidden = false;
      load.textContent = 'اعرض آيات أسباب النزول';
      list.innerHTML = '';
      return;
    }

    load.hidden = true;
    var ayahs = infoState.flags.ayahs;
    if (!ayahs.length) {
      list.innerHTML = '<p class="info-p">لا توجد أسباب نزول مذكورة لآيات هذه السورة في المصدر.</p>';
      return;
    }

    /* نصّ الآية المفتوحة فوق القائمة، حتى يظهر تحت العنوان مباشرة. */
    var html = '<div class="asbab-body" id="asbab-body"></div><div class="asbab-chips">';
    for (var i = 0; i < ayahs.length; i++) {
      var extra = i >= ASBAB_CHIPS;
      html += '<button class="asbab-chip' + (extra ? ' is-extra' : '') + '" type="button" data-a="' + ayahs[i] + '">آية ' + ayahs[i] + '</button>';
    }
    html += '</div>';
    if (ayahs.length > ASBAB_CHIPS) {
      html += '<button class="asbab-more" type="button">عرض بقية الآيات (' + (ayahs.length - ASBAB_CHIPS) + ')</button>';
    }
    list.innerHTML = html;
  }

  function openAsbab(n, a) {
    var body = $('asbab-body');
    if (!body) return;
    infoState.openAyah = a;
    body.innerHTML = '<p class="info-p">جارٍ تحميل سبب النزول…</p>';
    loadAsbab(n, a).then(function (result) {
      if (infoState.openAyah !== a || infoState.surah !== n) return;
      body.innerHTML = '<h4 class="asbab-title">الآية ' + a + '</h4>' +
        paragraphs(result.data.text) +
        '<p class="info-src">المصدر: ' + esc(result.data.book) + ' · موسوعة قرآنية (quranpedia.net)</p>';
      if (body.scrollIntoView) body.scrollIntoView({ block: 'start' });
    }).catch(function () {
      if (infoState.openAyah !== a) return;
      body.innerHTML = '<p class="info-p is-error">تعذّر تحميل سبب النزول لهذه الآية.</p>';
    });
  }

  function loadFlagsThenPaint(n) {
    var load = $('asbab-load');
    if (load) { load.disabled = true; load.textContent = 'جارٍ التحميل…'; }
    loadFlags(n).then(function (result) {
      if (infoState.surah !== n) return;
      infoState.flags = result.data;
      if (load) load.disabled = false;
      paintAsbab(n);
    }).catch(function () {
      if (infoState.surah !== n) return;
      if (load) { load.disabled = false; load.textContent = 'أعد المحاولة'; }
      var list = $('asbab-list');
      if (list) list.innerHTML = '<p class="info-p is-error">تعذّر تحميل أسباب النزول. تأكد من اتصال الإنترنت.</p>';
    });
  }

  function openInfo() {
    var n = App.quran.currentSurah();
    if (!n) return;
    infoState.surah = n;
    infoState.flags = null;
    infoState.openAyah = 0;
    renderInfo();
    openSheet(el.infoSheet);

    var bundled = surahInfo(n);
    // سورة قصيرة: قائمة أسباب النزول صغيرة، فنجلبها فورًا.
    if (bundled && bundled.ayahs <= 40) loadFlagsThenPaint(n);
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

  /* --------------------------------------------------------------- DOM --- */

  var el = {};

  function cacheDom() {
    el.simSheet   = $('sim-sheet');
    el.simTitle   = $('sim-title');
    el.simSub     = $('sim-sub');
    el.simHint    = $('sim-hint');
    el.simBody    = $('sim-body');
    el.simScan    = $('sim-scan');
    el.wordSheet  = $('word-sheet');
    el.wordWord   = $('word-word');
    el.wordSub    = $('word-sub');
    el.wordBody   = $('word-body');
    el.infoSheet  = $('info-sheet');
    el.infoTitle  = $('info-title');
    el.infoSub    = $('info-sub');
    el.infoBody   = $('info-body');
    el.simBtn     = $('btn-sim');
    el.infoBtn    = $('btn-surah-info');
  }

  function jumpTo(s, a) {
    closeSheet(el.simSheet);
    closeSheet(el.wordSheet);
    closeSheet(el.infoSheet);
    App.quran.open(s, a);
  }

  function wire() {
    if (el.simBtn) el.simBtn.addEventListener('click', openSim);
    if (el.infoBtn) el.infoBtn.addEventListener('click', openInfo);

    if (el.simScan) {
      el.simScan.addEventListener('click', function () {
        if (scan.running) { scan.stop = true; scan.running = false; renderScan(); return; }
        runScan();
      });
    }

    if (el.simBody) {
      el.simBody.addEventListener('click', function (event) {
        var row = event.target.closest ? event.target.closest('.sim-list-row') : null;
        if (!row) return;
        jumpTo(parseInt(row.getAttribute('data-s'), 10), parseInt(row.getAttribute('data-a'), 10));
      });
    }

    if (el.infoBody) {
      el.infoBody.addEventListener('click', function (event) {
        var load = event.target.closest ? event.target.closest('#asbab-load') : null;
        if (load) { loadFlagsThenPaint(infoState.surah); return; }
        var more = event.target.closest ? event.target.closest('.asbab-more') : null;
        if (more) {
          var extras = el.infoBody.querySelectorAll('.asbab-chip.is-extra');
          for (var i = 0; i < extras.length; i++) extras[i].classList.remove('is-extra');
          more.hidden = true;
          return;
        }
        var chip = event.target.closest ? event.target.closest('.asbab-chip') : null;
        if (chip) { openAsbab(infoState.surah, parseInt(chip.getAttribute('data-a'), 10)); }
      });
    }

    var sheets = [el.simSheet, el.wordSheet, el.infoSheet];
    for (var i = 0; i < sheets.length; i++) {
      (function (sheet) {
        if (!sheet) return;
        var closers = sheet.querySelectorAll('[data-close]');
        for (var c = 0; c < closers.length; c++) {
          closers[c].addEventListener('click', function () { closeSheet(sheet); });
        }
      })(sheets[i]);
    }

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      closeSheet(el.simSheet);
      closeSheet(el.wordSheet);
      closeSheet(el.infoSheet);
    });
  }

  /* نقرة داخل الآية: كلمة ← معناها، صف متشابه ← الانتقال إليه، بطاقة ← لا شيء.
     ترجع true إذا تعاملنا مع النقرة، فلا يُفتح التفسير فوقها. */
  function handleClick(target) {
    if (!target || !target.closest) return false;

    var row = target.closest('.sim-row');
    if (row) {
      jumpTo(parseInt(row.getAttribute('data-s'), 10), parseInt(row.getAttribute('data-a'), 10));
      return true;
    }

    var more = target.closest('.sim-more');
    if (more) {
      var card = more.closest('.sim-card');
      if (card) {
        var extras = card.querySelectorAll('.sim-row.is-extra');
        for (var i = 0; i < extras.length; i++) extras[i].classList.remove('is-extra');
      }
      more.hidden = true;
      return true;
    }

    if (target.closest('.sim-card')) return true;

    var word = target.closest('.ayah-text .w');
    if (word) {
      var block = word.closest('.ayah');
      var surah = App.quran.currentSurah();
      var number = block ? parseInt(block.getAttribute('data-n'), 10) : 0;
      if (surah && number) {
        var text = String(word.textContent || '').trim();
        if (text) openWord(surah, number, text);
      }
      return true;
    }
    return false;
  }

  App.study = {

    init: function () {
      cacheDom();
      observer = makeObserver();
      wire();
    },

    /* تستخدمها quran.js عند رسم كل آية. */
    wrapWords: wrapWords,

    /* تستخدمها quran.js بعد رسم دفعة آيات جديدة. */
    observe: observe,

    handleClick: handleClick,

    onSurahOpen: function () {
      if (scan.running) { scan.stop = true; scan.running = false; }
      infoState.surah = 0;
      infoState.flags = null;
    }
  };
})();
