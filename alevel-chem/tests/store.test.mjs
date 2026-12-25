import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
let reply = () => ({ status: 200, body: { stored: [] } });
const calls = [];
globalThis.fetch = async (url, opt) => {
  const body = JSON.parse(opt.body); calls.push({ url, body });
  const r = reply(body);
  return { status: r.status, ok: r.status < 300, json: async () => r.body };
};
const store = await import('../js/store.js');

const att = (taskId, score) => ({ taskId, specCode: '3.1.9', type: 'numeric', marking: 'auto', score, maxScore: 1, answeredAt: '2027-01-05T10:00:00Z', sessionId: 'S001' });
const comp = { sessionId: 'S001', plannedDay: '2027-01-05', startedAt: '2027-01-05T09:50:00Z', completedAt: '2027-01-05T10:20:00Z', itemsTotal: 2, itemsDone: 2 };

beforeEach(() => { mem.clear(); store.reloadForTests(); calls.length = 0; store.setProfile({ code: 'BC7DF9' }); });

test('a 503 keeps everything queued', async () => {
  reply = () => ({ status: 503 });
  await store.saveSession(1, comp, [att('T1', 1), att('T2', 0)]);
  assert.equal(store.pendingCount(), 3);
});

test('a 200 clears the queue and sends client ids', async () => {
  reply = (b) => ({ status: 200, body: { stored: b.p_attempts.map((a) => a.id) } });
  await store.saveSession(1, comp, [att('T1', 1)]);
  assert.equal(store.pendingCount(), 0);
  assert.match(calls[0].body.p_attempts[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(calls[0].body.p_attempts[0].item_id, 'T1');
  assert.equal(calls[0].body.p_code, 'BC7DF9');
});

test('history tracks a correct streak for the warm-up', async () => {
  reply = () => ({ status: 503 });
  await store.saveSession(1, comp, [att('T1', 1)]);
  await store.saveSession(2, { ...comp, sessionId: 'S002' }, [att('T1', 1)]);
  assert.equal(store.getHistory().T1.streak, 2);
  await store.saveSession(3, { ...comp, sessionId: 'S003' }, [att('T1', 0)]);
  assert.equal(store.getHistory().T1.streak, 0);
});

test('sign-in rejects a badly formed code without calling the server', async () => {
  const r = await store.signIn('ab');
  assert.equal(r.reason, 'format');
  assert.equal(calls.length, 0);
});

test('sign-in caches the taught list', async () => {
  reply = () => ({ status: 200, body: { code: 'BC7DF9', cohort: {}, taught: { '3.1.12': '2027-02-01' }, settings: {} } });
  const r = await store.signIn('bc7-df9');
  assert.ok(r.ok);
  assert.equal(store.getTaught()['3.1.12'], '2027-02-01');
});
