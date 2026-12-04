/*
 * Pupil codes: the shared logic behind the code creator (pupil-codes/) and
 * OptiMark's "open a code list" button.
 *
 * Nothing here touches the network. Spreadsheets are read and written in the
 * teacher's browser, and the file never leaves their computer.
 *
 * One file, two homes: OptiMark keeps an identical copy as
 * OMR_Scanner/web/src/pupil-codes.js. Change both together.
 *
 * Browser: window.PupilCodes. Node (tests): module.exports.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PupilCodes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Consonants and digits only. No vowels, so a code can't spell a word, and
  // no characters that are easy to mix up when copied by hand (0/O, 1/I/L,
  // 2/Z, 5/S). Codes start with a letter and hold at least one digit, so
  // Excel never turns one into a number or a date.
  const LETTERS = 'BCDFGHJKMNPQRTVWXY';
  const DIGITS = '2346789';
  const ALPHABET = LETTERS + DIGITS;
  const MIN_LEN = 6, MAX_LEN = 12;

  // 100 Days of Science accepts 6 to 12 capitals and digits; OptiMark accepts
  // anything up to 20 letters, digits, - or _. These codes fit both.
  const CODE_RE = /^[A-Z0-9]{6,12}$/;
  const CLASS_RE = /^[0-9A-Za-z/-]{1,12}$/;

  function randomIndex(n, rng) {
    // Rejection sampling keeps every character equally likely.
    const limit = 256 - (256 % n);
    for (;;) {
      const b = rng();
      if (b < limit) return b % n;
    }
  }

  function cryptoByte() {
    const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto
      : (typeof require === 'function' ? require('crypto').webcrypto : null);
    const buf = new Uint8Array(64);
    let i = buf.length;
    return function () {
      if (i >= buf.length) { c.getRandomValues(buf); i = 0; }
      return buf[i++];
    };
  }

  function makeCode(length, rng) {
    let s;
    do {
      s = LETTERS[randomIndex(LETTERS.length, rng)];
      for (let i = 1; i < length; i++) s += ALPHABET[randomIndex(ALPHABET.length, rng)];
    } while (!/[0-9]/.test(s));
    return s;
  }

  /*
   * n new codes, unique among themselves and against `existing` (any
   * iterable of codes already in use). Upper-cases existing codes before
   * comparing, since 100 Days upper-cases what pupils type.
   */
  function generateCodes(n, opts) {
    opts = opts || {};
    const length = Math.min(MAX_LEN, Math.max(MIN_LEN, opts.length || 6));
    const rng = opts.rng || cryptoByte();
    const used = new Set();
    for (const c of opts.existing || []) used.add(String(c).trim().toUpperCase());
    const out = [];
    let guard = 0;
    while (out.length < n) {
      if (++guard > n * 1000 + 1000) throw new Error('Could not find enough unique codes. Try longer codes.');
      const c = makeCode(length, rng);
      if (used.has(c)) continue;
      used.add(c);
      out.push(c);
    }
    return out;
  }

  // ---------- reading a pupil list ----------

  const norm = (v) => String(v == null ? '' : v).trim().toLowerCase().replace(/[\s_.-]+/g, ' ');
  const CODE_HEADER = /^(pupil |student |candidate )?(code|id|ref|reference)$|^(pupil|student) (code|id|number)$|^code$/;
  const CLASS_HEADER = /^(class|class code|class id|classid|teaching group|group|set|form|tutor group|reg group|registration group)$/;

  // Plain text from an ExcelJS cell value (rich text, formulas, links, dates).
  function cellText(v) {
    if (v == null) return '';
    if (typeof v === 'object') {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
      if ('result' in v) return cellText(v.result);
      if ('text' in v) return cellText(v.text);
      if ('error' in v) return '';
      return '';
    }
    return String(v);
  }

  /*
   * Given rows as arrays of plain strings (row 0 = first row of the sheet),
   * find the header row: the first of the first ten rows with two or more
   * filled cells, or the first filled row.
   */
  function findHeaderRow(rows) {
    let firstFilled = -1;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const filled = (rows[r] || []).filter((c) => String(c).trim() !== '').length;
      if (filled >= 2) return r;
      if (filled && firstFilled < 0) firstFilled = r;
    }
    return Math.max(firstFilled, 0);
  }

  const findColumn = (headers, re) => headers.findIndex((h) => re.test(norm(h)));
  const findCodeColumn = (headers) => findColumn(headers, CODE_HEADER);
  const findClassColumn = (headers) => findColumn(headers, CLASS_HEADER);

  /*
   * Code + class pairs from rows of strings (for OptiMark). Names and any
   * other columns are ignored. Returns {pupils: [{code, cls}], classes, error}.
   */
  function pupilsFromRows(rows) {
    const h = findHeaderRow(rows);
    const headers = rows[h] || [];
    const ci = findCodeColumn(headers);
    if (ci < 0) return { pupils: [], classes: [], error: 'No pupil code column found. Make codes first with the code creator, or name the column "Pupil code".' };
    const ki = findClassColumn(headers);
    const pupils = [];
    for (let r = h + 1; r < rows.length; r++) {
      const code = String((rows[r] || [])[ci] || '').trim();
      if (!code) continue;
      pupils.push({ code, cls: ki >= 0 ? String(rows[r][ki] || '').trim() : '' });
    }
    const classes = [...new Set(pupils.map((p) => p.cls).filter(Boolean))].sort(classSort);
    return { pupils, classes, error: pupils.length ? '' : 'The code column is empty.' };
  }

  // 7X2 before 10X1: compare runs of digits as numbers.
  function classSort(a, b) {
    return a.localeCompare(b, 'en-GB', { numeric: true, sensitivity: 'base' });
  }

  // A class list typed or pasted by a teacher: commas, semicolons or new lines.
  function parseClassList(text) {
    const seen = new Set(), ok = [], bad = [];
    String(text || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).forEach((c) => {
      if (!CLASS_RE.test(c)) { bad.push(c); return; }
      const k = c.toUpperCase();
      if (seen.has(k)) return;
      seen.add(k);
      ok.push(c);
    });
    return { classes: ok, bad };
  }

  // ---------- CSV (for lists saved as .csv) ----------

  function parseCsv(text) {
    text = String(text).replace(/^﻿/, '');
    const sample = text.slice(0, 2000);
    const delim = (sample.match(/\t/g) || []).length > (sample.match(/,/g) || []).length ? '\t'
      : (sample.match(/;/g) || []).length > (sample.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += ch;
      } else if (ch === '"' && field === '') q = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  return {
    ALPHABET, LETTERS, DIGITS, MIN_LEN, MAX_LEN, CODE_RE, CLASS_RE,
    generateCodes, cellText, findHeaderRow, findCodeColumn, findClassColumn,
    pupilsFromRows, classSort, parseClassList, parseCsv,
  };
});
