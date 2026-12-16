/* ==========================================================================
   kids.js — ركن الأطفال.

   Two things live here:
   1. Stars (نجومي). A star is kept in localStorage under salati.stars and is
      given for finishing a prayer, an adhkar set, or a surah. No accounts,
      nothing leaves the phone.
   2. المصحف المعلِّم: a short list of short surahs that play ayah by ayah, so
      a child can repeat after the reciter. It uses the same surah data and
      the same recitation as the normal reader.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;
  var kidsData = App.data.kids;
  var surahData = App.data.quran;

  var el = {};
  var audio = null;
  var toastTimer = null;

  var stars = { total: 0, log: [] };
  var teacherLoad = 0;
  var teacher = { surah: null, ayahs: [], playing: -1 };

  function $(id) { return document.getElementById(id); }

  /* ---------------------------------------------------------------- stars --- */

  function loadStars() {
    var saved = store.get(cfg.KEYS.stars, null);
    if (saved && typeof saved.total === 'number') {
      stars = { total: saved.total, log: saved.log || [] };
    }
  }

  function saveStars() {
    store.set(cfg.KEYS.stars, { total: stars.total, log: stars.log.slice(-40) });
  }

  function paintStars() {
    if (!el.starsChip) return;
    el.starsChip.hidden = !App.modes.isKids();
    if (el.starsCount) el.starsCount.textContent = String(stars.total);
  }

  function showToast() {
    if (!el.toast) return;
    el.toast.hidden = false;
    el.toast.classList.add('is-on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('is-on');
      setTimeout(function () { el.toast.hidden = true; }, 300);
    }, 1600);
  }

  /* -------------------------------------------------------- teacher mushaf --- */

  function surahInfo(n) {
    for (var i = 0; i < surahData.surahs.length; i++) {
      if (surahData.surahs[i].n === n) return surahData.surahs[i];
    }
    return null;
  }

  function paintTeacherList() {
    if (!el.teacherSurahs) return;
    var html = '';
    for (var i = 0; i < kidsData.surahs.length; i++) {
      var info = surahInfo(kidsData.surahs[i]);
      if (!info) continue;
      html += '<button class="teacher-chip" type="button" data-surah="' + info.n + '">' +
                info.name + '</button>';
    }
    el.teacherSurahs.innerHTML = html;
  }

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'none';
    audio.addEventListener('ended', function () {
      // The teacher keeps going: the next ayah follows by itself.
      var next = teacher.playing + 1;
      if (next < teacher.ayahs.length) {
        playAyah(next);
      } else {
        stopAyah();
      }
    });
    audio.addEventListener('error', function () {
      stopAyah();
      if (el.teacherTitle) el.teacherTitle.textContent = 'تعذّر تشغيل التلاوة. تأكد من الإنترنت.';
    });
    return audio;
  }

  function paintTeacherAyahs() {
    if (!el.teacherBody) return;
    var html = '';
    for (var i = 0; i < teacher.ayahs.length; i++) {
      var a = teacher.ayahs[i];
      html += '<div class="teacher-ayah" data-i="' + i + '">' +
                '<p class="teacher-ayah-text">' + a.text +
                  ' <span class="verse-ref">﴿' + a.n + '﴾</span></p>' +
                '<button class="ayah-play" type="button" data-play="' + i + '" aria-label="تشغيل الآية ' + a.n + '">' +
                  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>' +
                '</button>' +
              '</div>';
    }
    el.teacherBody.innerHTML = html;
  }

  function paintPlaying() {
    if (!el.teacherBody) return;
    var blocks = el.teacherBody.querySelectorAll('.teacher-ayah');
    for (var i = 0; i < blocks.length; i++) {
      var on = parseInt(blocks[i].getAttribute('data-i'), 10) === teacher.playing;
      blocks[i].classList.toggle('is-playing', on);
      if (on && blocks[i].scrollIntoView) {
        blocks[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  function playAyah(index) {
    var ayah = teacher.ayahs[index];
    if (!ayah) return;
    var link = ayah.audio || ayah.audioAlt || '';
    if (!link) {
      if (el.teacherTitle) el.teacherTitle.textContent = 'لا يوجد تسجيل لهذه الآية.';
      return;
    }
    var player = ensureAudio();
    player.src = link;
    var promise = player.play();
    if (promise && promise.catch) {
      promise.catch(function () {
        if (el.teacherTitle) el.teacherTitle.textContent = 'تعذّر تشغيل التلاوة. تأكد من الإنترنت.';
      });
    }
    teacher.playing = index;
    paintPlaying();
  }

  function stopAyah() {
    teacher.playing = -1;
    if (audio) { try { audio.pause(); } catch (e) { /* ignore */ } }
    paintPlaying();
  }

  function openSurah(n) {
    var info = surahInfo(n);
    if (!info || !el.teacherPlayer) return;

    var load = ++teacherLoad;
    stopAyah();
    teacher.surah = null;
    teacher.ayahs = [];
    el.teacherBasmala.hidden = true;
    el.teacherFinish.disabled = true;
    el.teacherFinish.textContent = 'أتممت السورة ★';
    el.teacherPlayer.hidden = false;
    if (el.teacherTitle) el.teacherTitle.textContent = 'جارٍ تحميل ' + info.name + '…';
    if (el.teacherBody) el.teacherBody.innerHTML = '';

    App.quran.load(n).then(function (surah) {
      if (load !== teacherLoad) return;
      teacher.surah = n;
      teacher.ayahs = surah.ayahs;
      if (el.teacherTitle) el.teacherTitle.textContent = info.name + ' · ' + surah.ayahs.length + ' آية';
      el.teacherBasmala.hidden = !info.b;
      el.teacherFinish.disabled = false;
      paintTeacherAyahs();
      playAyah(0);
    }).catch(function () {
      if (load !== teacherLoad) return;
      if (el.teacherTitle) el.teacherTitle.textContent = 'تعذّر تحميل السورة. تأكد من الإنترنت.';
    });
  }

  function closeTeacher() {
    teacherLoad++;
    stopAyah();
    teacher.surah = null;
    teacher.ayahs = [];
    if (el.teacherPlayer) el.teacherPlayer.hidden = true;
  }

  /* ---------------------------------------------------------------- boot --- */

  App.stars = {
    add: function (n, reason) {
      stars.total += (n || 1);
      stars.log.push({ at: Date.now(), reason: reason || '', n: n || 1 });
      saveStars();
      paintStars();
      showToast();
    },
    total: function () { return stars.total; }
  };

  App.kids = {

    init: function () {
      el.starsChip     = $('stars-chip');
      el.starsCount    = $('stars-count');
      el.toast         = $('star-toast');
      el.teacher       = $('kid-teacher');
      el.teacherSurahs = $('teacher-surahs');
      el.teacherPlayer = $('teacher-player');
      el.teacherTitle  = $('teacher-title');
      el.teacherBody   = $('teacher-body');
      el.teacherBasmala = $('teacher-basmala');
      el.teacherClose  = $('teacher-close');
      el.teacherFinish = $('teacher-finish');

      loadStars();
      paintStars();
      paintTeacherList();

      if (el.teacherSurahs) {
        el.teacherSurahs.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-surah]') : null;
          if (!button) return;
          openSurah(parseInt(button.getAttribute('data-surah'), 10));
        });
      }

      if (el.teacherBody) {
        el.teacherBody.addEventListener('click', function (event) {
          var play = event.target.closest ? event.target.closest('[data-play]') : null;
          if (!play) return;
          var index = parseInt(play.getAttribute('data-play'), 10);
          if (isNaN(index)) return;
          if (teacher.playing === index && audio && !audio.paused) {
            audio.pause();
            paintPlaying();
            return;
          }
          playAyah(index);
        });
      }

      if (el.teacherClose) el.teacherClose.addEventListener('click', closeTeacher);

      if (el.teacherFinish) {
        el.teacherFinish.addEventListener('click', function () {
          if (!teacher.surah || el.teacherFinish.disabled) return;
          el.teacherFinish.disabled = true;
          App.stars.add(1, 'سورة');
          el.teacherFinish.textContent = 'أحسنت! ★';
        });
      }

      // The teacher block and the stars chip belong to the kids mode only.
      App.modes.onChange(function () {
        var kids = App.modes.isKids();
        if (el.teacher) el.teacher.hidden = !kids;
        paintStars();
        if (!kids) closeTeacher();
      });

      if (el.teacher) el.teacher.hidden = !App.modes.isKids();
    },

    /* Used by the test script. */
    getTeacher: function () { return teacher; }
  };
})();
