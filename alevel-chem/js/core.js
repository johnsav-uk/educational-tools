// Shared by the student app (app.js), the print packs (print.js) and the
// teacher dashboard. Plain ES modules, no build step, no libraries.
// Ported from 100 Days of Science (revision/js/core.js) for one course,
// AQA A-level Chemistry 7405, with no tiers.

export const DATA = {
  map: 'data/curriculum-map-7405.json',
  calendar: 'data/calendar-7405-2027.json',
  sessions: 'data/sessions-7405.json',
  bank: 'data/bank-7405.json',
};

let cache = null;
export async function loadData(get = defaultGet) {
  if (cache) return cache;
  const [map, calendar, sessions, bank] = await Promise.all([get(DATA.map), get(DATA.calendar), get(DATA.sessions), get(DATA.bank)]);
  cache = indexData({ map, calendar, sessions, bank });
  return cache;
}
async function defaultGet(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Could not load ${u} (${r.status})`);
  return r.json();
}

// Lookup tables used everywhere: sections by code (subsections point at their
// top-level section), sessions by number, bank and session tasks by id.
export function indexData({ map, calendar, sessions, bank }) {
  const sections = {};
  for (const s of map.sections) {
    sections[s.code] = s;
    for (const [code] of s.subtopics) if (!sections[code]) sections[code] = s;
  }
  const byNumber = Object.fromEntries(sessions.sessions.map((s) => [s.n, s]));
  const tasks = {};
  for (const t of bank.items) tasks[t.taskId] = t;
  for (const s of sessions.sessions) for (const b of s.blocks) for (const t of b.tasks) tasks[t.taskId] = t;
  const practicals = Object.fromEntries(map.required_practicals.map((p) => [p.id, p]));
  return { map, calendar, sessions, bank, sections, byNumber, tasks, practicals };
}

// Top-level section for any spec code: '3.1.9.2' -> '3.1.9'.
export const topCode = (code) => code.split('.').slice(0, 3).join('.');

// ---------- text ----------
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
// Light markup from the schema: **bold**, _italic_, x^2^ superscript, H~2~O subscript.
export function rich(s) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[\s(])_(.+?)_(?=[\s.,;:)!?]|$)/g, '$1<em>$2</em>');
  h = h.replace(/\^(.+?)\^/g, '<sup>$1</sup>');
  h = h.replace(/~(.+?)~/g, '<sub>$1</sub>');
  return h.split(/\n{2,}/).map((p) => p.replace(/\n/g, '<br>')).join('</p><p>');
}
export const para = (s) => `<p>${rich(s)}</p>`;

export function fmtDate(iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
}
export function todayIso() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export const BLOCK_LABEL = { warmup: 'Warm-up recall', main: 'Main block', exam: 'Exam question', practical: 'Required practical', maths: 'Maths skill', paper: 'Paper section' };
export const marksFor = (session) => session.blocks.reduce((n, b) => n + b.tasks.reduce((m, t) => m + t.marks, 0), 0);
export const minutesFor = (session) => session.blocks.reduce((n, b) => n + (b.minutes || 0), 0);


export function stimulusHtml(st) {
  if (!st) return '';
  let h = '';
  if (st.text) h += `<div class="stimulus-text">${para(st.text)}</div>`;
  if (st.table) {
    const t = st.table;
    h += `<table class="data-table">${t.caption ? `<caption>${esc(t.caption)}</caption>` : ''}<thead><tr>${t.columns
      .map((c) => `<th scope="col">${rich(c)}</th>`).join('')}</tr></thead><tbody>${t.rows
      .map((r) => `<tr>${r.map((c) => `<td>${rich(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  if (st.image) h += `<img class="stimulus-img" src="${esc(st.image.src)}" alt="${esc(st.image.alt)}">`;
  // Diagrams (mechanisms, graphs, apparatus) are authored SVG from this repo's own data files.
  if (st.svg) h += `<figure class="stimulus-svg" role="img" aria-label="${esc(st.svgAlt || 'Diagram')}">${st.svg}</figure>`;
  return h;
}

// Split a cloze passage into text and gap numbers: "a [[1]] b" -> ["a ", 1, " b"].
export function clozeParts(text) {
  return text.split(/\[\[(\d+)\]\]/).map((p, i) => (i % 2 ? Number(p) : p));
}

// ---------- marking ----------
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').replace(/[.]$/, '');

export function parseNumber(raw) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/,/g, '').replace(/−/g, '-');
  // allow 3 x 10^5, 3×10^5, 3e5
  const sci = s.match(/^(-?\d*\.?\d+)\s*[x×*]\s*10\s*\^?\s*(-?\d+)$/i);
  if (sci) return Number(sci[1]) * 10 ** Number(sci[2]);
  if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return null;
  return Number(s);
}

function withinTolerance(value, answer, tol) {
  if (!tol) return Math.abs(value - answer) < 1e-9;
  if (tol.mode === 'percent') return Math.abs(value - answer) <= Math.abs(answer) * tol.value / 100 + 1e-12;
  return Math.abs(value - answer) <= tol.value + 1e-12;
}

function sigFigsOf(raw) {
  const s = String(raw).trim().replace(/^-/, '').replace(/^0+\.?0*/, '').replace('.', '');
  return s.replace(/e.*$/i, '').length;
}

/**
 * Marks one response. Returns { score, max, correct, detail } where detail is
 * per-part feedback (gap or pair results) for display. selfAssessed responses
 * are the indexes of ticked mark-scheme points, or a level mark.
 */
export function mark(task, response) {
  const max = task.marks;
  switch (task.type) {
    case 'mcq': {
      const chosen = new Set(response || []);
      const right = new Set(task.answer);
      if (right.size === 1) {
        const ok = chosen.size === 1 && right.has([...chosen][0]);
        return { score: ok ? max : 0, max, correct: ok };
      }
      let hits = 0;
      chosen.forEach((c) => { if (right.has(c)) hits++; });
      const wrong = chosen.size - hits;
      const score = Math.max(0, Math.round(((hits - wrong) / right.size) * max));
      return { score, max, correct: score === max };
    }
    case 'cloze': {
      const resp = response || {};
      const detail = task.gaps.map((g) => {
        const given = norm(resp[g.gap]);
        const ok = g.accept.some((a) => (g.caseSensitive ? norm(a) === given : norm(a).toLowerCase() === given.toLowerCase()));
        return { gap: g.gap, ok };
      });
      const hits = detail.filter((d) => d.ok).length;
      const score = Math.round((hits / task.gaps.length) * max);
      return { score, max, correct: hits === task.gaps.length, detail };
    }
    case 'match': {
      const resp = response || {};
      const detail = task.pairs.map(([l, r]) => ({ left: l, ok: resp[l] === r }));
      const hits = detail.filter((d) => d.ok).length;
      const score = Math.round((hits / task.pairs.length) * max);
      return { score, max, correct: hits === task.pairs.length, detail };
    }
    case 'numeric': {
      const value = parseNumber(response?.value);
      if (value == null) return { score: 0, max, correct: false, detail: { reason: 'not-a-number' } };
      let v = value;
      const u = (response?.unit || task.unit || '').trim();
      if (u && task.unit && u !== task.unit) {
        const alt = (task.acceptUnits || []).find((a) => a.unit === u);
        if (alt) v = value * alt.factor;
      }
      let ok = withinTolerance(v, task.answer, task.tolerance);
      if (ok && task.sigFigs && sigFigsOf(response.value) !== task.sigFigs) {
        return { score: Math.max(0, max - 1), max, correct: false, detail: { reason: 'sig-figs' } };
      }
      // Wrong final answer: the student can claim method marks from the steps shown.
      const methodClaim = ok ? 0 : Math.min(max - 1, Number(response?.methodMarks || 0));
      return { score: ok ? max : methodClaim, max, correct: ok, detail: { reason: ok ? 'ok' : 'wrong' } };
    }
    case 'selfAssessed': {
      const ms = task.markScheme;
      if (ms.style === 'levels') {
        const s = Math.min(max, Math.max(0, Number(response?.level || 0)));
        return { score: s, max, correct: s === max };
      }
      const ticked = new Set(response?.points || []);
      let s = 0;
      ms.points.forEach((p, i) => { if (ticked.has(i)) s += p.marks; });
      const missingRequired = ms.points.some((p, i) => p.required && !ticked.has(i));
      s = Math.min(max, s);
      if (missingRequired && s === max) s = max - 1;
      return { score: s, max, correct: s === max };
    }
    default:
      return { score: 0, max, correct: false };
  }
}

export const isAutoMarked = (t) => t.type !== 'selfAssessed';

// The first accepted answer, as printed in the answer booklet.
export function answerText(task) {
  switch (task.type) {
    case 'mcq': return task.answer.map((id) => `${id}: ${task.options.find((o) => o.id === id)?.text ?? ''}`).join('; ');
    case 'cloze': return task.gaps.map((g) => `(${g.gap}) ${g.accept[0]}`).join('   ');
    case 'match': return task.pairs.map(([l, r]) => `${task.left.find((x) => x.id === l)?.text} → ${task.right.find((x) => x.id === r)?.text}`).join('; ');
    case 'numeric': return `${task.answer}${task.unit ? ' ' + task.unit : ''}`;
    default: return '';
  }
}

// A practice-paper part shares its question's stem (lead) with the parts
// around it: show the stem once, before the first part, and number parts
// as on the paper (01.2).
export function leadHtml(t, prev) {
  return t.lead && t.lead !== prev?.lead ? `<div class="q-lead"><p class="q-lead-num">Question ${Number(t.paperRef.split('.')[0])}</p>${para(t.lead)}</div>` : '';
}
