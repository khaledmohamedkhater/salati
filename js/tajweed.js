/* ==========================================================================
   tajweed.js — النص المشكّل بأحكام التجويد (the colour-coded tajweed text).

   WHERE THE TEXT COMES FROM
   https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?chapter_number=N
   The answer carries `text_uthmani_tajweed`: the Uthmani script with the
   tajweed rules already marked inside the text, like this:

     رَبِّ <tajweed class=madda_normal>ـٰ</tajweed>لَم<tajweed class=madda_permissible>ِي</tajweed>نَ

   No key, no account, no backend. Checked on 16 Dec 2026: all 114 surahs
   answer, 6236 ayahs in all, and the classes used across the whole Quran are
   the 17 in RULES below. Each surah is asked for once and then kept in
   localStorage under its number, exactly like the reader keeps a surah.

   WHAT IS THROWN AWAY
   - <span class=end>١</span>, the ayah number the source writes at the end of
     every ayah. The reader's card already shows the number, so keeping it
     would print it twice.
   - any class this app does not know: its text stays plain.

   WHAT IS KEPT AS TEXT
   The markup is parsed here and turned into <span class="tj tj-<rule>">
   elements; every other character is escaped before it reaches the page, so
   nothing the API sends can become markup of its own.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  /* ---------------------------------------------------------- the rules --- */

  /* The 17 classes the source marks, each with the rule it stands for and one
     short Arabic line. `ar` is the name shown in the legend, `note` is the
     explanation under it. Nothing is listed here that the source does not
     actually mark — no تفخيم/ترقيق row, because the source does not mark it. */
  var RULES = {
    madda_normal:       { ar: 'المد الطبيعي',      note: 'حرف مدّ ليس بعده همز ولا سكون، فيُمدّ حركتين.' },
    madda_permissible:  { ar: 'المد الجائز',       note: 'مدّ منفصل أو بدل، يجوز فيه المدّ حركتين أو أكثر.' },
    madda_obligatory:   { ar: 'المد الواجب',       note: 'مدّ متصل، يجب فيه المدّ أربع أو خمس حركات.' },
    madda_necessary:    { ar: 'المد اللازم',       note: 'حرف مدّ بعده سكون لازم، يُمدّ ست حركات.' },
    ghunnah:            { ar: 'الغنة',             note: 'نون أو ميم مشدّدة، يُصاحبها صوت من الأنف حركتين.' },
    idgham_ghunnah:     { ar: 'الإدغام بغنة',      note: 'نون ساكنة أو تنوين تدخل في حرف من (ينمو) مع غنة.' },
    idgham_wo_ghunnah:  { ar: 'الإدغام بغير غنة',  note: 'نون ساكنة أو تنوين تدخل في اللام أو الراء بلا غنة.' },
    idgham_shafawi:     { ar: 'الإدغام الشفوي',    note: 'ميم ساكنة تدخل في ميم بعدها، فتُدغم بغنة.' },
    idgham_mutajanisayn:{ ar: 'الإدغام المتجانسان', note: 'حرفان اتحدا مخرجًا واختلفا صفة، فيدخل أحدهما في الآخر.' },
    idgham_mutaqaribayn:{ ar: 'الإدغام المتقاربان', note: 'حرفان تقاربا مخرجًا وصفة، فيدخل أحدهما في الآخر.' },
    ikhafa:             { ar: 'الإخفاء',           note: 'نون ساكنة أو تنوين تُخفى مع غنة عند خمسة عشر حرفًا.' },
    ikhafa_shafawi:     { ar: 'الإخفاء الشفوي',    note: 'ميم ساكنة قبل الباء، تُخفى بغنة مع إطباق الشفتين.' },
    iqlab:              { ar: 'الإقلاب',           note: 'نون ساكنة أو تنوين تُقلب ميمًا مخفاة عند الباء.' },
    qalaqah:            { ar: 'القلقلة',           note: 'حرف من (قطب جد) ساكن، تُقلقل عند النطق به.' },
    ham_wasl:           { ar: 'همزة الوصل',        note: 'تُنطق في الابتداء وتسقط في الوصل بين الكلمات.' },
    laam_shamsiyah:     { ar: 'لام التعريف الشمسية', note: 'تُكتب ولا تُنطق، والحرف بعدها مشدّد.' },
    slnt:               { ar: 'حرف لا يُنطق',      note: 'حرف زائد في الرسم يُسقط عند الوصل أو الوقف.' }
  };

  /* The order the legend shows them in: the big families first, then the
     small ones. Every rule above appears exactly once. */
  var GROUPS = [
    { ar: 'المد', list: ['madda_normal', 'madda_permissible', 'madda_obligatory', 'madda_necessary'] },
    { ar: 'الغنة والإدغام', list: ['ghunnah', 'idgham_ghunnah', 'idgham_wo_ghunnah', 'idgham_shafawi'] },
    { ar: 'الإخفاء والإقلاب', list: ['ikhafa', 'ikhafa_shafawi', 'iqlab'] },
    { ar: 'القلقلة', list: ['qalaqah'] },
    { ar: 'الوصل والوقف', list: ['ham_wasl', 'laam_shamsiyah', 'slnt'] },
    { ar: 'الإدغام المتجانسان والمتقاربان', list: ['idgham_mutajanisayn', 'idgham_mutaqaribayn'] }
  ];

  /* The one honest line that sits above the legend. */
  var NOTE = 'الألوان تشرح أحكام التجويد على النص المكتوب، وهي عون على الدراسة لا حكم على صوت القارئ.';

  /* -------------------------------------------------------------- helpers --- */

  function esc(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function cacheKey(n) { return cfg.KEYS.tajweed + n; }

  function isRule(name) { return Object.prototype.hasOwnProperty.call(RULES, name); }

  /* The reader toggle, kept in the same saved object as the font size and
     the night mode (js/quran.js writes it). */
  function isOn() {
    var saved = store.get(cfg.KEYS.reader, null);
    return !!(saved && saved.tajweed);
  }

  /* --------------------------------------------------------------- cache --- */

  /* The reader asks for one ayah at a time, so the surah that was just read
     is kept in memory as well: without this every ayah would parse the whole
     saved surah again (Baqara is about 240 KB). */
  var memo = { n: 0, map: null };

  function cachedMap(n) {
    if (memo.n === n && memo.map) return memo.map;
    var saved = store.get(cacheKey(n), null);
    if (!saved || !saved.ayahs) return null;
    memo.n = n;
    memo.map = saved.ayahs;
    return memo.map;
  }

  /* Keep the newest TJ_KEEP surahs, drop the rest. */
  function prune(keep) {
    var saved = [];
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i);
        if (!key || key.indexOf(cfg.KEYS.tajweed) !== 0) continue;
        var value = store.get(key, null);
        saved.push({ key: key, savedAt: (value && value.savedAt) || 0 });
      }
    } catch (e) {
      return;
    }
    saved.sort(function (a, b) { return a.savedAt - b.savedAt; });
    var extra = saved.length - keep;
    for (var k = 0; k < extra; k++) store.remove(saved[k].key);
  }

  function saveMap(n, map) {
    var payload = { n: n, savedAt: Date.now(), source: 'api.quran.com', ayahs: map };
    memo.n = n;
    memo.map = map;
    if (store.set(cacheKey(n), payload)) return true;
    // No room left: make some, then try once more.
    prune(cfg.TJ_KEEP);
    if (store.set(cacheKey(n), payload)) return true;
    prune(1);
    return store.set(cacheKey(n), payload);
  }

  /* --------------------------------------------------------------- fetch --- */

  var pending = {};

  function normalize(json) {
    if (!json || !Array.isArray(json.verses) || !json.verses.length) return null;
    var map = {};
    for (var i = 0; i < json.verses.length; i++) {
      var verse = json.verses[i];
      if (!verse) continue;
      var tagged = verse.text_uthmani_tajweed;
      if (typeof tagged !== 'string' || !tagged) continue;
      var key = verse.verse_key ? String(verse.verse_key).split(':')[1] : '';
      var number = parseInt(key, 10);
      if (!number) number = i + 1;
      map[number] = tagged;
    }
    return Object.keys(map).length ? map : null;
  }

  /* The tagged text of one surah: from localStorage, or from the network.
     Rejects rather than returning something made up. */
  function load(n) {
    var map = cachedMap(n);
    if (map) return Promise.resolve(map);
    if (pending[n]) return pending[n];

    var url = cfg.TAJWEED_API + '?chapter_number=' + encodeURIComponent(n);
    var promise = App.api.getJson(url, 20000).then(function (json) {
      var fresh = normalize(json);
      if (!fresh) throw new Error('bad-response');
      saveMap(n, fresh);
      delete pending[n];
      return fresh;
    }).catch(function (error) {
      delete pending[n];
      throw error;
    });

    pending[n] = promise;
    return promise;
  }

  /* ---------------------------------------------------------------- markup --- */

  /* The source writes tags without quotes: <tajweed class=madda_normal>.
     One ayah in the whole Quran (32:3) arrives with a broken opening tag —
     a bare ">" where "<tajweed class=madda_normal" should be. A plain regex
     would leave a stray ">" in the text, so the text is walked by hand and
     anything that is not a tag this app knows is dropped. */
  function toHtml(raw) {
    var out = '';
    var stack = [];
    var text = '';
    var i = 0;
    var len = raw.length;

    function flush() {
      if (!text) return;
      // "<" and ">" are never part of the Arabic text; they only survive here
      // as leftovers of a broken tag, so they are dropped.
      out += esc(text.replace(/[<>]/g, ''));
      text = '';
    }

    while (i < len) {
      var lt = raw.indexOf('<', i);
      if (lt < 0) { text += raw.slice(i); break; }
      text += raw.slice(i, lt);

      var gt = raw.indexOf('>', lt);
      if (gt < 0) { text += raw.slice(lt); break; }
      var tag = raw.slice(lt + 1, gt);
      var open = /^tajweed\s+class=([A-Za-z_]+)$/.exec(tag);

      if (open) {
        flush();
        var rule = open[1];
        if (isRule(rule)) {
          out += '<span class="tj tj-' + rule + '" data-rule="' + rule + '">';
          stack.push(rule);
        } else {
          stack.push('');           // a class we do not colour: text stays plain
        }
        i = gt + 1;
        continue;
      }

      if (/^\/tajweed$/.test(tag)) {
        flush();
        if (stack.pop()) out += '</span>';
        i = gt + 1;
        continue;
      }

      if (/^span\s+class=end$/.test(tag)) {
        // The ayah number: the card shows it already, so skip the whole span.
        var close = raw.indexOf('</span>', gt);
        i = close < 0 ? len : close + 7;
        continue;
      }

      text += '<';                  // not a tag: keep the character as text
      i = lt + 1;
    }

    flush();
    while (stack.length) { if (stack.pop()) out += '</span>'; }
    return out;
  }

  /* The HTML for one ayah: coloured when the toggle is on and the surah is
     already here, the plain text otherwise. */
  function markup(surahNumber, ayahNumber, plain) {
    if (!isOn()) return esc(plain);
    var map = cachedMap(surahNumber);
    var raw = map ? map[ayahNumber] : '';
    if (!raw) return esc(plain);
    return toHtml(raw);
  }

  /* Is the tagged text of this surah here already? */
  function cached(n) { return !!cachedMap(n); }

  /* --------------------------------------------------------------- legend --- */

  function legendHtml() {
    var html = '<h3>دليل ألوان التجويد</h3>' +
      '<p class="tj-legend-note">' + NOTE + '</p>' +
      '<p class="tj-legend-src">الأحكام الملوّنة كما يرسمها المصدر على النص العثماني. ' +
        'اضغط أي حكم لترى مواضعه في السورة.</p>';

    for (var g = 0; g < GROUPS.length; g++) {
      var group = GROUPS[g];
      html += '<div class="tj-legend-group"><span class="tj-group-title">' + group.ar + '</span>';
      for (var i = 0; i < group.list.length; i++) {
        var rule = group.list[i];
        var info = RULES[rule];
        if (!info) continue;
        html += '<button class="tj-legend-row" type="button" data-rule="' + rule + '">' +
                  '<span class="tj-swatch tj-' + rule + '" aria-hidden="true"></span>' +
                  '<span class="tj-legend-text">' +
                    '<span class="tj-legend-name">' + info.ar + '</span>' +
                    '<span class="tj-legend-desc">' + info.note + '</span>' +
                  '</span>' +
                '</button>';
      }
      html += '</div>';
    }
    return html;
  }

  App.tajweed = {
    RULES: RULES,
    NOTE: NOTE,
    isOn: isOn,
    load: load,
    cached: cached,
    markup: markup,
    legendHtml: legendHtml,
    /* Used by the test script to check the parser against the real payload. */
    toHtml: toHtml
  };
})();
