/*
 * OptiMark web scanner page. Everything runs in this tab: scans are decoded,
 * aligned and read locally (omr.js + OpenCV.js) and only the final rows of
 * pupil codes and answers are ever sent (Formspree) or downloaded (CSV).
 */
const CFG = window.OPTIMARK_CONFIG || {};
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : String(k));
  return n;
};
const setStatus = (node, text, kind = '') => { node.textContent = text; node.className = 'status ' + kind; };

const state = {
  settings: null,
  exams: {},          // exam_id -> public exam json
  keys: null,         // exam_id -> answer key (after unlock)
  records: new Map(), // `${exam}|${code}` -> record
  reviewing: null,
  dirty: false,       // results not yet sent or downloaded
};

/* ---------- boot ---------- */
async function boot() {
  state.settings = await (await fetch('settings.json')).json();
  const list = await (await fetch('exams/index.json')).json();
  for (const e of list) state.exams[e.exam_id] = await (await fetch(`exams/${e.exam_id}.json`)).json();
  const sel = $('#print-exam');
  for (const e of list) sel.append(el('option', { value: e.exam_id },
    `${e.exam_name} (${e.exam_id}, ${e.questions} questions)`));

  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#print-go').addEventListener('click', makeSheets);
  setupClasses();
  $('#unlock-go').addEventListener('click', unlock);
  $('#passphrase').addEventListener('keydown', e => { if (e.key === 'Enter') unlock(); });
  $('#files').addEventListener('change', e => { handleFiles([...e.target.files]); e.target.value = ''; });
  const drop = $('#drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handleFiles([...e.dataTransfer.files]); });
  $('#download-go').addEventListener('click', downloadCsv);
  $('#send-go').addEventListener('click', sendResults);
  window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
  drop.classList.add('locked');
  renderResults();
}

function showTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (name === 'scan') loadEngine().catch(() => {});
  if (name === 'send') renderSend();
}

/* ---------- 1. print: classes and code lists ---------- */
// The class drop-down lists the teacher's own classes (typed once, kept in
// this browser) and the classes in an opened code list. Opening a list and
// picking a class fills in that class's codes. The file is read here and
// never leaves the computer; names in it are ignored.
const CLASSES_KEY = 'optimark.classes';
const codeList = { pupils: [], classes: [], name: '' };

function savedClasses() {
  try { return JSON.parse(localStorage.getItem(CLASSES_KEY) || '[]').filter(c => typeof c === 'string'); }
  catch { return []; }
}

function fillClassSelect(keep) {
  const sel = $('#print-class');
  const current = keep ?? sel.value;
  const seen = new Set();
  const all = [...codeList.classes, ...savedClasses()].filter(c => {
    const k = c.toUpperCase(); if (seen.has(k)) return false; seen.add(k); return true;
  }).sort(PupilCodes.classSort);
  const opts = [el('option', { value: '' }, codeList.pupils.length ? 'Choose a class' : 'No class')];
  if (codeList.pupils.length > 0 && codeList.classes.length > 1) opts.push(el('option', { value: '*' }, 'Everyone on the list'));
  for (const c of all) opts.push(el('option', { value: c }, c));
  sel.replaceChildren(...opts);
  sel.value = [...sel.options].some(o => o.value === current) ? current : '';
}

function pickClass() {
  const cls = $('#print-class').value;
  if (!codeList.pupils.length || !cls) return;
  const rows = cls === '*' ? codeList.pupils
    : codeList.pupils.filter(p => p.cls.toUpperCase() === cls.toUpperCase());
  if (!rows.length) {
    $('#print-codes').value = '';
    setStatus($('#codes-status'), `No pupils in ${cls} on ${codeList.name}. Paste their codes below.`, 'bad');
    return;
  }
  $('#print-codes').value = rows.map(p => (cls === '*' && p.cls ? `${p.code}\t${p.cls}` : p.code)).join('\n');
  setStatus($('#codes-status'), `${rows.length} code(s) for ${cls === '*' ? 'everyone' : cls} from ${codeList.name}.`, 'ok');
}

let excelLoading = null;
function loadExcelLib() {
  if (window.ExcelJS) return Promise.resolve();
  excelLoading ??= new Promise((res, rej) => {
    const s = el('script', { src: 'vendor/exceljs.min.js' });
    s.onload = res; s.onerror = () => { excelLoading = null; rej(new Error('Excel reader failed to load')); };
    document.head.append(s);
  });
  return excelLoading;
}

async function rowsFromFile(file) {
  if (/\.(csv|txt)$/i.test(file.name)) return [PupilCodes.parseCsv(await file.text())];
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Open an Excel .xlsx or CSV file. In Excel, File > Save As > Excel Workbook (.xlsx).');
  await loadExcelLib();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets.map(ws => {
    const rows = [];
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r), vals = [];
      for (let c = 1; c <= ws.columnCount; c++) vals.push(PupilCodes.cellText(row.getCell(c).value).trim());
      rows.push(vals);
    }
    return rows;
  });
}

async function openCodeList(file) {
  const status = $('#codes-status');
  setStatus(status, `Reading ${file.name}…`);
  try {
    const sheets = await rowsFromFile(file);
    let best = null;
    for (const rows of sheets) {
      const r = PupilCodes.pupilsFromRows(rows);
      if (!r.error) { best = r; break; }
      best ??= r;
    }
    if (!best || best.error) throw new Error(best ? best.error : 'That file is empty.');
    Object.assign(codeList, { pupils: best.pupils, classes: best.classes, name: file.name });
    fillClassSelect('');
    const n = best.pupils.length, k = best.classes.length;
    setStatus(status, k
      ? `${n} pupils in ${k} class${k === 1 ? '' : 'es'} from ${file.name}. Choose a class above.`
      : `${n} pupils from ${file.name}, with no class column. Choose a class above, or leave it blank.`, 'ok');
    if (!k) { $('#print-codes').value = best.pupils.map(p => p.code).join('\n'); }
    else if (k === 1) { $('#print-class').value = best.classes[0]; pickClass(); }
  } catch (e) {
    setStatus(status, `Couldn't use ${file.name}: ${e.message}`, 'bad');
  }
}

function setupClasses() {
  fillClassSelect('');
  $('#print-class').addEventListener('change', pickClass);
  $('#codes-open').addEventListener('click', () => $('#codes-file').click());
  $('#codes-file').addEventListener('change', e => { if (e.target.files[0]) openCodeList(e.target.files[0]); e.target.value = ''; });
  const box = $('#classes-box'), inp = $('#classes-input');
  $('#classes-edit').addEventListener('click', e => {
    box.hidden = !box.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) { inp.value = savedClasses().join(', '); inp.focus(); }
  });
  inp.addEventListener('input', () => {
    const { classes, bad } = PupilCodes.parseClassList(inp.value);
    try { localStorage.setItem(CLASSES_KEY, JSON.stringify(classes)); } catch { /* private window */ }
    fillClassSelect();
    $('#classes-msg').textContent = (classes.length ? `Saved ${classes.length} class${classes.length === 1 ? '' : 'es'}. ` : '') +
      (bad.length ? `Left out (use up to 12 letters, numbers, / or -): ${bad.join(', ')}` : '');
  });
}

/* ---------- 1. print ---------- */
async function makeSheets() {
  const exam = state.exams[$('#print-exam').value];
  const { pupils, errors } = Sheets.parseCodes($('#print-codes').value,
    $('#print-class').value === '*' ? '' : $('#print-class').value.trim());
  const errList = $('#print-errors');
  errList.replaceChildren(...errors.map(e => el('li', {}, e)));
  const status = $('#print-status');
  if (errors.length) { setStatus(status, 'Fix the lines below first.', 'warn'); return; }
  if (!pupils.length) { setStatus(status, 'Paste at least one pupil code.', 'warn'); return; }
  setStatus(status, `Making ${pupils.length} sheet(s)…`);
  try {
    const base = await (await fetch(`exams/${exam.exam_id}.pdf`)).arrayBuffer();
    const bytes = await Sheets.makeClassPdf(PDFLib, qrcode, base, exam, pupils);
    const cls = (pupils[0].cls || 'class').replace(/[^A-Za-z0-9_-]/g, '');
    saveBlob(new Blob([bytes], { type: 'application/pdf' }), `${exam.exam_id}_${cls}_sheets.pdf`);
    setStatus(status, `Made ${pupils.length} sheet(s), ${pupils.length * exam.total_pages} pages. Print double-sided.`, 'ok');
  } catch (e) {
    setStatus(status, `Couldn't make the PDF: ${e.message}`, 'bad');
  }
}

function saveBlob(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* ---------- 2. unlock answer keys ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function decryptKey(enc, passphrase) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64(enc.salt), iterations: enc.iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.ciphertext));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function unlock() {
  const status = $('#unlock-status');
  const pass = $('#passphrase').value;
  if (!pass) return;
  setStatus(status, 'Checking…');
  try {
    const keys = {};
    for (const [id, exam] of Object.entries(state.exams)) keys[id] = await decryptKey(exam.answer_key, pass);
    state.keys = keys;
    $('#passphrase').value = '';
    $('#unlock-box').classList.add('done');
    $('#drop').classList.remove('locked');
    renderResults();
  } catch (e) {
    setStatus(status, "That passphrase didn't work.", 'bad');
  }
}

/* ---------- 2. scanning engine ---------- */
let enginePromise = null;
function loadEngine() {
  if (enginePromise) return enginePromise;
  const status = $('#engine-status');
  setStatus(status, 'Loading the scanner (about 10 MB, first time only)…');
  enginePromise = (async () => {
    await new Promise((res, rej) => {
      const s = el('script', { src: 'vendor/opencv.js', async: true });
      s.onload = res; s.onerror = () => rej(new Error('Could not load the scanner'));
      document.head.append(s);
    });
    // The OpenCV module is a thenable: never `await` it directly.
    while (!(window.cv && window.cv.Mat)) await new Promise(r => setTimeout(r, 50));
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
    setStatus(status, 'Scanner ready.', 'ok');
    return { cv: window.cv, pdfjs };
  })();
  enginePromise.catch(e => { setStatus(status, e.message, 'bad'); enginePromise = null; });
  return enginePromise;
}

async function* pagesOf(file, pdfjs) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: state.settings.RENDER_DPI / 72 });
        const canvas = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        yield { label: `${file.name} p${i}`, image: ctx.getImageData(0, 0, canvas.width, canvas.height) };
        page.cleanup();
      }
    } finally { doc.destroy(); }
  } else {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    yield { label: file.name, image: ctx.getImageData(0, 0, canvas.width, canvas.height) };
  }
}

let queue = Promise.resolve();
function handleFiles(files) {
  if (!state.keys) return;
  queue = queue.then(() => processFiles(files));
}

async function processFiles(files) {
  const log = $('#file-log');
  const status = $('#engine-status');
  let engine;
  try { engine = await loadEngine(); } catch (e) { return; }
  const fallback = Object.keys(state.exams)[0];
  for (const file of files) {
    try {
      for await (const { label, image } of pagesOf(file, engine.pdfjs)) {
        setStatus(status, `Reading ${label}…`);
        await new Promise(r => setTimeout(r, 0)); // let the page repaint
        const r = OMR.readSide(engine.cv, jsQR, state.settings, image, state.exams, fallback);
        if (r.status !== 'read') {
          log.prepend(el('li', { class: 'bad' }, `✗ ${label}: ${r.error}`));
          continue;
        }
        const replaced = addSide(r);
        log.prepend(el('li', { class: 'ok' }, `✓ ${label}: ${r.code}, side ${r.page}` +
          (r.flags.length ? `, ${r.flags.length} to check` : '') + (replaced ? ' (replaced an earlier scan)' : '')));
        renderResults();
      }
    } catch (e) {
      log.prepend(el('li', { class: 'bad' }, `✗ ${file.name}: ${e.message}`));
    }
  }
  setStatus(status, `Done. ${state.records.size} pupil(s) so far.`, 'ok');
}

/* ---------- records ---------- */
function addSide(r) {
  const id = `${r.exam_id}|${r.code}`;
  let rec = state.records.get(id);
  if (!rec) {
    rec = { id, exam_id: r.exam_id, code: r.code, class_id: r.class_id || '', sides: {}, overrides: {} };
    state.records.set(id, rec);
  }
  const replaced = !!rec.sides[r.page];
  rec.sides[r.page] = { answers: r.answers, flags: r.flags, warped: r.warped, at: new Date().toISOString() };
  if (r.class_id) rec.class_id = r.class_id;
  state.dirty = true;
  return replaced;
}

function effective(rec) {
  const answers = {};
  for (const side of Object.values(rec.sides)) Object.assign(answers, structuredClone(
    Object.fromEntries(Object.entries(side.answers).map(([q, a]) => [q, { detected: a.detected, flag: a.flag, note: a.note }]))));
  for (const [q, v] of Object.entries(rec.overrides)) {
    if (answers[q]) Object.assign(answers[q], { detected: v || null, flag: null, note: 'teacher' });
  }
  const exam = state.exams[rec.exam_id];
  const complete = Object.keys(rec.sides).length >= exam.total_pages;
  const flags = Object.entries(answers).filter(([, a]) => a.flag)
    .sort((a, b) => a[0] - b[0]).map(([q, a]) => `Q${q}: ${a.flag}`);
  const g = state.keys ? OMR.grade(answers, state.keys[rec.exam_id]) : null;
  const status = !complete ? 'waiting' : flags.length ? 'check' : 'ready';
  return { answers, flags, complete, status, grade: g, exam };
}

/* ---------- results table + review ---------- */
function renderResults() {
  const tbody = $('#results tbody');
  const recs = [...state.records.values()].sort((a, b) =>
    (a.class_id + a.code).localeCompare(b.class_id + b.code));
  const counts = { ready: 0, check: 0, waiting: 0 };
  const rows = recs.map(rec => {
    const e = effective(rec);
    counts[e.status]++;
    const tag = e.status === 'ready' ? el('span', { class: 'tag ready' }, 'Ready')
      : e.status === 'check' ? el('span', { class: 'tag check' }, `Check ${e.flags.length}`)
        : el('span', { class: 'tag wait' }, `Side ${Object.keys(rec.sides).join(', ')} of ${e.exam.total_pages}`);
    return el('tr', {},
      el('td', { class: 'code' }, rec.code), el('td', {}, rec.class_id || '–'), el('td', {}, rec.exam_id),
      el('td', {}, e.grade && e.complete ? `${e.grade.score}/${e.grade.total} (${Math.round(e.grade.percent)}%)` : '–'),
      el('td', {}, tag),
      el('td', {}, el('button', { onclick: () => openReview(rec.id) }, e.status === 'check' ? 'Check' : 'View')));
  });
  tbody.replaceChildren(...(rows.length ? rows : [el('tr', {}, el('td', { colspan: 6, class: 'empty' },
    state.keys ? 'No scans yet.' : 'Unlock with the staff passphrase, then drop scans above.'))]));
  $('#stats').replaceChildren(
    el('div', { class: 'stat' }, el('b', {}, counts.ready), 'ready'),
    el('div', { class: 'stat' + (counts.check ? ' attn' : '') }, el('b', {}, counts.check), 'to check'),
    el('div', { class: 'stat' + (counts.waiting ? ' attn' : '') }, el('b', {}, counts.waiting), 'missing a side'));
  const pill = $('#send-count');
  pill.hidden = !counts.ready && !counts.check;
  pill.textContent = counts.ready + counts.check;
  if (state.reviewing) openReview(state.reviewing, true);
}

function cropCanvas(rec, q) {
  const S = state.settings, exam = state.exams[rec.exam_id];
  const page = OMR.pageOf(Number(q), S.QUESTIONS_PER_PAGE);
  const side = rec.sides[page];
  const question = exam.questions.find(x => String(x.q_number) === String(q));
  if (!side || !side.warped || !question) return el('span', { class: 'muted' }, 'no image');
  const W = S.WARP_WIDTH, H = S.WARP_HEIGHT;
  const pts = question.bubbles.map(b => OMR.normToPx(b, S));
  const r = Math.max(...pts.map(p => p[2]));
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])) - 3 * r));
  const x1 = Math.min(W, Math.ceil(Math.max(...pts.map(p => p[0])) + 0.2 * W));
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])) - 3.5 * r));
  const y1 = Math.min(H, Math.ceil(Math.max(...pts.map(p => p[1])) + 3.5 * r));
  const w = x1 - x0, h = y1 - y0;
  const img = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = side.warped[(y0 + y) * W + (x0 + x)], i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  const c = el('canvas', { width: w, height: h });
  c.getContext('2d').putImageData(img, 0, 0);
  c.style.width = Math.min(w * 1.3, 520) + 'px';
  return c;
}

const FLAG_TEXT = { multiple_marks: 'two answers marked', ambiguous: 'two marks are close',
  faint: 'very faint mark', crossed_out: 'only answer is crossed out' };

function openReview(id, keepScroll) {
  const rec = state.records.get(id);
  const box = $('#review');
  if (!rec) { box.hidden = true; state.reviewing = null; return; }
  state.reviewing = id;
  const e = effective(rec);
  const flagged = Object.entries(e.answers).filter(([q]) => {
    const orig = Object.values(rec.sides).map(s => s.answers[q]).find(Boolean);
    return orig && orig.flag;
  });
  const cards = flagged.map(([q, a]) => {
    const orig = Object.values(rec.sides).map(s => s.answers[q]).find(Boolean);
    const options = state.exams[rec.exam_id].questions.find(x => String(x.q_number) === q).options;
    const chosen = q in rec.overrides ? rec.overrides[q] : undefined;
    const pick = v => { rec.overrides[q] = v; state.dirty = true; renderResults(); };
    return el('div', { class: 'qcard' }, cropCanvas(rec, q),
      el('div', { class: 'q' }, el('b', {}, `Q${q}`), el('br'), el('span', { class: 'muted' },
        FLAG_TEXT[orig.flag] || orig.flag), el('br'),
        el('span', { class: 'muted' }, chosen === undefined ? 'Needs your decision' : `Set to ${chosen || 'blank'}`)),
      el('div', { class: 'choices' },
        ...options.map(o => el('button', { class: chosen === o ? 'on' : '', onclick: () => pick(o) }, o)),
        el('button', { class: chosen === '' ? 'on' : '', onclick: () => pick('') }, 'Blank')));
  });
  const summary = Object.entries(e.answers).sort((a, b) => a[0] - b[0])
    .map(([q, a]) => `${q}:${a.detected || '–'}`).join('  ');
  box.replaceChildren(
    el('h3', {}, `${rec.code} · ${rec.exam_id}` + (e.grade && e.complete ? ` · ${e.grade.score}/${e.grade.total}` : '')),
    el('p', { class: 'muted' }, flagged.length ? 'Look at each mark and pick what the pupil meant.' : 'Nothing needs checking.'),
    ...cards,
    el('pre', {}, summary || 'No answers read yet.'),
    el('div', { class: 'actions' },
      el('button', { onclick: () => { box.hidden = true; state.reviewing = null; } }, 'Close'),
      el('button', { onclick: () => { if (confirmRemove(rec)) { state.records.delete(id); box.hidden = true; state.reviewing = null; renderResults(); } } }, 'Remove this pupil')));
  box.hidden = false;
  if (!keepScroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function confirmRemove(rec) { return window.confirm(`Remove ${rec.code} from this batch?`); }

/* ---------- 3. send ---------- */
function rowsForSend() {
  const recs = [...state.records.values()].map(r => ({ rec: r, e: effective(r) }))
    .filter(x => x.e.complete).sort((a, b) => (a.rec.class_id + a.rec.code).localeCompare(b.rec.class_id + b.rec.code));
  const maxQ = Math.max(0, ...recs.map(x => x.e.exam.questions.length));
  const header = ['pupil_code', 'exam_id', 'class', 'score', 'total', 'percent', 'status', 'to_check', 'scanned_at',
    ...Array.from({ length: maxQ }, (_, i) => `Q${i + 1}`)];
  const rows = recs.map(({ rec, e }) => {
    const at = Object.values(rec.sides).map(s => s.at).sort().pop();
    return [rec.code, rec.exam_id, rec.class_id, e.grade.score, e.grade.total, e.grade.percent,
      e.flags.length ? 'needs_review' : 'ok', e.flags.join('; '), at,
      ...Array.from({ length: maxQ }, (_, i) => (e.answers[String(i + 1)] || {}).detected || '')];
  });
  return { header, rows, recs };
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (header, rows) => [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

function renderSend() {
  const { header, rows, recs } = rowsForSend();
  const waiting = [...state.records.values()].filter(r => !effective(r).complete);
  const toCheck = recs.filter(x => x.e.flags.length).length;
  const parts = [el('p', {}, el('strong', {}, `${rows.length} pupil(s)`), ' ready to send.')];
  if (toCheck) parts.push(el('p', { class: 'status warn' }, `${toCheck} still have marks to check. They'll be sent marked "needs_review" unless you check them first on the Scan tab.`));
  if (waiting.length) parts.push(el('p', { class: 'status warn' }, `${waiting.length} pupil(s) are missing a side and won't be sent: ${waiting.map(r => r.code).join(', ')}.`));
  if (!CFG.formspreeId) parts.push(el('p', { class: 'muted' }, 'Sending by email isn\'t set up yet, so download the CSV and email it or save it to the school drive.'));
  $('#send-summary').replaceChildren(...parts);
  $('#send-go').hidden = !CFG.formspreeId;
  $('#send-go').disabled = !rows.length;
  $('#download-go').disabled = !rows.length;
  $('#send-preview').textContent = rows.length ? toCsv(header, rows) : 'Nothing to send yet.';
}

function downloadCsv() {
  const { header, rows } = rowsForSend();
  if (!rows.length) return;
  const exams = [...new Set(rows.map(r => r[1]))].join('_');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  saveBlob(new Blob([toCsv(header, rows)], { type: 'text/csv' }), `OptiMark_${exams}_${stamp}.csv`);
  state.dirty = false;
  setStatus($('#send-status'), 'CSV downloaded.', 'ok');
}

async function sendResults() {
  const { header, rows } = rowsForSend();
  if (!rows.length || !CFG.formspreeId) return;
  const status = $('#send-status');
  const btn = $('#send-go');
  btn.disabled = true;
  setStatus(status, 'Sending…');
  const exams = [...new Set(rows.map(r => r[1]))];
  const classes = [...new Set(rows.map(r => r[2]).filter(Boolean))];
  try {
    const res = await fetch(`https://formspree.io/f/${encodeURIComponent(CFG.formspreeId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        _subject: `OptiMark results: ${exams.join(', ')}${classes.length ? ' · ' + classes.join(', ') : ''} (${rows.length} pupils)`,
        exams: exams.join(', '),
        classes: classes.join(', '),
        pupils: rows.length,
        needs_review: rows.filter(r => r[6] === 'needs_review').length,
        how_to_import: 'Copy everything in results_csv, then in the OptiMark merge workbook click Import results (or paste into the Paste sheet).',
        results_csv: toCsv(header, rows),
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body.errors || []).map(e => e.message).join('; ') || `HTTP ${res.status}`);
    }
    state.dirty = false;
    setStatus(status, `Sent ${rows.length} pupil(s) to ${CFG.sendToLabel || 'school'}.`, 'ok');
  } catch (e) {
    setStatus(status, `Couldn't send (${e.message}). Download the CSV instead.`, 'bad');
  } finally {
    btn.disabled = false;
  }
}

boot().catch(e => {
  document.querySelector('main').prepend(el('p', { class: 'status bad' }, `OptiMark couldn't start: ${e.message}`));
});
