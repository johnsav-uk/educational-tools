// Print packs: a question booklet and a separate answers and mark scheme
// booklet for any run of sessions. Ported from revision/js/print.js.
// The answer booklet only prints from the Print button with its box ticked:
// a plain Ctrl+P never prints a mark scheme (see css/print.css).
import { loadData, esc, rich, para, fmtDate, stimulusHtml, clozeParts, answerText, minutesFor, leadHtml } from './core.js';
import { warmup } from './plan.js';
import { SCHOOL } from '../config.js';

const $ = (s) => document.querySelector(s);
const q = new URLSearchParams(location.search);
const form = $('#controls');
const out = $('#packs');

function lines(n) { return n ? `<div class="lines" style="--n:${n}" aria-hidden="true"></div>` : ''; }

function taskPaper(t, num, prev) {
  const head = `${leadHtml(t, prev)}<div class="q-head"><span class="q-num">${esc(t.paperRef || String(num))}</span><div class="q-prompt">${para(t.prompt)}</div><span class="marks">[${t.marks}]</span></div>${stimulusHtml(t.stimulus)}`;
  const hint = t.hint ? `<p class="hint"><strong>Hint:</strong> ${rich(t.hint)}</p>` : '';
  let body = '';
  if (t.type === 'mcq') {
    const multi = t.answer.length > 1;
    body = `${multi ? `<p class="help">Tick <strong>${t.answer.length}</strong> boxes.</p>` : '<p class="help">Tick <strong>one</strong> box.</p>'}<ul class="mcq">${t.options.map((o) => `<li><span class="box"></span><span class="opt-id">${o.id}</span><span>${rich(o.text)}</span></li>`).join('')}</ul>`;
  } else if (t.type === 'cloze') {
    body = `${t.wordBank ? `<p class="wordbank">${t.wordBank.map((w) => `<span>${esc(w)}</span>`).join('')}</p>` : ''}<p class="cloze">${clozeParts(t.text).map((p) => (typeof p === 'number' ? `<span class="blank">(${p})</span>` : rich(p))).join('')}</p>`;
  } else if (t.type === 'match') {
    body = `<div class="match"><ol class="left">${t.left.map((l) => `<li>${rich(l.text)}<span class="dot"></span></li>`).join('')}</ol><ol class="right">${t.right.map((r) => `<li><span class="dot"></span>${rich(r.text)}</li>`).join('')}</ol></div>`;
  } else if (t.type === 'numeric') {
    body = `${t.print?.workingBox !== false ? `<div class="working" style="height:${[0, 13, 18, 24, 28, 30, 32].at(Math.min(6, t.marks))}mm"><span>Working</span></div>` : lines(t.print?.answerLines || 2)}<p class="ans-line">Answer = <span class="fill"></span> ${esc(t.unit || '')}</p>`;
  } else {
    body = lines(t.print?.answerLines ?? Math.max(2, t.marks * 2));
  }
  return `<div class="task">${head}${hint}${body}</div>`;
}

// On paper the warm-up cannot follow each student's history, so it is a
// fixed set of bank questions for that date (the same rule as the app uses
// for a new student).
function paperBlocks(D, s, date) {
  const ids = warmup({ history: {}, bank: D.bank.items, sections: D.sections, taught: {}, map: D.map, iso: date, n: 6 });
  const warm = { blockId: `${s.id}-warm`, kind: 'warmup', title: 'Warm-up: questions from earlier', minutes: 5, tasks: ids.map((id) => D.tasks[id]) };
  return [warm, ...s.blocks].filter((b) => b.tasks.length);
}
const blocksMarks = (blocks) => blocks.reduce((n, b) => n + b.tasks.reduce((m, t) => m + t.marks, 0), 0);

function sessionPack(D, day, s) {
  const blocks = paperBlocks(D, s, day.date);
  let n = 0;
  return `<section class="day">
    <header class="day-head">
      <div><p class="eyebrow">${esc(SCHOOL.name)} · A-level Chemistry · ${fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h1>Session ${s.n}: ${rich(s.title)}</h1>
      <p class="meta">About ${minutesFor(s) + 5} minutes · ${blocksMarks(blocks)} marks · Spec ${esc(s.specCodes.join(', '))} · Mark it yourself with the answer booklet</p></div>
    </header>
    ${s.intro ? `<p class="intro">${rich(s.intro)}</p>` : ''}
    ${blocks.map((b) => `<div class="block"><h2>${rich(b.title)} <span class="mins">${b.minutes} min</span></h2>
      ${b.tasks.map((t, i) => taskPaper(t, ++n, b.tasks[i - 1])).join('')}</div>`).join('')}
  </section>`;
}

function sessionAnswers(D, day, s) {
  return answersHtml(`Session ${s.n}: ${rich(s.title)}`, paperBlocks(D, s, day.date));
}

function answersHtml(heading, blocks) {
  let n = 0;
  return `<section class="day answers">
    <header class="day-head"><div><p class="eyebrow">Answers and mark scheme</p><h1>${heading}</h1><p class="meta">Total ${blocksMarks(blocks)} marks.</p></div></header>
    ${blocks.map((b) => `<div class="block"><h2>${rich(b.title)}</h2>${b.tasks.map((t) => {
      n++;
      let a = '';
      if (t.type === 'selfAssessed') {
        const ms = t.markScheme;
        a = ms.style === 'levels'
          ? ms.levels.map((l) => `<p><strong>Level ${l.level} (${l.minMarks}–${l.maxMarks}):</strong> ${rich(l.descriptor)}</p>`).join('')
          : `<ul class="points">${ms.points.map((p) => `<li>${rich(p.text)} <span class="marks">[${p.marks}]</span>${p.required ? ' <em>(needed for full marks)</em>' : ''}</li>`).join('')}</ul>`;
        if (ms.doNotAccept?.length) a += `<p class="dna">Do not accept: ${ms.doNotAccept.map(esc).join('; ')}</p>`;
        if (ms.modelAnswer) a += `<p class="model"><strong>Model answer:</strong> ${rich(ms.modelAnswer)}</p>`;
      } else {
        a = `<p class="ans"><strong>${rich(answerText(t))}</strong>${t.type === 'cloze' && t.gaps.some((g) => g.accept.length > 1) ? ` <span class="help">(also accept: ${t.gaps.flatMap((g) => g.accept.slice(1)).map(esc).join(', ')})</span>` : ''}</p>`;
        if (t.type === 'cloze' || t.type === 'match') a += `<p class="help">${t.marks} mark${t.marks > 1 ? 's' : ''} for all correct; lose marks evenly for each wrong one.</p>`;
        if (t.type === 'numeric' && t.method?.length) a += `<ol class="method">${t.method.map((m) => `<li>${rich(m.step)} <span class="marks">[${m.marks}]</span></li>`).join('')}</ol>`;
        if (t.type === 'numeric' && t.tolerance?.value) a += `<p class="help">Accept answers within ${t.tolerance.mode === 'percent' ? t.tolerance.value + '%' : '±' + t.tolerance.value}.</p>`;
      }
      if (t.explanation) a += `<p class="why">${rich(t.explanation)}</p>`;
      return `<div class="task"><div class="q-head"><span class="q-num">${esc(t.paperRef || String(n))}</span><div class="q-prompt">${para(t.prompt.split('\n')[0])}</div><span class="marks">[${t.marks}]</span></div>${a}</div>`;
    }).join('')}</div>`).join('')}
  </section>`;
}

// A whole practice paper: its parts in order, with no warm-up, behind a
// cover page, so it can be sat in one go in the exam time.
function paperParts(D, P) {
  return P.sessions.map((n) => D.byNumber[n]).filter(Boolean).flatMap((s) => s.blocks.filter((b) => b.kind === 'paper'));
}
function paperPack(D, P) {
  const blocks = paperParts(D, P);
  const tasks = blocks.flatMap((b) => b.tasks);
  return `<section class="day paper">
    <div class="paper-cover">
      <p class="eyebrow">${esc(SCHOOL.name)} · A-level Chemistry · ${esc(P.code)} style</p>
      <h1>${esc(P.title)}</h1>
      <p class="meta">${esc(P.description)} · Time allowed: ${P.minutes / 60} hours · ${blocksMarks(blocks)} marks</p>
      <ul class="rules">
        <li>Answer all questions in the spaces provided. Show all your working.</li>
        <li>You may use a calculator and the AQA data booklet (periodic table and data sheet).</li>
        <li>The marks for each part are shown in brackets.</li>
        <li>All questions are original and written for this course. None are AQA or Exampro past paper questions.</li>
      </ul>
    </div>
    <div class="block">${tasks.map((t, i) => taskPaper(t, i + 1, tasks[i - 1])).join('')}</div>
  </section>`;
}
function paperAnswers(D, P) {
  return answersHtml(esc(P.title), paperParts(D, P));
}

async function render() {
  const D = await loadData();
  const papers = D.sessions.papers || [];
  if (form.paper.options.length === 1) for (const P of papers) form.paper.add(new Option(`${P.title} (${P.marks} marks)`, P.id));
  if (q.get('paper') && !render.done) form.paper.value = q.get('paper');
  render.done = true;
  const P = papers.find((x) => x.id === form.paper.value);
  form.from.disabled = form.to.disabled = Boolean(P);
  if (P) {
    const ready = P.sessions.filter((n) => D.byNumber[n]).length === P.sessions.length;
    $('#summary').textContent = ready ? `${P.title}: ${P.marks} marks, ${P.minutes / 60} hours.` : `${P.title} is not fully written yet.`;
    out.innerHTML = (form.pack.checked ? paperPack(D, P) : '') + (form.answers.checked ? `<div class="answers-booklet">${paperAnswers(D, P)}</div>` : '');
    document.title = P.title;
    history.replaceState(null, '', `?paper=${encodeURIComponent(P.id)}`);
    return;
  }
  const days = D.calendar.days.filter((d) => d.n != null);
  const last = days.at(-1).n;
  const from = Math.max(1, Number(form.from.value) || 1);
  const to = Math.min(last, Math.max(from, Number(form.to.value) || from));
  const chosen = days.filter((d) => d.n >= from && d.n <= to);
  const ready = chosen.filter((d) => D.byNumber[d.n]);
  const missing = chosen.filter((d) => !D.byNumber[d.n]).map((d) => d.n);
  $('#summary').textContent = `${ready.length} session${ready.length === 1 ? '' : 's'} ready to print${missing.length ? `; not written yet: ${missing.join(', ')}` : ''}.`;
  const packs = form.pack.checked ? ready.map((d) => sessionPack(D, d, D.byNumber[d.n])).join('') : '';
  const answers = form.answers.checked ? `<div class="answers-booklet">${ready.map((d) => sessionAnswers(D, d, D.byNumber[d.n])).join('')}</div>` : '';
  out.innerHTML = packs + answers;
  document.title = `Sessions ${from}-${to}`;
  history.replaceState(null, '', `?from=${from}&to=${to}`);
}

for (const k of ['from', 'to']) if (q.get(k)) form[k].value = q.get(k);
if (q.get('to') == null && q.get('from')) form.to.value = q.get('from');
form.addEventListener('change', render);
form.addEventListener('submit', (e) => {
  e.preventDefault();
  render().then(() => {
    document.body.classList.toggle('print-answers', form.answers.checked);
    document.body.classList.toggle('print-pack', form.pack.checked);
    window.print();
  });
});
window.addEventListener('afterprint', () => document.body.classList.remove('print-answers', 'print-pack'));
render().catch((e) => { out.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
