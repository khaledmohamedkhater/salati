/* ==========================================================================
   study-e2e.mjs — the browser test for the three study features:
   المتشابهات · معاني الكلمات · معلومات السورة وأسباب النزول

   Not part of the app. It needs the app served on http://127.0.0.1:8899 and
   playwright-core installed, plus a real network (quranpedia.net):

       python3 -m http.server 8899 --bind 127.0.0.1     # in the app folder
       npm i playwright-core
       node tests/study-e2e.mjs

   Screenshots land in /downloads.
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
let net = [];
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('requestfailed', r => { if (!/favicon/.test(r.url())) errors.push('requestfailed: ' + r.url()); });
page.on('request', r => { if (r.url().includes('quranpedia.net')) net.push(r.url()); });

const openSurah = async (n) => {
  await page.click('#tab-quran');
  await page.waitForSelector('#quran-list-view', { state: 'visible' });
  await page.click(`#surah-list [data-surah="${n}"]`);
  await page.waitForFunction(() => document.querySelectorAll('#reader-body .ayah').length > 0, null, { timeout: 30000 });
};

/* The reader draws its ayahs in chunks as you scroll; this opens a surah and
   jumps straight to one ayah, the way the juz/page jump does. */
const gotoAyah = async (n, a) => {
  await openSurah(n);
  await page.evaluate(([s, ay]) => App.quran.open(s, ay), [n, a]);
  await page.waitForSelector(`.ayah[data-n="${a}"]`, { timeout: 30000 });
  await page.waitForTimeout(400);
};

const closeSheets = async () => {
  for (const id of ['#tafsir-sheet', '#word-sheet', '#info-sheet', '#sim-sheet']) {
    if (await page.$eval(id, el => !el.hidden).catch(() => false)) {
      await page.click(`${id} .sheet-head [data-close]`);
      await page.waitForTimeout(200);
    }
  }
};

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
await page.click('#mode-pick .mode-option[data-mode="general"]').catch(() => {});
await page.waitForTimeout(400);

/* ------------------------------------- 1. the similar-verses card (2:53) */
await gotoAyah(2, 53);
await page.waitForSelector('.sim-slot[data-sim-a="53"][data-done="1"]', { timeout: 30000 });
const card = await page.$eval('.sim-slot[data-sim-a="53"]', el => ({
  count: el.querySelector('.sim-count') ? el.querySelector('.sim-count').textContent.trim() : '',
  refs: [...el.querySelectorAll('.sim-row')].map(r => r.querySelector('.sim-ref').textContent.trim()),
  texts: [...el.querySelectorAll('.sim-row')].map(r => r.querySelector('.sim-text').textContent.trim()),
  note: el.querySelector('.sim-note') ? el.querySelector('.sim-note').textContent.trim() : ''
}));
ok('2:53 shows a similar-verses card with a count', /\d+/.test(card.count), `count="${card.count}"`);
ok('the card lists the other ayahs with surah + number',
  card.refs.some(r => /الأنعام\s*·\s*154/.test(r)) && card.refs.some(r => /الإسراء\s*·\s*2/.test(r)),
  card.refs.join(' | '));
ok('each listed ayah carries its text', card.texts.every(t => t.length > 8), `"${card.texts[0] || ''}".slice`);
ok('the card keeps the source note for the group', card.note.length > 3, card.note);

await page.$eval('.sim-slot[data-sim-a="53"]', el => el.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + 'study-similar-card.png' });

await page.click('.sim-slot[data-sim-a="53"] .sim-row[data-s="6"][data-a="154"]');
await page.waitForFunction(() => App.quran.currentSurah() === 6 && document.querySelector('.ayah[data-n="154"]'),
  null, { timeout: 30000 });
const jumped = await page.evaluate(() => ({
  title: document.querySelector('#reader-title').textContent.trim(),
  target: document.querySelector('.ayah.is-target') ? document.querySelector('.ayah.is-target').dataset.n : '',
  surah: App.quran.currentSurah()
}));
ok('tapping a similar verse jumps the reader to it',
  jumped.surah === 6 && jumped.target === '154', `${jumped.title} · target=${jumped.target}`);

/* --------------------------------- 2. empty case: 2:255 has no similar */
await gotoAyah(2, 255);
await page.waitForSelector('.sim-slot[data-sim-a="255"][data-done="1"]', { timeout: 30000 });
const emptyText = await page.$eval('.sim-slot[data-sim-a="255"]', el => el.textContent.trim());
ok('an ayah with no similar verses says so plainly', /لا توجد آيات متشابهة/.test(emptyText), emptyText.slice(0, 60));

/* ------------------------------------- 3. word meanings on tap (2:255) */
const wordHandle = await page.evaluateHandle(() => {
  const ayah = document.querySelector('.ayah[data-n="255"] .ayah-text');
  const words = [...ayah.querySelectorAll('.w')];
  return words.find(w => w.textContent.replace(/[\u064B-\u0652\u0670\u06D1-\u06ED\u0640]/g, '').includes('قيوم')) || words[1];
});
await wordHandle.asElement().click();
await page.waitForSelector('#word-sheet', { state: 'visible' });
await page.waitForFunction(() => {
  const b = document.querySelector('#word-body');
  return b && !/جارٍ البحث/.test(b.textContent);
}, null, { timeout: 20000 });
const wordInfo = await page.evaluate(() => ({
  word: document.querySelector('#word-word').textContent.trim(),
  sub: document.querySelector('#word-sub').textContent.trim(),
  meaning: (document.querySelector('.word-meaning') || {}).textContent || document.querySelector('#word-body').textContent,
  src: (document.querySelector('.word-src') || {}).textContent || ''
}));
const bareWord = wordInfo.word.replace(/[\u064B-\u0652\u0670\u06D1-\u06ED\u0640]/g, '');
ok('tapping a word opens a sheet with the word and its meaning',
  wordInfo.meaning.trim().length > 3 && /القيوم/.test(bareWord),
  `${wordInfo.word} → ${wordInfo.meaning.trim().slice(0, 60)}`);
ok('the meaning names its source book', /السراج|التبيان|تذكرة|كلمات القرآن/.test(wordInfo.src), wordInfo.src.slice(0, 70));
await page.screenshot({ path: OUT + 'study-word-meaning.png' });
await page.click('#word-sheet .sheet-head [data-close]');
await page.waitForTimeout(250);

/* the tafsir still opens from the ayah outside its words */
await page.click('.ayah[data-n="255"] .ayah-num');
await page.waitForSelector('#tafsir-sheet', { state: 'visible' });
await page.waitForTimeout(400);
const tafsirText = await page.$eval('#tafsir-body', el => el.textContent.trim());
ok('tapping the ayah outside a word still opens the tafsir', tafsirText.length > 20, tafsirText.slice(0, 60));
await page.click('#tafsir-sheet .sheet-head [data-close]');
await page.waitForTimeout(250);

/* ------------------------ 4. surah information + asbab (three surahs) */
async function infoFor(n) {
  await openSurah(n);
  await page.click('#btn-surah-info');
  await page.waitForSelector('#info-sheet', { state: 'visible' });
  await page.waitForFunction(() => document.querySelectorAll('#info-body .info-section').length > 0, null, { timeout: 25000 });
  const info = await page.evaluate(() => ({
    title: document.querySelector('#info-title').textContent.trim(),
    facts: [...document.querySelectorAll('#info-facts, .info-fact')].map(f => f.textContent.trim()),
    sections: [...document.querySelectorAll('.info-h')].map(h => h.textContent.trim()),
    firstBody: (document.querySelector('.info-section .info-p') || {}).textContent || '',
    totalChars: document.querySelector('#info-body').textContent.trim().length
  }));
  return info;
}

const info2 = await infoFor(2);
ok('surah 2 info panel shows real fetched content',
  /البقرة/.test(info2.title) && info2.totalChars > 400,
  `${info2.totalChars} chars · ${info2.sections.join(' / ')}`);
ok('surah 2 is marked Medinan with its ayah count',
  info2.facts.join(' ').includes('مدنية') && info2.facts.join(' ').includes('286'),
  info2.facts.join(' · ').slice(0, 90));
ok('the panel carries the name/other-names section', info2.sections.some(s => /أسماؤها/.test(s)));
ok('the panel carries the themes section', info2.sections.some(s => /موضوعاتها/.test(s)));
await page.screenshot({ path: OUT + 'study-surah-info.png' });

/* asbab: the list of ayahs, then the text of one of them */
await page.click('#asbab-load');
await page.waitForSelector('#asbab-list .asbab-chip', { timeout: 30000 });
const chips = await page.$$eval('#asbab-list .asbab-chip', els => els.map(e => e.dataset.a));
ok('the asbab section lists the ayahs that have one', chips.length > 0, `${chips.length} ayahs: ${chips.slice(0, 8).join(', ')}`);

const target = chips.includes('158') ? '158' : chips[0];
const hidden158 = await page.$eval(`#asbab-list .asbab-chip[data-a="${target}"]`, el => el.classList.contains('is-extra')).catch(() => false);
if (hidden158) { await page.click('.asbab-more'); await page.waitForTimeout(200); }
await page.click(`#asbab-list .asbab-chip[data-a="${target}"]`);
await page.waitForFunction(() => {
  const b = document.querySelector('#asbab-body');
  return b && b.textContent.trim().length > 80 && !/جارٍ التحميل/.test(b.textContent);
}, null, { timeout: 30000 });
const asbab = await page.$eval('#asbab-body', el => el.textContent.trim());
ok('an asbab entry loads with its text and source', asbab.length > 80 && /الواحدي|أسباب نزول/.test(asbab),
  `ayah ${target} → "${asbab.slice(0, 70)}…"`);
await page.waitForTimeout(400);
await page.screenshot({ path: OUT + 'study-asbab.png' });
await closeSheets();

const info1 = await infoFor(1);
ok('surah 1 info panel shows real fetched content',
  /الفاتحة/.test(info1.title) && info1.totalChars > 400, `${info1.totalChars} chars`);
ok('surah 1 is marked Meccan with 7 ayahs',
  info1.facts.join(' ').includes('مكية') && info1.facts.join(' ').includes('7'), info1.facts.join(' · ').slice(0, 80));
await closeSheets();

const info112 = await infoFor(112);
ok('surah 112 info panel shows real fetched content',
  /الإخلاص/.test(info112.title) && info112.totalChars > 200, `${info112.totalChars} chars`);
await page.waitForSelector('#asbab-list .asbab-chip', { timeout: 30000 });
const chips112 = await page.$$eval('#asbab-list .asbab-chip', els => els.length);
ok('short surahs load their asbab list without a second tap', chips112 >= 0, `${chips112} ayahs`);
await closeSheets();

const info36 = await infoFor(36);
ok('surah 36 info panel shows real fetched content',
  /يس/.test(info36.title) && info36.totalChars > 300, `${info36.totalChars} chars`);
await closeSheets();

/* ------------------------------- 5. per-surah mutashabihat view (112/105) */
await openSurah(112);
await page.click('#btn-sim');
await page.waitForSelector('#sim-sheet', { state: 'visible' });
await page.waitForFunction(() => /تم فحص 4 من 4/.test(document.querySelector('#sim-sub').textContent), null, { timeout: 30000 });
const emptySim = await page.$eval('#sim-body', el => el.textContent.trim());
ok('a surah with no mutashabihat says so plainly after the scan',
  /لا توجد آيات متشابهة/.test(emptySim), emptySim.slice(0, 70));
await page.click('#sim-sheet .sheet-head [data-close]');
await page.waitForTimeout(300);

await openSurah(105);
await page.click('#btn-sim');
await page.waitForSelector('#sim-sheet', { state: 'visible' });
await page.waitForFunction(() => document.querySelectorAll('.sim-list-row').length > 0 &&
  /تم فحص 5 من 5/.test(document.querySelector('#sim-sub').textContent), null, { timeout: 30000 });
const simList = await page.evaluate(() => ({
  sub: document.querySelector('#sim-sub').textContent.trim(),
  rows: [...document.querySelectorAll('.sim-list-row')].map(r => ({ a: r.dataset.a, count: r.querySelector('.sim-list-count').textContent.trim() }))
}));
ok('the per-surah view scans a short surah and lists its mutashabihat',
  /تم فحص 5 من 5/.test(simList.sub) && simList.rows.length > 0,
  `${simList.sub} · ${simList.rows.map(r => 'آية ' + r.a + ' (' + r.count + ')').join(', ')}`);
await page.screenshot({ path: OUT + 'study-mutashabihat-list.png' });
await page.click(`.sim-list-row[data-a="${simList.rows[0].a}"]`);
await page.waitForTimeout(1500);
const after = await page.evaluate(() => ({ hidden: document.querySelector('#sim-sheet').hidden, surah: App.quran.currentSurah() }));
ok('tapping a row in the per-surah view jumps into the reader', after.hidden === true && after.surah === 105,
  `surah ${after.surah}`);

/* ------------------------------------------------ 6. no second fetch */
const firstPass = net.length;
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('#tab-quran');
net = [];

await gotoAyah(2, 53);
await page.waitForSelector('.sim-slot[data-sim-a="53"][data-done="1"]', { timeout: 20000 });
await gotoAyah(2, 255);
await page.waitForSelector('.sim-slot[data-sim-a="255"][data-done="1"]', { timeout: 20000 });
const wordHandle2 = await page.evaluateHandle(() => {
  const ayah = document.querySelector('.ayah[data-n="255"] .ayah-text');
  const words = [...ayah.querySelectorAll('.w')];
  return words.find(w => w.textContent.replace(/[\u064B-\u0652\u0670\u06D1-\u06ED\u0640]/g, '').includes('قيوم')) || words[1];
});
await wordHandle2.asElement().click();
await page.waitForSelector('#word-sheet', { state: 'visible' });
await page.waitForFunction(() => !/جارٍ البحث/.test(document.querySelector('#word-body').textContent), null, { timeout: 15000 });
await page.click('#word-sheet .sheet-head [data-close]');

await page.click('#btn-surah-info');
await page.waitForFunction(() => document.querySelectorAll('#info-body .info-section').length > 0, null, { timeout: 15000 });
await page.click('#asbab-load');
await page.waitForSelector('#asbab-list .asbab-chip', { timeout: 15000 });
const t2 = await page.$$eval('#asbab-list .asbab-chip', els => els.map(e => e.dataset.a));
const pick = t2.includes('158') ? '158' : t2[0];
const hiddenPick = await page.$eval(`#asbab-list .asbab-chip[data-a="${pick}"]`, el => el.classList.contains('is-extra')).catch(() => false);
if (hiddenPick) { await page.click('.asbab-more'); await page.waitForTimeout(200); }
await page.click(`#asbab-list .asbab-chip[data-a="${pick}"]`);
await page.waitForFunction(() => document.querySelector('#asbab-body').textContent.trim().length > 80, null, { timeout: 15000 });
const secondPass = net.length;
ok('a second visit makes no network call for the same data',
  secondPass === 0, `first visit ${firstPass} calls, second visit ${secondPass}`);
await closeSheets();

/* ---------------------------------------------- 6b. night mode and modes */
await gotoAyah(2, 53);
await page.click('#night-toggle');
await page.waitForTimeout(500);
await page.waitForSelector('.sim-slot[data-sim-a="53"] .sim-card', { timeout: 15000 });
const night = await page.evaluate(() => ({
  on: document.documentElement.classList.contains('night'),
  cardBg: getComputedStyle(document.querySelector('.sim-slot[data-sim-a="53"] .sim-card')).backgroundColor,
  text: getComputedStyle(document.querySelector('.sim-slot[data-sim-a="53"] .sim-text')).color
}));
ok('the card renders in night mode', night.on === true && night.text !== 'rgb(0, 0, 0)', JSON.stringify(night));
await page.$eval('.sim-slot[data-sim-a="53"]', el => el.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(300);
await page.screenshot({ path: OUT + 'study-night-mode.png' });
await page.click('#night-toggle');
await page.waitForTimeout(300);

await page.evaluate(() => { document.body.setAttribute('data-mode', 'kids'); });
await page.waitForTimeout(400);
const kids = await page.evaluate(() => {
  const card = document.querySelector('.sim-slot[data-sim-a="53"] .sim-card');
  return card ? getComputedStyle(card).backgroundColor : '';
});
ok('the card follows the kids theme', kids === 'rgb(255, 253, 248)', kids);
await page.evaluate(() => { document.body.setAttribute('data-mode', 'general'); });
await page.waitForTimeout(200);

/* ---------------------------------------- 7. the regression the app had */
const tabs = await page.$$eval('.tab', els => els.map(e => e.dataset.panel));
ok('five tabs', tabs.length === 5, tabs.join(', '));

await openSurah(2);
const listCount = await page.evaluate(async () => {
  document.querySelector('#reader-back').click();
  await new Promise(r => setTimeout(r, 300));
  return document.querySelectorAll('#surah-list .surah-row').length;
});
ok('114 surahs in the list', listCount === 114, String(listCount));

await openSurah(2);
const basmala = await page.evaluate(() => ({
  hidden: document.querySelector('#reader-basmala').hidden,
  count: document.querySelectorAll('#reader-basmala').length,
  inAyah: document.querySelector('.ayah[data-n="1"] .ayah-text').textContent.includes('بِسْمِ')
}));
ok('one basmala, and the first ayah does not repeat it',
  basmala.hidden === false && basmala.count === 1 && basmala.inAyah === false, JSON.stringify(basmala));

await openSurah(108);
const plain108 = await page.$eval('.ayah[data-n="1"] .ayah-text', el => el.textContent.replace(/\s+/g, ' ').trim());
await page.click('#tj-toggle');
await page.waitForFunction(() => document.querySelectorAll('#reader-body .tj').length > 0, null, { timeout: 30000 });
const tj = await page.evaluate(() => ({
  spans: document.querySelectorAll('#reader-body .tj').length,
  words: document.querySelectorAll('#reader-body .ayah-text .w').length,
  text: document.querySelector('.ayah[data-n="1"] .ayah-text').textContent.replace(/\s+/g, ' ').trim()
}));
ok('tajweed toggle still colours the text', tj.spans > 0, `${tj.spans} spans, ${tj.words} tappable words`);
const parity = await page.evaluate(() => {
  const node = document.querySelector('.ayah[data-n="1"] .ayah-text');
  const surah = App.quran.getState().surah;
  const raw = App.tajweed.markup(108, 1, surah.ayahs[0].text);
  const box = document.createElement('div');
  box.innerHTML = raw;
  const wrapped = node.textContent.replace(/\s+/g, ' ').trim();
  const plain = box.textContent.replace(/\s+/g, ' ').trim();
  return { wrapped, plain, words: node.querySelectorAll('.w').length, plainWords: plain.split(' ').length };
});
ok('word wrapping adds no letter and loses none',
  parity.wrapped === parity.plain && parity.words === parity.plainWords,
  `${parity.words} words vs ${parity.plainWords} · "${parity.wrapped.slice(0, 30)}…"`);

await page.click('#tj-toggle');
await page.waitForTimeout(200);

await page.click('#reciter-open');
await page.waitForSelector('#reciter-sheet', { state: 'visible' });
const reciters = await page.$$eval('#reciter-list [data-reciter]', els => els.length);
ok('reciter picker lists ten voices', reciters === 10, String(reciters));
await page.click('#reciter-sheet .sheet-head [data-close]');

await page.click('#tab-home');
await page.waitForTimeout(800);
const prayer = await page.evaluate(() => ({
  rows: document.querySelectorAll('#prayer-list .prayer-row').length,
  times: [...document.querySelectorAll('#prayer-list .prayer-time')].map(e => e.textContent.trim()),
  place: (document.querySelector('#loc-name') || {}).textContent || ''
}));
ok('prayer times render for Cairo', prayer.rows === 6 && prayer.times.filter(t => /^\d{1,2}:\d{2}/.test(t)).length >= 5,
  `${prayer.rows} rows · ${prayer.times.join(' ')}`);

await page.click('#tab-adhkar');
await page.waitForTimeout(700);
const adhkar = await page.evaluate(() => document.querySelectorAll('.adhkar-card, .adhkar-row').length);
ok('adhkar screen renders its cards', adhkar > 0, String(adhkar));

await page.click('#tab-quran');
await page.waitForTimeout(400);
if (await page.$eval('#quran-list-view', el => el.hidden).catch(() => false)) {
  await page.click('#reader-back');
  await page.waitForTimeout(400);
}
await page.click('#hifz-open');
await page.waitForSelector('#hifz-setup-view', { state: 'visible' });
await page.selectOption('#hifz-surah', { index: 1 }).catch(async () => {
  const value = await page.$eval('#hifz-surah option', el => el.value);
  await page.selectOption('#hifz-surah', value);
});
await page.waitForTimeout(500);
await page.click('#hifz-start');
await page.waitForSelector('#hifz-session-view', { state: 'visible', timeout: 30000 });
const hifz = await page.evaluate(() => ({
  title: document.querySelector('#hifz-s-title').textContent.trim(),
  card: !!document.querySelector('#hifz-ayah-card')
}));
ok('memorisation session still opens', hifz.card === true, hifz.title);
await page.click('#hifz-exit');
await page.waitForTimeout(400);

ok('no console errors and no failed requests', errors.length === 0, errors.slice(0, 4).join(' | '));

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) console.log('FAILED: ' + failed.map(f => f.name).join(' | '));
await browser.close();
process.exit(failed.length ? 1 : 0);
