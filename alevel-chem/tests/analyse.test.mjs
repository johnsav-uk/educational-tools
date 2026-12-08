import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyse, ragOf, RAG } from '../js/analyse.js';
import { buildCalendar } from '../tools/build-calendar.mjs';
import { dayInfo } from '../js/plan.js';

const cal = buildCalendar();
const map = JSON.parse(readFileSync(new URL('../data/curriculum-map-7405.json', import.meta.url)));
const sid = (d) => `S${String(dayInfo(d, cal).n).padStart(3, '0')}`;

test('RAG thresholds are the approved ones', () => {
  assert.equal(ragOf(80, RAG.completion), 'g'); assert.equal(ragOf(79, RAG.completion), 'a'); assert.equal(ragOf(49, RAG.completion), 'r');
  assert.equal(ragOf(70, RAG.accuracy), 'g'); assert.equal(ragOf(50, RAG.accuracy), 'a'); assert.equal(ragOf(null, RAG.accuracy), 'none');
});

test('completion counts holiday catch-up, ignores rest and mock days, caps at 100', () => {
  const data = {
    students: [{ code: 'BC7DF9' }],
    sessions: [
      { student_code: 'BC7DF9', session_id: sid('2026-12-21'), completed_at: '2026-12-21T10:00:00Z' }, // optional holiday session
      { student_code: 'BC7DF9', session_id: sid('2027-01-05'), completed_at: '2027-01-05T10:00:00Z' },
      { student_code: 'BC7DF9', session_id: sid('2027-01-06'), completed_at: '2027-01-06T10:00:00Z' },
    ],
    attempts: [],
  };
  // Due by Fri 15 Jan: 5-8 Jan = 4 study days (mocks and weekends do not count).
  const a = analyse(data, cal, map, '2027-01-15');
  assert.equal(a.dueCount, 4);
  assert.equal(a.rows[0].completion, 75);
  assert.equal(a.rows[0].ragC, 'a');
});

test('accuracy, topics and interventions', () => {
  const att = (code, spec, score, max = 1) => ({ student_code: code, item_id: 'x', spec_code: spec, marking: 'auto', score, max_score: max, answered_at: '2027-01-06T10:00:00Z' });
  const data = { students: [{ code: 'AAA222' }, { code: 'BBB333' }], sessions: [],
    attempts: [...Array(4)].map(() => att('AAA222', '3.1.9.1', 0)).concat([...Array(6)].map(() => att('BBB333', '3.1.9.2', 1)), [att('BBB333', '3.3.15', 1)]) };
  const a = analyse(data, cal, map, '2027-01-08');
  const A = a.rows.find((r) => r.code === 'AAA222');
  assert.equal(A.accuracy, 0); assert.equal(A.ragA, 'r');
  assert.equal(a.topics['BBB333|3.1.9'].acc, 100);
  assert.equal(a.cohortTopics['3.1.9'].acc, 60);
  assert.ok(a.interventions.some((i) => i.scope === 'student' && i.code === 'AAA222' && i.section === '3.1.9'));
  assert.ok(!a.interventions.some((i) => i.scope === 'cohort'), '60% is not under 60%');
});
