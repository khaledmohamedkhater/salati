/* ==========================================================================
   adhkar.js — the adhkar section: a list of categories, then the adhkar of
   the one you picked with a counter on each.

   The text itself is bundled in js/data/adhkar.js, so this whole section
   works with no network at all. What is saved in localStorage is only the
   counting: how many times you said each dhikr today.

   "Today" is the day of the device's own clock. When the date changes the
   counters start again from zero, on their own.
   ========================================================================== */

(function () {
  'use strict';

  var cfg = App.config;
  var store = App.store;
  var data = App.data.adhkar;

  var el = {};
  var state = {
    view: 'list',     // 'list' or 'category'
    cat: null,        // the category currently open
    date: '',         // the day the counters belong to
    counts: {}        // { itemId: howManyTimesTapped }
  };

  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------- saving --- */

  function todayKey() {
    var tz = 'UTC';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { /* ignore */ }
    return App.time.dateKey(App.time.todayIn(tz));
  }

  function load() {
    var saved = store.get(cfg.KEYS.adhkar, null);
    state.date = todayKey();
    if (saved && saved.date === state.date && saved.counts && typeof saved.counts === 'object') {
      state.counts = saved.counts;
    } else {
      state.counts = {};
    }
  }

  function save() {
    store.set(cfg.KEYS.adhkar, { date: state.date, counts: state.counts });
  }

  /* If the app stays open past midnight, the counters reset by themselves. */
  function checkDay() {
    if (todayKey() === state.date) return false;
    state.date = todayKey();
    state.counts = {};
    save();
    return true;
  }

  function countOf(itemId) {
    return Math.max(0, parseInt(state.counts[itemId], 10) || 0);
  }

  function isDone(item) {
    return countOf(item.id) >= (item.count || 1);
  }

  function categoryById(id) {
    for (var i = 0; i < data.categories.length; i++) {
      if (data.categories[i].id === id) return data.categories[i];
    }
    return null;
  }

  /* How many of a category's adhkar are finished today. */
  function doneIn(cat) {
    var done = 0;
    for (var i = 0; i < cat.items.length; i++) {
      if (isDone(cat.items[i])) done++;
    }
    return done;
  }

  /* ---------------------------------------------------------- the list --- */

  function pinnedCategories() {
    var out = [];
    for (var i = 0; i < data.categories.length; i++) {
      if (data.categories[i].pin) out.push(data.categories[i]);
    }
    // The four everyday ones in the order that makes sense during a day.
    var order = { morning: 1, evening: 2, prayer: 3, sleep: 4 };
    out.sort(function (a, b) { return (order[a.pin] || 9) - (order[b.pin] || 9); });
    return out;
  }

  function renderList() {
    var pinned = pinnedCategories();
    var html = '';
    for (var i = 0; i < pinned.length; i++) {
      var cat = pinned[i];
      var done = doneIn(cat);
      var all = done >= cat.items.length;
      html += '<button class="adhkar-card' + (all ? ' is-done' : '') + '" type="button" ' +
                'data-cat="' + cat.id + '">' +
                '<span class="adhkar-card-name">' + cat.name + '</span>' +
                '<span class="adhkar-card-meta">' + done + ' من ' + cat.items.length + '</span>' +
              '</button>';
    }
    if (el.pinned) el.pinned.innerHTML = html;

    renderCategoryRows('');
  }

  /* The rest of the dataset, filtered by whatever is typed in the search box. */
  function renderCategoryRows(query) {
    if (!el.cats) return;
    var needle = (query || '').trim();
    var html = '';
    for (var i = 0; i < data.categories.length; i++) {
      var cat = data.categories[i];
      if (cat.pin) continue;                       // already on the cards above
      if (needle && cat.name.indexOf(needle) === -1) continue;
      var done = doneIn(cat);
      html += '<li>' +
                '<button class="adhkar-row" type="button" data-cat="' + cat.id + '">' +
                  '<span class="adhkar-row-name">' + cat.name + '</span>' +
                  '<span class="adhkar-row-meta">' + cat.items.length + ' ' +
                    (cat.items.length === 1 ? 'ذكر' : 'أذكار') +
                    (done ? ' · تم ' + done : '') +
                  '</span>' +
                '</button>' +
              '</li>';
    }
    if (!html) {
      html = '<li class="adhkar-empty">لا يوجد قسم بهذا الاسم.</li>';
    }
    el.cats.innerHTML = html;
  }

  /* ------------------------------------------------------ one category --- */

  function openCategory(id) {
    var cat = categoryById(id);
    if (!cat) return;

    checkDay();
    state.cat = cat;
    state.view = 'category';

    if (el.listView) el.listView.hidden = true;
    if (el.catView) el.catView.hidden = false;
    if (el.catTitle) el.catTitle.textContent = cat.name;
    window.scrollTo(0, 0);
    renderCategory();
  }

  function backToList() {
    state.view = 'list';
    state.cat = null;
    if (el.listView) el.listView.hidden = false;
    if (el.catView) el.catView.hidden = true;
    renderList();
    window.scrollTo(0, 0);
  }

  function renderCategory() {
    var cat = state.cat;
    if (!cat || !el.items) return;

    var html = '';
    for (var i = 0; i < cat.items.length; i++) {
      var item = cat.items[i];
      var target = item.count || 1;
      var count = countOf(item.id);
      var done = count >= target;
      var shown = Math.min(count, target);

      html += '<article class="dhikr' + (done ? ' is-done' : '') + '" data-id="' + item.id + '">' +
                '<p class="dhikr-text">' + item.text + '</p>' +
                (item.info ? '<p class="dhikr-info">' + item.info + '</p>' : '') +
                '<div class="dhikr-foot">' +
                  '<span class="dhikr-count">' +
                    (target > 1 ? shown + ' من ' + target : (done ? 'تم' : 'اضغط للعدّ')) +
                  '</span>' +
                  '<span class="dhikr-badge">' +
                    (target > 1 ? '× ' + target : 'مرة واحدة') +
                  '</span>' +
                '</div>' +
              '</article>';
    }
    el.items.innerHTML = html;
    paintProgress();
  }

  function paintProgress() {
    var cat = state.cat;
    if (!cat) return;
    var done = doneIn(cat);
    if (el.progressFill) {
      el.progressFill.style.width = (done / cat.items.length * 100).toFixed(1) + '%';
    }
    if (el.progressText) el.progressText.textContent = done + ' من ' + cat.items.length + ' مكتمل';
  }

  /* One tap on a dhikr. The counter is saved after every tap, so closing
     the app in the middle of the morning adhkar loses nothing. */
  function bump(itemId) {
    if (checkDay()) renderCategory();

    var cat = state.cat;
    if (!cat) return;
    var item = null;
    for (var i = 0; i < cat.items.length; i++) {
      if (cat.items[i].id === itemId) { item = cat.items[i]; break; }
    }
    if (!item) return;

    var target = item.count || 1;
    var count = countOf(itemId);
    if (count >= target) return;         // already finished, nothing to add

    state.counts[itemId] = count + 1;
    save();

    if (navigator.vibrate) {
      try { navigator.vibrate(12); } catch (e) { /* some browsers refuse */ }
    }

    var node = el.items ? el.items.querySelector('[data-id="' + itemId + '"]') : null;
    if (node) {
      var next = state.counts[itemId];
      var done = next >= target;
      node.classList.toggle('is-done', done);
      var countNode = node.querySelector('.dhikr-count');
      if (countNode) {
        countNode.textContent = target > 1
          ? (done ? 'تم' : next + ' من ' + target)
          : (done ? 'تم' : 'اضغط للعدّ');
      }
    }
    paintProgress();

    // Finishing a whole set counts for the daily wird (and earns a star in
    // the kids mode, see wird.js).
    if (doneIn(cat) >= cat.items.length && App.wird) App.wird.markAdhkar();
  }

  function resetCategory() {
    var cat = state.cat;
    if (!cat) return;
    for (var i = 0; i < cat.items.length; i++) {
      delete state.counts[cat.items[i].id];
    }
    save();
    renderCategory();
  }

  /* --------------------------------------------------------------- init --- */

  function cacheDom() {
    el.listView     = $('adhkar-list-view');
    el.catView      = $('adhkar-cat-view');
    el.pinned       = $('adhkar-pinned');
    el.cats         = $('adhkar-cats');
    el.search       = $('adhkar-search');
    el.catTitle     = $('adhkar-cat-title');
    el.items        = $('adhkar-items');
    el.progressFill = $('adhkar-progress-fill');
    el.progressText = $('adhkar-progress-text');
  }

  function wire() {
    if (el.pinned) {
      el.pinned.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-cat]') : null;
        if (button) openCategory(button.getAttribute('data-cat'));
      });
    }

    if (el.cats) {
      el.cats.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-cat]') : null;
        if (button) openCategory(button.getAttribute('data-cat'));
      });
    }

    if (el.search) {
      el.search.addEventListener('input', function () {
        renderCategoryRows(el.search.value);
      });
    }

    if (el.items) {
      el.items.addEventListener('click', function (event) {
        var node = event.target.closest ? event.target.closest('.dhikr') : null;
        if (node) bump(node.getAttribute('data-id'));
      });
    }

    var back = $('adhkar-back');
    if (back) back.addEventListener('click', backToList);

    var reset = $('adhkar-reset');
    if (reset) {
      var armed = false;
      var timer = null;
      reset.addEventListener('click', function () {
        if (!armed) {
          armed = true;
          reset.textContent = 'اضغط مرة أخرى للتأكيد';
          timer = setTimeout(function () {
            armed = false;
            reset.textContent = 'إعادة عدّ هذا القسم';
          }, 3000);
          return;
        }
        if (timer) clearTimeout(timer);
        armed = false;
        reset.textContent = 'إعادة عدّ هذا القسم';
        resetCategory();
      });
    }
  }

  App.adhkar = {

    init: function () {
      cacheDom();
      load();
      renderList();
      wire();
    },

    /* Called by app.js when the tab is opened: tapping the tab while inside
       a category goes back to the list of categories. */
    onShow: function (again) {
      if (again && state.view === 'category') { backToList(); return; }
      checkDay();
      if (state.view === 'list') renderList();
      else renderCategory();
    },

    getState: function () { return state; }
  };
})();
