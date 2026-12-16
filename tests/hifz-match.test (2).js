'use strict';

// node --test tests/hifz-match.test.js
const assert = require('node:assert/strict');
const test = require('node:test');
const { normalize, align } = require('../js/hifz-match.js');
const ayah = 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ';
const kinds = (report) => report.words.map((w) => w.kind);

test('folds diacritics, tatweel, alef, hamza, taa marbuta and alef maqsura; skips other scripts', () => {
  assert.equal(normalize('١، A الْحَـمْدُ إِيمَانٌ أَيْمَنُ ٱلْهُدَىٰ رَحْمَةٌ سُؤَالٌ سُئِلَ'),
    'الحمد ايمان ايمن الهدي رحمه سءال سءل');
  assert.equal(normalize('سَلام،عليكم! 2'), 'سلام عليكم');
  assert.equal(normalize('ء ؤ ئ أ إ آ ٱ'), 'ء ء ء ا ا ا ا');
});

test('a correct modern-spelling reading matches vocalized Uthmani text including dagger alef', () => {
  const report = align(ayah, 'الحمد لله رب العالمين', true);
  assert.deepEqual([report.matched, report.total], [4, 4]);
  assert.deepEqual(kinds(report), ['match', 'match', 'match', 'match']);
  assert.deepEqual(kinds(align('قُلْ أَعُوذُ بِرَبِّ ٱلنَّاسِ', 'قُل أعوذ برب الناس', true)), ['match', 'match', 'match', 'match']);
  assert.equal(align('مَٰلِكِ يَوْمِ ٱلدِّينِ', 'مالك يوم الدين', true).matched, 3);
});

test('missed word does not shift the remaining words', () => {
  const report = align(ayah, 'الحمد رب العالمين', true);
  assert.deepEqual(kinds(report), ['match', 'missing', 'match', 'match']);
  assert.equal(report.words[1].expected, 'لِلَّهِ');
  assert.equal(report.matched, 3);
});

test('extra word does not shift the remaining words and is still counted as a mistake', () => {
  const report = align(ayah, 'الحمد يا لله رب العالمين', true);
  assert.deepEqual(kinds(report), ['match', 'extra', 'match', 'match', 'match']);
  assert.equal(report.words[1].heard, 'يا');
  assert.equal(report.matched, 4);
});

test('live comparison flags the current wrong word and later resumes, without calling trailing words missing', () => {
  assert.deepEqual(kinds(align(ayah, 'الحمد الرحمن', false)), ['match', 'wrong', 'pending', 'pending']);
  const report = align(ayah, 'الحمد الرحمن رب العالمين', false);
  assert.deepEqual(kinds(report), ['match', 'wrong', 'match', 'match']);
  assert.deepEqual(report.words[1], { kind: 'wrong', expected: 'لِلَّهِ', heard: 'الرحمن' });
});

test('completion marks truly unrecited trailing words; silence is distinguishable', () => {
  assert.deepEqual(kinds(align(ayah, 'الحمد', false)), ['match', 'pending', 'pending', 'pending']);
  assert.deepEqual(kinds(align(ayah, 'الحمد', true)), ['match', 'missing', 'missing', 'missing']);
  assert.equal(align(ayah, '… ١', true).heard, 0);
});
