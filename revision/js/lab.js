// Virtual required practicals. One engine, one config per practical (labs.js).
// A practical can have: the method to put in order; a virtual experiment that
// gives realistic readings (with the odd anomaly) to record, average and plot;
// and exam-style questions about variables, results and errors.
// Modes: 'series' (an independent variable with repeat readings), 'rows'
// (named samples, one or more readings each), 'qual' (observations), 'none'.

import { esc, rich, parseNumber, subjTier } from './core.js';
import * as store from './store.js';

const $ = (s, el = document) => el.querySelector(s);
const shuffle = (xs) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const noise = (sd) => (Math.random() + Math.random() + Math.random() - 1.5) * sd * 1.15;
const round = (x, dp) => Number(x.toFixed(dp));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------- list ----------
export function renderLabList(main, LABS, tier) {
  const done = store.getPractice('labs');
  main.innerHTML = `<section class="card"><p class="eyebrow"><a href="#/practise">Practise</a></p><h1>Virtual practicals</h1>
    <p>Do each required practical on screen: put the method in order, take readings, spot anomalies, plot the graph and answer exam-style questions. They are revision, not a replacement for doing them in the lab.</p></section>
    <section class="card"><ul class="lab-list">${LABS.map((l) => `<li><a href="#/lab/${l.id}"><span class="rp">RP${Number(l.id.slice(2))}</span> ${esc(l.title)}</a>${done[l.id] ? ` <span class="tag">done ${done[l.id].score}/${done[l.id].max}</span>` : ''}</li>`).join('')}</ul>
    <p class="meta">Rates of reaction (RP11) and waves (RP20) are on Savage Science Tools, linked from those days.</p></section>`;
}

// ---------- one practical ----------
export function renderLab(main, lab, tier) {
  const state = { score: 0, max: 0 };
  const qs = lab.questions.filter((q) => !q.h || subjTier(tier, lab.unit) === 'H');
  main.innerHTML = `<article class="lab">
  <section class="card"><p class="eyebrow"><a href="#/lab">Virtual practicals</a> · Required practical ${Number(lab.id.slice(2))}</p>
    <h1>${esc(lab.title)}</h1><p><strong>Aim:</strong> ${rich(lab.aim)}</p>
    ${lab.apparatus ? `<details><summary>Apparatus</summary><ul>${lab.apparatus.map((a) => `<li>${rich(a)}</li>`).join('')}</ul></details>` : ''}
    ${lab.safety ? `<p class="tier-note"><strong>Safety:</strong> ${rich(lab.safety)}</p>` : ''}</section>
  ${lab.method ? `<section class="card" id="lab-method"><h2>1. Put the method in order</h2><p class="meta">Use the arrows to move each step, then check.</p><ol class="order" id="order"></ol>
    <button class="btn" id="order-check" type="button">Check the order</button><p id="order-fb" role="status"></p></section>` : ''}
  ${lab.mode !== 'none' ? `<section class="card" id="lab-run"><h2>${lab.method ? '2' : '1'}. Do the experiment</h2><p>${rich(lab.runIntro || '')}</p><div id="run"></div></section>` : ''}
  <section class="card"><h2>${lab.mode !== 'none' ? (lab.method ? '3' : '2') : '2'}. Questions</h2><div id="lab-qs"></div></section>
  <section class="card"><p id="lab-score" class="status" role="status"></p><p><a class="btn" href="#/lab">All practicals</a></p></section>
  </article>`;
  if (lab.method) methodTask(lab);
  if (lab.mode === 'series') seriesTask(lab);
  if (lab.mode === 'rows') rowsTask(lab);
  if (lab.mode === 'qual') qualTask(lab);
  questions(qs, state, lab);
}

function methodTask(lab) {
  let order = shuffle(lab.method.map((s, i) => ({ s, i })));
  if (order.every((x, k) => x.i === k)) order = order.reverse();
  const ol = $('#order');
  const draw = () => {
    ol.innerHTML = order.map((x, k) => `<li data-k="${k}"><span>${rich(x.s)}</span><span class="mv">
      <button type="button" class="mv-up" aria-label="Move up" ${k === 0 ? 'disabled' : ''}>▲</button>
      <button type="button" class="mv-dn" aria-label="Move down" ${k === order.length - 1 ? 'disabled' : ''}>▼</button></span></li>`).join('');
    ol.querySelectorAll('li').forEach((li) => {
      const k = Number(li.dataset.k);
      li.querySelector('.mv-up').addEventListener('click', () => { [order[k - 1], order[k]] = [order[k], order[k - 1]]; draw(); ol.querySelectorAll('.mv-up')[k - 1]?.focus(); });
      li.querySelector('.mv-dn').addEventListener('click', () => { [order[k + 1], order[k]] = [order[k], order[k + 1]]; draw(); ol.querySelectorAll('.mv-dn')[k + 1]?.focus(); });
    });
  };
  draw();
  $('#order-check').addEventListener('click', () => {
    const right = order.filter((x, k) => x.i === k).length;
    ol.querySelectorAll('li').forEach((li, k) => li.classList.toggle('right', order[k].i === k));
    $('#order-fb').innerHTML = right === order.length ? '<span class="verdict ok">All in the right order.</span>'
      : `<span class="verdict part">${right} of ${order.length} in the right place.</span> <button class="btn small" id="order-show" type="button">Show the right order</button>`;
    $('#order-show')?.addEventListener('click', () => { order = lab.method.map((s, i) => ({ s, i })); draw(); ol.querySelectorAll('li').forEach((li) => li.classList.add('right')); $('#order-fb').textContent = ''; });
  });
}

// ---------- series: independent variable, repeats, mean, graph ----------
function seriesTask(lab) {
  const run = $('#run');
  const ivs = lab.iv.values;
  const reps = lab.repeats || 3;
  const anomalyAt = [1 + Math.floor(Math.random() * (ivs.length - 2)), Math.floor(Math.random() * reps)];
  const data = ivs.map(() => []);
  const dp = lab.dv.dp ?? 1;
  const head = `<th scope="col">${esc(lab.iv.name)}${lab.iv.unit ? ` in ${esc(lab.iv.unit)}` : ''}</th>${(reps === 1 ? '<th scope="col">Reading</th>' : Array.from({ length: reps }, (_, i) => `<th scope="col">Reading ${i + 1}</th>`).join('') + '<th scope="col">Mean</th>')}${lab.derived ? `<th scope="col">${esc(lab.derived.name)}${lab.derived.unit ? ` in ${esc(lab.derived.unit)}` : ''}</th>` : ''}`;
  run.innerHTML = `<p class="meta">Dependent variable: ${esc(lab.dv.name)} in ${esc(lab.dv.unit)}. Press <strong>Measure</strong> to take each reading.</p>
    <div class="table-wrap"><table class="lab-table"><thead><tr>${head}<th></th></tr></thead><tbody>
    ${ivs.map((v, r) => `<tr data-r="${r}"><th scope="row">${v}</th>${Array.from({ length: reps }, (_, i) => `<td class="rd" data-i="${i}"></td>`).join('')}
      ${reps === 1 ? '' : `<td><input class="mean-in" inputmode="decimal" size="6" aria-label="Mean for ${esc(lab.iv.name)} ${v}" disabled></td>`}${lab.derived ? '<td class="der"></td>' : ''}
      <td><button class="btn small measure" type="button">Measure</button></td></tr>`).join('')}</tbody></table></div>
    ${reps === 1 ? '' : '<p><button class="btn" id="mean-check" type="button" disabled>Check my means</button> <button class="btn small" id="mean-fill" type="button" disabled>Fill them in for me</button></p>'}
    <p id="mean-fb" role="status"></p><div id="graph"></div><div id="spot"></div>`;
  run.querySelectorAll('.measure').forEach((b) => b.addEventListener('click', () => {
    const r = Number(b.closest('tr').dataset.r);
    const i = data[r].length; if (i >= reps) return;
    let x = lab.measure(ivs[r], i);
    if (anomalyAt[0] === r && anomalyAt[1] === i) x = lab.anomaly ? lab.anomaly(x, ivs[r]) : x * (Math.random() < 0.5 ? 1.35 : 0.68);
    x = round(x, dp); data[r].push(x);
    b.closest('tr').querySelector(`.rd[data-i="${i}"]`).textContent = x.toFixed(dp);
    if (data[r].length === reps) { b.disabled = true; b.textContent = 'Done'; const mi = b.closest('tr').querySelector('.mean-in'); if (mi) mi.disabled = false; }
    if (data.every((d) => d.length === reps)) { if (reps === 1) { finish(); spotTask(); } else { $('#mean-check').disabled = false; $('#mean-fill').disabled = false; } }
  }));
  // The mean leaves out the one anomaly this run planted. With single readings
  // there is no mean: the anomaly is spotted on the graph and the line ignores it.
  const trueMean = (r) => (reps === 1 ? data[r][0] : round(mean(data[r].filter((_, i) => !(r === anomalyAt[0] && i === anomalyAt[1]))), dp + 1));
  const spotTask = () => {
    $('#spot').innerHTML = `<p><strong>Which point is the anomaly?</strong></p><p class="chip-row">${ivs.map((v, r) => `<button class="btn small spot" type="button" data-r="${r}">${v}</button>`).join(' ')}</p><p id="spot-fb" role="status"></p>`;
    $('#spot').querySelectorAll('.spot').forEach((bt) => bt.addEventListener('click', () => {
      const ok = Number(bt.dataset.r) === anomalyAt[0];
      $('#spot-fb').innerHTML = ok ? `<span class="verdict ok">Yes.</span> It is well off the line, so the line of best fit ignores it.`
        : `<span class="verdict no">Not that one.</span> Look for the point furthest from the line. It is at ${esc(lab.iv.name)} ${ivs[anomalyAt[0]]}.`;
      $('#spot').querySelectorAll('.spot').forEach((x) => { x.disabled = true; });
    }));
  };
  const finish = () => {
    const means = ivs.map((_, r) => trueMean(r));
    run.querySelectorAll('tbody tr').forEach((tr, r) => { if (lab.derived) tr.querySelector('.der').textContent = round(lab.derived.f(means[r], ivs[r]), lab.derived.dp ?? 2); });
    const pts = ivs.map((v, r) => ({ x: lab.graph?.x === 'derived' ? lab.derived.f(means[r], v) : v, y: lab.graph?.y === 'derived' ? lab.derived.f(means[r], v) : means[r] }));
    if (lab.graph) $('#graph').innerHTML = graphSvg(pts, lab.graph, reps === 1 ? anomalyAt[0] : -1);
  };
  $('#mean-check')?.addEventListener('click', () => {
    let ok = 0; const notes = [];
    run.querySelectorAll('tbody tr').forEach((tr, r) => {
      const inp = tr.querySelector('.mean-in'); const v = parseNumber(inp.value); const m = trueMean(r);
      const good = Number.isFinite(v) && Math.abs(v - m) <= Math.max(0.02 * Math.abs(m), 0.6 * 10 ** -dp);
      inp.classList.toggle('ok', good); inp.classList.toggle('bad', !good);
      if (good) ok++;
      else if (Number.isFinite(v) && Math.abs(v - round(mean(data[r]), dp + 1)) <= Math.max(0.02 * Math.abs(m), 0.6 * 10 ** -dp)) notes.push(`${lab.iv.name} ${ivs[r]}: one reading is an anomaly. Leave it out of the mean.`);
    });
    $('#mean-fb').innerHTML = `<span class="verdict ${ok === ivs.length ? 'ok' : 'part'}">${ok} of ${ivs.length} means right.</span> ${notes.map(esc).join(' ')}`;
    if (ok === ivs.length) finish();
  });
  $('#mean-fill')?.addEventListener('click', () => {
    run.querySelectorAll('tbody tr').forEach((tr, r) => { const inp = tr.querySelector('.mean-in'); inp.value = trueMean(r); inp.classList.remove('bad'); inp.classList.add('ok'); });
    const r = anomalyAt[0];
    $('#mean-fb').innerHTML = `The reading ${data[r][anomalyAt[1]].toFixed(dp)} (for ${esc(lab.iv.name)} ${ivs[r]}) is an anomaly, so it is left out of that mean.`;
    finish();
  });
}

// ---------- rows: named samples, one or more readings ----------
function rowsTask(lab) {
  const run = $('#run');
  const rows = lab.rows;
  const cols = lab.cols;
  run.innerHTML = `<div class="table-wrap"><table class="lab-table"><thead><tr><th scope="col">${esc(lab.rowName || 'Sample')}</th>${cols.map((c) => `<th scope="col">${esc(c.name)}${c.unit ? ` in ${esc(c.unit)}` : ''}</th>`).join('')}${lab.derived ? `<th scope="col">${esc(lab.derived.name)}${lab.derived.unit ? ` in ${esc(lab.derived.unit)}` : ''}</th>` : ''}<th></th></tr></thead><tbody>
    ${rows.map((row, r) => `<tr data-r="${r}"><th scope="row">${esc(row.name)}</th>${cols.map((c, k) => `<td class="rd" data-k="${k}"></td>`).join('')}${lab.derived ? '<td><input class="der-in" inputmode="decimal" size="6" aria-label="' + esc(lab.derived.name) + ' for ' + esc(row.name) + '" disabled></td>' : ''}<td><button class="btn small measure" type="button">Measure</button></td></tr>`).join('')}</tbody></table></div>
    ${lab.derived ? `<p><button class="btn" id="der-check" type="button" disabled>Check my ${esc(lab.derived.name.toLowerCase())} values</button> <button class="btn small" id="der-fill" type="button" disabled>Fill them in for me</button></p><p class="meta">${rich(lab.derived.how || '')}</p>` : ''}
    <p id="der-fb" role="status"></p><div id="graph"></div>`;
  const vals = rows.map(() => null);
  run.querySelectorAll('.measure').forEach((b) => b.addEventListener('click', () => {
    const r = Number(b.closest('tr').dataset.r);
    const v = lab.measure(rows[r]); vals[r] = v;
    cols.forEach((c, k) => { b.closest('tr').querySelector(`.rd[data-k="${k}"]`).textContent = typeof v[k] === 'number' ? v[k].toFixed(c.dp ?? 1) : v[k]; });
    b.disabled = true; b.textContent = 'Done';
    b.closest('tr').querySelector('.der-in')?.removeAttribute('disabled');
    if (vals.every(Boolean)) { $('#der-check')?.removeAttribute('disabled'); $('#der-fill')?.removeAttribute('disabled'); if (!lab.derived) drawRowsGraph(); }
  }));
  const trueDer = (r) => round(lab.derived.f(vals[r].map((x, k) => (typeof x === 'number' ? round(x, cols[k].dp ?? 1) : x))), lab.derived.dp ?? 2);
  const drawRowsGraph = () => {
    if (!lab.graph) return;
    const pts = rows.map((row, r) => ({ x: row.name, y: lab.derived ? trueDer(r) : vals[r][lab.graph.col ?? 0] }));
    $('#graph').innerHTML = barSvg(pts, lab.graph);
  };
  $('#der-check')?.addEventListener('click', () => {
    let ok = 0;
    run.querySelectorAll('tbody tr').forEach((tr, r) => {
      const inp = tr.querySelector('.der-in'); const v = parseNumber(inp.value); const t = trueDer(r);
      const good = Number.isFinite(v) && Math.abs(v - t) <= Math.max(0.03 * Math.abs(t), 0.011);
      inp.classList.toggle('ok', good); inp.classList.toggle('bad', !good); if (good) ok++;
    });
    $('#der-fb').innerHTML = `<span class="verdict ${ok === rows.length ? 'ok' : 'part'}">${ok} of ${rows.length} right.</span>`;
    if (ok === rows.length) drawRowsGraph();
  });
  $('#der-fill')?.addEventListener('click', () => { run.querySelectorAll('.der-in').forEach((inp, r) => { inp.value = trueDer(r); inp.classList.remove('bad'); inp.classList.add('ok'); }); drawRowsGraph(); });
}

// ---------- qual: observations grid ----------
function qualTask(lab) {
  const run = $('#run');
  run.innerHTML = `<div class="table-wrap"><table class="lab-table qual"><thead><tr><th scope="col">${esc(lab.rowName || 'Sample')}</th>${lab.tests.map((t) => `<th scope="col">${esc(t)}</th>`).join('')}</tr></thead><tbody>
    ${lab.rows.map((row, r) => `<tr><th scope="row">${esc(row.name)}</th>${lab.tests.map((t, k) => `<td><button class="btn small obs" type="button" data-r="${r}" data-k="${k}">Test</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  run.querySelectorAll('.obs').forEach((b) => b.addEventListener('click', () => {
    const row = lab.rows[Number(b.dataset.r)];
    b.parentElement.innerHTML = `<span class="obs-text">${rich(row.obs[Number(b.dataset.k)])}</span>`;
  }));
}

// ---------- questions ----------
function questions(qs, state, lab) {
  const box = $('#lab-qs');
  box.innerHTML = qs.map((q, n) => `<fieldset class="lab-q" data-n="${n}"><legend>${n + 1}. ${rich(q.q)}</legend>
    ${shuffle(q.options.map((o, i) => ({ o, i }))).map(({ o, i }) => `<label class="opt"><input type="radio" name="lq${n}" value="${i}"><span>${rich(o)}</span></label>`).join('')}
    <p class="lq-fb" role="status"></p></fieldset>`).join('');
  state.max = qs.length;
  box.querySelectorAll('.lab-q').forEach((fs) => {
    const q = qs[Number(fs.dataset.n)];
    fs.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => {
      const ok = Number(inp.value) === q.answer;
      fs.querySelectorAll('input').forEach((x) => { x.disabled = true; });
      if (ok) state.score++;
      fs.querySelector('.lq-fb').innerHTML = `<span class="verdict ${ok ? 'ok' : 'no'}">${ok ? 'Correct' : `Answer: ${rich(q.options[q.answer])}`}</span>${q.why ? ` ${rich(q.why)}` : ''}`;
      const all = [...box.querySelectorAll('.lab-q')].every((f) => f.querySelector('input').disabled);
      if (all) {
        $('#lab-score').innerHTML = `You scored ${state.score} out of ${state.max} on the questions.`;
        const done = store.getPractice('labs'); done[lab.id] = { score: state.score, max: state.max }; store.savePractice('labs', done);
      }
    }));
  });
}

// ---------- graphs (inline SVG, no libraries) ----------
function nice(lo, hi) {
  const span = hi - lo || Math.abs(hi) || 1;
  const step0 = span / 5; const p = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= step0);
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}
function graphSvg(pts, g, skip = -1) {
  const W = 340; const H = 240; const L = 52; const B = 40; const T = 12; const R = 12;
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  const ax = nice(Math.min(0, ...xs), Math.max(...xs)); const ay = nice(Math.min(0, ...ys), Math.max(...ys));
  const X = (x) => L + ((x - ax.lo) / (ax.hi - ax.lo)) * (W - L - R);
  const Y = (y) => H - B - ((y - ay.lo) / (ay.hi - ay.lo)) * (H - B - T);
  const ticks = (a) => { const t = []; for (let v = a.lo; v <= a.hi + a.step / 2; v += a.step) t.push(Number(v.toPrecision(6))); return t; };
  let fit = '';
  const use = pts.filter((_, i) => i !== skip);
  if (g.fit === 'line') {
    const mx = mean(use.map((p) => p.x)); const my = mean(use.map((p) => p.y));
    const m = use.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / use.reduce((s, p) => s + (p.x - mx) ** 2, 0); const c = my - m * mx;
    const x0 = g.through0 ? 0 : Math.min(...xs); const x1 = Math.max(...xs);
    fit = `<line x1="${X(x0)}" y1="${Y(m * x0 + c)}" x2="${X(x1)}" y2="${Y(m * x1 + c)}" class="fit"/>`;
  } else if (g.fit === 'curve') {
    const s = [...use].sort((a, b) => a.x - b.x);
    let d = `M${X(s[0].x)},${Y(s[0].y)}`;
    for (let i = 0; i < s.length - 1; i++) {
      const p0 = s[Math.max(0, i - 1)]; const p1 = s[i]; const p2 = s[i + 1]; const p3 = s[Math.min(s.length - 1, i + 2)];
      const c1 = [X(p1.x) + (X(p2.x) - X(p0.x)) / 6, Y(p1.y) + (Y(p2.y) - Y(p0.y)) / 6];
      const c2 = [X(p2.x) - (X(p3.x) - X(p1.x)) / 6, Y(p2.y) - (Y(p3.y) - Y(p1.y)) / 6];
      d += ` C${c1},${c2} ${X(p2.x)},${Y(p2.y)}`;
    }
    fit = `<path d="${d}" class="fit" fill="none"/>`;
  }
  return `<figure class="lab-graph"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Graph of ${esc(g.ylabel)} against ${esc(g.xlabel)}">
    ${ticks(ax).map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}" class="gridl"/><text x="${X(t)}" y="${H - B + 14}" text-anchor="middle">${t}</text>`).join('')}
    ${ticks(ay).map((t) => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="gridl"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join('')}
    <line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" class="axis"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" class="axis"/>
    ${fit}
    ${pts.map((p) => `<g class="pt"><line x1="${X(p.x) - 4}" y1="${Y(p.y) - 4}" x2="${X(p.x) + 4}" y2="${Y(p.y) + 4}"/><line x1="${X(p.x) - 4}" y1="${Y(p.y) + 4}" x2="${X(p.x) + 4}" y2="${Y(p.y) - 4}"/></g>`).join('')}
    <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" class="lbl">${esc(g.xlabel)}</text>
    <text x="12" y="${(T + H - B) / 2}" text-anchor="middle" class="lbl" transform="rotate(-90 12 ${(T + H - B) / 2})">${esc(g.ylabel)}</text>
  </svg>${g.note ? `<figcaption>${rich(g.note)}</figcaption>` : ''}</figure>`;
}
function barSvg(pts, g) {
  const W = 340; const H = 220; const L = 48; const B = 54; const T = 12; const R = 8;
  const ay = nice(Math.min(0, ...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)));
  const Y = (y) => H - B - ((y - ay.lo) / (ay.hi - ay.lo)) * (H - B - T);
  const bw = (W - L - R) / pts.length;
  const ticks = []; for (let v = ay.lo; v <= ay.hi + ay.step / 2; v += ay.step) ticks.push(Number(v.toPrecision(6)));
  return `<figure class="lab-graph"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of ${esc(g.ylabel)}">
    ${ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" class="gridl"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join('')}
    ${pts.map((p, i) => `<rect x="${L + i * bw + bw * 0.18}" y="${Y(Math.max(0, p.y))}" width="${bw * 0.64}" height="${Math.abs(Y(p.y) - Y(0))}" class="bar"/><text x="${L + i * bw + bw / 2}" y="${H - B + 14}" text-anchor="middle" class="bar-l">${esc(String(p.x).split(' ')[0])}</text>${String(p.x).split(' ')[1] ? `<text x="${L + i * bw + bw / 2}" y="${H - B + 27}" text-anchor="middle" class="bar-l">${esc(String(p.x).split(' ').slice(1).join(' '))}</text>` : ''}`).join('')}
    <line x1="${L}" y1="${Y(0)}" x2="${W - R}" y2="${Y(0)}" class="axis"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" class="axis"/>
    <text x="12" y="${(T + H - B) / 2}" text-anchor="middle" class="lbl" transform="rotate(-90 12 ${(T + H - B) / 2})">${esc(g.ylabel)}</text>
  </svg>${g.note ? `<figcaption>${rich(g.note)}</figcaption>` : ''}</figure>`;
}
