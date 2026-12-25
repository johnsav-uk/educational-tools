// A-Level Chemistry Revision: the student app. Ported from 100 Days of
// Science (revision/js/app.js): the question rendering and marking screens are
// the same; the calendar, the spaced warm-up and the taught gating are new.
import {
  loadData, esc, rich, para, fmtDate, todayIso, BLOCK_LABEL, stimulusHtml, clozeParts,
  mark, isAutoMarked, minutesFor, topCode, leadHtml,
} from './core.js';
import { dayInfo, nextSession, dateOfSession, dueSessions, warmup, streak, available } from './plan.js';
import * as store from './store.js';
import { SCHOOL } from '../config.js';
import { applyBrand } from './brand.js';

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
  if (window.SST_THEME) delete root.dataset.theme;
  else if (s.theme && s.theme !== 'auto') root.dataset.theme = s.theme; else delete root.dataset.theme;
}

// ---------- status of a session ----------
const sessionDays = () => D.calendar.days.filter((d) => d.n != null);
function status(d) {
  const c = store.getCompletion(d.n);
  if (c?.completed) return 'done-web';
  if (c) return 'part';
  if (d.kind !== 'study') return 'catch-up';
  if (d.date > todayIso()) return 'future';
  return 'missed';
}
const STATUS_LABEL = { 'done-web': 'Done', part: 'Started', 'catch-up': 'Optional', future: 'Coming up', missed: 'Not done yet' };
const KIND_LINE = {
  rest: 'Rest day. No session today: switch off.',
  holiday: 'Holiday. Anything you do now is catch-up and never counts against you.',
  mock: 'Mock exams. No session is due: concentrate on your exams.',
  exam: 'Exam day. Good luck!',
};

// ---------- routing ----------
async function route() {
  const profile = store.getProfile();
  const [, view, arg] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  if (!profile && view !== 'settings') return renderSignIn();
  if (view === 's') return renderSession(Number(arg));
  if (view === 'settings') return renderSettings();
  if (view === 'all') return renderAll();
  return renderHome();
}
window.addEventListener('hashchange', route);

// ---------- sign in ----------
function renderSignIn() {
  main.innerHTML = `
  <section class="card narrow">
    <h1>A-Level Chemistry Revision</h1>
    <p>Sign in with the code your teacher gave you. Don't type your name: the code keeps your work private.</p>
    <form id="signin" novalidate>
      <label for="code">Student code</label>
      <input id="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" aria-describedby="code-help" required>
      <p id="code-help" class="help">6 to 12 letters and numbers, for example K7Q2MX.</p>
      <p id="signin-err" class="error" role="alert"></p>
      <button class="btn primary" type="submit">Start</button>
    </form>
  </section>`;
  $('#signin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    const r = await store.signIn(e.target.code.value);
    btn.disabled = false;
    const msg = {
      format: 'Your code should be 6 to 12 letters and numbers.',
      unknown: 'That code is not on the list for this course. Check it with your teacher.',
      offline: 'You seem to be offline. Connect once to sign in; after that the app works offline.',
      server: 'The school server did not answer. Try again in a minute.',
    };
    if (!r.ok) { $('#signin-err').textContent = msg[r.reason]; return; }
    location.hash = '#/';
    route();
  });
}

// ---------- home ----------
function renderHome() {
  const today = todayIso();
  const info = dayInfo(today, D.calendar);
  const n = info.n ?? nextSession(today, D.calendar) ?? sessionDays()[0].n;
  const day = sessionDays().find((d) => d.n === n);
  const s = D.byNumber[n];
  const due = dueSessions(today, D.calendar);
  const doneNums = Object.entries(store.allCompletions()).filter(([, c]) => c.completed).map(([k]) => Number(k));
  const done = due.filter((x) => doneNums.includes(x)).length;
  const missed = due.filter((x) => !doneNums.includes(x) && x !== info.n).slice(-5);
  const lead = info.kind === 'before' ? `First session: ${fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}`
    : info.n === n && info.kind === 'study' ? 'Today' : info.n === n ? 'Optional today' : `Next session: ${fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'short' })}`;
  const papers = D.map.exams.filter((e) => e.paper !== 'contingency' && e.date >= today);
  main.innerHTML = `
  ${KIND_LINE[info.kind] ? `<p class="status">${KIND_LINE[info.kind]}</p>` : ''}
  <section class="card today">
    <p class="eyebrow">${esc(lead)}</p>
    <h1>Session ${n}${s ? `: ${esc(s.title)}` : ''}</h1>
    <p class="meta">${s ? `About ${minutesFor(s) + 5} minutes · ${esc(stageTitle(day.stage))}` : 'The questions for this session are not ready yet.'}</p>
    <div class="actions">
      ${s ? `<a class="btn primary" href="#/s/${n}">${store.getCompletion(n)?.completed ? 'Look back at this session' : 'Start'}</a>` : ''}
      <a class="btn" href="print.html?from=${n}&to=${n}" target="_blank" rel="noopener">Print this session</a>
    </div>
  </section>
  <section class="card">
    <h2>How you're doing</h2>
    <div class="tiles">
      <div class="tile"><span class="t-label">Sessions done</span><span class="t-val">${done} of ${due.length}</span></div>
      <div class="tile"><span class="t-label">Streak</span><span class="t-val">${streak(doneNums, today, D.calendar)}</span></div>
      ${papers.map((p) => `<div class="tile"><span class="t-label">${esc(p.paper.replace('7405/', 'Paper '))} in</span><span class="t-val">${Math.max(0, Math.round((Date.parse(p.date) - Date.parse(today)) / 864e5))} days</span></div>`).join('')}
    </div>
    ${missed.length ? `<p class="meta">To catch up: ${missed.map((x) => `<a href="#/s/${x}">session ${x}</a>`).join(', ')}.</p>` : ''}
    <p class="meta"><a href="#/all">See every session</a>${store.syncEnabled() && store.pendingCount() ? ` · ${store.pendingCount()} answers waiting to send` : ''}</p>
  </section>`;
}
const stageTitle = (id) => D.calendar.stages.find((s) => s.id === id)?.title || '';

// ---------- all sessions ----------
function renderAll() {
  const byStage = {};
  sessionDays().forEach((d) => (byStage[d.stage] ||= []).push(d));
  main.innerHTML = `
  <section class="card"><h1>All sessions</h1>
  <p class="help">Five sessions a week, Sunday to Thursday. Friday and Saturday are rest days. Holiday sessions are optional and never count against you.</p>
  ${Object.entries(byStage).map(([st, ds]) => `
    <h2 class="wk-h">${esc(stageTitle(st))} <span class="meta">from ${fmtDate(ds[0].date)}</span></h2>
    <ol class="daylist">${ds.map((d) => `<li class="st-${status(d)}"><a href="#/s/${d.n}"><span class="dl-num">Session ${d.n}</span><span class="dl-title">${esc(D.byNumber[d.n]?.title || 'Not ready yet')}</span><span class="dl-date">${fmtDate(d.date)}</span><span class="dl-st">${STATUS_LABEL[status(d)]}</span></a></li>`).join('')}</ol>`).join('')}
  </section>
  <p><a class="btn" href="print.html" target="_blank" rel="noopener">Print packs</a></p>`;
}

// ---------- a session ----------
// The warm-up is chosen when the session is first opened and kept in the
// draft, so it does not change on reload.
// Warm-up pool: the bank, plus every session question this student has
// already answered, so session content comes back at expanding gaps too.
function warmupPool() {
  const inBank = new Set(D.bank.items.map((t) => t.taskId));
  const answered = Object.keys(store.getHistory()).filter((id) => !inBank.has(id)).map((id) => D.tasks[id]).filter(Boolean);
  return [...D.bank.items, ...answered];
}
function warmupBlock(n, s, draft) {
  const ids = draft.warmup || warmup({
    history: store.getHistory(), bank: warmupPool(), sections: D.sections, taught: store.getTaught(), map: D.map,
    iso: todayIso(), n: 8, exclude: s.blocks.flatMap((b) => b.tasks.map((t) => t.taskId)),
  });
  draft.warmup = ids;
  const tasks = ids.map((id) => D.tasks[id]).filter(Boolean);
  return tasks.length ? { blockId: `S${n}-warm`, kind: 'warmup', title: 'Warm-up: questions from earlier', minutes: 5, instructions: 'Quick recall from earlier sessions. Answer from memory, then check.', tasks } : null;
}

function renderSession(n) {
  const day = sessionDays().find((d) => d.n === n);
  const s = D.byNumber[n];
  if (!day) { location.hash = '#/'; return; }
  if (!s) {
    main.innerHTML = `<section class="card"><p class="eyebrow">Session ${n} · ${fmtDate(day.date)}</p><h1>Not ready yet</h1><p>The questions for this session are being written. Check back soon, or ask your teacher for the paper pack.</p><p><a href="#/">Back</a></p></section>`;
    return;
  }
  const done = store.getCompletion(n);
  const draft = done?.completed ? done._draft || {} : store.getDraft(n);
  // Never show content from a section that has not been taught yet.
  const taught = store.getTaught();
  const blocks = [warmupBlock(n, s, draft), ...s.blocks]
    .filter(Boolean)
    .map((b) => ({ ...b, tasks: b.tasks.filter((t) => t.specCodes.every((c) => available(c, taught, day.date > todayIso() ? day.date : todayIso(), D.map))) }))
    .filter((b) => b.tasks.length);
  if (!done?.completed) store.saveDraft(n, draft);
  const total = blocks.reduce((m, b) => m + (b.minutes || 0), 0);
  main.innerHTML = `
  <article class="session" data-session="${n}">
    <header class="card">
      <p class="eyebrow">Session ${n} · ${fmtDate(day.date)} · about ${total} minutes${day.kind !== 'study' ? ' · optional' : ''}</p>
      <h1>${esc(s.title)}</h1>
      ${s.intro ? para(s.intro) : ''}
      ${s.paper ? `<p><a href="print.html?paper=${encodeURIComponent(s.paper.id)}">Print the whole of ${esc(s.paper.title)}</a> to sit it in one go.</p>` : ''}
      <p class="meta">${s.specCodes.map((c) => `<span class="spec-chip">${esc(c)} ${esc(D.sections[c]?.title || '')}</span>`).join(' ')}</p>
      ${done?.completed ? `<p class="status ok">You finished this session: ${done.totalScore} out of ${done.maxScore}.</p>` : ''}
    </header>
    ${(() => { let k = 0; return blocks.map((b) => { const h = blockHtml(b, k); k += b.tasks.length; return h; }).join(''); })()}
    <section class="card finish">
      <p id="progress" class="meta" aria-live="polite"></p>
      <button id="finish" class="btn primary" type="button" disabled>Finish session ${n}</button>
      <p id="finish-msg" class="status" role="status"></p>
    </section>
  </article>`;
  bindSession(n, day, blocks, draft, Boolean(done?.completed));
}

function blockHtml(b, start = 0) {
  return `
  <section class="card block block-${b.kind}" aria-labelledby="${b.blockId}-h">
    <p class="eyebrow">${BLOCK_LABEL[b.kind] || ''} · ${b.minutes} min</p>
    <h2 id="${b.blockId}-h">${esc(b.title)}</h2>
    ${b.instructions ? para(b.instructions) : ''}
    ${b.tasks.map((t, i) => taskHtml(t, start + i + 1, b.tasks[i - 1])).join('')}
  </section>`;
}
function taskHtml(t, num, prev) {
  const id = t.taskId;
  const marks = `<span class="marks">[${t.marks} mark${t.marks > 1 ? 's' : ''}]</span>`;
  const hint = t.hint ? `<details class="hint"><summary>Show a hint</summary>${para(t.hint)}</details>` : '';
  const head = `${leadHtml(t, prev)}<div class="q-head"><span class="q-num">${esc(t.paperRef || String(num))}</span><div class="q-prompt" id="${id}-p">${para(t.prompt)}</div>${marks}</div>${stimulusHtml(t.stimulus)}${hint}`;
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

function bindSession(n, day, blocks, draft, alreadyDone) {
  const tasks = blocks.flatMap((b) => b.tasks.map((t) => ({ t, b })));
  const results = draft.results || {};
  const started = draft.startedAt || new Date().toISOString();
  const save = () => { if (!alreadyDone) store.saveDraft(n, { ...draft, results, startedAt: started }); };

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
        results[t.taskId] = { response, ...m, markedBy: 'auto', final: t.type !== 'numeric' || m.correct || !t.method?.length, at: new Date().toISOString() };
      } else {
        results[t.taskId] = { response, score: 0, max: t.marks, markedBy: 'self', final: false };
      }
      save();
      showFeedback(el, t, results[t.taskId], fb, btn, results, save, update);
      update();
    });
  }

  $('#finish').addEventListener('click', async () => {
    const now = new Date().toISOString();
    const attempts = tasks.map(({ t }) => ({
      sessionId: `S${String(n).padStart(3, '0')}`, taskId: t.taskId, specCode: t.specCodes[0], type: t.type,
      marking: results[t.taskId].markedBy === 'self' ? 'self' : 'auto', score: results[t.taskId].score, maxScore: t.marks,
      practicalId: t.practicalId ?? null, mathsStrand: t.mathsStrand ?? null, paperRef: t.paperRef ?? null,
      answeredAt: results[t.taskId].at || now,
    }));
    const total = attempts.reduce((s, a) => s + a.score, 0);
    const max = attempts.reduce((s, a) => s + a.maxScore, 0);
    const completion = {
      sessionId: `S${String(n).padStart(3, '0')}`, plannedDay: day.date, startedAt: started, completedAt: now,
      itemsTotal: tasks.length, itemsDone: tasks.length, completed: true, totalScore: total, maxScore: max,
      _draft: { ...draft, results },
    };
    $('#finish').disabled = true;
    $('#finish-msg').className = 'status ok';
    $('#finish-msg').innerHTML = `Saved. You scored <strong>${total} out of ${max}</strong>. <a href="#/">Back to today</a>`;
    const sent = await store.saveSession(n, completion, attempts);
    if (store.syncEnabled() && !sent) $('#finish-msg').insertAdjacentHTML('beforeend', ' <span class="meta">Saved on this device; it will send to school next time you are online.</span>');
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
  const defaults = { font: 'standard', size: 'm', tint: 'none', theme: 'auto' };
  const radio = (name, val, label) => `<label class="pill"><input type="radio" name="${name}" value="${val}" ${(s[name] || defaults[name]) === val ? 'checked' : ''}> ${label}</label>`;
  main.innerHTML = `
  <section class="card narrow"><h1>Settings</h1>
    <form id="prefs">
      <fieldset class="choice-row"><legend>Font</legend>${radio('font', 'standard', 'Standard')}${radio('font', 'dyslexic', 'Dyslexia-friendly (OpenDyslexic)')}${radio('font', 'easy', 'Easy-read (wider spacing)')}</fieldset>
      <fieldset class="choice-row"><legend>Text size</legend>${radio('size', 'm', 'Normal')}${radio('size', 'l', 'Large')}${radio('size', 'xl', 'Extra large')}</fieldset>
      <fieldset class="choice-row"><legend>Background tint</legend>${radio('tint', 'none', 'None')}${radio('tint', 'cream', 'Cream')}${radio('tint', 'blue', 'Blue')}${radio('tint', 'green', 'Green')}</fieldset>
      ${window.SST_THEME ? '' : `<fieldset class="choice-row"><legend>Theme</legend>${radio('theme', 'auto', 'Match my device')}${radio('theme', 'light', 'Light')}${radio('theme', 'dark', 'Dark')}</fieldset>`}
    </form>
  </section>
  ${p ? `<section class="card narrow"><h2>Your code</h2><p>Signed in as <strong>${esc(p.code)}</strong>.</p>
    <h2>Your saved work</h2>
    <p class="help">${store.syncEnabled() ? `Your work is sent to school automatically. ${store.pendingCount() ? `${store.pendingCount()} items are waiting to send.` : 'Everything has been sent.'}` : 'Your work is saved in this browser only.'}</p>
    <p><button class="btn" id="export" type="button">Download my progress</button></p>
    <details class="danger"><summary>Sign out and clear this device</summary><p>This removes your code and all saved work from this browser.${store.pendingCount() ? ' Some answers have not been sent yet: download your progress first.' : ''}</p><button class="btn" id="reset" type="button">Clear everything</button></details>
  </section>` : ''}`;
  $('#prefs').addEventListener('change', (e) => { store.setSetting(e.target.name, e.target.value); applySettings(); store.saveSettingsRemote(); });
  $('#export')?.addEventListener('click', () => {
    const blob = new Blob([store.exportJson()], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `alevel-chem-${p.code}.json` });
    document.body.append(a); a.click(); a.remove();
  });
  $('#reset')?.addEventListener('click', () => { store.resetAll(); location.hash = '#/'; route(); });
}

// ---------- start ----------
applySettings();
applyBrand(SCHOOL);
loadData().then((d) => { D = d; route(); store.refresh(); }).catch((e) => {
  main.innerHTML = `<section class="card"><h1>Something went wrong</h1><p>${esc(e.message)}</p><p class="help">This page needs to be opened from the website, not from a file on your computer.</p></section>`;
});
