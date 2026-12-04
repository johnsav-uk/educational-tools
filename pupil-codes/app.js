/*
 * Pupil code creator: open a pupil list, add a random code for each pupil,
 * download the amended workbook. Everything happens in this browser tab.
 */
(function () {
  'use strict';
  const PC = window.PupilCodes;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let wb = null;       // ExcelJS workbook
  let fileBase = '';   // original file name without extension
  let ws = null;       // chosen worksheet
  let headerRow = 1;   // 1-based
  let headers = [];    // strings, index 0 = column 1

  const status = (el, text, kind) => { el.textContent = text; el.className = 'status' + (kind ? ' ' + kind : ''); };

  // ---------- loading ----------
  async function load(file) {
    $('#result').hidden = true;
    $('#setup').hidden = true;
    const name = file.name;
    fileBase = name.replace(/\.[^.]+$/, '');
    const ext = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    try {
      if (ext === 'xls' || ext === 'xlsm' || ext === 'xlsb' || ext === 'ods') {
        throw new Error(`.${ext} files can't be opened here. In Excel, use File > Save As > Excel Workbook (.xlsx), then try again.`);
      }
      wb = new ExcelJS.Workbook();
      if (ext === 'csv' || ext === 'txt') {
        const rows = PC.parseCsv(await file.text());
        const sheet = wb.addWorksheet('Pupils');
        rows.forEach((r) => sheet.addRow(r));
      } else {
        await wb.xlsx.load(await file.arrayBuffer());
      }
      const sheets = wb.worksheets.filter((s) => s.state !== 'veryHidden');
      if (!sheets.length) throw new Error('That workbook has no sheets.');
      $('#sheet').innerHTML = sheets.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
      // Start on the first sheet that has rows
      const first = sheets.find((s) => s.actualRowCount > 1) || sheets[0];
      $('#sheet').value = first.id;
      $('#sheet-wrap').hidden = sheets.length < 2;
      status($('#load-status'), `Opened ${name}.`, 'ok');
      pickSheet();
      $('#setup').hidden = false;
    } catch (e) {
      wb = null;
      status($('#load-status'), e.message.includes("can't be opened") ? e.message
        : `Couldn't read ${name}. Is it an Excel .xlsx or CSV file? (${e.message})`, 'bad');
    }
  }

  function sheetRows(sheet) {
    const rows = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const vals = [];
      for (let c = 1; c <= sheet.columnCount; c++) vals.push(PC.cellText(row.getCell(c).value).trim());
      rows.push(vals);
    }
    return rows;
  }

  function colLetter(n) {
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function pickSheet() {
    ws = wb.getWorksheet(Number($('#sheet').value));
    const rows = sheetRows(ws);
    headerRow = PC.findHeaderRow(rows) + 1;
    headers = rows[headerRow - 1] || [];
    const opts = headers.map((h, i) => ({ i: i + 1, label: `Column ${colLetter(i + 1)}: ${h || '(no heading)'}` }));

    const codeIdx = PC.findCodeColumn(headers);
    $('#code-col').innerHTML = `<option value="new">A new column, "Pupil code"</option>` +
      opts.map((o) => `<option value="${o.i}">${esc(o.label)}</option>`).join('');
    $('#code-col').value = codeIdx >= 0 ? String(codeIdx + 1) : 'new';

    const classIdx = PC.findClassColumn(headers);
    $('#class-col').innerHTML = `<option value="">No class column</option>` +
      opts.map((o) => `<option value="${o.i}">${esc(o.label)}</option>`).join('');
    $('#class-col').value = classIdx >= 0 ? String(classIdx + 1) : '';
    describeExisting();
  }

  // Data rows: below the header, with something in them other than a code.
  function dataRows(codeCol) {
    const out = [];
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      let filled = false;
      for (let c = 1; c <= ws.columnCount; c++) {
        if (c === codeCol) continue;
        if (PC.cellText(row.getCell(c).value).trim() !== '') { filled = true; break; }
      }
      if (filled) out.push(r);
    }
    return out;
  }

  function describeExisting() {
    const col = $('#code-col').value === 'new' ? 0 : Number($('#code-col').value);
    const rows = dataRows(col);
    let have = 0;
    if (col) rows.forEach((r) => { if (PC.cellText(ws.getRow(r).getCell(col).value).trim()) have++; });
    const n = rows.length;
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
      let col = $('#code-col').value === 'new' ? 0 : Number($('#code-col').value);
      const rows = dataRows(col);
      const replace = $('#replace').checked;
      if (!col) {
        // Next to the last heading, skipping any column that has something in it
        let lastHead = 0;
        headers.forEach((h, i) => { if (h) lastHead = i + 1; });
        const used = (c) => { for (let r = 1; r <= ws.rowCount; r++) if (PC.cellText(ws.getRow(r).getCell(c).value).trim()) return true; return false; };
        col = lastHead + 1;
        while (used(col)) col++;
        const head = ws.getRow(headerRow).getCell(col);
        head.value = 'Pupil code';
        const prev = lastHead ? ws.getRow(headerRow).getCell(lastHead) : null;
        if (prev && prev.style) head.style = JSON.parse(JSON.stringify(prev.style));
        ws.getColumn(col).width = 14;
      }
      const existing = [];
      const need = [];
      rows.forEach((r) => {
        const v = PC.cellText(ws.getRow(r).getCell(col).value).trim();
        if (v && !replace) existing.push(v); else need.push(r);
      });
      // Codes already present must not repeat each other either
      const dupes = existing.filter((c, i) => existing.findIndex((d) => d.toUpperCase() === c.toUpperCase()) !== i);
      const codes = PC.generateCodes(need.length, { length: Number($('#length').value), existing });
      need.forEach((r, i) => {
        const cell = ws.getRow(r).getCell(col);
        cell.value = codes[i];
        cell.numFmt = '@'; // keep as text in Excel
      });
      ws.getColumn(col).numFmt = '@';

      const buf = await wb.xlsx.writeBuffer();
      const outName = `${fileBase} with codes.xlsx`;
      download(outName, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      showResult(rows, col, need.length, existing.length, dupes, outName);
      // The file now has a code column: point the picker at it for a second run
      pickSheet();
      $('#code-col').value = String(col);
      describeExisting();
      status($('#go-status'), `Downloaded ${outName}.`, 'ok');
    } catch (e) {
      status($('#go-status'), `Something went wrong: ${e.message}`, 'bad');
    } finally {
      btn.disabled = false;
    }
  }

  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------- result ----------
  function showResult(rows, codeCol, made, kept, dupes, outName) {
    const classCol = Number($('#class-col').value) || 0;
    const pupils = rows.map((r) => ({
      code: PC.cellText(ws.getRow(r).getCell(codeCol).value).trim(),
      cls: classCol ? PC.cellText(ws.getRow(r).getCell(classCol).value).trim() : '',
    }));
    const parts = [`<strong>${made}</strong> new code${made === 1 ? '' : 's'} made`];
    if (kept) parts.push(`${kept} kept`);
    $('#result-summary').innerHTML = `${parts.join(', ')}. Saved as <strong>${esc(outName)}</strong> in your Downloads folder.` +
      (dupes.length ? ` <span class="warn">The file already had a repeated code: ${dupes.map(esc).join(', ')}. Tick "Replace the codes" or fix those by hand.</span>` : '');

    // Preview without names: class and code only
    const sample = pupils.slice(0, 8);
    $('#preview-wrap').innerHTML = `<table><thead><tr><th>Row</th>${classCol ? '<th>Class</th>' : ''}<th>Code</th></tr></thead><tbody>` +
      sample.map((p, i) => `<tr><td>${rows[i]}</td>${classCol ? `<td>${esc(p.cls || '–')}</td>` : ''}<td class="code">${esc(p.code)}</td></tr>`).join('') +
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
