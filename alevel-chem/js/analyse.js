// Dashboard analysis: pure functions over the rows the dashboard reads, so
// demo data, live data and tests all go through the same code. The rules
// match the al_v_* views in supabase-alevel.sql.

import { topCode, addDays } from './core.js';
import { dueSessions, streak } from './plan.js';

// Approved thresholds (Phase 1): completion G>=80 A>=50; accuracy G>=70 A>=50.
export const RAG = { completion: [80, 50], accuracy: [70, 50] };
export const ragOf = (v, [g, a]) => (v == null ? 'none' : v >= g ? 'g' : v >= a ? 'a' : 'r');
const pct = (n, d) => (d ? Math.round((100 * n) / d) : null);
const sessionNo = (id) => Number(String(id).replace(/^S0*/, ''));

/**
 * data: { students: [{code, lastSeen}], sessions: [{student_code, session_id, completed_at}],
 *         attempts: [{student_code, item_id, spec_code, marking, score, max_score, answered_at}] }
 * Returns { rows, topics, cohortTopics, interventions, dueCount }.
 */
export function analyse(data, calendar, map, asOf) {
  const due = dueSessions(asOf, calendar);
  const dueSet = new Set(due);
  const sections = map.sections.map((s) => s.code);
  const recentFrom = addDays(asOf, -14);
  const rows = data.students.map((s) => {
    const done = data.sessions.filter((r) => r.student_code === s.code && r.completed_at && r.completed_at.slice(0, 10) <= asOf).map((r) => sessionNo(r.session_id));
    const doneDue = done.filter((n) => dueSet.has(n)).length;
    // Catch-up on holidays counts: any completed session can fill a missed one.
    const completion = due.length ? Math.min(100, pct(done.length, due.length)) : null;
    const atts = data.attempts.filter((a) => a.student_code === s.code && a.answered_at.slice(0, 10) <= asOf);
    const acc = (list) => pct(list.reduce((n, a) => n + a.score, 0), list.reduce((n, a) => n + a.max_score, 0));
    const accuracy = acc(atts);
    return {
      code: s.code, lastSeen: s.lastSeen || null, due: due.length, done: done.length, doneDue,
      completion, accuracy, accAuto: acc(atts.filter((a) => a.marking === 'auto')), accSelf: acc(atts.filter((a) => a.marking === 'self')),
      acc14: acc(atts.filter((a) => a.answered_at.slice(0, 10) > recentFrom)), attempts: atts.length,
      streak: streak(done, asOf, calendar),
      ragC: due.length ? ragOf(completion, RAG.completion) : 'none', ragA: atts.length ? ragOf(accuracy, RAG.accuracy) : 'none',
    };
  });

  // Accuracy by top-level spec section, per student and for the cohort.
  const topics = {};
  const cohortTopics = {};
  for (const a of data.attempts) {
    if (a.answered_at.slice(0, 10) > asOf) continue;
    const c = topCode(a.spec_code);
    const k = `${a.student_code}|${c}`;
    for (const [m, key] of [[topics, k], [cohortTopics, c]]) {
      const t = (m[key] ||= { n: 0, score: 0, max: 0 });
      t.n++; t.score += a.score; t.max += a.max_score;
    }
  }
  for (const m of [topics, cohortTopics]) for (const t of Object.values(m)) t.acc = pct(t.score, t.max);

  // Intervention targets: a student under 50% on a section after 4 or more
  // questions; a section where the cohort is under 60% after 10 or more.
  const interventions = [];
  for (const [k, t] of Object.entries(topics)) {
    const [code, sec] = k.split('|');
    if (t.n >= 4 && t.acc < 50) interventions.push({ scope: 'student', code, section: sec, n: t.n, acc: t.acc });
  }
  for (const sec of sections) {
    const t = cohortTopics[sec];
    if (t && t.n >= 10 && t.acc < 60) interventions.push({ scope: 'cohort', code: null, section: sec, n: t.n, acc: t.acc });
  }
  interventions.sort((a, b) => a.acc - b.acc);
  for (const r of rows) if (r.ragC === 'r') interventions.push({ scope: 'completion', code: r.code, section: null, n: r.due, acc: r.completion });
  return { rows, topics, cohortTopics, interventions, dueCount: due.length };
}
