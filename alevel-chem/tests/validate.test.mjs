import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from '../tools/validate.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const base = () => ({ map: read('../data/curriculum-map-7405.json'), calendar: read('../data/calendar-7405-2027.json'), sessions: read('../data/sessions-7405.json'), bank: read('../data/bank-7405.json') });

test('the committed content passes', () => assert.deepEqual(validate(base()).errors, []));
test('an untaught section in an early session is caught', () => {
  const d = base();
  d.sessions.sessions[3].blocks[0].tasks[0].specCodes = ['3.1.12.4'];
  assert.match(validate(d).errors.join('\n'), /untaught section 3\.1\.12\.4/);
});
test('a wrong MCQ answer id and an unknown spec code are caught', () => {
  const d = base();
  d.bank.items[0].answer = ['Z'];
  d.bank.items[1].specCodes = ['3.9.9'];
  const e = validate(d).errors.join('\n');
  assert.match(e, /answer not among the options/);
  assert.match(e, /3\.9\.9 is not in the map/);
});
