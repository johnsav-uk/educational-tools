// Checks the content files before they go live. Run: node alevel-chem/tools/validate.mjs
// Exits 1 with a list of problems, or prints a summary and exits 0.
//
// Checks: unique task ids; every spec code is in the curriculum map; MCQ
// answers exist among the options; numeric answers are finite; cloze gaps
// match the [[n]] markers; self-assessed mark schemes can reach full marks;
// each session's own blocks take 30 to 40 minutes once the 5-minute warm-up
// is added; no session uses an untaught section before it can join the
// cycle; every session in the files has a date in the calendar.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { indexData, topCode } from '../js/core.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
export function validate({ map, calendar, sessions, bank }) {
  const errors = [];
  const D = indexData({ map, calendar, sessions, bank });
  const seen = new Set();
  const untaught = new Map(map.teaching_status.untaught.map((u) => [u.code, map.teaching_status.rule.fallback_entry]));

  const checkTask = (t, where, date) => {
    const at = `${where} ${t.taskId}`;
    if (seen.has(t.taskId)) errors.push(`${at}: duplicate task id`);
    seen.add(t.taskId);
    if (!Array.isArray(t.specCodes) || !t.specCodes.length) errors.push(`${at}: no specCodes`);
    for (const c of t.specCodes || []) {
      if (!D.sections[c]) errors.push(`${at}: spec code ${c} is not in the map`);
      if (date && untaught.has(topCode(c)) && date < untaught.get(topCode(c))) errors.push(`${at}: uses untaught section ${c} on ${date}`);
    }
    if (!(t.marks > 0)) errors.push(`${at}: marks must be positive`);
    if (!t.prompt) errors.push(`${at}: no prompt`);
    switch (t.type) {
      case 'mcq': {
        const ids = new Set(t.options.map((o) => o.id));
        if (t.options.length < 3) errors.push(`${at}: fewer than 3 options`);
        if (!t.answer.length || t.answer.some((a) => !ids.has(a))) errors.push(`${at}: answer not among the options`);
        break;
      }
      case 'numeric':
        if (!Number.isFinite(t.answer)) errors.push(`${at}: numeric answer is not a number`);
        if (!t.tolerance) errors.push(`${at}: no tolerance`);
        if (t.method && t.method.reduce((s, m) => s + m.marks, 0) !== t.marks) errors.push(`${at}: method marks do not add up to ${t.marks}`);
        break;
      case 'cloze': {
        const gaps = [...t.text.matchAll(/\[\[(\d+)\]\]/g)].map((m) => Number(m[1]));
        if (gaps.length !== t.gaps.length || gaps.some((g, i) => t.gaps[i].gap !== g)) errors.push(`${at}: gaps do not match the text`);
        if (t.gaps.some((g) => !g.accept?.length)) errors.push(`${at}: a gap has no accepted answer`);
        break;
      }
      case 'match':
        if (!t.pairs?.length) errors.push(`${at}: no pairs`);
        break;
      case 'selfAssessed': {
        const ms = t.markScheme;
        if (ms.style === 'points' && ms.points.reduce((s, p) => s + p.marks, 0) < t.marks) errors.push(`${at}: mark points cannot reach ${t.marks}`);
        if (ms.style === 'levels' && !ms.levels?.length) errors.push(`${at}: no levels`);
        break;
      }
      default: errors.push(`${at}: unknown type ${t.type}`);
    }
  };

  for (const t of bank.items) checkTask(t, 'bank', null);
  for (const s of sessions.sessions) {
    const day = calendar.days.find((d) => d.n === s.n);
    if (!day) { errors.push(`session ${s.n}: no date in the calendar`); continue; }
    if (s.id !== `S${String(s.n).padStart(3, '0')}`) errors.push(`session ${s.n}: id should be S${String(s.n).padStart(3, '0')}`);
    const minutes = s.blocks.reduce((m, b) => m + b.minutes, 0) + 5;
    if (minutes < 30 || minutes > 40) errors.push(`session ${s.n}: ${minutes} minutes including the warm-up (should be 30 to 40)`);
    for (const c of s.specCodes) if (!D.sections[c]) errors.push(`session ${s.n}: spec code ${c} not in the map`);
    for (const b of s.blocks) for (const t of b.tasks) checkTask(t, `session ${s.n}`, day.date);
  }
  return { errors, summary: `${sessions.sessions.length} sessions, ${seen.size} tasks (${bank.items.length} in the warm-up bank)` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
const { errors, summary } = validate({
  map: read('../data/curriculum-map-7405.json'), calendar: read('../data/calendar-7405-2027.json'),
  sessions: read('../data/sessions-7405.json'), bank: read('../data/bank-7405.json'),
});
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`OK: ${summary}`);
}
