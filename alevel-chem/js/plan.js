// The revision calendar and the spaced warm-up. Pure functions, no DOM, so the
// app, print packs, dashboard and tests all share them.

import { addDays, daysBetween, topCode } from './core.js';

// ---------- calendar ----------
// calendar.days: [{ date, kind: 'study'|'rest'|'holiday'|'mock'|'exam', n, confirmed, note }]
// n is the session number for that date, or null. Only 'study' days count
// towards completion; a session on a holiday is optional catch-up.
export function dayInfo(iso, calendar) {
  const d = calendar.days.find((x) => x.date === iso);
  if (d) return { kind: d.kind, n: d.n ?? null, confirmed: Boolean(d.confirmed), note: d.note || '' };
  if (iso < calendar.days[0].date) return { kind: 'before', n: null, confirmed: true, note: '' };
  return { kind: 'after', n: null, confirmed: true, note: '' };
}
export const countsForCompletion = (d) => d.kind === 'study' && d.n != null;

// The session to show on a given day: today's if there is one, else the next one.
export function nextSession(iso, calendar) {
  const d = calendar.days.find((x) => x.date >= iso && x.n != null);
  return d ? d.n : null;
}
export const dateOfSession = (n, calendar) => calendar.days.find((x) => x.n === n)?.date ?? null;
// Session numbers that were due (study days) on or before iso.
export const dueSessions = (iso, calendar) => calendar.days.filter((x) => countsForCompletion(x) && x.date <= iso).map((x) => x.n);

// ---------- taught gating ----------
// A section that teachers have not finished teaching joins the cycle 7 days
// after it is marked taught (by its code or its top-level section), and in any
// case on the fallback date (first day back after Easter).
export function available(code, taught, iso, map) {
  const ts = map.teaching_status;
  if (!ts) return true;
  const top = topCode(code);
  if (!ts.untaught.some((u) => u.code === top)) return true;
  if (iso >= ts.rule.fallback_entry) return true;
  const when = taught[code] || taught[top];
  return Boolean(when) && iso >= addDays(when, ts.rule.delay_days_after_taught);
}

// ---------- spaced warm-up ----------
export const GAPS = [1, 3, 7, 14, 28];
export const HIGH_YIELD_CAP = 14;

// Days until a task should come back, from its correct-answer streak.
export function gapFor(h, highYield) {
  if (!h.correct) return 1;
  const g = GAPS[Math.min(Math.max(h.streak - 1, 0), GAPS.length - 1)];
  return highYield ? Math.min(g, HIGH_YIELD_CAP) : g;
}

/**
 * Chooses n warm-up task ids for a student on a date.
 * history: taskId -> { last: 'YYYY-MM-DD', correct, streak }
 * bank: [{ taskId, specCodes: [...] }], D.sections for branch and high yield.
 * exclude: task ids already in today's session.
 * Overdue items first (most overdue relative to their gap), then unseen items
 * from available sections, taken in turn from physical, inorganic and organic.
 */
export function warmup({ history, bank, sections, taught, map, iso, n = 8, exclude = [] }) {
  const skip = new Set(exclude);
  const ok = (t) => !skip.has(t.taskId) && t.specCodes.every((c) => available(c, taught, iso, map) && sections[c]);
  const due = [];
  const unseen = { physical: [], inorganic: [], organic: [] };
  for (const t of bank) {
    if (!ok(t)) continue;
    const h = history[t.taskId];
    const sec = sections[t.specCodes[0]];
    if (h) {
      if (h.last >= iso) continue;
      const gap = gapFor(h, sec.high_yield);
      const late = daysBetween(h.last, iso) / gap;
      if (late >= 1) due.push({ id: t.taskId, late, branch: sec.branch });
    } else unseen[sec.branch].push(t.taskId);
  }
  due.sort((a, b) => b.late - a.late || (a.id < b.id ? -1 : 1));
  const out = due.slice(0, n).map((d) => d.id);
  // Rotate the starting branch by date so no branch always comes first.
  const order = ['physical', 'inorganic', 'organic'];
  const start = Number(iso.slice(-2)) % 3;
  const lanes = [0, 1, 2].map((i) => rotate(unseen[order[(start + i) % 3]], iso));
  for (let i = 0; out.length < n && lanes.some((l) => l.length); i++) {
    const lane = lanes[i % 3];
    if (lane.length) out.push(lane.shift());
  }
  return out;
}

// Deterministic shuffle by date, so a day's warm-up is stable on reload.
function rotate(ids, iso) {
  if (!ids.length) return ids;
  const k = [...iso].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % ids.length;
  return [...ids.slice(k), ...ids.slice(0, k)];
}

// ---------- streaks ----------
// Consecutive study days completed, counting back from the latest study day
// on or before iso. Rest days, holidays, mocks and exams never break it, and
// today only counts once it is done.
export function streak(completedNumbers, iso, calendar) {
  const done = new Set(completedNumbers);
  let s = 0;
  for (const d of [...calendar.days].reverse()) {
    if (d.date > iso || !countsForCompletion(d)) continue;
    if (done.has(d.n)) s++;
    else if (d.date === iso) continue;
    else break;
  }
  return s;
}
