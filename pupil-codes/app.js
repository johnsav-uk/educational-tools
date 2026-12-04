/*
 * Pupil code creator: open a pupil list, add a random code for each pupil,
 * download the amended workbook. Everything happens in this browser tab.
 * The spreadsheet work is in workbook.js, shared with the 100 Days teacher
 * dashboard (which also saves the codes and classes to its database).
 */
(function () {
  'use strict';
  const PC = window.PupilCodes;
  const WB = window.PupilWorkbook;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let wb = null;       // ExcelJS workbook
  let fileBase = '';   // original file name without extension
  let ws = null;       // chosen worksheet
  let lay = null;      // { headerRow, headers, codeCol, classCol }

  const status = (el, text, kind) => { el.textContent = text; el.className = 'status' + (kind ? ' ' + kind : ''); };
  const codeCol = () => ($('#code-col').value === 'new' ? 0 : Number($('#code-col').value));

  // ---------- loading ----------
  async function load(file) {
    $('#result').hidden = true;
    $('#setup').hidden = true;
    fileBase = file.name.replace(/\.[^.]+$/, '');
    try {
      wb = await WB.open(file);
      const list = WB.sheets(wb);
      $('#sheet').innerHTML = list.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
      $('#sheet').value = WB.firstSheet(wb).id;
      $('#sheet-wrap').hidden = list.length < 2;
      status($('#load-status'), `Opened ${file.name}.`, 'ok');
      pickSheet();
      $('#setup').hidden = false;
    } catch (e) {
      wb = null;
      status($('#load-status'), e.message.includes("can't be opened") ? e.message
        : `Couldn't read ${file.name}. Is it an Excel .xlsx or CSV file? (${e.message})`, 'bad');
    }
  }

  function colLetter(n) {
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function pickSheet() {
    ws = wb.getWorksheet(Number($('#sheet').value));
    lay = WB.layout(ws);
    const opts = lay.headers.map((h, i) => `<option value="${i + 1}">${esc(`Column ${colLetter(i + 1)}: ${h || '(no heading)'}`)}</option>`).join('');
    $('#code-col').innerHTML = `<option value="new">A new column, "Pupil code"</option>` + opts;
    $('#code-col').value = lay.codeCol ? String(lay.codeCol) : 'new';
    $('#class-col').innerHTML = `<option value="">No class column</option>` + opts;
    $('#class-col').value = lay.classCol ? String(lay.classCol) : '';
    describeExisting();
  }

  function describeExisting() {
    const { pupils: n, withCode: have } = WB.countCodes(ws, lay, codeCol());
    $('#existing-note').textContent = !n ? 'No pupils found under the heading row.'
      : have ? `${n} pupils. ${have} already have a code, which will be kept; ${n - have} will get a new one.`
        : `${n} pupils found. Each will get a new code.`;
    $('#replace-wrap').hidden = !have;
    if (!have) $('#replace').checked = false;
    $('#go').disabled = !n;
  }

  // ---------- making codes ----------
  async function go() {
    const btn = $('#go');
    btn.disabled = true;
    try {
      const res = WB.addCodes(ws, lay, {
        codeCol: codeCol(), classCol: Number($('#class-col').value) || 0,
        length: Number($('#length').value), replace: $('#replace').checked,
      });
      const outName = `${fileBase} with codes.xlsx`;
      WB.download(outName, await WB.toBlob(wb));
      showResult(res, outName);
      // The file now has a code column: point the picker at it for a second run
      const classKeep = $('#class-col').value;
      pickSheet();
      $('#code-col').value = String(res.col);
      $('#class-col').value = classKeep;
      describeExisting();
      status($('#go-status'), `Downloaded ${outName}.`, 'ok');
    } catch (e) {
      status($('#go-status'), `Something went wrong: ${e.message}`, 'bad');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- result ----------
  function showResult({ made, kept, dupes, pupils }, outName) {
    const hasClass = pupils.some((p) => p.cls);
    const parts = [`<strong>${made}</strong> new code${made === 1 ? '' : 's'} made`];
    if (kept) parts.push(`${kept} kept`);
    $('#result-summary').innerHTML = `${parts.join(', ')}. Saved as <strong>${esc(outName)}</strong> in your Downloads folder.` +
      (dupes.length ? ` <span class="warn">The file already had a repeated code: ${dupes.map(esc).join(', ')}. Tick "Replace the codes" or fix those by hand.</span>` : '');

    // Preview without names: class and code only
    const sample = pupils.slice(0, 8);
    $('#preview-wrap').innerHTML = `<table><thead><tr><th>Row</th>${hasClass ? '<th>Class</th>' : ''}<th>Code</th></tr></thead><tbody>` +
      sample.map((p) => `<tr><td>${p.row}</td>${hasClass ? `<td>${esc(p.cls || '–')}</td>` : ''}<td class="code">${esc(p.code)}</td></tr>`).join('') +
      (pupils.length > sample.length ? `<tr><td colspan="3" class="muted">…and ${pupils.length - sample.length} more</td></tr>` : '') +
      '</tbody></table>';

    const counts = new Map();
    pupils.forEach((p) => { if (p.cls) counts.set(p.cls, (counts.get(p.cls) || 0) + 1); });
    const classes = [...counts.keys()].sort(PC.classSort);
    $('#classes-box').hidden = !classes.length;
    if (classes.length) {
      const base = new URL('../revision/', location.href);
      // Commas left as commas so the link reads cleanly
      const link = (q) => base.href + '?' + Object.entries(q).map(([k, v]) => k + '=' + v.split(',').map(encodeURIComponent).join(',')).join('&');
      const okClasses = classes.filter((c) => PC.CLASS_RE.test(c));
      const rowsHtml = classes.map((c) => {
        const ok = PC.CLASS_RE.test(c);
        return `<tr><td>${esc(c)}</td><td>${counts.get(c)}</td>` + (ok
          ? `<td class="link-cell">${esc(link({ class: c }))}</td><td><button data-copy-text="${esc(link({ class: c }))}">Copy</button></td>`
          : `<td colspan="2" class="warn">Can't be used in a drop-down: use up to 12 letters, numbers, / or -.</td>`) + '</tr>';
      });
      if (okClasses.length > 1) {
        const all = link({ classes: okClasses.join(',') });
        rowsHtml.push(`<tr class="all"><td><strong>All classes</strong></td><td>${pupils.filter((p) => p.cls).length}</td><td class="link-cell">${esc(all)}</td><td><button data-copy-text="${esc(all)}">Copy</button></td></tr>`);
      }
      $('#class-table tbody').innerHTML = rowsHtml.join('');
      $('#class-list').value = okClasses.join(', ');
    }
    $('#result').hidden = false;
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
  }

  // ---------- wiring ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copyText) copy(b.dataset.copyText, b);
    else if (b.dataset.copy) copy($(b.dataset.copy).value, b);
  });
  $('#file').addEventListener('change', (e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = ''; });
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
  $('#sheet').addEventListener('change', pickSheet);
  $('#code-col').addEventListener('change', describeExisting);
  $('#go').addEventListener('click', go);
})();
