import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayInfo, nextSession, dueSessions, available, warmup, gapFor, streak } from '../js/plan.js';
import { indexData } from '../js/core.js';
import { buildCalendar } from '../tools/build-calendar.mjs';

const cal = buildCalendar();
const map = JSON.parse(readFileSync(new URL('../data/curriculum-map-7405.json', import.meta.url)));

test('calendar day kinds', () => {
  assert.equal(dayInfo('2027-01-16', cal).kind, 'rest');
  assert.equal(dayInfo('2027-01-12', cal).kind, 'mock');
  assert.equal(dayInfo('2027-05-28', cal).kind, 'exam');
  assert.equal(dayInfo('2027-05-28', cal).confirmed, true);
  assert.equal(dayInfo('2027-01-05', cal).kind, 'study');
  assert.equal(dayInfo('2027-01-05', cal).confirmed, false);
  assert.equal(dayInfo('2026-12-21', cal).kind, 'holiday');
  assert.ok(dayInfo('2026-12-21', cal).n, 'Christmas diagnostic is offered on a holiday');
});
test('rest and mock days point to the next session, and holiday sessions are not due', () => {
  const sat = nextSession('2027-01-16', cal);
  assert.equal(sat, dayInfo('2027-01-24', cal).n); // Sunday is a study day
  assert.equal(dayInfo('2027-01-08', cal).kind, 'rest'); // Friday
  assert.equal(dayInfo('2027-01-10', cal).kind, 'study');
  const due = dueSessions('2027-01-10', cal);
  assert.equal(due.length, 4);
  assert.ok(!due.includes(dayInfo('2026-12-21', cal).n));
});
test('untaught sections are gated until taught + 7 days, or Easter', () => {
  assert.equal(available('3.1.12', {}, '2027-04-11', map), false);
  assert.equal(available('3.1.12', {}, '2027-04-12', map), true);
  assert.equal(available('3.1.12.4', { '3.1.12': '2027-02-01' }, '2027-02-08', map), true);
  assert.equal(available('3.1.12', { '3.1.12': '2027-02-01' }, '2027-02-07', map), false);
  assert.equal(available('3.2.5.2', { '3.2.5.2': '2027-03-01' }, '2027-03-08', map), true);
  assert.equal(available('3.2.5.3', { '3.2.5.2': '2027-03-01' }, '2027-03-08', map), false);
  assert.equal(available('3.3.14', {}, '2026-12-21', map), true);
});
test('gaps grow 1, 3, 7, 14, 28 and high yield stops at 14', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((s) => gapFor({ correct: true, streak: s }, false)), [1, 3, 7, 14, 28]);
  assert.equal(gapFor({ correct: true, streak: 9 }, true), 14);
  assert.equal(gapFor({ correct: false, streak: 0 }, true), 1);
});
test('warm-up: overdue first, never untaught, interleaves branches', () => {
  const D = indexData({ map, calendar: cal, sessions: { sessions: [] }, bank: { items: [] } });
  const bank = [
    { taskId: 'P1', specCodes: ['3.1.9'] }, { taskId: 'P2', specCodes: ['3.1.2'] }, { taskId: 'A1', specCodes: ['3.1.12'] },
    { taskId: 'I1', specCodes: ['3.2.2'] }, { taskId: 'I2', specCodes: ['3.2.5'] }, { taskId: 'O1', specCodes: ['3.3.3'] }, { taskId: 'O2', specCodes: ['3.3.9'] },
  ];
  const history = { P2: { last: '2027-01-20', correct: true, streak: 2 }, O2: { last: '2027-01-26', correct: true, streak: 1 } };
  const ids = warmup({ history, bank, sections: D.sections, taught: {}, map, iso: '2027-01-27', n: 5 });
  assert.equal(ids[0], 'P2'); // 7 days late on a 3-day gap
  assert.ok(ids.includes('O2'));
  assert.ok(!ids.includes('A1') && !ids.includes('I2'));
  assert.equal(new Set(ids.slice(2).map((i) => i[0])).size, 3, 'unseen items rotate through the three branches');
  assert.deepEqual(ids, warmup({ history, bank, sections: D.sections, taught: {}, map, iso: '2027-01-27', n: 5 }), 'stable on reload');
});
test('streaks skip rest days (Fri, Sat) and mocks, and today only counts once done', () => {
  const n = (d) => dayInfo(d, cal).n;
  const done = [n('2027-01-07'), n('2027-01-10'), n('2027-01-24')];
  assert.equal(streak(done, '2027-01-24', cal), 3);
  assert.equal(streak(done.slice(0, 2), '2027-01-24', cal), 2);
  assert.equal(streak(done.slice(0, 2), '2027-01-25', cal), 0);
});
