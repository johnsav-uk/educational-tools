import { goFurther } from './links.js';
import * as P from './practise.js';
import {
  loadData, esc, rich, para, fmtDate, todayIso, blocksFor, BLOCK_LABEL, stimulusHtml, clozeParts,
  mark, isAutoMarked, SUBJECTS, isSeparate, subjTier, mainTier, tierWord, tierLabel, validTierKey, marksFor, minutesFor,
} from './core.js';
import * as store from './store.js';
import { SCHOOL } from '../config.js';
import { applyBrand } from './brand.js';
import { readClassLink, classChoices, CLASS_RE } from './classes.js';

const $ = (sel, el = document) => el.querySelector(sel);
const main = $('#main');
let D; // loaded data

// ---------- settings (font, size, tint, theme) ----------
function applySettings() {
  const s = store.getSettings();
  const root = document.documentElement;
  root.dataset.font = s.font || 'standard';
  root.dataset.size = s.size || 'm';
  root.dataset.tint = s.tint || 'none';
  // On johnsav.co.uk the site bar's Light / Dark button owns the theme.
  if (window.SST_THEME) delete root.dataset.theme;
  else if (s.theme && s.theme !== 'auto') root.dataset.theme = s.theme; else delete root.dataset.theme;
}

// ---------- calendar helpers ----------
const mapDays = () => D.map.days;
function currentDay() {
  const t = todayIso();
  const days = mapDays();
  if (t < days[0].date) return { day: days[0], state: 'before' };
  if (t > days.at(-1).date) return { day: days.at(-1), state: 'after' };
  const exact = days.find((d) => d.date === t);
  if (exact) return { day: exact, state: 'today' };
  return { day: days.find((d) => d.date > t), state: 'next' };
}
function status(md) {
  const c = store.getCompletion(md.dayNumber);
  if (c) return c.mode === 'web' ? 'done-web' : 'done-paper';
  if (!md.countsForCompletion) return 'catch-up';
  if (md.date > todayIso()) return 'future';
  return 'missed';
}
const STATUS_LABEL = { 'done-web': 'Done online', 'done-paper': 'Done on paper', 'catch-up': 'Catch-up', future: 'Coming up', missed: 'Not done yet' };

// ---------- routing ----------
async function route() {
  const profile = store.getProfile();
  const [, view, arg] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  if (!profile && view !== 'settings') return renderSetup();
  if (view === 'day') return renderDay(Number(arg));
  if (view === 'settings') return renderSettings();
  if (view === 'all') return renderAllDays();
  P.setContext({ main, D, profile });
  if (view === 'practise') return P.renderPractise();
  if (view === 'equations') return P.renderEquations(arg);
  if (view === 'flashcards' && P.renderFlashcards) return P.renderFlashcards(arg);
  if (view === 'lab' && P.renderLab) return P.renderLab(arg);
  return renderHome();
}
window.addEventListener('hashchange', route);

// ---------- setup ----------
// A drop-down when a teacher has supplied the classes, otherwise a text box.
function classField(current) {
  const { list, pick } = classChoices();
  if (!list.length) return `<input id="cls" name="cls" maxlength="12" value="${esc(current || '')}" placeholder="for example 11X/Sc1" required>`;
  const opts = current && !list.some((c) => c.toUpperCase() === current.toUpperCase()) ? [current, ...list] : list;
  const sel = (current || pick || (list.length === 1 ? list[0] : '')).toUpperCase();
  return `<select id="cls" name="cls" required>
        <option value="">Choose your class</option>
        ${opts.map((c) => `<option ${c.toUpperCase() === sel ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <p class="help">Can't see your class? Ask your teacher for your class link.</p>`;
}

function renderSetup(editing = false) {
  const p = store.getProfile() || {};
  const sep = isSeparate(p.tier);
  main.innerHTML = `
  <section class="card narrow">
    <h1>${editing ? 'Your details' : 'Welcome to 100 Days of Science'}</h1>
    <p>Use the code your teacher gave you. Don't type your name: the code keeps your work private.</p>
    <form id="setup" novalidate>
      <label for="code">Student code</label>
      <input id="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" maxlength="12" value="${esc(p.studentId || '')}" aria-describedby="code-help" required>
      <p id="code-help" class="help">6 to 12 letters and numbers, for example K7Q2MX.</p>
      <label for="cls">Class</label>
      ${classField(p.classId)}
      <fieldset class="choice-row"><legend>Which science course are you on?</legend>
        <label class="pill"><input type="radio" name="course" value="combined" ${p.tier && !sep ? 'checked' : ''} required> Combined Science (two GCSEs)</label>
        <label class="pill"><input type="radio" name="course" value="separate" ${sep ? 'checked' : ''}> Separate sciences: Biology, Chemistry and Physics</label>
      </fieldset>
      <fieldset class="choice-row" id="tier-combined" ${sep ? 'hidden' : ''}><legend>Which tier are you sitting?</legend>
        <label class="pill"><input type="radio" name="tier" value="F" ${p.tier === 'F' ? 'checked' : ''}> Foundation</label>
        <label class="pill"><input type="radio" name="tier" value="H" ${p.tier === 'H' ? 'checked' : ''}> Higher</label>
      </fieldset>
      <div id="tier-separate" ${sep ? '' : 'hidden'}>
        <p class="help">Each science is a separate GCSE, so you can be on a different tier in each one.</p>
        ${SUBJECTS.map(([k, name], i) => `<fieldset class="choice-row"><legend>${name} tier</legend>
          <label class="pill"><input type="radio" name="tier${k}" value="F" ${sep && p.tier[i] === 'F' ? 'checked' : ''}> Foundation</label>
          <label class="pill"><input type="radio" name="tier${k}" value="H" ${sep && p.tier[i] === 'H' ? 'checked' : ''}> Higher</label></fieldset>`).join('')}
      </div>
      <p class="help">Not sure? Ask your science teacher.</p>
      <p id="setup-err" class="error" role="alert"></p>
      <button class="btn primary" type="submit">${editing ? 'Save' : 'Start'}</button>
    </form>
  </section>`;
  $('#setup').addEventListener('change', (e) => {
    if (e.target.name !== 'course') return;
    $('#tier-combined').hidden = e.target.value !== 'combined';
    $('#tier-separate').hidden = e.target.value !== 'separate';
  });
  $('#setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const studentId = f.code.value.trim().toUpperCase().replace(/\s/g, '');
    const classId = f.cls.value.trim();
    const course = f.course.value;
    const tier = course === 'separate' ? SUBJECTS.map(([k]) => f['tier' + k].value || '?').join('') : f.tier.value;
    const err = [];
    if (!store.CODE_RE.test(studentId)) err.push('Your code should be 6 to 12 letters and numbers.');
    if (!CLASS_RE.test(classId)) err.push(f.cls.tagName === 'SELECT' ? 'Choose your class.' : 'Enter your class, for example 11X/Sc1.');
    if (!course) err.push('Choose Combined Science or separate sciences.');
    else if (!validTierKey(tier)) err.push(course === 'separate' ? 'Choose a tier for each science.' : 'Choose Foundation or Higher.');
    if (err.length) { $('#setup-err').textContent = err.join(' '); return; }
    store.setProfile({ studentId, classId, tier });
    location.hash = '#/';
    route();
  });
}

// ---------- home ----------
function renderHome() {
  const p = store.getProfile();
  const { day: md, state } = currentDay();
  const counted = mapDays().filter((d) => d.countsForCompletion && d.date <= todayIso());
  const done = counted.filter((d) => store.getCompletion(d.dayNumber)).length;
  const lead = { before: `Starts ${fmtDate(md.date, { weekday: 'long', day: 'numeric', month: 'long' })}`, today: 'Today', next: `Next session: ${fmtDate(md.date, { weekday: 'long', day: 'numeric', month: 'short' })}`, after: 'The 100 days are finished. Good luck in your exams!' }[state];
  const week = mapDays().filter((d) => d.week === md.week);
  main.innerHTML = `
  <section class="card today">
    <p class="eyebrow">${esc(lead)}</p>
    <h1>Day ${md.dayNumber}: ${esc(md.title)}</h1>
    <p class="meta">${md.countsForCompletion ? `${D.content[md.dayNumber] ? minutesFor(D.content[md.dayNumber], p.tier) : md.byTier[mainTier(p.tier)].minutes} minutes · ${tierLabel(p.tier, true)}` : 'Catch-up day: no new work. Finish any day you missed.'}</p>
    <div class="actions">
      ${md.countsForCompletion ? `<a class="btn primary" href="#/day/${md.dayNumber}">${store.getCompletion(md.dayNumber) ? 'Look back at this day' : 'Start online'}</a>` : ''}
      <a class="btn" href="print.html?from=${md.dayNumber}&to=${md.dayNumber}&tier=${p.tier}" target="_blank" rel="noopener">Print this day</a>
    </div>
  </section>

  <section class="card">
    <h2>This week</h2>
    <ol class="week">${week.map((d) => `<li class="st-${status(d)}"><a href="#/day/${d.dayNumber}"><span class="wk-day">${esc(d.weekday)}</span><span class="wk-num">Day ${d.dayNumber}</span><span class="wk-st">${STATUS_LABEL[status(d)]}</span></a></li>`).join('')}</ol>
    <p class="meta">${counted.length ? `So far you have done ${done} of ${counted.length} days.` : 'Your first session is coming up.'} <a href="#/all">See all 100 days</a></p>
  </section>

  ${logPaperBox(md.dayNumber)}
  `;
  bindLogPaper();
}

// ---------- Log paper session (the 10-second box) ----------
function logPaperBox(suggest) {
  const opts = mapDays().filter((d) => d.countsForCompletion && d.date <= todayIso() || d.dayNumber === suggest)
    .filter((d) => d.countsForCompletion);
  return `
  <section class="card" aria-labelledby="lp-h">
    <h2 id="lp-h">Log a paper session</h2>
    <p class="help">Did a day on paper? Copy your slip here. It takes about 10 seconds.</p>
    <form id="logpaper" class="logpaper" novalidate>
      <div><label for="lp-day">Day</label>
        <select id="lp-day" name="day">${(opts.length ? opts : mapDays().filter((d) => d.countsForCompletion).slice(0, 1)).map((d) => `<option value="${d.dayNumber}" ${d.dayNumber === suggest ? 'selected' : ''}>Day ${d.dayNumber}</option>`).join('')}</select></div>
      <div><label for="lp-score">Total score</label>
        <input id="lp-score" name="score" inputmode="numeric" pattern="[0-9]*" maxlength="3" required></div>
      <fieldset class="conf"><legend>How sure did you feel?</legend>
        ${[1, 2, 3].map((n) => `<label class="pill"><input type="radio" name="conf" value="${n}" required> ${n}</label>`).join('')}
        <span class="help">1 not yet · 2 getting there · 3 secure</span>
      </fieldset>
      <button class="btn primary" type="submit">Log it</button>
      <p id="lp-msg" class="status" role="status"></p>
    </form>
  </section>`;
}
function bindLogPaper() {
  const f = $('#logpaper');
  if (!f) return;
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const dayNumber = Number(f.day.value);
    const content = D.content[dayNumber];
    const tier = store.getProfile().tier;
    const max = content ? marksFor(content, tier) : null;
    const score = Number(f.score.value);
    const msg = $('#lp-msg');
    if (!/^\d{1,3}$/.test(f.score.value) || (max != null && score > max)) { msg.textContent = max != null ? `Enter your total, from 0 to ${max}.` : 'Enter your total score.'; msg.className = 'status error'; return; }
    if (!f.conf.value) { msg.textContent = 'Choose 1, 2 or 3.'; msg.className = 'status error'; return; }
    const p = store.getProfile();
    const res = store.savePaperLog({
      studentId: p.studentId, dayNumber, mode: 'paper', completed: true, totalScore: score,
      maxScore: max ?? score, overallConfidence: Number(f.conf.value), source: 'log-paper-session',
      enteredBy: 'student', recordedAt: new Date().toISOString(),
    });
    if (!res.ok) { msg.textContent = 'You already did that day online, so it is already counted.'; msg.className = 'status'; return; }
    msg.textContent = `Logged: Day ${dayNumber}, ${score}${max != null ? ' out of ' + max : ''}.`; msg.className = 'status ok';
    f.reset();
  });
}

// ---------- all days ----------
function renderAllDays() {
  const weeks = {};
  mapDays().forEach((d) => (weeks[d.week] ||= []).push(d));
  const p = store.getProfile();
  main.innerHTML = `
  <section class="card"><h1>All 100 days</h1>
  <p class="help">Sessions run Monday to Thursday, with a short quiz on Sunday. Fridays and Saturdays are off. Holiday weeks are catch-up only and never count against you.</p>
  ${Object.entries(weeks).map(([w, ds]) => `
    <h2 class="wk-h">Week ${w} <span class="meta">from ${fmtDate(ds[0].date)}</span></h2>
    <ol class="daylist">${ds.map((d) => `<li class="st-${status(d)}"><a href="#/day/${d.dayNumber}"><span class="dl-num">Day ${d.dayNumber}</span><span class="dl-title">${esc(d.title)}</span><span class="dl-date">${fmtDate(d.date)}</span><span class="dl-st">${STATUS_LABEL[status(d)]}</span></a></li>`).join('')}</ol>`).join('')}
  </section>
  <p><a class="btn" href="print.html?from=1&to=100&tier=${p.tier}" target="_blank" rel="noopener">Print packs</a></p>`;
}

// ---------- a day ----------
function renderDay(n) {
  const md = mapDays().find((d) => d.dayNumber === n);
  if (!md) { location.hash = '#/'; return; }
  const p = store.getProfile();
  const tier = p.tier;
  const content = D.content[n];
  const done = store.getCompletion(n);
  if (!md.countsForCompletion) {
    main.innerHTML = `<section class="card"><p class="eyebrow">Day ${n} · ${fmtDate(md.date)}</p><h1>${esc(md.title)}</h1><p>There is no new work today. Use the time to finish any day you missed, or rest. <a href="#/all">See all days</a></p></section>`;
    return;
  }
  if (!content) {
    main.innerHTML = `<section class="card"><p class="eyebrow">Day ${n} · ${fmtDate(md.date)}</p><h1>${esc(md.title)}</h1><p>The questions for this day are not ready yet. Check back soon, or ask your teacher for the paper pack.</p><p><a href="#/">Back</a></p></section>`;
    return;
  }
  const blocks = blocksFor(content, tier);
  const draft = done?.mode === 'web' ? done._draft || {} : store.getDraft(n);
  main.innerHTML = `
  <article class="session" data-day="${n}">
    <header class="card">
      <p class="eyebrow">Day ${n} · ${fmtDate(md.date)} · about ${minutesFor(content, tier)} minutes</p>
      <h1>${esc(content.title)}</h1>
      ${content.studentIntro ? para(content.studentIntro) : ''}
      ${isSeparate(tier) && tier.includes('F') && tier.includes('H') ? `<p class="tier-note"><strong>Your tiers:</strong> ${tierLabel(tier)}. Each question is set at the tier for its science.</p>` : ''}
      ${!isSeparate(tier) && content.tierNotes?.[tier] ? `<p class="tier-note"><strong>${tierWord(tier)}:</strong> ${rich(content.tierNotes[tier])}</p>` : ''}
      ${done ? `<p class="status ok">You finished this day ${done.mode === 'paper' ? 'on paper' : 'online'}: ${done.totalScore} out of ${done.maxScore}.</p>` : ''}
    </header>
    ${(() => { let n = 0; return blocks.map((b) => { const h = blockHtml(b, tier, n); n += b.tasks.length; return h; }).join(''); })()}
    <section class="card finish">
      <p id="progress" class="meta" aria-live="polite"></p>
      <button id="finish" class="btn primary" type="button" disabled>Finish Day ${n}</button>
      <p id="finish-msg" class="status" role="status"></p>
    </section>
    ${goFurther(md, tier)}
  </article>`;
  bindSession(md, content, blocks, tier, draft, Boolean(done));
}

function blockHtml(b, tier, start = 0) {
  return `
  <section class="card block block-${b.kind}" aria-labelledby="${b.blockId}-h">
    <p class="eyebrow">${BLOCK_LABEL[b.kind] || ''} · ${b.minutes} min</p>
    <h2 id="${b.blockId}-h">${esc(b.title)}</h2>
    ${b.instructions ? para(b.instructions) : ''}
    ${b.tasks.map((t, i) => taskHtml(t, start + i + 1, tier)).join('')}
    ${b.confidenceCheck ? confidenceHtml(b) : ''}
  </section>`;
}

function taskHtml(t, num, tier) {
  const id = t.taskId;
  const marks = `<span class="marks">[${t.marks} mark${t.marks > 1 ? 's' : ''}]</span>`;
  const hint = t.hint ? (subjTier(tier, t.unitId) === 'F' ? `<p class="hint"><strong>Hint:</strong> ${rich(t.hint)}</p>` : `<details class="hint"><summary>Show a hint</summary>${para(t.hint)}</details>`) : '';
  const head = `<div class="q-head"><span class="q-num">${num}</span><div class="q-prompt" id="${id}-p">${para(t.prompt)}</div>${marks}</div>${stimulusHtml(t.stimulus)}${hint}`;
  let body = '';
  if (t.type === 'mcq') {
    const multi = t.answer.length > 1;
    body = `<fieldset class="mcq" aria-describedby="${id}-p"><legend class="sr">${multi ? `Choose ${t.answer.length}` : 'Choose one'}</legend>${t.options.map((o) => `
      <label class="opt"><input type="${multi ? 'checkbox' : 'radio'}" name="${id}" value="${o.id}"><span class="opt-id">${o.id}</span><span>${rich(o.text)}</span></label>`).join('')}</fieldset>`;
    if (multi) body = `<p class="help">Tick ${t.answer.length} boxes.</p>` + body;
  } else if (t.type === 'cloze') {
    body = `${t.wordBank ? `<p class="wordbank" aria-label="Word box">${t.wordBank.map((w) => `<span>${esc(w)}</span>`).join('')}</p>` : ''}
      <p class="cloze">${clozeParts(t.text).map((p) => (typeof p === 'number' ? `<input class="gap" data-gap="${p}" aria-label="Gap ${p}" autocomplete="off" autocapitalize="off" spellcheck="false">` : rich(p))).join('')}</p>`;
  } else if (t.type === 'match') {
    body = `<p class="help">On screen: choose the matching answer for each one.</p><div class="match">${t.left.map((l) => `
      <div class="match-row"><label for="${id}-${l.id}">${rich(l.text)}</label>
      <select id="${id}-${l.id}" data-left="${l.id}"><option value="">Choose…</option>${t.right.map((r) => `<option value="${r.id}">${esc(r.text)}</option>`).join('')}</select></div>`).join('')}</div>`;
  } else if (t.type === 'numeric') {
    const units = [t.unit, ...(t.acceptUnits || []).map((u) => u.unit)].filter(Boolean);
    body = `<div class="numeric"><label for="${id}-v">Answer</label>
      <input id="${id}-v" class="num" inputmode="decimal" autocomplete="off">
      ${units.length > 1 ? `<select class="unit" aria-label="Unit">${units.map((u) => `<option>${esc(u)}</option>`).join('')}</select>` : units.length ? `<span class="unit-fixed">${esc(units[0])}</span>` : ''}</div>
      <p class="help">Work it out on paper first if it helps. You can type 3.2e5 or 3.2 x 10^5.</p>`;
  } else if (t.type === 'selfAssessed') {
    body = `<label class="sr" for="${id}-a">Your answer</label><textarea id="${id}-a" rows="${Math.min(8, Math.max(3, t.print?.answerLines || 3))}" placeholder="Write your answer, then mark it."></textarea>`;
  }
  return `<div class="task" id="${id}" data-type="${t.type}">${head}${body}
    <div class="task-actions"><button class="btn check" type="button">${t.type === 'selfAssessed' ? 'Mark my answer' : 'Check'}</button></div>
    <div class="feedback" aria-live="polite"></div></div>`;
}

function confidenceHtml(b) {
  return `<div class="confidence"><h3>How confident do you feel now?</h3>${b.confidenceCheck.unitIds.map((u) => `
    <fieldset class="conf" data-unit="${u}"><legend>${esc(D.units[u]?.title || u)}</legend>
    ${b.confidenceCheck.scale.map((s, i) => `<label class="pill"><input type="radio" name="conf-${b.blockId}-${u}" value="${i + 1}"> ${esc(s)}</label>`).join('')}</fieldset>`).join('')}</div>`;
}

// ---------- session behaviour ----------
function readResponse(el, t) {
  if (t.type === 'mcq') return [...el.querySelectorAll('input:checked')].map((i) => i.value);
  if (t.type === 'cloze') return Object.fromEntries([...el.querySelectorAll('.gap')].map((g) => [g.dataset.gap, g.value]));
  if (t.type === 'match') return Object.fromEntries([...el.querySelectorAll('select')].map((s) => [s.dataset.left, s.value]));
  if (t.type === 'numeric') return { value: $('.num', el).value, unit: $('.unit', el)?.value || t.unit || '' };
  if (t.type === 'selfAssessed') return { text: $('textarea', el).value };
  return null;
}
function fillResponse(el, t, r) {
  if (!r) return;
  if (t.type === 'mcq') el.querySelectorAll('input').forEach((i) => { i.checked = r.includes(i.value); });
  if (t.type === 'cloze') el.querySelectorAll('.gap').forEach((g) => { g.value = r[g.dataset.gap] || ''; });
  if (t.type === 'match') el.querySelectorAll('select').forEach((s) => { s.value = r[s.dataset.left] || ''; });
  if (t.type === 'numeric') { $('.num', el).value = r.value || ''; if ($('.unit', el) && r.unit) $('.unit', el).value = r.unit; }
  if (t.type === 'selfAssessed') $('textarea', el).value = r.text || '';
}
const lock = (el) => el.querySelectorAll('input, select, textarea').forEach((i) => { i.disabled = true; });

function bindSession(md, content, blocks, tier, draft, alreadyDone) {
  const tasks = blocks.flatMap((b) => b.tasks.map((t) => ({ t, b })));
  const results = draft.results || {};
  const conf = draft.conf || {};
  const n = md.dayNumber;
  const save = () => { if (!alreadyDone) store.saveDraft(n, { results, conf }); };

  const update = () => {
    const checked = tasks.filter(({ t }) => results[t.taskId]?.final).length;
    const score = tasks.reduce((s, { t }) => s + (results[t.taskId]?.final ? results[t.taskId].score : 0), 0);
    const max = tasks.reduce((s, { t }) => s + t.marks, 0);
    $('#progress').textContent = `${checked} of ${tasks.length} questions marked · ${score} out of ${max} so far`;
    $('#finish').disabled = alreadyDone || checked < tasks.length;
  };

  for (const { t } of tasks) {
    const el = document.getElementById(t.taskId);
    const fb = $('.feedback', el);
    const btn = $('.check', el);
    const r = results[t.taskId];
    if (r) { fillResponse(el, t, r.response); showFeedback(el, t, r, fb, btn, results, save, update); }
    btn.addEventListener('click', () => {
      const response = readResponse(el, t);
      if (isAutoMarked(t)) {
        const empty = t.type === 'mcq' ? !response.length : t.type === 'numeric' ? !response.value.trim() : Object.values(response).every((v) => !String(v).trim());
        if (empty) { fb.innerHTML = '<p class="status error">Have a go first, even if you are not sure.</p>'; return; }
        const m = mark(t, response);
        results[t.taskId] = { response, ...m, markedBy: 'auto', final: t.type !== 'numeric' || m.correct || !t.method?.length };
      } else {
        results[t.taskId] = { response, score: 0, max: t.marks, markedBy: 'self', final: false };
      }
      save();
      showFeedback(el, t, results[t.taskId], fb, btn, results, save, update);
      update();
    });
  }

  document.querySelectorAll('.confidence .conf').forEach((fs) => {
    const u = fs.dataset.unit;
    if (conf[u]) fs.querySelector(`input[value="${conf[u]}"]`).checked = true;
    fs.addEventListener('change', (e) => { conf[u] = Number(e.target.value); save(); });
    if (alreadyDone) fs.querySelectorAll('input').forEach((i) => { i.disabled = true; });
  });

  $('#finish').addEventListener('click', () => {
    const p = store.getProfile();
    const now = new Date().toISOString();
    const reviewUnits = new Set((content.reviews || []).map((rv) => rv.unitId));
    const attempts = tasks.map(({ t }) => ({
      studentId: p.studentId, dayNumber: n, taskId: t.taskId, mode: 'web', response: results[t.taskId].response,
      score: results[t.taskId].score, maxScore: t.marks, markedBy: results[t.taskId].markedBy, topicCodes: t.topicCodes,
      unitId: t.unitId, isReview: Boolean(t.reviewOf) || reviewUnits.has(t.unitId), recordedAt: now,
    }));
    const blockScores = blocks.map((b) => ({ blockId: b.blockId, score: b.tasks.reduce((s, t) => s + results[t.taskId].score, 0), maxScore: b.tasks.reduce((s, t) => s + t.marks, 0) }));
    const total = blockScores.reduce((s, b) => s + b.score, 0);
    const max = blockScores.reduce((s, b) => s + b.maxScore, 0);
    const completion = {
      studentId: p.studentId, dayNumber: n, mode: 'web', completed: true, totalScore: total, maxScore: max,
      blockScores, confidence: Object.entries(conf).map(([unitId, rating]) => ({ unitId, rating })),
      source: 'web-session', enteredBy: 'student', recordedAt: now,
    };
    store.saveWebSession(n, { ...completion, _draft: { results, conf } }, attempts);
    $('#finish').disabled = true;
    $('#finish-msg').innerHTML = `Saved. You scored <strong>${total} out of ${max}</strong>. ${store.syncEnabled() ? '' : 'Your progress is saved on this device.'} <a href="#/">Back to today</a>`;
    $('#finish-msg').className = 'status ok';
  });
  update();
  if (alreadyDone) tasks.forEach(({ t }) => lock(document.getElementById(t.taskId)));
}

function showFeedback(el, t, r, fb, btn, results, save, update) {
  if (t.type === 'selfAssessed') return showSelfMark(el, t, r, fb, btn, results, save, update);
  lock(el);
  btn.hidden = true;
  let h = `<p class="verdict ${r.correct ? 'ok' : r.score ? 'part' : 'no'}">${r.correct ? 'Correct' : r.score ? 'Partly right' : 'Not quite'}: ${r.score} out of ${t.marks}</p>`;
  if (t.type === 'mcq' && !r.correct) {
    const wrong = r.response.map((id) => t.options.find((o) => o.id === id)).filter((o) => o && !t.answer.includes(o.id) && o.misconception);
    wrong.forEach((o) => { h += `<p class="why">${o.id}: ${rich(o.misconception)}</p>`; });
    h += `<p>The answer is ${t.answer.map((id) => `<strong>${id}</strong>`).join(' and ')}.</p>`;
  }
  if (t.type === 'cloze') {
    r.detail?.forEach((d) => { const g = el.querySelector(`.gap[data-gap="${d.gap}"]`); g.classList.add(d.ok ? 'is-ok' : 'is-no'); });
    if (!r.correct) h += `<p>Answers: ${t.gaps.map((g) => `(${g.gap}) <strong>${esc(g.accept[0])}</strong>`).join(', ')}</p>`;
  }
  if (t.type === 'match') {
    r.detail?.forEach((d) => el.querySelector(`select[data-left="${d.left}"]`).classList.add(d.ok ? 'is-ok' : 'is-no'));
    if (!r.correct) h += `<ul>${t.pairs.map(([l, rr]) => `<li>${rich(t.left.find((x) => x.id === l).text)}: <strong>${rich(t.right.find((x) => x.id === rr).text)}</strong></li>`).join('')}</ul>`;
  }
  if (t.type === 'numeric') {
    if (r.detail?.reason === 'sig-figs') h += `<p>Right value, but give it to ${t.sigFigs} significant figures.</p>`;
    if (!r.correct) h += `<p>The answer is <strong>${t.answer}${t.unit ? ' ' + esc(t.unit) : ''}</strong>.</p>`;
    if (t.method?.length) {
      if (!r.correct && !r.final) {
        h += `<div class="method"><p>Tick any steps you got right in your working. Each is worth the marks shown.</p>${t.method.map((m, i) => `<label class="tick"><input type="checkbox" value="${i}"> ${rich(m.step)} <span class="marks">[${m.marks}]</span></label>`).join('')}<button class="btn small confirm" type="button">Done</button></div>`;
      } else {
        h += `<details><summary>Worked method</summary><ol>${t.method.map((m) => `<li>${rich(m.step)}</li>`).join('')}</ol></details>`;
      }
    }
  }
  if (t.explanation) h += `<p class="explain">${rich(t.explanation)}</p>`;
  fb.innerHTML = h;
  const confirm = $('.confirm', fb);
  if (confirm) {
    confirm.addEventListener('click', () => {
      const claimed = [...fb.querySelectorAll('.method input:checked')].reduce((s, i) => s + t.method[Number(i.value)].marks, 0);
      const s = Math.min(t.marks - 1, claimed);
      results[t.taskId] = { ...r, score: s, markedBy: s ? 'self' : 'auto', final: true };
      save();
      showFeedback(el, t, results[t.taskId], fb, btn, results, save, update);
      update();
    });
  }
}

function showSelfMark(el, t, r, fb, btn, results, save, update) {
  btn.hidden = true;
  $('textarea', el).readOnly = true;
  const ms = t.markScheme;
  let h = '<div class="markscheme"><h3>Mark scheme</h3>';
  if (ms.style === 'levels') {
    h += `<p>Read the levels and choose the mark that best fits your answer.</p>${ms.levels.map((l) => `<p><strong>Level ${l.level} (${l.minMarks} to ${l.maxMarks} marks):</strong> ${rich(l.descriptor)}</p>`).join('')}
      <label for="${t.taskId}-lv">Your mark</label><select id="${t.taskId}-lv" class="lv">${Array.from({ length: t.marks + 1 }, (_, i) => `<option ${r.response?.level == i ? 'selected' : ''}>${i}</option>`).join('')}</select>`;
  } else {
    h += `<p>Tick each point your answer makes.</p>${ms.points.map((p, i) => `<label class="tick"><input type="checkbox" value="${i}" ${r.response?.points?.includes(i) ? 'checked' : ''}> ${rich(p.text)} <span class="marks">[${p.marks}]</span>${p.required ? ' <em>(needed for full marks)</em>' : ''}</label>`).join('')}`;
  }
  if (ms.doNotAccept?.length) h += `<p class="dna"><strong>Do not accept:</strong> ${ms.doNotAccept.map(esc).join('; ')}</p>`;
  if (ms.modelAnswer) h += `<details><summary>Model answer</summary>${para(ms.modelAnswer)}</details>`;
  h += `${r.final ? '' : '<button class="btn small confirm" type="button">Save my mark</button>'}</div>`;
  if (r.final) h += `<p class="verdict ${r.correct ? 'ok' : r.score ? 'part' : 'no'}">You gave yourself ${r.score} out of ${t.marks}.</p>`;
  if (t.explanation) h += `<p class="explain">${rich(t.explanation)}</p>`;
  fb.innerHTML = h;
  if (r.final) { fb.querySelectorAll('input, select').forEach((i) => { i.disabled = true; }); return; }
  $('.confirm', fb).addEventListener('click', () => {
    const response = { ...r.response };
    if (ms.style === 'levels') response.level = Number($('.lv', fb).value);
    else response.points = [...fb.querySelectorAll('.tick input:checked')].map((i) => Number(i.value));
    const m = mark(t, response);
    results[t.taskId] = { response, ...m, markedBy: 'self', final: true };
    save();
    showSelfMark(el, t, results[t.taskId], fb, btn, results, save, update);
    update();
  });
}

// ---------- settings ----------
function renderSettings() {
  const s = store.getSettings();
  const p = store.getProfile();
  const radio = (name, val, label) => `<label class="pill"><input type="radio" name="${name}" value="${val}" ${(s[name] || defaults[name]) === val ? 'checked' : ''}> ${label}</label>`;
  const defaults = { font: 'standard', size: 'm', tint: 'none', theme: 'auto' };
  main.innerHTML = `
  <section class="card narrow"><h1>Settings</h1>
    <form id="prefs">
      <fieldset class="choice-row"><legend>Font</legend>${radio('font', 'standard', 'Standard')}${radio('font', 'easy', 'Easy-read (wider spacing)')}</fieldset>
      <fieldset class="choice-row"><legend>Text size</legend>${radio('size', 'm', 'Normal')}${radio('size', 'l', 'Large')}${radio('size', 'xl', 'Extra large')}</fieldset>
      <fieldset class="choice-row"><legend>Background tint</legend>${radio('tint', 'none', 'None')}${radio('tint', 'cream', 'Cream')}${radio('tint', 'blue', 'Blue')}${radio('tint', 'green', 'Green')}</fieldset>
      ${window.SST_THEME ? '' : `<fieldset class="choice-row"><legend>Theme</legend>${radio('theme', 'auto', 'Match my device')}${radio('theme', 'light', 'Light')}${radio('theme', 'dark', 'Dark')}</fieldset>`}
    </form>
  </section>
  ${p ? `<section class="card narrow"><h2>Your details</h2><p>Code <strong>${esc(p.studentId)}</strong> · class ${esc(p.classId)} · ${esc(isSeparate(p.tier) ? 'Separate sciences: ' + tierLabel(p.tier) : 'Combined Science, ' + tierWord(p.tier))}</p>
    <p><button class="btn" id="edit-profile" type="button">Change details, course or tier</button></p>
    <h2>Your saved work</h2>
    <p class="help">${store.syncEnabled() ? `Your work is sent to school automatically. ${store.pendingCount() ? `${store.pendingCount()} items are waiting to send.` : 'Everything has been sent.'}` : 'Your work is saved in this browser only. If your teacher asks, download it and hand it in on Teams or OneDrive.'}</p>
    <p><button class="btn" id="export" type="button">Download my progress</button></p>
    <details class="danger"><summary>Clear this device</summary><p>This removes your code and all saved work from this browser. Download your progress first.</p><button class="btn" id="reset" type="button">Clear everything</button></details>
  </section>` : ''}`;
  $('#prefs').addEventListener('change', (e) => { store.setSetting(e.target.name, e.target.value); applySettings(); });
  $('#edit-profile')?.addEventListener('click', () => renderSetup(true));
  $('#export')?.addEventListener('click', () => {
    const blob = new Blob([store.exportJson()], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `science-100-${p.studentId}.json` });
    document.body.append(a); a.click(); a.remove();
  });
  $('#reset')?.addEventListener('click', () => { store.resetAll(); location.hash = '#/'; route(); });
}

// ---------- start ----------
readClassLink();
applySettings();
applyBrand(SCHOOL);
loadData().then((d) => { D = d; route(); store.flush(); }).catch((e) => {
  main.innerHTML = `<section class="card"><h1>Something went wrong</h1><p>${esc(e.message)}</p><p class="help">If you opened this file straight from a folder, it needs to be on a web server instead (see README).</p></section>`;
});
