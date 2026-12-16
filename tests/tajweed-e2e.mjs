/* ==========================================================================
   tajweed-e2e.mjs — the browser test for the tajweed display mode.

   Not part of the app: it is run by hand from a machine that has the app
   served on http://127.0.0.1:8899 and playwright-core installed:

       python3 -m http.server 8899 --bind 127.0.0.1     # in the app folder
       npm i playwright-core
       node tests/tajweed-e2e.mjs

   It needs a real network: the tagged text and the recitation are downloaded
   from quran.com and cdn.islamic.network. Screenshots land in /downloads.
   ========================================================================== */

import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:8899/';
const OUT = '/downloads/';
const results = [];
function ok(name, pass, extra = '') {
  results.push({ name, pass, extra });
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  — ' + extra : ''));
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required']
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  serviceWorkers: 'block',
  locale: 'ar-EG'
});
const page = await ctx.newPage();
const errors = [];
let errorsAtOfflineStep = -1;
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('requestfailed', r => { if (!/favicon/.test(r.url())) errors.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')); });

const openSurah = async (n) => {
  await page.click('#tab-quran');
  await page.waitForSelector('#quran-list-view', { state: 'visible' });
  await page.click(`#surah-list [data-surah="${n}"]`);
  await page.waitForFunction(() => document.querySelectorAll('#reader-body .ayah').length > 0, null, { timeout: 30000 });
};

// ---------------------------------------------------------------- 1. open
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
await page.click('#mode-pick .mode-option[data-mode="general"]').catch(() => {});
await page.waitForTimeout(400);
await openSurah(108);
await page.waitForTimeout(400);

const plainText = await page.$eval('.ayah[data-n="1"] .ayah-text', el => el.textContent.trim());
const tjBefore = await page.$$eval('#reader-body .tj', els => els.length);
ok('plain text is the default before the toggle', tjBefore === 0 && plainText.length > 10, `"${plainText.slice(0, 40)}…"`);
ok('legend hidden while tajweed is off', await page.$eval('#tj-legend', el => el.hidden) === true);

// ------------------------------------------------------- 2. turn it on
const t0 = Date.now();
await page.click('#tj-toggle');
await page.waitForFunction(() => document.querySelectorAll('#reader-body .tj').length > 0, null, { timeout: 30000 });
const fetchMs = Date.now() - t0;
ok('toggle turns colouring on', true, `first coloured span after ${fetchMs} ms (network fetch of surah 108)`);

const pressed = await page.$eval('#tj-toggle', el => el.getAttribute('aria-pressed'));
const legendHidden = await page.$eval('#tj-legend', el => el.hidden);
ok('toggle reports aria-pressed=true and the legend appears', pressed === 'true' && legendHidden === false);

// the known ayah with a madd and a ghunnah: 108:1 إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ
const ayah1 = await page.$eval('.ayah[data-n="1"] .ayah-text', el => ({
  spans: [...el.querySelectorAll('.tj')].map(s => ({ rule: s.dataset.rule, text: s.textContent, colour: getComputedStyle(s).color })),
  text: el.textContent.trim()
}));
const rules1 = [...new Set(ayah1.spans.map(s => s.rule))];
ok('108:1 renders coloured spans', ayah1.spans.length >= 2, `${ayah1.spans.length} spans: ${rules1.join(', ')}`);
ok('108:1 has a madd rule', rules1.some(r => r.startsWith('madda')));
ok('108:1 has a ghunnah rule', rules1.includes('ghunnah'));
ok('at least two distinct colours in 108:1', new Set(ayah1.spans.map(s => s.colour)).size >= 2,
  [...new Set(ayah1.spans.map(s => s.colour))].join(' | '));

// the colours must not change a single letter of the ayah
const parity = await page.evaluate(() => {
  const el = document.querySelector('.ayah[data-n="1"] .ayah-text');
  return el.textContent.replace(/\u0640/g, '').replace(/\s+/g, ' ').trim();
});
ok('the coloured ayah reads exactly like the plain one',
  parity === plainText.replace(/\u0640/g, '').replace(/\s+/g, ' ').trim(),
  `plain="${plainText.replace(/\u0640/g, '').slice(0, 34)}…"`);

// ------------------------------------------------------------- 3. legend
const legend = await page.evaluate(() => [...document.querySelectorAll('#tj-legend .tj-legend-row')].map(r => ({
  rule: r.dataset.rule,
  name: r.querySelector('.tj-legend-name').textContent.trim(),
  desc: r.querySelector('.tj-legend-desc').textContent.trim(),
  swatch: getComputedStyle(r.querySelector('.tj-swatch')).backgroundColor
})));
ok('legend lists every rule the source marks', legend.length === 17, `${legend.length} rows`);
ok('every legend row has a name and an explanation', legend.every(r => r.name.length > 2 && r.desc.length > 12));
ok('legend swatches are all distinct colours', new Set(legend.map(r => r.swatch)).size === legend.length,
  `${new Set(legend.map(r => r.swatch)).size} distinct`);
ok('legend swatch colour equals the colour used in the text',
  legend.every(r => { const s = ayah1.spans.find(x => x.rule === r.rule); return !s || s.colour === r.swatch; }));

const noteText = await page.$eval('#tj-legend .tj-legend-note', el => el.textContent.trim());
ok('honest one-line note is on screen', /عون على الدراسة لا حكم على صوت القارئ/.test(noteText), noteText);

// -------------------------------------------------- 4. tap a legend row
await page.click('#tj-legend .tj-legend-row[data-rule="ghunnah"]');
await page.waitForTimeout(150);
const flashed = await page.$$eval('#reader-body .tj.is-flash', els => els.map(e => e.dataset.rule));
ok('tapping a legend row highlights that rule in the text',
  flashed.length > 0 && flashed.every(r => r === 'ghunnah'), `${flashed.length} spans lit`);
await page.screenshot({ path: OUT + 'tajweed-legend-flash.png' });
await page.waitForTimeout(2200);
ok('the highlight clears by itself', await page.$$eval('#reader-body .tj.is-flash', els => els.length) === 0);

// --------------------------------------- 5. font size and reciter, still ok
const sizeBefore = await page.$eval('#quran-reader-view', el => getComputedStyle(el).getPropertyValue('--ayah-size').trim());
await page.click('#font-up');
await page.click('#font-up');
const sizeAfter = await page.$eval('#quran-reader-view', el => getComputedStyle(el).getPropertyValue('--ayah-size').trim());
const spansAfterFont = await page.$$eval('#reader-body .tj', els => els.length);
ok('font size still changes with colouring on', parseInt(sizeAfter) > parseInt(sizeBefore) && spansAfterFont > 0,
  `${sizeBefore} → ${sizeAfter}, ${spansAfterFont} spans kept`);
await page.click('#font-down');
await page.click('#font-down');

await page.click('#reciter-open');
await page.waitForSelector('#reciter-sheet', { state: 'visible' });
await page.click('#reciter-list [data-reciter="ar.husary"]');
await page.waitForTimeout(300);
const reciterNow = await page.$eval('#reciter-current', el => el.textContent.trim());
const spansAfterReciter = await page.$$eval('#reader-body .tj', els => els.length);
ok('reciter choice still works with colouring on', /الحصري/.test(reciterNow) && spansAfterReciter > 0, reciterNow);
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('salati.reciter')); s.id = 'ar.alafasy'; localStorage.setItem('salati.reciter', JSON.stringify(s)); });

// ------------------------------------------------------ 6. persistence
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
const pressedAfterReload = await page.$eval('#tj-toggle', el => el.getAttribute('aria-pressed'));
await openSurah(108);
await page.waitForFunction(() => document.querySelectorAll('#reader-body .tj').length > 0, null, { timeout: 20000 });
const spansAfterReload = await page.$$eval('#reader-body .tj', els => els.length);
const cachedFlag = await page.evaluate(() => !!localStorage.getItem('salati.tajweed.108'));
ok('toggle survives a reload', pressedAfterReload === 'true');
ok('colouring applies straight away from the saved surah', spansAfterReload > 0 && cachedFlag,
  `${spansAfterReload} spans, cached=${cachedFlag}`);

// ------------------------------------------------------------- 7. tafsir
await page.click('.ayah[data-n="2"] .ayah-text');
await page.waitForSelector('#tafsir-sheet', { state: 'visible' });
await page.waitForTimeout(600);
const tafsir = await page.evaluate(() => ({
  title: document.querySelector('#tafsir-sub').textContent.trim(),
  body: document.querySelector('#tafsir-body').textContent.trim()
}));
ok('tafsir sheet opens with colouring on', tafsir.body.length > 20, `${tafsir.title} → "${tafsir.body.slice(0, 60)}…"`);
await page.click('#tafsir-sheet [data-close]');
await page.waitForTimeout(300);

// -------------------------------------------------------------- 8. audio
await page.click('.ayah[data-n="1"] .ayah-play');
await page.waitForTimeout(400);
const audioInfo = await page.evaluate(() => {
  const a = App.quran.getAudio();
  return { playing: App.quran.getState().playing, src: a ? a.src : '' };
});
ok('play button picks the right file with colouring on',
  audioInfo.playing === 0 && /ar\.alafasy\/6205\.mp3$/.test(audioInfo.src), `…${audioInfo.src.slice(-26)}`);
const played = await page.evaluate(() => new Promise(res => {
  const a = App.quran.getAudio();
  let done = false;
  const finish = v => { if (!done) { done = true; res(v); } };
  a.addEventListener('timeupdate', () => { if (a.currentTime > 0.2) finish({ advanced: true, t: +a.currentTime.toFixed(2) }); });
  setTimeout(() => finish({ advanced: false, t: a.currentTime, paused: a.paused, code: a.error && a.error.code }), 12000);
}));
ok('the audio really plays (currentTime advances)', played.advanced === true, JSON.stringify(played));
await page.click('#player-stop');

// ----------------------------------------------------------- 9. bookmark
await page.click('.ayah[data-n="1"] .ayah-mark');
await page.waitForTimeout(200);
const marks = await page.evaluate(() => JSON.parse(localStorage.getItem('salati.marks') || '[]'));
await page.click('#btn-marks');
await page.waitForSelector('#marks-sheet', { state: 'visible' });
const markRows = await page.$$eval('#marks-list .mark-row', els => els.length);
ok('bookmark saves and shows in the marks sheet with colouring on',
  marks.some(m => m.s === 108 && m.a === 1) && markRows > 0, `${markRows} row(s)`);
await page.click('#marks-sheet [data-close]');
await page.waitForTimeout(250);

// -------------------------------------- 10. contrast in every theme
const contrast = await page.evaluate(() => {
  const parse = c => c.match(/\d+(\.\d+)?/g).map(Number).slice(0, 3);
  const lum = ([r, g, b]) => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  const measure = () => {
    const bgHex = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    const bgL = lum(hex(bgHex));
    const out = {};
    document.querySelectorAll('#reader-body .tj').forEach(s => {
      const l = lum(parse(getComputedStyle(s).color));
      const ratio = +(((Math.max(l, bgL) + 0.05) / (Math.min(l, bgL) + 0.05)).toFixed(2));
      if (!out[s.dataset.rule] || out[s.dataset.rule].ratio > ratio) out[s.dataset.rule] = { ratio, colour: getComputedStyle(s).color };
    });
    const vals = Object.entries(out).map(([k, v]) => [k, v.ratio]).sort((a, b) => a[1] - b[1]);
    return { bg: bgHex, min: vals[0], count: vals.length };
  };
  return measure();
});
ok('default dark theme keeps every colour readable', contrast.min[1] >= 4.5,
  `background ${contrast.bg}, lowest ratio ${contrast.min[1]}:1 (${contrast.min[0]})`);

await page.click('#night-toggle');
await page.waitForTimeout(300);
const nightContrast = await page.evaluate(() => {
  const parse = c => c.match(/\d+(\.\d+)?/g).map(Number).slice(0, 3);
  const lum = ([r, g, b]) => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  const bgHex = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const bgL = lum(hex(bgHex));
  const out = {};
  document.querySelectorAll('#reader-body .tj').forEach(s => {
    const l = lum(parse(getComputedStyle(s).color));
    const ratio = +(((Math.max(l, bgL) + 0.05) / (Math.min(l, bgL) + 0.05)).toFixed(2));
    if (!out[s.dataset.rule] || out[s.dataset.rule].ratio > ratio) out[s.dataset.rule] = { ratio };
  });
  const vals = Object.entries(out).map(([k, v]) => [k, v.ratio]).sort((a, b) => a[1] - b[1]);
  return { bg: bgHex, min: vals[0], isNight: document.documentElement.classList.contains('night') };
});
ok('night mode keeps every colour readable', nightContrast.min[1] >= 4.5 && nightContrast.isNight,
  `background ${nightContrast.bg}, lowest ratio ${nightContrast.min[1]}:1 (${nightContrast.min[0]})`);
await page.screenshot({ path: OUT + 'tajweed-night-108.png', fullPage: true });
await page.click('#night-toggle');
await page.waitForTimeout(250);

const kidsContrast = await page.evaluate(() => {
  document.body.setAttribute('data-mode', 'kids');
  const parse = c => c.match(/\d+(\.\d+)?/g).map(Number).slice(0, 3);
  const lum = ([r, g, b]) => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  // the kids palette is set on <body>, so --bg has to be read there
  const bgHex = getComputedStyle(document.body).getPropertyValue('--bg').trim();
  const bgL = lum(hex(bgHex));
  const out = {};
  document.querySelectorAll('#reader-body .tj').forEach(s => {
    const l = lum(parse(getComputedStyle(s).color));
    const ratio = +(((Math.max(l, bgL) + 0.05) / (Math.min(l, bgL) + 0.05)).toFixed(2));
    if (!out[s.dataset.rule] || out[s.dataset.rule].ratio > ratio) out[s.dataset.rule] = { ratio };
  });
  const vals = Object.entries(out).map(([k, v]) => [k, v.ratio]).sort((a, b) => a[1] - b[1]);
  document.body.removeAttribute('data-mode');
  return { bg: bgHex, min: vals[0] };
});
ok('kids mode (the only light screen) keeps every colour readable', kidsContrast.min[1] >= 4.5,
  `background ${kidsContrast.bg}, lowest ratio ${kidsContrast.min[1]}:1 (${kidsContrast.min[0]})`);

// ---------------------------------------------- 11. phone layout sanity
const layout = await page.evaluate(() => ({
  docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  outside: [...document.querySelectorAll('.reader-tools .tool-btn, #tj-legend .tj-legend-row')]
    .map(b => b.getBoundingClientRect()).filter(r => r.left < -0.5 || r.right > 390.5).length,
  buttons: [...document.querySelectorAll('.reader-tools .tool-btn')].map(b => b.id)
}));
ok('nothing spills past the phone width', layout.docOverflow <= 0 && layout.outside === 0,
  `buttons: ${layout.buttons.join(', ')}`);

// ------------------------------------------------------------ 12. hifz
await page.click('#reader-back');
await page.waitForTimeout(300);
await page.click('#hifz-open');
await page.waitForSelector('#hifz-setup-view', { state: 'visible' });
ok('memorisation section opens', true);
await page.selectOption('#hifz-surah', '108');
await page.waitForTimeout(400);
await page.click('#hifz-start');
await page.waitForSelector('#hifz-session-view', { state: 'visible' });
ok('the voice mode switch is still there', await page.isVisible('#hifz-mode-voice'));
await page.waitForTimeout(1200);
await page.click('#hifz-veil');
await page.waitForTimeout(1200);
const hifzOn = await page.evaluate(() => ({
  hidden: document.querySelector('#hifz-ayah-text').hidden,
  tj: document.querySelectorAll('#hifz-ayah-text .tj').length,
  text: document.querySelector('#hifz-ayah-text').textContent.trim().slice(0, 40)
}));
ok('memorisation session opens and reveals the ayah', hifzOn.hidden === false && hifzOn.text.length > 5, hifzOn.text);
ok('with the reader toggle on, the memorisation ayah is coloured too', hifzOn.tj > 0, `${hifzOn.tj} spans`);
await page.screenshot({ path: OUT + 'tajweed-hifz-108.png', fullPage: true });

// with the toggle off: plain
await page.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('salati.reader'));
  saved.tajweed = false;
  localStorage.setItem('salati.reader', JSON.stringify(saved));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
await page.click('#tab-quran');
await page.waitForTimeout(300);
await page.click('#hifz-open');
await page.waitForSelector('#hifz-setup-view', { state: 'visible' });
await page.selectOption('#hifz-surah', '108');
await page.waitForTimeout(300);
await page.click('#hifz-start');
await page.waitForSelector('#hifz-session-view', { state: 'visible' });
await page.waitForTimeout(1200);
await page.click('#hifz-veil');
await page.waitForTimeout(1000);
const hifzOff = await page.evaluate(() => ({
  tj: document.querySelectorAll('#hifz-ayah-text .tj').length,
  text: document.querySelector('#hifz-ayah-text').textContent.trim().slice(0, 40)
}));
ok('with the toggle off, the memorisation ayah is plain text', hifzOff.tj === 0 && hifzOff.text.length > 5, hifzOff.text);

// --------------------------------- 13. the main screenshot + off/on again
await page.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('salati.reader'));
  saved.tajweed = true;
  localStorage.setItem('salati.reader', JSON.stringify(saved));
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
await openSurah(108);
await page.waitForFunction(() => document.querySelectorAll('#reader-body .tj').length > 0, null, { timeout: 20000 });
await page.waitForTimeout(500);
await page.screenshot({ path: OUT + 'tajweed-108-legend.png', fullPage: true });
await page.screenshot({ path: OUT + 'tajweed-toolbar.png', clip: { x: 0, y: 0, width: 390, height: 420 } });

const spansOn = await page.$$eval('#reader-body .tj', els => els.length);
await page.click('#tj-toggle');
await page.waitForTimeout(300);
const spansOff = await page.$$eval('#reader-body .tj', els => els.length);
const legendOff = await page.$eval('#tj-legend', el => el.hidden);
ok('turning it off returns the plain text', spansOn > 0 && spansOff === 0 && legendOff === true, `${spansOn} → 0 spans`);
await page.click('#tj-toggle');
await page.waitForTimeout(400);
ok('turning it on again repaints from the saved copy',
  await page.$$eval('#reader-body .tj', els => els.length) === spansOn);

// ------------------------------- 14. the long surah (Baqara, 286 ayahs)
const tB = Date.now();
await openSurah(2);
await page.waitForFunction(() => document.querySelectorAll('#reader-body .tj').length > 0, null, { timeout: 40000 });
const baqara = await page.evaluate(() => ({
  ayahs: document.querySelectorAll('#reader-body .ayah').length,
  spans: document.querySelectorAll('#reader-body .tj').length,
  bytes: (localStorage.getItem('salati.tajweed.2') || '').length
}));
ok('the longest surah colours in and is cached', baqara.spans > 50 && baqara.ayahs > 0,
  `${baqara.ayahs} ayahs rendered, ${baqara.spans} spans, cache ${Math.round(baqara.bytes / 1024)} KB, ${Date.now() - tB} ms`);
await page.screenshot({ path: OUT + 'tajweed-baqara.png', clip: { x: 0, y: 0, width: 390, height: 844 } });

// ------------------- 15. fallback when the tagged text cannot be had
errorsAtOfflineStep = errors.length;
// the reader's own text still loads; only the tajweed source is cut off
await page.route('**/api.quran.com/**', r => r.abort());
await openSurah(113);
await page.waitForTimeout(2000);
const fallback = await page.evaluate(() => ({
  note: !document.querySelector('#tj-fallback').hidden,
  noteText: document.querySelector('#tj-fallback').textContent.trim(),
  tj: document.querySelectorAll('#reader-body .tj').length,
  body: document.querySelectorAll('#reader-body .ayah').length,
  text: document.querySelector('.ayah[data-n="1"] .ayah-text').textContent.trim().slice(0, 30)
}));
ok('when the tagged text cannot be had: plain text plus a short Arabic note',
  fallback.body > 0 && fallback.tj === 0 && fallback.note === true && fallback.text.length > 4,
  `ayahs=${fallback.body} spans=${fallback.tj} note="${fallback.noteText.slice(0, 44)}…"`);
await page.screenshot({ path: OUT + 'tajweed-fallback.png', clip: { x: 0, y: 0, width: 390, height: 500 } });
await page.unroute('**/api.quran.com/**');

// ------------------------------------------------------------ 15. console
const beforeOffline = errors.slice(0, errorsAtOfflineStep);
ok('no console or page errors during the whole run', beforeOffline.length === 0, beforeOffline.slice(0, 4).join(' | '));
console.log('   (errors after the deliberate offline step: ' + (errors.length - errorsAtOfflineStep) + ')');

await browser.close();
const failed = results.filter(r => !r.pass);
console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' checks passed ====');
if (failed.length) { console.log('FAILED:'); failed.forEach(f => console.log(' - ' + f.name + ' :: ' + f.extra)); }
