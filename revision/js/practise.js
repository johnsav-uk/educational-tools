// Practice tools: equation trainer, flashcards and virtual practicals.
// Everything is saved on this device only (store.getPractice / savePractice).

import { esc, rich, parseNumber, todayIso, subjTier, isSeparate } from './core.js';
import { CARDS } from './cards.js';
import * as store from './store.js';
import { EQUATIONS, forTier, subjectOf, makeQuestion, check, working, fmt } from './equations.js';
import { INTERNAL } from './links.js';
import { LABS } from './labs.js';
import { renderLabList, renderLab as runLab } from './lab.js';

const $ = (s, el = document) => el.querySelector(s);
const SUBJECT = { biology: 'Biology', chemistry: 'Chemistry', physics: 'Physics' };
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Register the trainer against every unit that has an equation, so days link to it.
for (const e of EQUATIONS) {
  (INTERNAL.byUnit[e.unit] ??= []).push({ title: 'Equation trainer', url: `#/equations/${e.subject || 'physics'}`, note: 'Endless calculation practice with worked answers.', tier: e.tier });
}

INTERNAL.any.push({ title: 'Flashcards', url: '#/flashcards', note: 'Key words for the topics you have reached, with the ones you miss coming back sooner.' });

for (const l of LABS) {
  (INTERNAL.byPractical[l.id] ??= []).push({ title: 'Virtual practical', url: `#/lab/${l.id}`, note: 'Order the method, take readings, plot the graph and answer exam-style questions.' });
}

let ctx; // { main, D, profile }
export function setContext(c) { ctx = c; }

// ---------- hub ----------
export function renderPractise() {
  const extra = window.PRACTICE_EXTRA || [];
  ctx.main.innerHTML = `<section class="card"><h1>Practise</h1>
    <p>Extra practice for any day. Nothing here counts towards your 100 days, so use it whenever you have five spare minutes.</p></section>
  <div class="hub">
    <a class="card hub-card" href="#/equations"><h2>Equation trainer</h2><p>Recall every equation you need, then use it: rearranging, unit conversions and worked answers.</p></a>
    <a class="card hub-card" href="#/flashcards"><h2>Flashcards</h2><p>Key words and definitions. Cards you get wrong, or topics you dropped marks on, come back sooner.</p></a>
    <a class="card hub-card" href="#/lab"><h2>Virtual practicals</h2><p>Run the required practicals on screen: method, readings, anomalies, graphs and exam-style questions.</p></a>
    ${extra.map((x) => `<a class="card hub-card" href="${x.url}"><h2>${esc(x.title)}</h2><p>${esc(x.note)}</p></a>`).join('')}
  </div>`;
}

// ---------- virtual practicals ----------
export function renderLab(arg) {
  const lab = LABS.find((l) => l.id === arg);
  const tier = ctx.profile?.tier || 'F';
  return lab ? runLab(ctx.main, lab, tier) : renderLabList(ctx.main, LABS, tier);
}

// ---------- equation trainer ----------
const eqStats = () => store.getPractice('eq');
function record(id, ok) {
  const s = eqStats(); const x = s[id] || { r: 0, w: 0 };
  ok ? x.r++ : x.w++; s[id] = x; store.savePractice('eq', s);
}
function choose(list) {
  const s = eqStats();
  const w = list.map((e) => { const x = s[e.id] || { r: 0, w: 0 }; return (x.w + 1) / (x.r + 1) + (x.r + x.w === 0 ? 1 : 0); });
  let t = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { t -= w[i]; if (t <= 0) return list[i]; }
  return list[list.length - 1];
}

export function renderEquations(arg) {
  const tier = ctx.profile.tier;
  let [subj, mode] = (arg || '').split(':');
  subj = subj || 'all'; mode = mode || 'calc';
  const pool = forTier(tier).filter((e) => subj === 'all' || subjectOf(e) === subj);
  const list = mode === 'recall' ? pool.filter((e) => e.recall) : pool;
  const chip = (v, label, cur, build) => `<a class="pill${v === cur ? ' on' : ''}" href="#/equations/${build(v)}" aria-current="${v === cur}">${label}</a>`;
  ctx.main.innerHTML = `<section class="card"><p class="eyebrow"><a href="#/practise">Practise</a></p><h1>Equation trainer</h1>
    <div class="chip-row" aria-label="Mode">${chip('calc', 'Calculate', mode, (v) => `${subj}:${v}`)}${chip('recall', 'Recall the equation', mode, (v) => `${subj}:${v}`)}</div>
    <div class="chip-row" aria-label="Subject">${['all', 'physics', 'chemistry', 'biology'].map((v) => chip(v, v === 'all' ? 'All' : SUBJECT[v], subj, (x) => `${x}:${mode}`)).join('')}</div>
    <p class="meta">Questions favour the equations you get wrong most.${pool.some((e) => e.tier === 'H') ? ' Higher-only equations are included.' : ''}</p></section>
    <section class="card" id="eq-q" aria-live="polite"></section>
    <section class="card"><h2>Your equations</h2><div id="eq-table"></div></section>`;
  const next = () => (mode === 'recall' ? recallQ(list) : calcQ(list, tier));
  ctx.next = next; ctx.pool = pool;
  next();
  table(pool);
}

function table(pool) {
  const s = eqStats();
  $('#eq-table').innerHTML = `<table class="eq-table"><thead><tr><th scope="col">Equation</th><th scope="col">Right</th><th scope="col">Wrong</th></tr></thead><tbody>
  ${pool.map((e) => { const x = s[e.id] || { r: 0, w: 0 }; return `<tr><th scope="row">${esc(e.words)}${e.recall ? '' : ' <span class="tag">on the sheet</span>'}${e.tier === 'H' ? ' <span class="tag">Higher</span>' : ''}</th><td>${x.r}</td><td>${x.w}</td></tr>`; }).join('')}</tbody></table>`;
}

function calcQ(list, tier) {
  const eq = choose(list);
  const q = makeQuestion(eq, tier);
  const names = q.given.map((g) => `the ${eq.v[g.k].name} is ${fmt(g.val)} ${g.unit}`.trim());
  const asked = eq.v[q.unknown];
  const box = $('#eq-q');
  box.innerHTML = `<p class="eyebrow">${SUBJECT[subjectOf(eq)]}${eq.recall ? ' · learn this one' : ' · given on the equation sheet'}</p>
    <p class="q">Calculate the ${esc(asked.name)} when ${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${names[names.length - 1]}.</p>
    ${eq.recall ? `<details class="hint"><summary>Show the equation</summary><p>${esc(eq.words)}</p></details>` : `<p class="hint-open">${esc(eq.words)}</p>`}
    <form id="eq-form" class="answer-row"><label for="eq-ans">Answer${q.unit ? ` in ${esc(q.unit)}` : ''}</label>
      <span><input id="eq-ans" inputmode="decimal" autocomplete="off" required> <span class="unit">${esc(q.unit)}</span></span>
      <button class="btn primary" type="submit">Check</button></form>
    <div id="eq-fb"></div>`;
  $('#eq-ans').focus();
  $('#eq-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseNumber($('#eq-ans').value);
    const res = check(q, v);
    if (res.hint === 'Type a number.') { $('#eq-fb').innerHTML = `<p class="status error">${res.hint}</p>`; return; }
    record(eq.id, res.ok);
    $('#eq-ans').readOnly = true; e.target.querySelector('button').hidden = true;
    $('#eq-fb').innerHTML = `<p class="verdict ${res.ok ? 'ok' : 'no'}">${res.ok ? 'Correct' : esc(res.hint)}</p>
      <ol class="working">${working(q).map((l) => `<li>${esc(l)}</li>`).join('')}</ol>
      <button class="btn" id="eq-next" type="button">Next question</button>`;
    $('#eq-next').focus();
    $('#eq-next').addEventListener('click', () => { ctx.next(); });
    table(ctx.pool);
  });
}

function recallQ(list) {
  const eq = choose(list);
  const vars = Object.keys(eq.v);
  const box = $('#eq-q');
  let prompt; let right; let wrong;
  if (Math.random() < 0.7) {
    const k = vars[Math.floor(Math.random() * vars.length)];
    right = eq.steps[k] && !/then/.test(eq.steps[k]) ? eq.steps[k] : eq.show;
    const correct = new Set(Object.values(eq.steps).concat(eq.show));
    const swap = (s) => s.replace(/[×÷]/g, (c) => (c === '×' ? '÷' : '×'));
    const flip = (s) => s.replace(/^(\S+) = (\S+) ÷ (.+)$/, '$1 = $3 ÷ $2');
    wrong = shuffle([...new Set(Object.values(eq.steps).flatMap((s) => [swap(s), flip(s)]))].filter((s) => !correct.has(s) && !/then/.test(s))).slice(0, 2);
    const other = shuffle(EQUATIONS.filter((e) => e.id !== eq.id && subjectOf(e) === subjectOf(eq)))[0];
    if (other) wrong.push(other.show);
    prompt = `Which equation is correct for <strong>${esc(eq.v[k].name)}</strong>? <span class="meta">(${esc(eq.words)})</span>`;
    if (Math.random() < 0.5) prompt = `Which of these is a correct way to write the equation linking ${vars.map((v) => esc(eq.v[v].name)).join(', ')}?`;
  } else {
    const ks = vars.filter((v) => eq.v[v].unit && eq.v[v].unit !== '×' && eq.v[v].unit !== '%');
    const k = ks[Math.floor(Math.random() * ks.length)] || vars[0];
    right = eq.v[k].unit || 'no unit';
    const units = [...new Set(EQUATIONS.flatMap((e) => Object.values(e.v).map((x) => x.unit)).filter((u) => u && u !== right && u !== '×'))];
    wrong = shuffle(units).slice(0, 3);
    prompt = `What is the unit of <strong>${esc(eq.v[k].name)}</strong>?`;
  }
  const opts = shuffle([right, ...wrong.slice(0, 3)]);
  box.innerHTML = `<p class="eyebrow">${SUBJECT[subjectOf(eq)]} · recall</p><p class="q">${prompt}</p>
    <div class="recall-opts">${opts.map((o, i) => `<button class="opt-btn" type="button" data-i="${i}">${esc(o)}</button>`).join('')}</div><div id="eq-fb"></div>`;
  box.querySelectorAll('.opt-btn').forEach((b) => b.addEventListener('click', () => {
    const ok = opts[Number(b.dataset.i)] === right;
    record(eq.id, ok);
    box.querySelectorAll('.opt-btn').forEach((x) => { x.disabled = true; if (opts[Number(x.dataset.i)] === right) x.classList.add('right'); });
    if (!ok) b.classList.add('wrong');
    $('#eq-fb').innerHTML = `<p class="verdict ${ok ? 'ok' : 'no'}">${ok ? 'Correct' : `The answer is ${esc(right)}`}</p><p class="meta">${esc(eq.words)}${eq.recall ? '' : ' (given on the equation sheet)'}</p>
      <button class="btn" id="eq-next" type="button">Next question</button>`;
    $('#eq-next').focus();
    $('#eq-next').addEventListener('click', () => ctx.next());
    table(ctx.pool);
  }));
}


// ---------- flashcards ----------
// Leitner boxes: a card you know moves up a box and comes back later; a card
// you miss goes back to box 0 and comes back in this session. Topics where you
// dropped marks in your daily sessions (last 21 days) come first.

const GAP = [0, 1, 3, 7, 14, 30]; // days until a card in each box is due again
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

function weakUnits() {
  const since = addDays(todayIso(), -21);
  const lost = {};
  Object.values(store.allAttempts()).flat().forEach((a) => {
    if (a && a.unitId && (a.recordedAt || '').slice(0, 10) >= since && a.score < a.maxScore) lost[a.unitId] = (lost[a.unitId] || 0) + (a.maxScore - a.score);
  });
  return lost;
}
function reachedUnits() {
  const t = todayIso();
  return new Set(ctx.D.map.days.filter((d) => d.date <= t).flatMap((d) => [...d.focusUnits, ...(d.reviews || []).map((r) => r.unitId)]));
}

export function renderFlashcards(arg) {
  const tier = ctx.profile.tier;
  let [subj, scopeArg] = (arg || '').split(':');
  subj = subj || 'all';
  const reached = reachedUnits();
  const scope = scopeArg || (reached.size ? 'reached' : 'all');
  const unitsOf = (s) => Object.values(ctx.D.units).filter((u) => s === 'all' || u.subject === s).map((u) => u.unitId);
  const allowed = new Set(unitsOf(subj).filter((u) => scope === 'all' || reached.has(u)));
  const pool = CARDS.filter((c) => allowed.has(c.unit) && (!c.h || subjTier(tier, c.unit) === 'H'));
  const st = store.getPractice('cards'); const today = todayIso(); const weak = weakUnits();
  const due = pool.filter((c) => st[c.id] && st[c.id].due <= today);
  const fresh = pool.filter((c) => !st[c.id]);
  const byWeak = (a, b) => (weak[b.unit] || 0) - (weak[a.unit] || 0) || a.n - b.n;
  const session = [...due.sort(byWeak), ...fresh.sort(byWeak).slice(0, Math.max(0, 15 - due.length))].slice(0, 20);
  const known = pool.filter((c) => (st[c.id]?.box || 0) >= 3).length;
  const chip = (v, label, cur, build) => `<a class="pill${v === cur ? ' on' : ''}" href="#/flashcards/${build(v)}" aria-current="${v === cur}">${label}</a>`;
  ctx.main.innerHTML = `<section class="card"><p class="eyebrow"><a href="#/practise">Practise</a></p><h1>Flashcards</h1>
    <div class="chip-row" aria-label="Subject">${['all', 'biology', 'chemistry', 'physics'].map((v) => chip(v, v === 'all' ? 'All' : SUBJECT[v], subj, (x) => `${x}:${scope}`)).join('')}</div>
    <div class="chip-row" aria-label="Topics">${chip('reached', 'Topics so far', scope, (x) => `${subj}:${x}`)}${chip('all', 'All topics', scope, (x) => `${subj}:${x}`)}</div>
    <p class="meta">${pool.length} cards here. You know ${known} well. ${due.length} due today.${Object.keys(weak).length ? ' Topics you dropped marks on recently come first.' : ''}</p></section>
    <section class="card flash" id="fc" aria-live="polite"></section>`;
  if (!pool.length) { $('#fc').innerHTML = '<p>No topics reached yet in this subject. Choose <strong>All topics</strong> to look ahead.</p>'; return; }
  if (!session.length) { $('#fc').innerHTML = '<p>Nothing due today. Well done. Come back tomorrow, or choose another subject.</p>'; return; }
  runCards(session, st);
}

function runCards(queue, st) {
  const box = $('#fc'); let i = 0; let right = 0; const missed = new Set(); const total = queue.length;
  const show = () => {
    if (i >= queue.length) {
      box.innerHTML = `<h2>Done</h2><p>You knew ${right} of ${total} first time.${missed.size ? ` These come back tomorrow: ${[...missed].map((c) => esc(c.term)).join(', ')}.` : ''}</p>
        <p><a class="btn primary" href="#/practise">Back to Practise</a> <button class="btn" id="fc-again" type="button">Another set</button></p>`;
      $('#fc-again').addEventListener('click', () => renderFlashcards((location.hash.split('/')[2]) || ''));
      return;
    }
    const c = queue[i]; const reverse = Math.random() < 0.3;
    const unit = ctx.D.units[c.unit];
    box.innerHTML = `<p class="eyebrow">${SUBJECT[unit.subject]} · ${esc(unit.title)} · card ${Math.min(i + 1, total)} of ${total}${c.h ? ' · Higher' : ''}</p>
      <p class="fc-front">${reverse ? `Which key word means: <span>${rich(c.def)}</span>` : `What does <strong>${esc(c.term)}</strong> mean?`}</p>
      <p class="meta">Say or write your answer first, then check.</p>
      <button class="btn primary" id="fc-show" type="button">Show answer</button>
      <div id="fc-back" hidden><p class="fc-answer">${reverse ? `<strong>${esc(c.term)}</strong>` : rich(c.def)}</p>
        <div class="fc-rate"><button class="btn" id="fc-no" type="button">Not yet</button><button class="btn primary" id="fc-yes" type="button">Got it</button></div></div>`;
    $('#fc-show').focus();
    $('#fc-show').addEventListener('click', () => { $('#fc-show').hidden = true; $('#fc-back').hidden = false; $('#fc-yes').focus(); });
    const rate = (ok) => {
      const s = st[c.id] || { box: 0 };
      if (ok) { if (!missed.has(c)) right++; s.box = Math.min(5, (s.box || 0) + 1); s.due = addDays(todayIso(), GAP[s.box]); }
      else { s.box = 0; s.due = addDays(todayIso(), 1); if (!missed.has(c)) { missed.add(c); queue.push(c); } }
      st[c.id] = s; store.savePractice('cards', st); i++; show();
    };
    $('#fc-yes').addEventListener('click', () => rate(true));
    $('#fc-no').addEventListener('click', () => rate(false));
  };
  show();
}
