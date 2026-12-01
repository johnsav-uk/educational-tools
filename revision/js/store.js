// Local-first storage. Everything is saved in this browser first, so the app
// works with no account and no network. If config.js names a Supabase project,
// saved records are also queued and sent there for the teacher dashboard.
// No names are ever stored: students use the pseudonymous code from school.

import { SYNC } from '../config.js';

const KEY = 'gcse100.v1';
const blank = () => ({ profile: null, settings: {}, completions: {}, attempts: {}, drafts: {}, queue: [], practice: {} });

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s ? { ...blank(), ...s } : blank();
  } catch { return blank(); }
}
let state = read();
function write() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}

export const CODE_RE = /^[A-Z0-9]{6,12}$/;
export const getProfile = () => state.profile;
export function setProfile(p) {
  state.profile = p;
  state.queue.push({ table: 'students', row: { studentId: p.studentId, classId: p.classId, tier: p.tier } });
  write();
  flush();
}
export const getSettings = () => state.settings;
export function setSetting(k, v) { state.settings[k] = v; write(); }

// Practice tools (equation trainer, flashcards, virtual practicals): kept on
// this device only.
export const getPractice = (k) => (state.practice || {})[k] || {};
export function savePractice(k, v) { state.practice = { ...(state.practice || {}), [k]: v }; write(); }
export const allAttempts = () => state.attempts;

export const getDraft = (day) => state.drafts[day] || {};
export function saveDraft(day, draft) { state.drafts[day] = draft; write(); }

export const getCompletion = (day) => state.completions[day];
export const allCompletions = () => state.completions;

// A finished web session: one completion record plus one attempt per task.
export function saveWebSession(dayNumber, completion, attempts) {
  state.completions[dayNumber] = completion;
  state.attempts[dayNumber] = attempts;
  delete state.drafts[dayNumber];
  state.queue.push({ table: 'day_completions', row: clean(completion) }, ...attempts.map((a) => ({ table: 'attempts', row: a })));
  write();
  flush();
}

// The 10-second "Log paper session" box: day, code, total, confidence.
export function savePaperLog(rec) {
  const prev = state.completions[rec.dayNumber];
  if (prev && prev.mode === 'web') return { ok: false, reason: 'already-done-online' };
  state.completions[rec.dayNumber] = rec;
  state.queue.push({ table: 'day_completions', row: rec });
  write();
  flush();
  return { ok: true };
}

export const pendingCount = () => state.queue.length;
export const syncEnabled = () => Boolean(SYNC.supabaseUrl && SYNC.supabaseAnonKey);

let flushing = false;
export async function flush() {
  if (!syncEnabled() || flushing || !state.queue.length || !navigator.onLine) return;
  flushing = true;
  try {
    while (state.queue.length) {
      const item = state.queue[0];
      // Students never write tables directly: each record goes through a
      // checked function (see tools/supabase-schema.sql).
      const r = await fetch(`${SYNC.supabaseUrl}/rest/v1/rpc/${RPC[item.table]}`, {
        method: 'POST',
        headers: anonHeaders(),
        body: JSON.stringify({ r: toRow(item.row) }),
      });
      if (r.status >= 500 || r.status === 429) break; // server busy: keep it queued and try later
      if (!r.ok) state.failed = [...(state.failed || []), item].slice(-50); // rejected: set aside so it can't block the queue
      state.queue.shift();
      write();
    }
  } catch { /* offline or blocked: stays queued */ } finally { flushing = false; }
}
window.addEventListener('online', flush);

// Older projects give an "anon" JWT, newer ones a "publishable" key (sb_publishable_...).
// Only a JWT may go in the Authorization header; the gateway maps a bare apikey to the anon role.
function anonHeaders() {
  const k = SYNC.supabaseAnonKey;
  return { apikey: k, 'Content-Type': 'application/json', ...(k.startsWith('eyJ') ? { Authorization: `Bearer ${k}` } : {}) };
}
const RPC = { students: 'submit_student', day_completions: 'submit_completion', attempts: 'submit_attempt' };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));

// camelCase records -> snake_case columns (see tools/supabase-schema.sql).
function toRow(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = v;
  return out;
}

// A file the student can hand in (Teams/OneDrive) when sync is not set up.
export function exportJson() {
  const { profile, completions, attempts } = state;
  return JSON.stringify({ kind: 'student-export', exportedAt: new Date().toISOString(), studentId: profile?.studentId, classId: profile?.classId, tier: profile?.tier, completions: Object.values(completions).map(clean), attempts: Object.values(attempts).flat() }, null, 1);
}

export function resetAll() { state = blank(); write(); }
