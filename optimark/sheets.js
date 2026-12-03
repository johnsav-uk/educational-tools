/*
 * Answer sheets for the web scanner: stamps each pupil's code, class and QR
 * code onto the exam's blank sheet (made by the desktop generator in
 * build_site.py), so the layout and bubble positions are exactly the
 * desktop app's. Pupils are identified by code only: no names go in.
 *
 * Browser: window.Sheets. Node (tests): module.exports.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sheets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_\-]{0,19}$/;

  /*
   * Parse pasted pupil codes: one per line, optionally "code<TAB or comma>class".
   * Returns {pupils: [{code, cls}], errors: [string]}.
   */
  function parseCodes(text, defaultClass) {
    const pupils = [], errors = [], seen = new Set();
    text.split(/\r?\n/).forEach((line, i) => {
      const raw = line.trim();
      if (!raw) return;
      const parts = raw.split(/\t|,/).map(s => s.trim());
      const code = parts[0];
      const cls = (parts[1] || defaultClass || '').trim();
      if (i === 0 && /^(code|pupil|student)/i.test(code)) return; // header row
      if (!CODE_RE.test(code)) {
        errors.push(/\s/.test(code)
          ? `Line ${i + 1}: "${code}" looks like a name. Use pupil codes only.`
          : `Line ${i + 1}: "${code}" isn't a valid code (letters, numbers, - or _, up to 20).`);
        return;
      }
      if (cls && !/^[A-Za-z0-9 _\-\/]{1,12}$/.test(cls)) {
        errors.push(`Line ${i + 1}: class "${cls}" should be short, like 7X or 9B2.`);
        return;
      }
      if (seen.has(code)) { errors.push(`Line ${i + 1}: ${code} is listed twice.`); return; }
      seen.add(code);
      pupils.push({ code, cls });
    });
    return { pupils, errors };
  }

  // Same payload the desktop generator encodes (JSON, read with json.loads)
  function qrPayload(exam, pupil, page) {
    return JSON.stringify({ exam_id: exam.exam_id, student_id: pupil.code,
      class_id: pupil.cls || null, page });
  }

  // Draw a QR code as vector squares: crisp at any print resolution.
  // Matches the desktop's qrcode settings: error correction L, 1-module border.
  function drawQr(PDFLib, qrcode, page, text, x, y, size) {
    const qr = qrcode(0, 'L');
    qr.addData(text, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    const border = 1;
    const cell = size / (n + 2 * border);
    page.drawRectangle({ x, y, width: size, height: size, color: PDFLib.rgb(1, 1, 1) });
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!qr.isDark(r, c)) { c++; continue; }
        let run = 1;
        while (c + run < n && qr.isDark(r, c + run)) run++;
        page.drawRectangle({
          x: x + (border + c) * cell,
          y: y + size - (border + r + 1) * cell,
          width: run * cell + 0.01, height: cell + 0.01,
          color: PDFLib.rgb(0, 0, 0),
        });
        c += run;
      }
    }
  }

  /*
   * One PDF with every pupil's sheet(s), in list order.
   *   baseBytes: ArrayBuffer/Uint8Array of exams/<EXAM_ID>.pdf
   */
  async function makeClassPdf(PDFLib, qrcode, baseBytes, exam, pupils) {
    const base = await PDFLib.PDFDocument.load(baseBytes);
    const out = await PDFLib.PDFDocument.create();
    out.setTitle(`${exam.exam_name} answer sheets`);
    out.setCreator('OptiMark');
    const font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const st = exam.stamp;
    const pageIdx = base.getPageIndices();
    for (const pupil of pupils) {
      const pages = await out.copyPages(base, pageIdx);
      pages.forEach((page, i) => {
        out.addPage(page);
        page.drawText(pupil.code, { x: st.id_text.x, y: st.id_text.y, size: st.id_text.size,
          font, color: PDFLib.rgb(0, 0, 0) });
        if (pupil.cls) {
          page.drawText(pupil.cls, { x: st.class_text.x, y: st.class_text.y,
            size: st.class_text.size, font, color: PDFLib.rgb(0, 0, 0) });
        }
        drawQr(PDFLib, qrcode, page, qrPayload(exam, pupil, i + 1), st.qr.x, st.qr.y, st.qr.size);
      });
    }
    return out.save();
  }

  return { parseCodes, makeClassPdf, qrPayload };
});
