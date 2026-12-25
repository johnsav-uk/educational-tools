// Writes data/calendar-7405-2027.json: one row per day from the Christmas
// holiday to Paper 3, with the session number for each day that has one.
// Run: node alevel-chem/tools/build-calendar.mjs
//
// AQA exam dates are confirmed (AQA May/June 2027 timetable v1.2). John
// confirmed the mock weeks and the return after Easter (25 Dec 2026); the
// other holiday dates are still assumed: change HOLIDAYS / MOCKS and re-run.
// Rest days are Friday and Saturday (John, 25 Dec 2026): sessions run
// Sunday to Thursday.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const START = '2026-12-19';
export const END = '2027-06-17';
export const EXAMS = { '2027-05-28': '7405/1 Paper 1 (AM)', '2027-06-10': '7405/2 Paper 2 (AM)', '2027-06-17': '7405/3 Paper 3 (AM)' };
export const HOLIDAYS = [
  ['2026-12-19', '2027-01-04', 'Christmas holiday (4 Jan INSET)'],
  ['2027-02-13', '2027-02-21', 'February half term'],
  ['2027-03-27', '2027-04-11', 'Easter holiday'],
  ['2027-05-03', '2027-05-03', 'Early May bank holiday'],
  ['2027-05-29', '2027-06-06', 'May half term'],
];
export const REST_DAYS = [5, 6]; // getUTCDay: 5 = Friday, 6 = Saturday
export const CONFIRMED = [['2027-01-11', '2027-01-22'], ['2027-03-27', '2027-04-11']];
export const MOCKS = [['2027-01-11', '2027-01-22', 'Year 13 mocks']];
// Optional sessions offered on holiday dates (never count against anyone).
export const HOLIDAY_SESSIONS = ['2026-12-21', '2026-12-22', '2026-12-23', '2027-03-30', '2027-05-31'];
export const STAGES = [
  ['2026-12-19', 'diagnose', 'Diagnose and prepare for mocks'],
  ['2027-01-11', 'mocks', 'Mocks'],
  ['2027-01-23', 'rebuild', 'Rebuild from mock evidence'],
  ['2027-02-13', 'coverage', 'Coverage cycle'],
  ['2027-03-27', 'technique', 'Paper 1 push and exam technique'],
  ['2027-05-08', 'runin', 'Full papers run-in'],
];

const inRange = (d, list) => list.find(([a, b]) => d >= a && d <= b);
const next = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);
const dow = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();

export function buildCalendar() {
  const days = [];
  let n = 0;
  for (let d = START; d <= END; d = next(d)) {
    const stage = STAGES.filter(([s]) => s <= d).at(-1)[1];
    let kind = 'study'; let note = ''; let confirmed = false;
    const hol = inRange(d, HOLIDAYS); const mock = inRange(d, MOCKS);
    if (inRange(d, CONFIRMED)) confirmed = true;
    if (EXAMS[d]) { kind = 'exam'; note = EXAMS[d]; confirmed = true; }
    else if (hol) { kind = 'holiday'; note = hol[2]; }
    else if (REST_DAYS.includes(dow(d))) kind = 'rest';
    else if (mock) { kind = 'mock'; note = mock[2]; }
    const hasSession = kind === 'study' || (kind === 'holiday' && HOLIDAY_SESSIONS.includes(d));
    days.push({ date: d, kind, n: hasSession ? ++n : null, stage, confirmed, ...(note ? { note } : {}) });
  }
  return {
    kind: 'calendar', course: '7405', cohort: 'Y13 2026-27', built: 'tools/build-calendar.mjs',
    restDays: ['Friday', 'Saturday'],
    note: 'Exam days are confirmed by AQA. The mock weeks and Easter holiday are confirmed by the school; other holiday dates are assumed.',
    stages: STAGES.map(([from, id, title]) => ({ id, title, from })),
    days,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('../data/calendar-7405-2027.json', import.meta.url);
  const cal = buildCalendar();
  writeFileSync(out, JSON.stringify(cal, null, 0).replace(/\},\{/g, '},\n{') + '\n');
  const sessions = cal.days.filter((d) => d.n != null);
  console.log(`${cal.days.length} days, ${sessions.length} sessions (${sessions.filter((d) => d.kind === 'study').length} on study days)`);
}
