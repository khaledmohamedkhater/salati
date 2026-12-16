/* ==========================================================================
   app.js — the glue.

   It does five things:
   1. Keeps the user's settings (place + calculation method) in localStorage.
   2. Switches between the five tabs, and tells the section being opened that
      it is now on screen (App.showHooks).
   3. Fills the calculation-method list and the city picker.
   4. Asks the browser for the location, with a calm fallback when it refuses.
   5. Registers the service worker, which is what makes the app installable.

   The five tabs, in order: الرئيسية · المصحف · الأذكار والسبحة ·
   المكتبة والمعرفة · الأدوات والإعدادات.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;

  /* The Cairo fallback, used before the user has chosen anything. */
  var CAIRO = cfg.CITIES[0];

  App.state = { settings: null };

  /* Every section can leave a function here. app.js runs it when that tab is
     opened, and passes `again` = true when the tab was already the active one
     (so the Quran and the adhkar can go back to their own first screen). */
  App.showHooks = App.showHooks || {};
  App.hideHooks = App.hideHooks || {};

  /* Which tab is on screen, so app.js can tell it when it is being left. */
  var activePanel = 'home';

  /* ------------------------------------------------------------ notice --- */

  /* `tag` names the kind of message, so the app can hide only the one it
     replaced instead of wiping a newer message. */
  App.showNotice = function (text, buttonLabel, onClick, tag) {
    var id = tag === 'network' ? 'network-notice' : 'notice';
    var box = document.getElementById(id);
    var label = document.getElementById(id + '-text');
    var btn = document.getElementById(id + '-btn');
    if (!box || !label || !btn) return;

    label.textContent = text;
    box.dataset.tag = tag || 'general';
    box.hidden = false;

    if (buttonLabel && onClick) {
      btn.hidden = false;
      btn.textContent = buttonLabel;
      btn.onclick = onClick;
    } else {
      btn.hidden = true;
      btn.onclick = null;
    }
  };

  /* Hides the message. Pass a tag to hide only that one. */
  App.hideNotice = function (tag) {
    if (!tag) App.hideNotice('network');
    var id = tag === 'network' ? 'network-notice' : 'notice';
    var box = document.getElementById(id);
    var label = document.getElementById(id + '-text');
    if (!box || !label) return;
    if (tag && box.dataset.tag && box.dataset.tag !== tag) return;
    box.hidden = true;
    label.textContent = '';
    box.dataset.tag = '';
  };

  /* ---------------------------------------------------------- settings --- */

  function saveSettings(settings) {
    App.state.settings = settings;
    store.set(cfg.KEYS.settings, settings);
    var name = document.getElementById('loc-name');
    if (name) name.textContent = settings.label;
    // The tools tab shows the same facts; keep them in step.
    var toolsLoc = document.getElementById('settings-loc');
    if (toolsLoc) toolsLoc.textContent = settings.label;
  }

  function loadSettings() {
    var saved = store.get(cfg.KEYS.settings, null);
    if (saved && typeof saved.lat === 'number' && typeof saved.lng === 'number') {
      return {
        lat: saved.lat,
        lng: saved.lng,
        label: saved.label || 'موقعي',
        source: saved.source || 'saved',
        method: typeof saved.method === 'number' ? saved.method : cfg.DEFAULT_METHOD
      };
    }
    return null;
  }

  /* --------------------------------------------------------- geolocation -- */

  function locate() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject({ code: -1, message: 'هذا المتصفح لا يدعم تحديد الموقع.' });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (position) {
          resolve({ lat: position.coords.latitude, lng: position.coords.longitude });
        },
        function (error) {
          var text = 'تعذّر تحديد موقعك.';
          if (error && error.code === 1) text = 'لم يُسمح للتطبيق بالوصول إلى موقعك.';
          else if (error && error.code === 2) text = 'تعذّر تحديد موقعك الآن.';
          else if (error && error.code === 3) text = 'استغرق تحديد الموقع وقتًا طويلًا.';
          reject({ code: error && error.code, message: text });
        },
        { enableHighAccuracy: false, timeout: 9000, maximumAge: 10 * 60 * 1000 }
      );
    });
  }

  /* --------------------------------------------------------------- tabs --- */

  function activate(name, again) {
    var hook = App.showHooks[name];
    if (hook) hook(!!again);
  }

  /* Open a tab by name. Used by the library cards and by the tafsir view. */
  App.showTab = function (name) {
    var button = document.querySelector('.tab[data-panel="' + name + '"]');
    if (!button) return;
    var again = button.classList.contains('is-active');

    var all = document.querySelectorAll('.tab');
    for (var j = 0; j < all.length; j++) {
      var active = all[j] === button;
      all[j].classList.toggle('is-active', active);
      all[j].setAttribute('aria-selected', active ? 'true' : 'false');
    }

    var panels = document.querySelectorAll('.panel');
    for (var k = 0; k < panels.length; k++) {
      panels[k].classList.toggle('is-active', panels[k].id === 'panel-' + name);
    }

    window.scrollTo(0, 0);

    if (name !== activePanel) {
      var leaving = App.hideHooks[activePanel];
      if (leaving) leaving();
      activePanel = name;
    }
    activate(name, again);
  };

  function setupTabs() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (event) {
        App.showTab(event.currentTarget.getAttribute('data-panel'));
      });
    }
  }

  /* ------------------------------------------------------- method select -- */

  function setupMethods(settings) {
    var select = document.getElementById('method-select');
    if (!select) return;

    function fill(list) {
      var html = '';
      for (var i = 0; i < list.length; i++) {
        var id = list[i].id;
        var label = cfg.METHOD_AR[id] || list[i].name || ('طريقة ' + id);
        html += '<option value="' + id + '">' + label + '</option>';
      }
      select.innerHTML = html;
      select.value = String(settings.method);

      // The chosen method was not in the list: keep it selectable anyway.
      if (select.value !== String(settings.method)) {
        var extra = document.createElement('option');
        extra.value = String(settings.method);
        extra.textContent = cfg.METHOD_AR[settings.method] || ('طريقة ' + settings.method);
        select.appendChild(extra);
        select.value = String(settings.method);
      }
    }

    // Draw something useful immediately, then replace it with the live list.
    fill(cfg.FALLBACK_METHODS.map(function (id) { return { id: id, name: '' }; }));

    App.api.methods().then(function (list) {
      fill(list);
      select.value = String(App.state.settings.method);
    });

    select.addEventListener('change', function () {
      var method = parseInt(select.value, 10);
      if (isNaN(method)) return;
      var next = Object.assign({}, App.state.settings, { method: method });
      saveSettings(next);
      App.prayer.reset();
      App.fasting.reset();
      if (App.tools) App.tools.onShow();
    });
  }

  /* ------------------------------------------------------ location sheet -- */

  function setupSheet() {
    var sheet = document.getElementById('loc-sheet');
    var openBtn = document.getElementById('btn-loc');
    var grid = document.getElementById('city-grid');
    var err = document.getElementById('sheet-err');
    var latInput = document.getElementById('in-lat');
    var lngInput = document.getElementById('in-lng');
    if (!sheet || !openBtn || !grid) return;

    // City buttons, built from config.js
    var html = '';
    for (var i = 0; i < cfg.CITIES.length; i++) {
      var city = cfg.CITIES[i];
      html += '<button class="city-btn" type="button" data-city="' + city.id + '">' + city.ar + '</button>';
    }
    grid.innerHTML = html;

    function showError(text) {
      if (!err) return;
      err.textContent = text;
      err.hidden = !text;
    }

    function markActive() {
      var current = App.state.settings;
      var buttons = grid.querySelectorAll('.city-btn');
      for (var i = 0; i < buttons.length; i++) {
        var city = cfg.CITIES.filter(function (c) {
          return c.id === buttons[i].getAttribute('data-city');
        })[0];
        var isActive = city && current.source === 'city' &&
                       Math.abs(city.lat - current.lat) < 0.001 &&
                       Math.abs(city.lng - current.lng) < 0.001;
        buttons[i].classList.toggle('is-active', !!isActive);
      }
    }

    function open() {
      showError('');
      markActive();
      if (latInput) latInput.value = App.state.settings.lat.toFixed(4);
      if (lngInput) lngInput.value = App.state.settings.lng.toFixed(4);
      sheet.hidden = false;
      document.body.style.overflow = 'hidden';
    }

    function close() {
      sheet.hidden = true;
      document.body.style.overflow = '';
    }

    openBtn.addEventListener('click', open);

    var closers = sheet.querySelectorAll('[data-close]');
    for (var c = 0; c < closers.length; c++) {
      closers[c].addEventListener('click', close);
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !sheet.hidden) close();
    });

    grid.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('.city-btn') : null;
      if (!button) return;
      var id = button.getAttribute('data-city');
      var city = cfg.CITIES.filter(function (item) { return item.id === id; })[0];
      if (!city) return;
      saveSettings({
        lat: city.lat, lng: city.lng, label: city.ar, source: 'city',
        method: App.state.settings.method
      });
      close();
      App.hideNotice();
      App.prayer.reset();
      App.fasting.reset();
    });

    var gpsBtn = document.getElementById('btn-use-gps');
    if (gpsBtn) {
      gpsBtn.addEventListener('click', function () {
        showError('');
        gpsBtn.disabled = true;
        gpsBtn.textContent = 'جارٍ تحديد موقعك…';
        locate().then(function (position) {
          saveSettings({
            lat: position.lat, lng: position.lng, label: 'موقعي الحالي', source: 'gps',
            method: App.state.settings.method
          });
          close();
          App.hideNotice();
          App.prayer.reset();
          App.fasting.reset();
        }).catch(function (error) {
          showError(error.message + ' يمكنك اختيار مدينة من القائمة.');
        }).then(function () {
          gpsBtn.disabled = false;
          gpsBtn.textContent = 'استخدام موقعي الحالي';
        });
      });
    }

    var coordsBtn = document.getElementById('btn-use-coords');
    if (coordsBtn) {
      coordsBtn.addEventListener('click', function () {
        var lat = parseFloat((latInput && latInput.value || '').replace(',', '.'));
        var lng = parseFloat((lngInput && lngInput.value || '').replace(',', '.'));
        if (isNaN(lat) || isNaN(lng)) {
          showError('اكتب رقمين صحيحين لخط العرض وخط الطول.');
          return;
        }
        if (lat < -90 || lat > 90) {
          showError('خط العرض يجب أن يكون بين -90 و 90.');
          return;
        }
        if (lng < -180 || lng > 180) {
          showError('خط الطول يجب أن يكون بين -180 و 180.');
          return;
        }
        saveSettings({
          lat: lat, lng: lng, label: 'إحداثيات ' + lat.toFixed(3) + ', ' + lng.toFixed(3),
          source: 'manual', method: App.state.settings.method
        });
        close();
        App.hideNotice();
        App.prayer.reset();
        App.fasting.reset();
      });
    }
  }

  /* --------------------------------------------------- service worker ----- */

  function registerServiceWorker() {
    // A service worker (and therefore "install on the home screen") only works
    // on https, or on localhost while developing. Opening the file directly
    // from disk is fine too: the app just runs without offline caching.
    var isSecure = location.protocol === 'https:' ||
                   location.hostname === 'localhost' ||
                   location.hostname === '127.0.0.1';
    if (!('serviceWorker' in navigator) || !isSecure) return;

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('service-worker.js').catch(function () {
        // Not fatal: the app keeps working, just without offline caching.
      });
    });
  }

  /* -------------------------------------------------------------- boot --- */

  function boot() {
    // The mode comes first: it decides the theme and which content shows.
    App.modes.init();
    App.wird.init();

    App.prayer.init();
    App.qibla.init();
    App.tasbih.init();
    App.quran.init();
    if (App.study) App.study.init();   // المتشابهات ومعاني الكلمات ومعلومات السورة
    if (App.hifz) App.hifz.init();   // الحفظ والتسميع
    App.adhkar.init();
    App.names.init();
    App.fasting.init();

    App.home.init();
    App.library.init();
    App.kids.init();
    App.tools.init();

    App.showHooks.home    = function () { App.fasting.onShow(); App.home.onShow(); };
    // الحفظ والتسميع يعيش داخل تبويب المصحف، فيُبلَّغ معه.
    App.showHooks.quran   = function (again) {
      App.quran.onShow(again);
      if (App.hifz) App.hifz.onShow(again);
    };
    App.showHooks.adhkar  = App.adhkar.onShow;
    App.showHooks.library = App.library.onShow;
    App.showHooks.tools   = App.tools.onShow;
    App.hideHooks.quran   = function () { App.quran.onHide(); if (App.hifz) App.hifz.onHide(); };
    App.hideHooks.tools   = App.tools.onHide;

    setupTabs();
    setupSheet();
    registerServiceWorker();

    var saved = loadSettings();

    if (saved) {
      // We already know where he is: draw straight away.
      saveSettings(saved);
      setupMethods(saved);
      App.prayer.refresh();
      App.fasting.refresh();
      App.tools.onShow();
      return;
    }

    // First visit: show Cairo so the screen is never empty, then try the GPS.
    var fallback = {
      lat: CAIRO.lat, lng: CAIRO.lng, label: CAIRO.ar + ' (افتراضي)',
      source: 'default', method: cfg.DEFAULT_METHOD
    };
    saveSettings(fallback);
    setupMethods(fallback);
    App.prayer.refresh();
    App.fasting.refresh();
    App.tools.onShow();

    App.showNotice('جارٍ تحديد موقعك لعرض مواقيت مدينتك…', null, null, 'locating');

    locate().then(function (position) {
      if (App.state.settings.source !== 'default') return;
      saveSettings({
        lat: position.lat, lng: position.lng, label: 'موقعي الحالي', source: 'gps',
        method: App.state.settings.method
      });
      App.hideNotice('locating');
      App.prayer.reset();
      App.fasting.reset();
    }).catch(function (error) {
      if (App.state.settings.source !== 'default') return;
      App.showNotice(
        error.message + ' نعرض الآن مواقيت القاهرة. اختر مدينتك لتكون المواقيت دقيقة.',
        'اختر مدينة',
        function () {
          var btn = document.getElementById('btn-loc');
          if (btn) btn.click();
        },
        'locating'
      );
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
