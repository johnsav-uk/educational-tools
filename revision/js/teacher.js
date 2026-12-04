// Teacher dashboard. Zero admin: it reads what students already send (or files
// they hand in) and turns it into Red/Amber/Green lists, weak topics and a
// fast way to type in paper slips. Student names are only ever shown from a
// names file opened on this computer; they are never uploaded.

import { loadData, esc, fmtDate, todayIso, isSeparate, tierLabel, marksFor } from './core.js';
import * as D from './dash-data.js';
import { SCHOOL } from '../config.js';
import { applyBrand } from './brand.js';

// Approved thresholds (Phase 1): completion G>=80 A>=50; accuracy G>=70 A>=50.
export const RAG = { completion: [80, 50], accuracy: [70, 50] };
const ragOf = (v, [g, a]) => (v == null ? 'none' : v >= g ? 'g' : v >= a ? 'a' : 'r');
const RAG_WORD = { g: 'Green', a: 'Amber', r: 'Red', none: 'No data' };
const worst = (...xs) => (xs.includes('r') ? 'r' : xs.includes('a') ? 'a' : xs.every((x) => x === 'none') ? 'none' : xs.includes('none') ? (xs.includes('g') ? 'g' : 'none') : 'g');
const pct = (n, d) => (d ? Math.round((100 * n) / d) : null);

const $ = (s, el = document) => el.querySelector(s);
const ui = { tab: 'class', cls: 'all', tier: 'all', rag: 'all', sort: 'rag', student: null, asOf: null, slipDay: null, slipCls: null };
let ctx; let data = D.emptyData(); const names = new Map(); let source = 'none'; let session = null; const localSlips = []; let importMsgs = '';

const nameOf = (code) => names.get(code) || '';
const label = (code) => (names.has(code) ? `${esc(names.get(code))} <span class="code">${code}</span>` : `<span class="code">${code}</span>`);

// ---------- analysis ----------
function buildCtx(base) {
  const dateOf = (n) => base.map.days[n - 1].date;
  const countable = base.map.days.filter((d) => d.countsForCompletion);
  const dueDays = (asOf) => countable.filter((d) => d.date <= asOf).map((d) => d.dayNumber);
  return { ...base, dateOf, dueDays, countable };
}

function analyse() {
  const due = ctx.dueDays(ui.asOf); const dueSet = new Set(due);
  const recent = due.slice(-8); // about two weeks of sessions
  const byStu = new Map();
  for (const s of data.students.values()) byStu.set(s.code, { ...s, comps: [], atts: [] });
  for (const c of data.completions) {
    if (!byStu.has(c.studentId)) byStu.set(c.studentId, { code: c.studentId, classId: '?', tier: 'H', comps: [], atts: [] });
    if (ctx.dateOf(c.dayNumber) <= ui.asOf) byStu.get(c.studentId).comps.push(c);
  }
  for (const a of data.attempts) byStu.get(a.studentId)?.atts.push(a);
  const rows = [];
  for (const s of byStu.values()) {
    const done = s.comps.filter((c) => dueSet.has(c.dayNumber));
    const doneSet = new Set(done.map((c) => c.dayNumber));
    const score = s.comps.reduce((t, c) => t + Number(c.totalScore), 0);
    const max = s.comps.reduce((t, c) => t + Number(c.maxScore), 0);
    const comp = due.length ? pct(done.length, due.length) : null;
    const acc = max ? pct(score, max) : null;
    const recentComp = recent.length ? pct(recent.filter((n) => doneSet.has(n)).length, recent.length) : null;
    const confs = s.comps.flatMap((c) => (c.mode === 'web' ? (c.confidence || []).map((x) => x.rating) : c.overallConfidence ? [c.overallConfidence] : []));
    const conf = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null;
    const last = s.comps.map((c) => c.recordedAt).sort().pop() || null;
    const rc = ragOf(comp, RAG.completion); const ra = done.length ? ragOf(acc, RAG.accuracy) : 'none';
    const flags = [];
    if (due.length >= 4 && !s.comps.length) flags.push('Not started');
    else if (comp != null && recentComp != null && comp - recentComp >= 30) flags.push('Dropping off');
    if (done.length >= 4 && conf != null && conf >= 2.5 && acc != null && acc < 50) flags.push('Overconfident');
    if (done.length >= 4 && conf != null && conf < 1.6 && acc != null && acc >= 70) flags.push('Underconfident');
    rows.push({ ...s, due: due.length, done: done.length, doneSet, comp, acc, recentComp, conf, last, rc, ra, overall: worst(rc, ra), flags,
      paper: done.filter((c) => c.mode === 'paper').length });
  }
  return { due, rows };
}

function unitStats(rows) {
  const u = {};
  const add = (id, s, m, paper) => { if (!id) return; u[id] ??= { score: 0, max: 0, paperMax: 0 }; u[id].score += s; u[id].max += m; if (paper) u[id].paperMax += m; };
  for (const r of rows) {
    const webDays = new Set();
    r.atts.forEach((a) => { if (ctx.dateOf(a.dayNumber) <= ui.asOf) { add(a.unitId, Number(a.score), Number(a.maxScore)); webDays.add(a.dayNumber); } });
    // Paper slips only give a day total: credit it to that day's focus units.
    r.comps.filter((c) => c.mode === 'paper' && !webDays.has(c.dayNumber)).forEach((c) => {
      const fu = ctx.map.days[c.dayNumber - 1].focusUnits;
      fu.forEach((id) => add(id, c.totalScore / fu.length, c.maxScore / fu.length, true));
    });
  }
  return Object.entries(u).map(([id, v]) => ({ id, unit: ctx.units[id], acc: pct(v.score, v.max), max: v.max, paperShare: v.max ? v.paperMax / v.max : 0 }))
    .filter((x) => x.unit);
}

function nextVisit(unitId) {
  const d = ctx.map.days.find((x) => x.date > ui.asOf && (x.focusUnits.includes(unitId) || (x.reviews || []).some((r) => r.unitId === unitId)));
  return d ? `Day ${d.dayNumber} (${fmtDate(d.date)})` : 'not scheduled again';
}

// ---------- rendering ----------
// Course and tier: F / H are Combined Science; three letters (Biology, Chemistry,
// Physics) are separate sciences, which can mix tiers.
const tierCell = (t) => (!t ? '<span class="muted">not signed in yet</span>' : isSeparate(t) ? `<abbr title="${esc(tierLabel(t))}">Sep ${t[0]}${t[1]}${t[2]}</abbr>` : t);
const tierMatch = (t) => ({ all: true, F: t === 'F', H: t === 'H', SEP: isSeparate(t), MIX: isSeparate(t) && t.includes('F') && t.includes('H') }[ui.tier]);
const filtered = (rows) => rows.filter((r) => (ui.cls === 'all' || r.classId === ui.cls) && tierMatch(r.tier) && (ui.rag === 'all' || r.overall === ui.rag || (ui.rag === 'flag' && r.flags.length)));
const ORDER = { r: 0, a: 1, none: 2, g: 3 };
const SORTS = {
  rag: (a, b) => ORDER[a.overall] - ORDER[b.overall] || (a.comp ?? -1) - (b.comp ?? -1),
  name: (a, b) => (nameOf(a.code) || a.code).localeCompare(nameOf(b.code) || b.code),
  comp: (a, b) => (a.comp ?? -1) - (b.comp ?? -1),
  acc: (a, b) => (a.acc ?? -1) - (b.acc ?? -1),
};
const chip = (rag, text) => `<span class="rag rag-${rag}"><span class="dot" aria-hidden="true"></span>${text ?? RAG_WORD[rag]}</span>`;
const num = (v, rag) => (v == null ? '<span class="muted">—</span>' : chip(rag, v + '%'));

function render() {
  if (!ctx) return;
  const main = $('#main');
  if (source === 'none') { main.innerHTML = startView(); if (importMsgs) $('#file-msg').innerHTML = importMsgs; importMsgs = ''; bindStart(); return; }
  const a = analyse();
  const classes = [...new Set(a.rows.map((r) => r.classId))].sort();
  $('#tabs').hidden = false;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  const bar = `<div class="filters">
    <label>Class <select id="f-cls"><option value="all">All classes</option>${classes.map((c) => `<option ${c === ui.cls ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    <label>Course and tier <select id="f-tier">${[['all', 'Everyone'], ['F', 'Combined Foundation'], ['H', 'Combined Higher'], ['SEP', 'Separate sciences'], ['MIX', 'Separates, mixed tiers']].map(([v, t]) => `<option value="${v}" ${v === ui.tier ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Up to <input type="date" id="f-asof" value="${ui.asOf}" min="${ctx.map.calendar.day1}" max="${ctx.map.days[99].date}"></label>
    <span class="src">${sourceText()}</span></div>`;
  const body = { class: classView, topics: topicsView, student: studentView, slips: slipsView, data: dataView }[ui.tab](a, classes);
  main.innerHTML = (importMsgs ? `<ul class="file-msg card" role="status">${importMsgs}</ul>` : '') + bar + body;
  importMsgs = '';
  bindCommon(); bindTab(a, classes);
}

function sourceText() {
  return { cloud: 'Live data', files: 'Data from files', demo: 'Demo data (made up)' }[source] + (names.size ? ` · names on` : '');
}

function startView() {
  return `<section class="card"><h1>Teacher dashboard</h1>
  <p>See who is keeping up, who is slipping and which topics need reteaching. Students are shown by their code. Names only appear if you open your names file on this computer, and they are never uploaded.</p>
  ${D.cloudConfigured() ? `<h2>Sign in</h2>
    ${D.microsoftEnabled()
      ? `<p><a class="btn primary" href="${D.microsoftSignInUrl()}">Sign in with Microsoft</a></p>
    <details><summary>Sign in with email and password instead</summary>${pwForm('btn')}</details>`
      : pwForm('btn primary')}`
    : `<p class="note">Live data is not switched on yet (no Supabase project in <code>config.js</code>). You can still use files that students hand in, or try the demo.</p>`}
  <h2>Or use files</h2>
  <p>Drop in student export files, a paper-slip spreadsheet saved as CSV, or your class list.</p>
  ${dropZone()}
  <h2>Just looking?</h2>
  <p><button class="btn" id="demo" type="button">Try it with demo data</button></p></section>
  ${setupCard()}`;
}

function pwForm(btn) {
  return `<form id="pw" class="stack"><label>Email <input name="email" type="email" autocomplete="username" required></label>
    <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
    <button class="${btn}" type="submit">Sign in</button><p id="pw-msg" class="status" role="status"></p></form>`;
}

// Pupil codes and the class drop-down. Both run in the browser: nothing typed
// here is uploaded, and a class link carries class codes only.
function setupCard() {
  return `<section class="card" id="class-setup"><h2>Setting up a class</h2>
  <h3>Upload a class list</h3>
  ${rosterBlock()}
  <h3>Class links</h3>
  <p>Type your classes, then send pupils the link. When they sign in they choose their class from a list instead of typing it.</p>
  <form id="cl-form" class="cl-form"><label for="cl-list">Class codes <span class="muted">(separate with commas)</span></label>
    <input id="cl-list" placeholder="11X1, 11X2, 11Y/Sc3" autocomplete="off">
    <p id="cl-out" class="status" role="status"></p></form></section>`;
}

function rosterBlock() {
  if (!D.cloudConfigured()) return `<p>Make codes with the <a href="../pupil-codes/" target="_blank" rel="noopener">pupil code creator</a>, then give pupils their codes.</p>`;
  if (source !== 'cloud') return `<p>Sign in above, then upload your class list here. 100 Days gives every pupil a code, saves the codes and classes (never names), and hands back your spreadsheet with the codes added, ready to give out. <a href="../pupil-codes/class-list-template.xlsx" download>Download the class list template</a> to get your list ready.</p>`;
  if (data.roster === null) return `<p class="note">Uploading class lists needs a one-off setup in Supabase: open the SQL editor, paste in <a href="supabase-roster.sql" target="_blank" rel="noopener">supabase-roster.sql</a> and press Run. Then refresh this page.</p>`;
  return `<p>Choose your class list: an Excel (.xlsx) or CSV file with a heading row and a <strong>Class</strong> column. Every pupil gets a code. Only the codes and classes are saved to 100 Days; names stay in your file, on your computer. You get the file back with a Pupil code column, ready to give out. <a href="../pupil-codes/class-list-template.xlsx" download>Download the class list template</a> to paste your pupils into.</p>
  <label class="drop" id="roster-drop"><input type="file" id="roster-file" accept=".xlsx,.csv,.txt"><span>Choose a class list, or drag it here</span></label>
  <div id="roster-plan" aria-live="polite"></div>
  <p class="muted small">${data.roster.length} pupil${data.roster.length === 1 ? '' : 's'} on the class list so far.</p>`;
}

// Loads the code creator's scripts the first time a class list is chosen.
let rosterLibs = null;
function loadRosterLibs() {
  const add = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s); });
  rosterLibs ??= add('../pupil-codes/lib/exceljs.min.js').then(() => add('../pupil-codes/codes.js')).then(() => add('../pupil-codes/workbook.js'))
    .catch((e) => { rosterLibs = null; throw e; });
  return rosterLibs;
}

let rosterFile = null; // { wb, ws, lay, name }
async function chooseRoster(file) {
  const plan = $('#roster-plan');
  plan.innerHTML = '<p class="status">Reading…</p>';
  try {
    await loadRosterLibs();
    const WB = window.PupilWorkbook;
    const wb = await WB.open(file);
    const ws = WB.firstSheet(wb);
    const lay = WB.layout(ws);
    const { pupils, withCode } = WB.countCodes(ws, lay);
    if (!pupils) throw new Error('No pupils found under the heading row.');
    if (!lay.classCol) throw new Error('No Class column found. Add a column headed "Class" and try again.');
    rosterFile = { wb, ws, lay, name: file.name.replace(/\.[^.]+$/, '') };
    plan.innerHTML = `<p><strong>${pupils}</strong> pupils on sheet "${esc(ws.name)}"${withCode ? `, ${withCode} with a code already (kept)` : ''}. Class column: <strong>${esc(lay.headers[lay.classCol - 1])}</strong>.</p>
      <p><button class="btn primary" id="roster-go" type="button">Save to 100 Days and download</button></p>`;
    $('#roster-go').addEventListener('click', saveRosterFile);
  } catch (e) { plan.innerHTML = `<p class="status error">${esc(e.message)}</p>`; }
}

async function saveRosterFile() {
  const btn = $('#roster-go'); const plan = $('#roster-plan');
  btn.disabled = true;
  try {
    const { wb, ws, lay, name } = rosterFile;
    const PC = window.PupilCodes; const WB = window.PupilWorkbook;
    // Never reuse a code that is already in 100 Days
    const roster = (await D.readRoster(session)) || [];
    const avoid = [...data.students.keys(), ...roster.map((r) => r.studentId)];
    const res = WB.addCodes(ws, lay, { avoid });
    const badCode = res.pupils.filter((p) => !PC.CODE_RE.test(p.code.toUpperCase()));
    const badClass = [...new Set(res.pupils.map((p) => p.cls).filter((c) => c && !PC.CLASS_RE.test(c)))];
    if (res.dupes.length || badCode.length || badClass.length) {
      throw new Error([
        res.dupes.length ? `The file has a repeated code: ${res.dupes.join(', ')}.` : '',
        badCode.length ? `Some codes in the file are not 6 to 12 letters and numbers (rows ${badCode.map((p) => p.row).join(', ')}). Clear them and they will get new ones.` : '',
        badClass.length ? `Class names must be up to 12 letters, numbers, / or -: ${badClass.join(', ')}.` : '',
      ].filter(Boolean).join(' ') + ' Nothing was saved.');
    }
    const rows = res.pupils.map((p) => ({ code: p.code.toUpperCase(), cls: p.cls }));
    await D.saveRoster(session, rows);
    const outName = `${name} with codes.xlsx`;
    WB.download(outName, await WB.toBlob(wb));
    const classes = [...new Set(rows.map((r) => r.cls).filter(Boolean))].sort(PC.classSort);
    importMsgs = `<li class="ok">Saved ${rows.length} pupils in ${classes.length} class${classes.length === 1 ? '' : 'es'} to 100 Days (${res.made} new codes). Downloaded ${esc(outName)}: keep it on the school network, it has names in it. Class links are below.</li>`;
    rosterFile = null;
    await loadCloud();
    const cl = $('#cl-list');
    if (cl) { cl.value = classes.join(', '); cl.dispatchEvent(new Event('input')); }
  } catch (e) {
    plan.insertAdjacentHTML('beforeend', `<p class="status error">${esc(e.message)}</p>`);
    btn.disabled = false;
  }
}

function bindSetup() {
  const rf = $('#roster-file');
  if (rf) {
    rf.addEventListener('change', (e) => { if (e.target.files[0]) chooseRoster(e.target.files[0]); e.target.value = ''; });
    const rd = $('#roster-drop');
    rd.addEventListener('dragover', (e) => { e.preventDefault(); rd.classList.add('over'); });
    rd.addEventListener('dragleave', () => rd.classList.remove('over'));
    rd.addEventListener('drop', (e) => { e.preventDefault(); rd.classList.remove('over'); if (e.dataTransfer.files[0]) chooseRoster(e.dataTransfer.files[0]); });
  }
  const inp = $('#cl-list');
  if (!inp) return;
  const show = () => {
    const out = $('#cl-out');
    const seen = new Set(); const ok = []; const bad = [];
    inp.value.split(/[,;\n]+/).map((c) => c.trim()).filter(Boolean).forEach((c) => {
      if (!/^[0-9A-Za-z/-]{1,12}$/.test(c)) bad.push(c); else if (!seen.has(c.toUpperCase())) { seen.add(c.toUpperCase()); ok.push(c); }
    });
    if (!ok.length && !bad.length) { out.innerHTML = ''; return; }
    const base = new URL('index.html', location.href).href.replace(/index\.html$/, '');
    const link = (q) => `${base}?${q}`;
    const all = link('classes=' + ok.map(encodeURIComponent).join(','));
    out.className = 'status';
    out.innerHTML = (bad.length ? `<span class="error">Class codes are up to 12 letters, numbers, / or -: ${bad.map(esc).join(', ')}</span>` : '') +
      (ok.length ? `<span class="cl-row"><strong>${ok.length > 1 ? 'All classes' : esc(ok[0])}</strong> <code>${esc(all)}</code> <button class="btn small" type="button" data-copy="${esc(all)}">Copy</button></span>` +
        (ok.length > 1 ? ok.map((c) => { const l = link('class=' + encodeURIComponent(c)); return `<span class="cl-row"><strong>${esc(c)}</strong> <code>${esc(l)}</code> <button class="btn small" type="button" data-copy="${esc(l)}">Copy</button></span>`; }).join('') : '') : '');
  };
  inp.addEventListener('input', show);
  $('#cl-form').addEventListener('submit', (e) => e.preventDefault());
  $('#cl-out').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select it and copy'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1500);
  });
}
const dropZone = () => `<label class="drop" id="drop"><input type="file" id="files" multiple accept=".json,.csv,.txt"><span>Choose files, or drag them here</span></label><ul id="file-msg" class="file-msg" aria-live="polite"></ul>`;

function bindStart() {
  $('#demo')?.addEventListener('click', () => {
    source = 'demo'; ui.asOf = '2027-02-12'; data = D.demoData(ctx, ui.asOf); render();
  });
  $('#pw')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    try { session = await D.passwordSignIn(f.email.value, f.password.value); if (session.mustChange) showChangePassword(true); else await loadCloud(); } catch (err) { $('#pw-msg').textContent = err.message; $('#pw-msg').className = 'status error'; }
  });
  bindFiles(); bindSetup();
}

function bindFiles() {
  const input = $('#files'); if (!input) return;
  const handle = async (files) => {
    const msgs = [];
    for (const f of files) {
      try { const r = D.importFile(f.name, await f.text(), data, names, ctx); msgs.push(`<li class="ok">${esc(f.name)}: ${r.kind}, ${r.count} rows</li>`); } catch (e) { msgs.push(`<li class="error">${esc(e.message)}</li>`); }
    }
    if (source === 'none' && (data.completions.length || data.students.size)) source = 'files';
    importMsgs = msgs.join('');
    render();
  };
  input.addEventListener('change', () => handle([...input.files]));
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle([...e.dataTransfer.files]); });
}

// Staff accounts are made with a temporary password; this lets them pick
// their own (required on first sign-in, and available any time after).
function showChangePassword(first) {
  $('#main').innerHTML = `<section class="card narrow"><h1>${first ? 'Choose your own password' : 'Change your password'}</h1>
  ${first ? '<p>You signed in with a temporary password. Choose a new one that only you know before you see any student data.</p>' : ''}
  <form id="newpw" class="stack">
    <label>New password <input name="np1" type="password" autocomplete="new-password" minlength="8" required aria-describedby="np-help"></label>
    <p id="np-help" class="muted small">At least 8 characters. A short phrase of three or four words works well.</p>
    <label>Type it again <input name="np2" type="password" autocomplete="new-password" minlength="8" required></label>
    <p><button class="btn primary" type="submit">Save new password</button> ${first ? '<button class="btn" id="np-out" type="button">Sign out</button>' : '<button class="btn" id="np-cancel" type="button">Cancel</button>'}</p>
    <p id="np-msg" class="status" role="status"></p>
  </form></section>`;
  const msg = (t, cls) => { const m = $('#np-msg'); m.textContent = t; m.className = `status ${cls}`; };
  $('#newpw input').focus();
  $('#np-out')?.addEventListener('click', signOutNow);
  $('#np-cancel')?.addEventListener('click', render);
  $('#newpw').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    if (f.np1.value.length < 8) return msg('Use at least 8 characters.', 'error');
    if (f.np1.value !== f.np2.value) return msg('The two passwords do not match.', 'error');
    f.querySelector('button[type=submit]').disabled = true;
    try {
      await D.changePassword(session, f.np1.value);
      if (first) { await loadCloud(); $('#main').insertAdjacentHTML('afterbegin', '<p class="status ok" role="status">Password saved. Use it next time you sign in.</p>'); }
      else { render(); $('#main').insertAdjacentHTML('afterbegin', '<p class="status ok" role="status">Password changed.</p>'); }
    } catch (err) { msg(err.message, 'error'); f.querySelector('button[type=submit]').disabled = false; }
  });
}

async function loadCloud() {
  $('#main').innerHTML = '<p class="loading">Loading live data…</p>';
  try { data = await D.fromSupabase(session); source = 'cloud'; } catch (e) { signOutNow(); $('#main').insertAdjacentHTML('afterbegin', `<p class="status error">${esc(e.message)}</p>`); return; }
  render();
}
function signOutNow() { D.signOut(); session = null; source = 'none'; data = D.emptyData(); render(); }

function tiles(rows) {
  const n = rows.length; const count = (k) => rows.filter((r) => r.overall === k).length;
  const avg = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const c = avg('comp'); const ac = avg('acc');
  return `<div class="tiles">
    <div class="tile"><span class="t-label">Students</span><span class="t-val">${n}</span></div>
    <div class="tile"><span class="t-label">Average completion</span><span class="t-val">${c ?? '—'}${c != null ? '%' : ''}</span>${c != null ? chip(ragOf(c, RAG.completion)) : ''}</div>
    <div class="tile"><span class="t-label">Average score</span><span class="t-val">${ac ?? '—'}${ac != null ? '%' : ''}</span>${ac != null ? chip(ragOf(ac, RAG.accuracy)) : ''}</div>
    <div class="tile split"><span class="t-label">Overall</span><span>${chip('r', count('r') + ' Red')} ${chip('a', count('a') + ' Amber')} ${chip('g', count('g') + ' Green')}</span></div>
  </div>`;
}

function classView(a) {
  const rows = filtered(a.rows).sort(SORTS[ui.sort]);
  const th = (k, t) => `<th scope="col"><button class="sort" data-sort="${k}" aria-pressed="${ui.sort === k}">${t}</button></th>`;
  return `${tiles(filtered(a.rows))}
  <section class="card"><div class="row-head"><h2>Students</h2>
    <label>Show <select id="f-rag">${[['all', 'Everyone'], ['r', 'Red only'], ['a', 'Amber only'], ['g', 'Green only'], ['flag', 'Flagged']].map(([v, t]) => `<option value="${v}" ${v === ui.rag ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <button class="btn small" id="csv" type="button">Download CSV</button></div>
  <p class="muted small">${a.due.length} sessions were due by ${fmtDate(ui.asOf)}. Completion: Green from ${RAG.completion[0]}%, Amber from ${RAG.completion[1]}%. Score: Green from ${RAG.accuracy[0]}%, Amber from ${RAG.accuracy[1]}%.</p>
  <div class="table-wrap"><table class="grid"><caption class="sr">Students, worst first</caption>
  <thead><tr>${th('name', 'Student')}<th scope="col">Class</th><th scope="col">Course / tier</th>${th('rag', 'Overall')}${th('comp', 'Completion')}<th scope="col">Last 2 weeks</th>${th('acc', 'Score')}<th scope="col">Confidence</th><th scope="col">Last active</th><th scope="col">Notes</th></tr></thead>
  <tbody>${rows.map((r) => `<tr>
    <th scope="row"><a href="#" data-stu="${r.code}">${label(r.code)}</a></th><td>${esc(r.classId)}</td><td>${tierCell(r.tier)}</td>
    <td>${chip(r.overall)}</td><td>${num(r.comp, r.rc)} <span class="muted small">${r.done}/${r.due}</span></td>
    <td>${r.recentComp == null ? '—' : r.recentComp + '%'}</td><td>${num(r.acc, r.ra)}</td>
    <td>${r.conf == null ? '—' : r.conf.toFixed(1) + ' / 3'}</td><td>${r.last ? fmtDate(r.last.slice(0, 10)) : 'never'}</td>
    <td>${r.flags.map((f) => `<span class="flag">${f}</span>`).join(' ')}${r.paper ? ` <span class="muted small">${r.paper} on paper</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="10">No students match.</td></tr>'}</tbody></table></div></section>`;
}

function topicsView(a) {
  const rows = filtered(a.rows);
  const stats = unitStats(rows).sort((x, y) => x.acc - y.acc);
  const subj = { biology: 'Biology', chemistry: 'Chemistry', physics: 'Physics' };
  const weakest = stats.filter((s) => s.max >= 20).slice(0, 5);
  const bar = (s) => `<div class="bar"><span class="fill rag-bg-${ragOf(s.acc, RAG.accuracy)}" style="width:${s.acc}%"></span></div>`;
  return `<section class="card"><h2>Reteach first</h2>
  <p class="muted small">The five lowest-scoring topics for the students shown, counting only topics with enough marks to be fair.</p>
  <ol class="reteach">${weakest.map((s) => `<li><strong>${esc(s.unit.title)}</strong> ${chip(ragOf(s.acc, RAG.accuracy), s.acc + '%')}<br><span class="muted small">${subj[s.unit.subject]} · next in the plan: ${nextVisit(s.id)}</span></li>`).join('') || '<li>Not enough data yet.</li>'}</ol></section>
  ${Object.entries(subj).map(([k, t]) => { const list = stats.filter((s) => s.unit.subject === k).sort((x, y) => x.id.localeCompare(y.id)); return list.length ? `<section class="card"><h2>${t}</h2>
    <table class="grid topics"><thead><tr><th scope="col">Topic</th><th scope="col">Score</th><th scope="col" class="w-bar"><span class="sr">Bar</span></th></tr></thead><tbody>
    ${list.map((s) => `<tr><th scope="row">${esc(s.unit.title)}${s.paperShare > 0.5 ? ' <span class="muted small">(mostly paper)</span>' : ''}</th><td>${chip(ragOf(s.acc, RAG.accuracy), s.acc + '%')}</td><td>${bar(s)}</td></tr>`).join('')}</tbody></table></section>` : ''; }).join('')}
  <p class="muted small">Online sessions are scored per question. Paper slips only give a day total, so that score is shared across the day's main topic.</p>`;
}

function studentView(a) {
  const r = a.rows.find((x) => x.code === ui.student) || filtered(a.rows).sort(SORTS.rag)[0];
  if (!r) return '<section class="card"><p>No students yet.</p></section>';
  ui.student = r.code;
  const opts = filtered(a.rows).sort(SORTS.name).map((x) => `<option value="${x.code}" ${x.code === r.code ? 'selected' : ''}>${esc(nameOf(x.code) || x.code)}${nameOf(x.code) ? ' (' + x.code + ')' : ''}</option>`).join('');
  const byDay = new Map(r.comps.map((c) => [c.dayNumber, c]));
  const cells = ctx.map.days.map((d) => {
    const c = byDay.get(d.dayNumber); const past = d.date <= ui.asOf;
    const st = !d.countsForCompletion ? 'off' : c ? c.mode : past ? 'miss' : 'future';
    const word = { off: 'catch-up', web: 'done online', paper: 'done on paper', miss: 'missed', future: 'to come' }[st];
    return `<li class="day-cell s-${st}" title="Day ${d.dayNumber}, ${fmtDate(d.date)}: ${word}${c ? `, ${c.totalScore}/${c.maxScore}` : ''}"><span class="sr">Day ${d.dayNumber}: ${word}</span></li>`;
  }).join('');
  const us = unitStats([r]).sort((x, y) => x.acc - y.acc);
  const conf = {};
  r.comps.forEach((c) => (c.confidence || []).forEach((x) => { (conf[x.unitId] ??= []).push(x.rating); }));
  return `<section class="card"><div class="row-head"><label>Student <select id="f-stu">${opts}</select></label></div>
  <h2>${label(r.code)} <span class="muted small">${esc(r.classId)} · ${esc(!r.tier ? 'not signed in yet' : isSeparate(r.tier) ? 'Separate sciences: ' + tierLabel(r.tier) : 'Combined, ' + tierLabel(r.tier))}</span></h2>
  <div class="tiles">
    <div class="tile"><span class="t-label">Overall</span>${chip(r.overall)}</div>
    <div class="tile"><span class="t-label">Completion</span><span class="t-val">${r.comp ?? '—'}${r.comp != null ? '%' : ''}</span><span class="muted small">${r.done} of ${r.due} sessions</span></div>
    <div class="tile"><span class="t-label">Score</span><span class="t-val">${r.acc ?? '—'}${r.acc != null ? '%' : ''}</span></div>
    <div class="tile"><span class="t-label">Last 2 weeks</span><span class="t-val">${r.recentComp ?? '—'}${r.recentComp != null ? '%' : ''}</span></div>
  </div>
  ${r.flags.length ? `<p>${r.flags.map((f) => `<span class="flag">${f}</span>`).join(' ')}</p>` : ''}
  <h3>All 100 days</h3>
  <ol class="days" aria-label="Day by day">${cells}</ol>
  <p class="legend"><span class="day-cell s-web"></span> online <span class="day-cell s-paper"></span> paper <span class="day-cell s-miss"></span> missed <span class="day-cell s-future"></span> to come <span class="day-cell s-off"></span> catch-up week</p>
  <h3>Topics, weakest first</h3>
  ${us.length ? `<table class="grid topics"><thead><tr><th scope="col">Topic</th><th scope="col">Score</th><th scope="col">Their confidence</th></tr></thead><tbody>
  ${us.map((s) => { const c = conf[s.id]; const cv = c ? c.reduce((x, y) => x + y, 0) / c.length : null; return `<tr><th scope="row">${esc(s.unit.title)}</th><td>${chip(ragOf(s.acc, RAG.accuracy), s.acc + '%')}</td><td>${cv == null ? '—' : cv.toFixed(1) + ' / 3'}${cv >= 2.5 && s.acc < 50 ? ' <span class="flag">Overconfident</span>' : ''}</td></tr>`; }).join('')}</tbody></table>` : '<p>No scores yet.</p>'}</section>`;
}

function slipsView(a, classes) {
  const cls = ui.slipCls && classes.includes(ui.slipCls) ? ui.slipCls : classes[0];
  const due = ctx.countable.filter((d) => d.date <= ui.asOf);
  const day = ui.slipDay || (due.length ? due[due.length - 1].dayNumber : 1);
  const stu = a.rows.filter((r) => r.classId === cls).sort(SORTS.name);
  const content = ctx.content[day];
  return `<section class="card"><h2>Enter paper slips</h2>
  <p class="muted small">Type each score from the slip and press Enter to move down. Leave a row blank if there is no slip. Students who did the day online are already counted.</p>
  <div class="filters"><label>Class <select id="s-cls">${classes.map((c) => `<option ${c === cls ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
  <label>Day <select id="s-day">${ctx.countable.map((d) => `<option value="${d.dayNumber}" ${d.dayNumber === day ? 'selected' : ''}>Day ${d.dayNumber} · ${fmtDate(d.date)} · ${esc(d.title)}</option>`).join('')}</select></label></div>
  <form id="slips"><table class="grid slips"><thead><tr><th scope="col">Student</th><th scope="col">Score</th><th scope="col">Confidence</th></tr></thead><tbody>
  ${stu.map((r, i) => { const done = r.comps.find((c) => c.dayNumber === day); const max = marksFor(content, r.tier);
    return `<tr><th scope="row">${label(r.code)} <span class="muted small">${tierCell(r.tier)}</span></th>
    <td>${done?.mode === 'web' ? '<span class="muted">done online</span>' : `<input class="score" inputmode="numeric" pattern="[0-9]*" size="3" aria-label="Score for ${r.code}, out of ${max}" data-code="${r.code}" data-max="${max}" data-i="${i}" data-orig="${done ? done.totalScore : ''}" data-oconf="${done?.overallConfidence ?? ''}" value="${done ? done.totalScore : ''}"> / ${max}`}</td>
    <td>${done?.mode === 'web' ? '' : `<span class="conf" role="radiogroup" aria-label="Confidence for ${r.code}">${[1, 2, 3].map((v) => `<label><input type="radio" name="c-${r.code}" value="${v}" ${done?.overallConfidence === v ? 'checked' : ''}> ${v}</label>`).join('')}</span>`}</td></tr>`; }).join('') || '<tr><td colspan="3">No students in this class yet. Add a class list under Data.</td></tr>'}
  </tbody></table>
  <p><button class="btn primary" type="submit">Save slips</button> <span id="slip-msg" class="status" role="status"></span></p></form>
  ${localSlips.length ? `<p><button class="btn small" id="slip-csv" type="button">Download the ${localSlips.length} slips typed here (CSV)</button></p>` : ''}</section>`;
}

function dataView() {
  return `<section class="card"><h2>Data</h2><p>Using: <strong>${sourceText()}</strong>. ${source === 'cloud' ? `<button class="btn small" id="signout" type="button">Sign out</button> <button class="btn small" id="reload" type="button">Refresh</button>${session?.password ? ' <button class="btn small" id="chpw" type="button">Change password</button>' : ''}` : ''}</p>
  <h3>Add files</h3>${dropZone()}
  <details><summary>What files work?</summary><ul>
  <li><strong>Student export</strong>: the file a student downloads from Settings in the app (for when live data is off).</li>
  <li><strong>Paper slips</strong>: a CSV with columns <code>code, day, score, confidence</code>.</li>
  <li><strong>Class list</strong>: a CSV with <code>code, class, tier</code>. Tier is F or H for Combined Science, or three letters for Biology, Chemistry and Physics on separates, such as HFH. Add a <code>name</code> column to see names. Names stay on this computer and are cleared when you close the tab.</li></ul></details>
  ${names.size ? `<p>${names.size} names loaded on this computer. <button class="btn small" id="forget" type="button">Forget names</button></p>` : ''}
  <p><button class="btn small" id="restart" type="button">Start again</button></p></section>
  ${setupCard()}`;
}

// ---------- events ----------
function bindCommon() {
  $('#f-cls')?.addEventListener('change', (e) => { ui.cls = e.target.value; render(); });
  $('#f-tier')?.addEventListener('change', (e) => { ui.tier = e.target.value; render(); });
  $('#f-asof')?.addEventListener('change', (e) => { if (e.target.value) { ui.asOf = e.target.value; render(); } });
}
function bindTab(a) {
  $('#f-rag')?.addEventListener('change', (e) => { ui.rag = e.target.value; render(); });
  document.querySelectorAll('.sort').forEach((b) => b.addEventListener('click', () => { ui.sort = b.dataset.sort; render(); }));
  document.querySelectorAll('[data-stu]').forEach((l) => l.addEventListener('click', (e) => { e.preventDefault(); ui.student = l.dataset.stu; ui.tab = 'student'; render(); }));
  $('#f-stu')?.addEventListener('change', (e) => { ui.student = e.target.value; render(); });
  $('#csv')?.addEventListener('click', () => download('class-rag.csv', classCsv(filtered(a.rows))));
  $('#s-cls')?.addEventListener('change', (e) => { ui.slipCls = e.target.value; render(); });
  $('#s-day')?.addEventListener('change', (e) => { ui.slipDay = Number(e.target.value); render(); });
  document.querySelectorAll('input.score').forEach((inp) => inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const nx = document.querySelector(`input.score[data-i="${Number(inp.dataset.i) + 1}"]`); (nx || $('#slips button[type=submit]')).focus(); }
  }));
  $('#slips')?.addEventListener('submit', saveSlips);
  $('#slip-csv')?.addEventListener('click', () => download('paper-slips.csv', D.slipsCsv(localSlips)));
  $('#signout')?.addEventListener('click', signOutNow);
  $('#chpw')?.addEventListener('click', () => showChangePassword(false));
  $('#reload')?.addEventListener('click', loadCloud);
  $('#forget')?.addEventListener('click', () => { names.clear(); render(); });
  $('#restart')?.addEventListener('click', () => { names.clear(); localSlips.length = 0; signOutNow(); });
  bindFiles(); bindSetup();
}

async function saveSlips(e) {
  e.preventDefault();
  const day = Number($('#s-day').value); const msg = $('#slip-msg'); const rows = []; const bad = [];
  document.querySelectorAll('input.score').forEach((inp) => {
    const v = inp.value.trim(); if (!v) return;
    const max = Number(inp.dataset.max); const n = Number(v);
    if (!/^\d{1,3}$/.test(v) || n > max) { bad.push(inp.dataset.code); inp.setAttribute('aria-invalid', 'true'); return; }
    inp.removeAttribute('aria-invalid');
    const c = document.querySelector(`input[name="c-${inp.dataset.code}"]:checked`);
    if (v === inp.dataset.orig && String(c ? c.value : '') === inp.dataset.oconf) return; // unchanged
    rows.push({ studentId: inp.dataset.code, dayNumber: day, mode: 'paper', completed: true, totalScore: n, maxScore: max, overallConfidence: c ? Number(c.value) : null, source: 'teacher-slip-entry', enteredBy: 'staff', recordedAt: new Date().toISOString() });
  });
  if (bad.length) { msg.textContent = `Check the score for ${bad.join(', ')}: it must be a whole number up to the maximum.`; msg.className = 'status error'; return; }
  if (!rows.length) { msg.textContent = 'Nothing new to save.'; msg.className = 'status'; return; }
  try {
    if (source === 'cloud') await D.saveSlipsToSupabase(session, rows);
    else rows.forEach((r) => { const i = localSlips.findIndex((x) => x.studentId === r.studentId && x.dayNumber === r.dayNumber); if (i >= 0) localSlips[i] = r; else localSlips.push(r); });
    rows.forEach((r) => { const i = data.completions.findIndex((x) => x.studentId === r.studentId && x.dayNumber === r.dayNumber); if (i >= 0) data.completions[i] = r; else data.completions.push(r); });
    ui.slipDay = day; render();
    const m = $('#slip-msg'); m.textContent = `Saved ${rows.length} slips for Day ${day}.${source === 'cloud' ? '' : ' Download the CSV to keep them.'}`; m.className = 'status ok';
  } catch (err) { msg.textContent = err.message; msg.className = 'status error'; }
}

function classCsv(rows) {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  return ['code,name,class,tier,overall,completion,sessions_done,sessions_due,last_2_weeks,score,confidence,last_active,notes',
    ...rows.map((r) => [r.code, q(nameOf(r.code)), r.classId, r.tier, RAG_WORD[r.overall], r.comp ?? '', r.done, r.due, r.recentComp ?? '', r.acc ?? '', r.conf?.toFixed(1) ?? '', r.last?.slice(0, 10) ?? '', q(r.flags.join('; '))].join(','))].join('\n') + '\n';
}
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- start ----------
(async () => {
  applyBrand(SCHOOL);
  try { ctx = buildCtx(await loadData()); } catch (e) { $('#main').innerHTML = `<p class="status error">${esc(e.message)}</p>`; return; }
  const t = todayIso(); const first = ctx.map.calendar.day1; const last = ctx.map.days[99].date;
  ui.asOf = t < first ? first : t > last ? last : t;
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); $('#main').focus(); }));
  session = D.cloudConfigured() ? D.getSession() : null;
  if (session?.mustChange) showChangePassword(true); else if (session) await loadCloud(); else render();
})();
