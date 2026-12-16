/* Pure Arabic word matching shared by الحفظ والتسميع and its tests. */
(function (root) {
  'use strict';

  function fold(text) {
    return text.replace(/[أإآٱ]/g, 'ا').replace(/[ؤئ]/g, 'ء')
      .replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  }

  // Match Arabic letters, preserving punctuation as a word boundary, not a letter.
  // Use script (not the entire Arabic block, which also contains numbers/symbols).
  function words(text, reference) {
    var tokens = String(text || '').match(/\S+/gu) || [];
    var out = [];
    for (var i = 0; i < tokens.length; i++) {
      var raw = tokens[i];
      var cleaned = raw.normalize('NFKC').replace(/ـ/g, '')
        .replace(/\u0670/g, reference ? '*' : '')
        .replace(/\p{M}/gu, '').replace(/[ۥۦ]/g, '');
      var runs = fold(cleaned).match(/(?:(?=\p{Script=Arabic})\p{L}|\*)+/gu) || [];
      for (var j = 0; j < runs.length; j++) {
        var plain = runs[j].replace(/\*/g, '');
        if (plain) out.push({ text: runs.length === 1 ? raw : plain, key: plain,
          // A dagger alef is often an ordinary alef in speech transcripts.
          alternate: runs[j].indexOf('*') < 0 ? null : new RegExp('^' + runs[j].replace(/\*/g, 'ا?') + '$', 'u') });
      }
    }
    return out;
  }

  function normalize(text) {
    return words(text, false).map(function (word) { return word.key; }).join(' ');
  }

  function align(ayah, transcript, complete) {
    var expected = words(ayah, true);
    var heard = words(transcript, false);
    var n = expected.length;
    var m = heard.length;
    // Minimise edits first; then prefer alignments with more exact matches.
    var cost = n + 1;
    var scores = Array.from({ length: n + 1 }, function () { return new Float64Array(m + 1); });
    var paths = Array.from({ length: n + 1 }, function () { return new Uint8Array(m + 1); });
    var i, j;
    for (i = 1; i <= n; i++) { scores[i][0] = i * cost; paths[i][0] = 2; }
    for (j = 1; j <= m; j++) { scores[0][j] = j * cost; paths[0][j] = 3; }
    for (i = 1; i <= n; i++) {
      var ref = expected[i - 1];
      for (j = 1; j <= m; j++) {
        var key = heard[j - 1].key;
        var same = ref.key === key || (ref.alternate && ref.alternate.test(key));
        var diag = scores[i - 1][j - 1] + (same ? -1 : cost);
        var drop = scores[i - 1][j] + cost;
        var add = scores[i][j - 1] + cost;
        var best = Math.min(diag, drop, add);
        scores[i][j] = best;
        paths[i][j] = best === diag ? (same ? 1 : 4) : (best === drop ? 2 : 3);
      }
    }
    var through = n;
    if (!complete) {
      // Do not call the part still to be recited missing. In a tie prefer
      // pinpointing the current word rather than calling it an insertion.
      through = 0;
      for (i = 1; i <= n; i++) if (scores[i][m] <= scores[through][m]) through = i;
    }
    var result = [];
    var matched = 0;
    i = through;
    j = m;
    while (i > 0 || j > 0) {
      var path = paths[i][j];
      if (path === 1) { result.push({ kind: 'match', expected: expected[--i].text }); j--; matched++; }
      else if (path === 2) result.push({ kind: 'missing', expected: expected[--i].text });
      else if (path === 3) result.push({ kind: 'extra', heard: heard[--j].text });
      else result.push({ kind: 'wrong', expected: expected[--i].text, heard: heard[--j].text });
    }
    result.reverse();
    for (i = through; i < n; i++) result.push({ kind: 'pending', expected: expected[i].text });
    return { words: result, total: n, matched: matched, heard: m };
  }

  var matching = { normalize: normalize, align: align };
  if (typeof module === 'object' && module.exports) module.exports = matching;
  else root.App.hifzMatch = matching;
})(typeof window === 'undefined' ? globalThis : window);
