// Teacher dashboard for A-Level Chemistry Revision. Zero admin: it reads what
// students already send and turns it into a RAG matrix, streaks, accuracy by
// spec section and a list of who and what to act on. Teachers also tick off
// topics as they are taught, which releases them into students' revision.
// Names are only ever shown from a names file opened on this computer.

import { loadData, esc, fmtDate, todayIso, addDays } from './core.js';
import { analyse, RAG, ragOf } from './analyse.js';
import * as D from './dash-data.js';
import { SCHOOL } from '../config.js';
import { applyBrand } from './brand.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const ui = { tab: 'class', asOf: todayIso() };
let ctx; let data = D.emptyData(); let source = 'none'; let session = null; let msg = '';
const NAMES_KEY = 'alchem.names';
const names = (() => { try { return new Map(JSON.parse(localStorage.getItem(NAMES_KEY) || '[]')); } catch { return new Map(); } })();
const label = (code) => (names.has(code) ? `${esc(names.get(code))} <span class="code">${esc(code)}</span>` : `<span class="code">${esc(code)}</span>`);
const RAG_WORD = { g: 'Green', a: 'Amber', r: 'Red', none: 'No data' };
const chip = (rag, text) => `<span class="rag rag-${rag}"><span class="dot" aria-hidden="true"></span>${text ?? RAG_WORD[rag]}</span>`;
const pctChip = (v, th) => (v == null ? '<span class="muted">—</span>' : chip(ragOf(v, th), `${v}%`));
const secTitle = (c) => ctx.sections[c]?.title || c;

// ---------- views ----------
function render() {
  if (source === 'none') return startView();
  const a = analyse(data, ctx.calendar, ctx.map, ui.asOf);
  $('#tabs').hidden = false;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  const bar = `<div class="filters"><label>Up to <input type="date" id="f-asof" value="${ui.asOf}" min="${ctx.calendar.days[0].date}" max="${ctx.calendar.days.at(-1).date}"></label>
    <span class="src">${{ cloud: `Live data · ${esc(data.cohort?.label || '')}`, demo: 'Demo data (made up)' }[source]}${names.size ? ' · names on' : ''}</span></div>`;
  const body = { class: classView, topics: topicsView, act: actView, taught: taughtView, data: dataView }[ui.tab](a);
  main.innerHTML = (msg ? `<p class="status" role="status">${msg}</p>` : '') + bar + body;
  msg = '';
  $('#f-asof')?.addEventListener('change', (e) => { ui.asOf = e.target.value || todayIso(); render(); });
  bindTab();
}

function classView(a) {
  const n = a.rows.length;
  const avg = (k) => (a.rows.filter((r) => r[k] != null).length ? Math.round(a.rows.reduce((s, r) => s + (r[k] || 0), 0) / a.rows.filter((r) => r[k] != null).length) : null);
  const rows = [...a.rows].sort((x, y) => (x.completion ?? -1) - (y.completion ?? -1));
  return `<section class="card"><h1>Class overview</h1>
  <div class="tiles">
    <div class="tile"><span class="t-label">Students</span><span class="t-val">${n}</span></div>
    <div class="tile"><span class="t-label">Sessions due so far</span><span class="t-val">${a.dueCount}</span></div>
    <div class="tile"><span class="t-label">Average completion</span><span class="t-val">${avg('completion') ?? '—'}${avg('completion') != null ? '%' : ''}</span></div>
    <div class="tile"><span class="t-label">Average accuracy</span><span class="t-val">${avg('accuracy') ?? '—'}${avg('accuracy') != null ? '%' : ''}</span></div>
  </div>
  <div class="table-wrap"><table class="matrix"><caption class="sr">Completion and accuracy for each student</caption>
    <thead><tr><th scope="col">Student</th><th scope="col">Completion</th><th scope="col">Accuracy</th><th scope="col">Last 14 days</th><th scope="col">Self-marked</th><th scope="col">Streak</th><th scope="col">Last seen</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><th scope="row">${label(r.code)}</th><td>${r.due ? chip(r.ragC, `${r.completion}%`) + `<span class="muted small"> ${r.done} done · ${r.due} due</span>` : '<span class="muted">Nothing due</span>'}</td>
      <td>${pctChip(r.accuracy, RAG.accuracy)}</td><td>${pctChip(r.acc14, RAG.accuracy)}</td><td>${r.accSelf == null ? '<span class="muted">—</span>' : `${r.accSelf}%`}</td>
      <td>${r.streak}</td><td>${r.lastSeen ? fmtDate(r.lastSeen.slice(0, 10)) : '<span class="muted">Never</span>'}</td></tr>`).join('') || '<tr><td colspan="7">No students yet. Add their codes on the Data tab.</td></tr>'}</tbody></table></div>
  <p class="muted small">Completion: sessions done ÷ sessions due (study days only; holiday catch-up counts, capped at 100%). Green from ${RAG.completion[0]}%, Amber from ${RAG.completion[1]}%. Accuracy: marks scored ÷ marks available. Green from ${RAG.accuracy[0]}%, Amber from ${RAG.accuracy[1]}%. "Self-marked" shows accuracy on self-assessed questions only, to spot generous marking.</p></section>`;
}

function topicsView(a) {
  const codes = ctx.map.sections.map((s) => s.code);
  const studs = a.rows.map((r) => r.code);
  const cell = (t) => (t ? `<td>${chip(ragOf(t.acc, RAG.accuracy), `${t.acc}%`)}<span class="muted small"> ${t.n}</span></td>` : '<td><span class="muted">—</span></td>');
  return `<section class="card"><h1>Accuracy by spec section</h1>
  <p class="muted small">Percentage of marks scored, with the number of questions answered. Sections nobody has answered yet are hidden.</p>
  <div class="table-wrap"><table class="matrix"><thead><tr><th scope="col">Section</th><th scope="col">Class</th>${studs.map((c) => `<th scope="col">${label(c)}</th>`).join('')}</tr></thead>
  <tbody>${codes.filter((c) => a.cohortTopics[c]).map((c) => `<tr><th scope="row">${esc(c)} ${esc(secTitle(c))} <span class="tag-${ctx.sections[c].level}">${ctx.sections[c].level}</span></th>${cell(a.cohortTopics[c])}${studs.map((s) => cell(a.topics[`${s}|${c}`])).join('')}</tr>`).join('') || `<tr><td colspan="${studs.length + 2}">No answers yet.</td></tr>`}</tbody></table></div></section>`;
}

function actView(a) {
  const li = (i) => (i.scope === 'completion'
    ? `<li>${label(i.code)} is behind: ${i.acc}% of ${i.n} sessions done. ${chip('r')}</li>`
    : i.scope === 'cohort'
      ? `<li><strong>Whole class: ${esc(i.section)} ${esc(secTitle(i.section))}</strong> at ${i.acc}% over ${i.n} questions. Reteach. ${chip(ragOf(i.acc, RAG.accuracy))}</li>`
      : `<li>${label(i.code)}: <strong>${esc(i.section)} ${esc(secTitle(i.section))}</strong> at ${i.acc}% over ${i.n} questions. ${chip(ragOf(i.acc, RAG.accuracy))}</li>`);
  return `<section class="card"><h1>Act on this</h1>
  <p class="muted small">A student under 50% on a section after 4 or more questions; a section where the class is under 60% after 10 or more; any student whose completion is Red.</p>
  <ol class="reteach">${a.interventions.map(li).join('') || '<li>Nothing to act on yet.</li>'}</ol></section>`;
}

function taughtView() {
  const ts = ctx.map.teaching_status;
  const rows = ts.untaught.flatMap((u) => { const s = ctx.sections[u.code]; return [[u.code, s.title, true], ...s.subtopics.filter(([c]) => c !== u.code).map(([c, t]) => [c, t, false])]; });
  const delay = ts.rule.delay_days_after_taught;
  return `<section class="card"><h1>Topics taught</h1>
  <p>Tick a topic when you have taught it. It joins students' revision ${delay} days later. Anything not ticked joins on ${fmtDate(ts.rule.fallback_entry, { weekday: 'long', day: 'numeric', month: 'long' })} (first day back after Easter). Ticking a whole section releases all of it.</p>
  ${source === 'demo' ? '<p class="note">Demo mode: ticks are not saved.</p>' : ''}
  <div class="table-wrap"><table class="matrix taught"><thead><tr><th scope="col">Spec</th><th scope="col">Taught on</th><th scope="col">In revision from</th></tr></thead><tbody>
  ${rows.map(([c, t, top]) => { const d = data.taught[c]; return `<tr class="${top ? 'top' : ''}"><th scope="row">${top ? '<strong>' : ''}${esc(c)} ${esc(t)}${top ? '</strong>' : ''}</th>
    <td><label class="sr" for="t-${c}">Date ${esc(c)} was taught</label><input type="date" id="t-${c}" data-spec="${esc(c)}" value="${d || ''}" max="${todayIso()}"> <button class="btn small" type="button" data-today="${esc(c)}">Today</button>${d ? ` <button class="btn small" type="button" data-clear="${esc(c)}">Clear</button>` : ''}</td>
    <td>${d ? fmtDate(addDays(d, delay)) : '<span class="muted">Not yet</span>'}</td></tr>`; }).join('')}
  </tbody></table></div></section>`;
}

function dataView() {
  return `<section class="card"><h1>Students and names</h1>
  <h2>Add student codes</h2>
  <p>Make codes with the <a href="../pupil-codes/">pupil code creator</a>, then paste them here, one per line or separated by commas. Names stay in your spreadsheet.</p>
  <form id="add-codes" class="stack"><label for="codes">Codes</label><textarea id="codes" rows="5" autocapitalize="characters" spellcheck="false"></textarea>
  <button class="btn primary" type="submit" ${source !== 'cloud' ? 'disabled' : ''}>Add to ${esc(data.cohort?.label || 'cohort')}</button><p id="codes-msg" class="status" role="status"></p></form>
  <h2>Show names on this computer</h2>
  <p>Open a CSV with a code column and a name column (for example, exported from your class list). Names are kept in this browser only and are never uploaded.</p>
  <p><input type="file" id="names-file" accept=".csv,text/csv"> ${names.size ? `<button class="btn small" id="names-clear" type="button">Forget ${names.size} names</button>` : ''}</p>
  ${source === 'cloud' ? '<p><button class="btn" id="signout" type="button">Sign out</button></p>' : '<p><button class="btn" id="leave-demo" type="button">Leave demo</button></p>'}
  </section>`;
}

// ---------- events ----------
function bindTab() {
  document.querySelectorAll('[data-spec]').forEach((i) => i.addEventListener('change', () => saveTaught(i.dataset.spec, i.value || null)));
  document.querySelectorAll('[data-today]').forEach((b) => b.addEventListener('click', () => saveTaught(b.dataset.today, todayIso())));
  document.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', () => saveTaught(b.dataset.clear, null)));
  $('#add-codes')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const codes = $('#codes').value.toUpperCase().split(/[\s,;]+/).map((c) => c.replace(/[^A-Z0-9]/g, '')).filter(Boolean);
    const bad = codes.filter((c) => !D.CODE_RE.test(c));
    try {
      const n = await D.addStudents(session, data.cohort.id, codes);
      msg = `Added ${n} code${n === 1 ? '' : 's'}.${bad.length ? ` Skipped ${bad.length} that are not 6 to 12 letters and numbers: ${bad.map(esc).join(', ')}.` : ''}`;
      await loadCloud(data.cohort);
    } catch (err) { $('#codes-msg').textContent = err.message; }
  });
  $('#names-file')?.addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = await f.text();
    let n = 0;
    for (const line of text.split(/\r?\n/)) {
      const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const code = cells.find((c) => D.CODE_RE.test(c.toUpperCase()));
      const name = cells.find((c) => c && c !== code && !/^code$/i.test(c) && !D.CODE_RE.test(c.toUpperCase()));
      if (code && name) { names.set(code.toUpperCase(), name); n++; }
    }
    try { localStorage.setItem(NAMES_KEY, JSON.stringify([...names])); } catch { /* private window */ }
    msg = `Names loaded for ${n} codes, on this computer only.`; render();
  });
  $('#names-clear')?.addEventListener('click', () => { names.clear(); try { localStorage.removeItem(NAMES_KEY); } catch { /* ignore */ } render(); });
  $('#signout')?.addEventListener('click', () => { D.signOut(); session = null; source = 'none'; data = D.emptyData(); render(); });
  $('#leave-demo')?.addEventListener('click', () => { source = 'none'; data = D.emptyData(); render(); });
}

async function saveTaught(spec, date) {
  if (date) data.taught[spec] = date; else delete data.taught[spec];
  if (source === 'cloud') {
    try { await D.setTaught(session, data.cohort.id, spec, date); msg = date ? `${esc(spec)} marked taught on ${fmtDate(date)}.` : `${esc(spec)} cleared.`; }
    catch (err) { msg = `Not saved: ${esc(err.message)}`; }
  }
  render();
}

// ---------- start, sign-in and cohort ----------
function startView() {
  $('#tabs').hidden = true;
  main.innerHTML = `<section class="card"><h1>Teacher dashboard</h1>
  <p>See who is keeping up, who is slipping and which spec sections need reteaching, and tick off topics as you teach them. Students are shown by their code.</p>
  ${D.cloudConfigured() ? `<h2>Sign in</h2><p class="muted small">Use your 100 Days of Science dashboard account.</p>
    <form id="pw" class="stack"><label>Email <input name="email" type="email" autocomplete="username" required></label>
    <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn primary" type="submit">Sign in</button><p id="pw-msg" class="status" role="status"></p></form>` : '<p class="note">Live data is not switched on (no Supabase project in config.js).</p>'}
  <h2>Just looking?</h2><p><button class="btn" id="demo" type="button">Try it with demo data</button></p></section>`;
  $('#demo').addEventListener('click', () => { data = demoData(); source = 'demo'; ui.asOf = demoAsOf(); render(); });
  $('#pw')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try { session = await D.passwordSignIn(f.email.value, f.password.value); if (session.mustChange) changePasswordView(); else await chooseCohort(); }
    catch (err) { $('#pw-msg').textContent = err.message; $('#pw-msg').className = 'status error'; }
  });
}

function changePasswordView() {
  main.innerHTML = `<section class="card narrow"><h1>Choose your own password</h1><p>You signed in with a temporary password. Choose a new one to carry on.</p>
  <form id="cp" class="stack"><label>New password <input name="p1" type="password" autocomplete="new-password" minlength="8" required></label>
  <label>Type it again <input name="p2" type="password" autocomplete="new-password" minlength="8" required></label>
  <button class="btn primary" type="submit">Save password</button><p id="cp-msg" class="status" role="status"></p></form></section>`;
  $('#cp').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.p1.value !== f.p2.value) { $('#cp-msg').textContent = 'The two passwords are different.'; return; }
    try { await D.changePassword(session, f.p1.value); await chooseCohort(); } catch (err) { $('#cp-msg').textContent = err.message; }
  });
}

async function chooseCohort() {
  main.innerHTML = '<p class="loading">Loading…</p>';
  try {
    const mine = await D.myCohorts(session);
    if (mine.length) return loadCloud(mine[0]);
    const all = await D.joinableCohorts(session);
    main.innerHTML = `<section class="card narrow"><h1>Join your cohort</h1>
    ${all.length ? `<p>Choose the cohort you teach. You only need to do this once.</p>
    <form id="join" class="stack"><label>Cohort <select name="cohort">${all.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}</select></label>
    <label>Your name, as colleagues will see it <input name="name" required maxlength="60" autocomplete="name"></label>
    <button class="btn primary" type="submit">Join</button><p id="join-msg" class="status" role="status"></p></form>`
      : '<p>No cohort exists yet. Run <code>alevel-chem/supabase-alevel.sql</code> in the Supabase SQL editor, then reload this page.</p>'}</section>`;
    $('#join')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await D.joinCohort(session, e.target.cohort.value, e.target.name.value); await chooseCohort(); } catch (err) { $('#join-msg').textContent = err.message; }
    });
  } catch (err) {
    main.innerHTML = `<section class="card"><h1>Could not load</h1><p>${esc(err.message)}</p><p><button class="btn" id="back" type="button">Back</button></p></section>`;
    $('#back').addEventListener('click', () => { D.signOut(); session = null; startView(); });
  }
}

async function loadCloud(cohort) {
  data = await D.fromSupabase(session, cohort);
  source = 'cloud';
  render();
}

// ---------- demo data ----------
// Five made-up students with different habits, so every view has something in it.
function demoAsOf() { return '2027-02-12'; }
function demoData() {
  const asOf = demoAsOf();
  const days = ctx.calendar.days.filter((d) => d.n != null && d.date <= asOf);
  const items = ctx.bank.items;
  const profiles = [['DEMO2A', 0.95, 0.85], ['DEMO3B', 0.8, 0.62], ['DEMO4C', 0.6, 0.72], ['DEMO6D', 0.4, 0.45], ['DEMO7F', 0.9, 0.35]];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = { cohort: { id: 'demo', label: 'Demo cohort' }, students: [], sessions: [], attempts: [], taught: { '3.1.12.1': '2027-01-11', '3.1.12.2': '2027-01-18' } };
  for (const [code, doRate, skill] of profiles) {
    out.students.push({ code, lastSeen: `${asOf}T18:00:00Z` });
    for (const d of days) {
      if (rnd() > doRate) continue;
      out.sessions.push({ student_code: code, session_id: `S${String(d.n).padStart(3, '0')}`, completed_at: `${d.date}T17:30:00Z` });
      for (let i = 0; i < 9; i++) {
        const t = items[Math.floor(rnd() * items.length)];
        const sec = t.specCodes[0];
        const hard = ctx.sections[sec].high_yield ? 0.15 : 0;
        out.attempts.push({ student_code: code, item_id: t.taskId, spec_code: sec, marking: t.type === 'selfAssessed' ? 'self' : 'auto', score: rnd() < skill - hard ? t.marks : 0, max_score: t.marks, answered_at: `${d.date}T17:20:00Z` });
      }
    }
  }
  return out;
}

// ---------- boot ----------
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); }));
applyBrand(SCHOOL);
loadData().then(async (d) => {
  ctx = d;
  session = D.getSession();
  if (session?.mustChange) changePasswordView(); else if (session) await chooseCohort(); else render();
}).catch((e) => { main.innerHTML = `<section class="card"><h1>Something went wrong</h1><p>${esc(e.message)}</p></section>`; });
