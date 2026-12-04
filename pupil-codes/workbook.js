/*
 * Spreadsheet side of the pupil codes: open a pupil list with ExcelJS, find
 * its heading row and columns, and write codes into it. Shared by the code
 * creator (pupil-codes/) and the 100 Days teacher dashboard's class-list
 * upload. Needs ExcelJS (lib/exceljs.min.js) and codes.js loaded first.
 * Everything happens in the browser.
 *
 * Browser: window.PupilWorkbook.
 */
(function (root) {
  'use strict';
  const PC = root.PupilCodes;
  const text = (cell) => PC.cellText(cell.value).trim();

  async function open(file) {
    const ext = (file.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    if (['xls', 'xlsm', 'xlsb', 'ods'].includes(ext)) {
      throw new Error(`.${ext} files can't be opened here. In Excel, use File > Save As > Excel Workbook (.xlsx), then try again.`);
    }
    const wb = new root.ExcelJS.Workbook();
    if (ext === 'csv' || ext === 'txt') {
      const sheet = wb.addWorksheet('Pupils');
      PC.parseCsv(await file.text()).forEach((r) => sheet.addRow(r));
    } else {
      await wb.xlsx.load(await file.arrayBuffer());
    }
    if (!wb.worksheets.length) throw new Error('That workbook has no sheets.');
    return wb;
  }

  const sheets = (wb) => wb.worksheets.filter((s) => s.state !== 'veryHidden');
  const firstSheet = (wb) => sheets(wb).find((s) => s.actualRowCount > 1) || sheets(wb)[0];

  function rows(ws) {
    const out = [];
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r), vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(text(row.getCell(c)));
      out.push(vals);
    }
    return out;
  }

  // { headerRow (1-based), headers, codeCol, classCol } (columns 1-based, 0 = none)
  function layout(ws) {
    const all = rows(ws);
    const h = PC.findHeaderRow(all);
    const headers = all[h] || [];
    return { headerRow: h + 1, headers, codeCol: PC.findCodeColumn(headers) + 1, classCol: PC.findClassColumn(headers) + 1 };
  }

  // Data rows: below the heading row, with something in them other than a code.
  function dataRows(ws, lay, codeCol = lay.codeCol) {
    const out = [];
    for (let r = lay.headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= ws.columnCount; c++) {
        if (c !== codeCol && text(row.getCell(c))) { out.push(r); break; }
      }
    }
    return out;
  }

  function countCodes(ws, lay, codeCol = lay.codeCol) {
    const rs = dataRows(ws, lay, codeCol);
    return { pupils: rs.length, withCode: codeCol ? rs.filter((r) => text(ws.getRow(r).getCell(codeCol))).length : 0 };
  }

  /*
   * Fill in codes. opts: codeCol (0 = add a "Pupil code" column), classCol,
   * length, replace (new codes for everyone), avoid (codes used elsewhere).
   * Returns { col, made, kept, dupes, pupils: [{ row, code, cls, isNew }] }.
   */
  function addCodes(ws, lay, opts = {}) {
    let col = opts.codeCol ?? lay.codeCol;
    const rs = dataRows(ws, lay, col);
    if (!col) {
      // Next to the last heading, skipping any column that has something in it
      let lastHead = 0;
      lay.headers.forEach((h, i) => { if (h) lastHead = i + 1; });
      const used = (c) => { for (let r = 1; r <= ws.rowCount; r++) if (text(ws.getRow(r).getCell(c))) return true; return false; };
      col = lastHead + 1;
      while (used(col)) col++;
      const head = ws.getRow(lay.headerRow).getCell(col);
      head.value = 'Pupil code';
      const prev = lastHead ? ws.getRow(lay.headerRow).getCell(lastHead) : null;
      if (prev && prev.style) head.style = JSON.parse(JSON.stringify(prev.style));
      ws.getColumn(col).width = 14;
    }
    const kept = [], need = [];
    rs.forEach((r) => {
      const v = text(ws.getRow(r).getCell(col));
      if (v && !opts.replace) kept.push(v); else need.push(r);
    });
    const up = kept.map((c) => c.toUpperCase());
    const dupes = kept.filter((c, i) => up.indexOf(c.toUpperCase()) !== i);
    const codes = PC.generateCodes(need.length, { length: opts.length || 6, existing: [...kept, ...(opts.avoid || [])] });
    need.forEach((r, i) => {
      const cell = ws.getRow(r).getCell(col);
      cell.value = codes[i];
      cell.numFmt = '@'; // keep as text in Excel
    });
    ws.getColumn(col).numFmt = '@';
    const fresh = new Set(need);
    const classCol = opts.classCol ?? lay.classCol;
    const pupils = rs.map((r) => ({
      row: r,
      code: text(ws.getRow(r).getCell(col)),
      cls: classCol ? text(ws.getRow(r).getCell(classCol)) : '',
      isNew: fresh.has(r),
    }));
    return { col, made: need.length, kept: kept.length, dupes, pupils };
  }

  async function toBlob(wb) {
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  root.PupilWorkbook = { open, sheets, firstSheet, rows, layout, dataRows, countCodes, addCodes, toBlob, download };
})(typeof self !== 'undefined' ? self : this);
