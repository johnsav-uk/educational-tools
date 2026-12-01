// Shared by the student app (app.js) and the print packs (print.js).
// No build step and no libraries: plain ES modules, so the site can be hosted
// as static files (GitHub Pages, Azure Static Web Apps, or any web server).

const DATA = {
  catalogue: 'data/spec-catalogue-8464.json',
  map: 'data/curriculum-map-8464.json',
  days: 'data/days-8464.json',
  separates: 'data/separates-extra.json', // separate-science route only
};

let cache = null;
export async function loadData() {
  if (cache) return cache;
  const get = async (u) => {
    const r = await fetch(u, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`Could not load ${u} (${r.status})`);
    return r.json();
  };
  const [catalogue, map, days] = await Promise.all([get(DATA.catalogue), get(DATA.map), get(DATA.days)]);
  const units = Object.fromEntries(catalogue.units.map((u) => [u.unitId, u]));
  const practicals = Object.fromEntries(catalogue.requiredPracticals.map((p) => [p.practicalId, p]));
  const content = Object.fromEntries(days.days.map((d) => [d.dayNumber, d]));
  // Separate-science extension blocks hang off their day but are never part of
  // day.blocks, so the Combined route cannot see them.
  try {
    const extra = await get(DATA.separates);
    for (const x of extra.blocks) if (content[x.dayNumber]) Object.defineProperty(content[x.dayNumber], 'separates', { value: x.block, enumerable: false });
  } catch { /* no extension file: separates get the shared content only */ }
  cache = { catalogue, map, days, units, practicals, content };
  return cache;
}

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

// ---------- tiers ----------
// A "tier key" says what a student sits. Combined Science: 'F' or 'H' (one tier
// for every paper). Separate sciences: three letters for Biology, Chemistry and
// Physics, e.g. 'HFH', because each subject can be entered at its own tier.
export const SUBJECTS = [['B', 'Biology'], ['C', 'Chemistry'], ['P', 'Physics']];
export const isSeparate = (key) => typeof key === 'string' && key.length === 3;
export const validTierKey = (key) => /^([FH]|[FH]{3})$/.test(key || '');
export const subjTier = (key, unitId) => (isSeparate(key) ? key['BCP'.indexOf((unitId || 'B')[0])] || 'H' : key);
// One letter for day-level wording (notes, timings): the tier most papers are at.
export const mainTier = (key) => (isSeparate(key) ? ([...key].filter((x) => x === 'H').length >= 2 ? 'H' : 'F') : key);
export const tierWord = (t) => (t === 'F' ? 'Foundation' : 'Higher');
export function tierLabel(key, short = false) {
  if (!isSeparate(key)) return tierWord(key);
  if (key === 'HHH' || key === 'FFF') return `Separate sciences, ${tierWord(key[0])}`;
  return SUBJECTS.map(([, name], i) => `${short ? name.slice(0, short === 'tiny' ? 1 : 4) : name} ${short ? key[i] : tierWord(key[i])}`).join(short ? ' · ' : ', ');
}
const COURSE = { B: '8461', C: '8462', P: '8463' };
export const courseFor = (key, unitId) => (isSeparate(key) ? COURSE[(unitId || 'B')[0]] : '8464');
export const forTier = (task, key) => task.tiers.includes(subjTier(key, task.unitId)) && (!task.courses || task.courses.includes(courseFor(key, task.unitId)));
export function marksFor(day, key) {
  if (!isSeparate(key) && day.marksAvailable?.[key] != null) return day.marksAvailable[key];
  return blocksFor(day, key).reduce((s, b) => s + b.tasks.reduce((a, t) => a + (t.marks || 0), 0), 0);
}
export function minutesFor(day, key) {
  const m = day.estimatedMinutes || {};
  if (!isSeparate(key)) return m[key];
  const base = key.includes('H') ? (key.includes('F') ? Math.round((m.F + m.H) / 2) : m.H) : m.F;
  const ext = day.separates && day.separates.tasks.some((t) => forTier(t, key)) ? day.separates.minutes : 0;
  return base + ext;
}
export function blocksFor(day, tier) {
  return [...day.blocks, ...(isSeparate(tier) && day.separates ? [day.separates] : [])]
    .map((b) => ({ ...b, tasks: b.tasks.filter((t) => forTier(t, tier)) }))
    .filter((b) => b.tasks.length);
}
export const BLOCK_LABEL = {
  doNow: 'Do Now', focus: 'Focus', practical: 'Required practical', maths: 'Maths skill',
  examSkill: 'Exam skill', checkpointQuiz: 'Sunday quiz', exitTicket: 'Exit ticket', separates: 'Separate sciences only',
};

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
