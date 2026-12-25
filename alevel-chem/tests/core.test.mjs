import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, mark, topCode, addDays, daysBetween, indexData } from '../js/core.js';

test('parseNumber reads standard form in every way students type it', () => {
  assert.equal(parseNumber('1.2 x 10^-3'), 0.0012);
  assert.equal(parseNumber('1.2×10-3'), 0.0012);
  assert.equal(parseNumber('1.2e-3'), 0.0012);
  assert.equal(parseNumber('−4.5'), -4.5);
  assert.equal(parseNumber('abc'), null);
});

const num = { type: 'numeric', marks: 2, answer: 0.012, unit: 'mol dm⁻³', tolerance: { mode: 'percent', value: 1 } };
test('numeric marking applies percentage tolerance', () => {
  assert.equal(mark(num, { value: '0.0121' }).score, 2);
  assert.equal(mark(num, { value: '0.013' }).score, 0);
  assert.equal(mark(num, { value: '0.013', methodMarks: 1 }).score, 1);
});
test('numeric marking drops a mark for the wrong significant figures', () => {
  const r = mark({ ...num, sigFigs: 3 }, { value: '0.01200' });
  assert.equal(r.score, 1);
  assert.equal(r.detail.reason, 'sig-figs');
});
test('cloze is case-insensitive and partial', () => {
  const t = { type: 'cloze', marks: 2, text: '[[1]] [[2]]', gaps: [{ gap: 1, accept: ['Nucleophile'] }, { gap: 2, accept: ['lone pair'] }] };
  assert.equal(mark(t, { 1: 'nucleophile', 2: 'x' }).score, 1);
});
test('self-assessed required point caps at max - 1', () => {
  const t = { type: 'selfAssessed', marks: 2, markScheme: { style: 'points', points: [{ text: 'a', marks: 1, required: true }, { text: 'b', marks: 1 }, { text: 'c', marks: 1 }] } };
  assert.equal(mark(t, { points: [1, 2] }).score, 1);
  assert.equal(mark(t, { points: [0, 1] }).score, 2);
});
test('date helpers and spec codes', () => {
  assert.equal(topCode('3.1.9.2'), '3.1.9');
  assert.equal(addDays('2027-02-25', 4), '2027-03-01');
  assert.equal(daysBetween('2027-01-01', '2027-01-08'), 7);
});
test('indexData maps subsections to their section', () => {
  const D = indexData({
    map: { sections: [{ code: '3.1.9', subtopics: [['3.1.9.1', 'x']] }], required_practicals: [] },
    calendar: { days: [] }, sessions: { sessions: [] }, bank: { items: [{ taskId: 'B1' }] },
  });
  assert.equal(D.sections['3.1.9.1'].code, '3.1.9');
  assert.ok(D.tasks.B1);
});
