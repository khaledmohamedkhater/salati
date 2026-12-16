/* ==========================================================================
   tafsir.js — مقارنة التفاسير (scholar mode).

   Ten well known ayahs ship inside the app with three tafsirs each:
   ابن كثير، الطبري، السعدي. They were copied once from Quran.com's API
   (edition ids 14, 15 and 91) and are stored in js/data/tafsir.js, so the
   comparison works with no network.

   For any other ayah the user can type "سورة:آية" and the app tries to fetch
   the same three editions live. If that fails it says so plainly instead of
   showing something it does not have.

   Why not alquran.cloud for these three? Its Arabic tafsir editions are
   الميسر والجلالين والقرطبي والبغوي والوسيط وتنوير المقباس — it has no Ibn
   Kathir, Saadi or Tabari in Arabic. That is why the data comes from
   Quran.com, and the screen says so.
   ========================================================================== */

(function () {
  'use strict';

  var data = App.data.tafsir;

  var EDITIONS = [
    { id: 14, field: 'ibnKathir', name: 'ابن كثير' },
    { id: 15, field: 'tabari',    name: 'الطبري' },
    { id: 91, field: 'saadi',     name: 'السعدي' }
  ];

  var container = null;
  var activeKey = '';
  var live = null;          // an ayah fetched from the network, if any
  var status = '';

  function cleanHtml(text) {
    return String(text || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function findEntry(key) {
    if (live && live.key === key) return live;
    for (var i = 0; i < data.list.length; i++) {
      if (data.list[i].key === key) return data.list[i];
    }
    return null;
  }

  /* ------------------------------------------------------------ the view --- */

  function column(title, text, clamped) {
    return '<div class="taf-col">' +
             '<p class="taf-col-title">' + title + '</p>' +
             '<p class="taf-text' + (clamped ? ' is-clamped' : '') + '">' + text + '</p>' +
             (clamped ? '<button class="taf-more" type="button">المزيد</button>' : '') +
           '</div>';
  }

  function paint() {
    if (!container) return;
    var entry = findEntry(activeKey) || data.list[0];
    activeKey = entry.key;

    var picker = '<div class="taf-pick">';
    for (var i = 0; i < data.list.length; i++) {
      var e = data.list[i];
      picker += '<button type="button" data-key="' + e.key + '"' +
                (e.key === activeKey ? ' class="is-active"' : '') + '>' + e.ref + '</button>';
    }
    picker += '</div>';

    var html = '<p class="taf-intro">التفاسير الثلاثة من Quran.com API v4 (ابن كثير ١٤، الطبري ١٥، السعدي ٩١). ' +
               'النصوص الطويلة مقتطفة، ويظهر زر «المزيد» لها.</p>' +
               picker;

    if (status) html += '<p class="taf-status">' + status + '</p>';

    html += '<article class="taf-ayah">' +
              '<p class="taf-ayah-text">' + entry.text + '</p>' +
              '<p class="taf-ayah-ref">' + entry.ref + '</p>' +
              '<div class="taf-grid">';

    for (var c = 0; c < EDITIONS.length; c++) {
      var ed = EDITIONS[c];
      var text = entry[ed.field] || '';
      html += column(ed.name, text || 'لا يوجد نص لهذا التفسير.', text.length > 420);
    }

    html += '</div></article>' +
            '<div class="field" style="margin-top:14px">' +
              '<span>آية أخرى (سورة:آية) — يجلبها من الإنترنت</span>' +
              '<input id="taf-key" type="text" inputmode="numeric" placeholder="مثال 2:255" dir="ltr" autocomplete="off">' +
            '</div>' +
            '<button class="btn btn-ghost btn-small" id="taf-load" type="button">اجلب هذه الآية</button>';

    container.innerHTML = html;

    var more = container.querySelectorAll('.taf-more');
    for (var m = 0; m < more.length; m++) {
      more[m].addEventListener('click', function (event) {
        var col = event.currentTarget.parentNode.querySelector('.taf-text');
        if (col) col.classList.remove('is-clamped');
        event.currentTarget.hidden = true;
      });
    }

    var buttons = container.querySelectorAll('[data-key]');
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener('click', function (event) {
        activeKey = event.currentTarget.getAttribute('data-key');
        status = '';
        paint();
      });
    }

    var load = container.querySelector('#taf-load');
    if (load) load.addEventListener('click', fetchAyah);
  }

  /* --------------------------------------------------- an ayah on demand --- */

  function fetchAyah() {
    if (!container) return;
    var input = container.querySelector('#taf-key');
    var raw = (input && input.value || '').replace(/[٠-٩]/g, function (d) {
      return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    }).trim();
    var parts = raw.split(/[:\-\s]+/);
    var surah = parseInt(parts[0], 10);
    var ayah = parseInt(parts[1], 10);
    if (!surah || !ayah || surah < 1 || surah > 114 || ayah < 1) {
      status = 'اكتب الرقم بهذا الشكل: 2:255';
      paint();
      return;
    }

    var key = surah + ':' + ayah;
    var bundled = findEntry(key);
    if (bundled && !(live && live.key === key)) {
      activeKey = key;
      status = '';
      paint();
      return;
    }

    status = 'جارٍ الجلب…';
    paint();

    var textUrl = App.config.QURAN_API + '/ayah/' + key + '/quran-uthmani';
    var jobs = EDITIONS.map(function (ed) {
      var url = 'https://api.quran.com/api/v4/tafsirs/' + ed.id + '/by_ayah/' + key;
      return App.api.getJson(url, 15000).then(function (json) {
        var t = json && json.tafsir && json.tafsir.text;
        return cleanHtml(t);
      });
    });

    Promise.all([App.api.getJson(textUrl, 12000)].concat(jobs))
      .then(function (results) {
        var json = results[0];
        var ayahText = json && json.data && json.data.text ? json.data.text.replace(/\uFEFF/g, '') : '';
        var name = json && json.data && json.data.surah ? json.data.surah.name : '';

        live = {
          key: key,
          surah: surah,
          ayah: ayah,
          ref: (name || ('سورة ' + surah)) + ': ' + ayah,
          text: ayahText,
          excerpt: false
        };
        for (var i = 0; i < EDITIONS.length; i++) {
          live[EDITIONS[i].field] = results[i + 1] || '';
        }
        activeKey = key;
        status = 'تم الجلب من الإنترنت.';
        paint();
      })
      .catch(function () {
        status = 'تعذّر جلب هذه الآية. جرّب آية من القائمة المحفوظة داخل التطبيق.';
        paint();
      });
  }

  App.tafsir = {

    render: function (host) {
      container = host;
      live = null;
      status = '';
      activeKey = data.list[0].key;
      paint();
    },

    /* Used by the reader's "compare" button in the scholar mode. */
    open: function (key) {
      App.showTab('library');
      App.library.open('tafsir');
      if (key && findEntry(key)) {
        activeKey = key;
        paint();
      }
    },

    getActive: function () { return activeKey; }
  };
})();
