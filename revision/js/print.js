import { loadData, esc, rich, para, fmtDate, blocksFor, BLOCK_LABEL, stimulusHtml, clozeParts, answerText, isSeparate, tierLabel, tierWord, marksFor, minutesFor } from './core.js';
import { SCHOOL } from '../config.js';

const $ = (s) => document.querySelector(s);
const q = new URLSearchParams(location.search);
const form = $('#controls');
const out = $('#packs');

function lines(n) { return n ? `<div class="lines" style="--n:${n}" aria-hidden="true"></div>` : ''; }

function taskPaper(t, num) {
  const head = `<div class="q-head"><span class="q-num">${num}</span><div class="q-prompt">${para(t.prompt)}</div><span class="marks">[${t.marks}]</span></div>${stimulusHtml(t.stimulus)}`;
  const hint = t.hint ? `<p class="hint"><strong>Hint:</strong> ${rich(t.hint)}</p>` : '';
  let body = '';
  if (t.type === 'mcq') {
    const multi = t.answer.length > 1;
    body = `${multi ? `<p class="help">Tick <strong>${t.answer.length}</strong> boxes.</p>` : '<p class="help">Tick <strong>one</strong> box.</p>'}<ul class="mcq">${t.options.map((o) => `<li><span class="box"></span><span class="opt-id">${o.id}</span> ${rich(o.text)}</li>`).join('')}</ul>`;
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

function slip(md, content, tier) {
  return `<div class="slip">
    <p class="cut">✂ Cut off and hand in, or type it into “Log a paper session” online</p>
    <div class="slip-row">
      <div><span class="lbl">Day</span><span class="val">${md.dayNumber}</span></div>
      <div><span class="lbl">Student code</span><span class="code-boxes">${'<span></span>'.repeat(8)}</span></div>
      <div><span class="lbl">Total score</span><span class="val"><span class="fill short"></span> / ${marksFor(content, tier)}</span></div>
      <div><span class="lbl">How sure? (circle)</span><span class="circles"><span>1</span><span>2</span><span>3</span></span></div>
    </div></div>`;
}

function dayPack(md, content, tier) {
  const blocks = blocksFor(content, tier);
  let n = 0;
  return `<section class="day">
    <header class="day-head">
      <div><p class="eyebrow">${esc(SCHOOL.name)} · ${esc(tierLabel(tier, true))} · ${fmtDate(md.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h1>Day ${md.dayNumber}: ${esc(content.title)}</h1>
      <p class="meta">About ${minutesFor(content, tier)} minutes · ${marksFor(content, tier)} marks · Mark it yourself with the answer booklet</p></div>
    </header>
    ${content.studentIntro ? `<p class="intro">${rich(content.studentIntro)}</p>` : ''}
    ${!isSeparate(tier) && content.tierNotes?.[tier] ? `<p class="tier-note">${rich(content.tierNotes[tier])}</p>` : ''}
    ${blocks.map((b) => `<div class="block${b.kind === 'separates' ? ' sep-extra' : ''}">${b.kind === 'separates' ? `<p class="eyebrow">Day ${md.dayNumber} continued · separate sciences only</p>` : ''}<h2>${esc(b.title)} <span class="mins">${b.minutes} min</span></h2>${b.instructions ? `<p class="block-title">${rich(b.instructions)}</p>` : ''}
      ${b.tasks.map((t) => taskPaper(t, ++n)).join('')}
      ${b.confidenceCheck ? `<p class="help">How confident do you feel? Circle 1, 2 or 3 on your slip.</p>` : ''}</div>`).join('')}
    ${slip(md, content, tier)}
  </section>`;
}

function dayAnswers(md, content, tier) {
  const blocks = blocksFor(content, tier);
  let n = 0;
  return `<section class="day answers">
    <header class="day-head"><div><p class="eyebrow">Answer booklet · ${esc(tierLabel(tier, true))}</p><h1>Day ${md.dayNumber}: ${esc(content.title)}</h1><p class="meta">Total ${marksFor(content, tier)} marks. Add up your marks and write the total on your slip.</p></div></header>
    ${blocks.map((b) => `<div class="block"><h2>${esc(b.title)}</h2>${b.tasks.map((t) => {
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
      return `<div class="task"><div class="q-head"><span class="q-num">${n}</span><div class="q-prompt">${para(t.prompt.split('\n')[0])}</div><span class="marks">[${t.marks}]</span></div>${a}</div>`;
    }).join('')}</div>`).join('')}
  </section>`;
}

async function render() {
  const D = await loadData();
  const from = Math.max(1, Number(form.from.value) || 1);
  const to = Math.min(100, Math.max(from, Number(form.to.value) || from));
  const tier = form.tier.value;
  const mode = form.mode.value;
  const days = D.map.days.filter((d) => d.dayNumber >= from && d.dayNumber <= to && d.countsForCompletion);
  const ready = days.filter((d) => D.content[d.dayNumber]);
  const missing = days.filter((d) => !D.content[d.dayNumber]).map((d) => d.dayNumber);
  $('#summary').textContent = `${ready.length} day${ready.length === 1 ? '' : 's'} ready to print${missing.length ? `; not written yet: ${missing.join(', ')}` : ''}. Catch-up days are left out.`;
  out.innerHTML = ready.map((md) => (mode === 'answers' ? dayAnswers : dayPack)(md, D.content[md.dayNumber], tier)).join('');
  document.title = `${mode === 'answers' ? 'Answers' : 'Pack'} ${tier} days ${from}-${to}`;
  history.replaceState(null, '', `?from=${from}&to=${to}&tier=${tier}&mode=${mode}`);
}

// Separate-science students can sit each science at its own tier: one option per mix.
document.getElementById('sep-opts').innerHTML = ['HHH', 'FFF', 'HHF', 'HFH', 'FHH', 'HFF', 'FHF', 'FFH']
  .map((k) => `<option value="${k}">${esc(tierLabel(k, true).replace('Separate sciences, ', 'All '))}</option>`).join('');
for (const k of ['from', 'to', 'tier', 'mode']) if (q.get(k)) form[k].value = q.get(k);
form.addEventListener('change', render);
form.addEventListener('submit', (e) => { e.preventDefault(); render().then(() => window.print()); });
render().catch((e) => { out.innerHTML = `<p class="error">${esc(e.message)}</p>`; });
