// Local-first storage. Everything is saved in this browser first, so the app
// works offline and with no account. If config.js names a Supabase project,
// finished sessions and answers are queued and sent in batches to the checked
// function al_student_sync (see supabase-alevel.sql). Each answer carries an id
// made on this device, so sending the same batch twice stores it once.
// No names are ever stored: students use the pseudonymous code from school.

import { SYNC } from '../config.js';

const KEY = 'alchem.v1';
const BATCH = 200;
const blank = () => ({ profile: null, settings: {}, completions: {}, attempts: {}, history: {}, drafts: {}, queue: { sessions: [], attempts: [] }, taught: {}, failed: [] });

const ls = () => globalThis.localStorage;
function read() {
  try {
    const s = JSON.parse(ls().getItem(KEY) || 'null');
    return s ? { ...blank(), ...s } : blank();
  } catch { return blank(); }
}
let state = read();
function write() {
  try { ls().setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}

export const CODE_RE = /^[A-Z0-9]{6,12}$/;
export const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const getProfile = () => state.profile;
export function setProfile(p) { state.profile = p; write(); }
export const getSettings = () => state.settings;
export function setSetting(k, v) { state.settings[k] = v; write(); }

// Sections the teachers have marked taught: { '3.1.12': '2027-02-01', ... }.
// Cached here so the warm-up still respects it offline.
export const getTaught = () => state.taught || {};
export function setTaught(t) { state.taught = t || {}; write(); }

export const getDraft = (n) => state.drafts[n] || {};
export function saveDraft(n, d) { state.drafts[n] = d; write(); }
export const getCompletion = (n) => state.completions[n];
export const allCompletions = () => state.completions;
export const allAttempts = () => state.attempts;

// Per-task history used by the spaced warm-up: taskId -> { last, correct, streak }.
export const getHistory = () => state.history;

const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));

/**
 * A finished (or partly finished) session: one completion plus one attempt per
 * answered task. attempts: [{ taskId, specCode, type, marking, score, maxScore,
 * practicalId?, mathsStrand?, paperRef?, timeS?, answeredAt }].
 */
export function saveSession(n, completion, attempts) {
  const stamped = attempts.map((a) => ({ id: uuid(), ...a }));
  state.completions[n] = completion;
  state.attempts[n] = [...(state.attempts[n] || []), ...stamped];
  for (const a of stamped) {
    const h = state.history[a.taskId] || { streak: 0 };
    const ok = a.score >= a.maxScore;
    state.history[a.taskId] = { last: a.answeredAt.slice(0, 10), correct: ok, streak: ok ? h.streak + 1 : 0, spec: a.specCode };
  }
  delete state.drafts[n];
  state.queue.sessions.push({
    session_id: completion.sessionId, planned_day: completion.plannedDay, started_at: completion.startedAt,
    completed_at: completion.completedAt || null, items_total: completion.itemsTotal, items_done: completion.itemsDone,
  });
  state.queue.attempts.push(...stamped.map(toRow));
  write();
  return flush();
}

function toRow(a) {
  return {
    id: a.id, session_id: a.sessionId || null, item_id: a.taskId, spec_code: a.specCode, item_type: a.type === 'selfAssessed' ? 'self_assess' : a.type,
    marking: a.marking, score: a.score, max_score: a.maxScore, practical_id: a.practicalId ?? null, maths_strand: a.mathsStrand ?? null,
    paper_ref: a.paperRef ?? null, time_s: a.timeS ?? null, answered_at: a.answeredAt,
  };
}

export const pendingCount = () => state.queue.sessions.length + state.queue.attempts.length;
export const syncEnabled = () => Boolean(SYNC.supabaseUrl && SYNC.supabaseAnonKey);

function anonHeaders() {
  const k = SYNC.supabaseAnonKey;
  return { apikey: k, 'Content-Type': 'application/json', ...(k.startsWith('eyJ') ? { Authorization: `Bearer ${k}` } : {}) };
}
const rpc = (fn, body) => fetch(`${SYNC.supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: anonHeaders(), body: JSON.stringify(body) });

let flushing = null;
export function flush() {
  if (!syncEnabled() || flushing || !pendingCount() || globalThis.navigator?.onLine === false || !state.profile) return flushing || Promise.resolve(false);
  flushing = (async () => {
    try {
      while (pendingCount()) {
        const sessions = state.queue.sessions.slice(0, 50);
        const attempts = state.queue.attempts.slice(0, BATCH);
        const r = await rpc('al_student_sync', { p_code: state.profile.code, p_sessions: sessions, p_attempts: attempts });
        if (r.status >= 500 || r.status === 429) return false; // busy or paused: keep it queued
        if (!r.ok) { // rejected (unknown code, bad row): set aside so it cannot block the queue
          state.failed = [...state.failed, { at: new Date().toISOString(), status: r.status, sessions, attempts }].slice(-20);
        } else {
          const { stored = [] } = await r.json();
          const ok = new Set(stored);
          const lost = attempts.filter((a) => !ok.has(a.id));
          if (lost.length) state.failed = [...state.failed, { at: new Date().toISOString(), status: 'not-stored', attempts: lost }].slice(-20);
        }
        state.queue.sessions.splice(0, sessions.length);
        state.queue.attempts.splice(0, attempts.length);
        write();
      }
      return true;
    } catch { return false; } finally { flushing = null; }
  })();
  return flushing;
}
globalThis.addEventListener?.('online', () => flush());

// Sign in: checks the code with the server when online. Returns
// { ok: true, profile } or { ok: false, reason: 'unknown' | 'offline' }.
export async function signIn(rawCode) {
  const code = normCode(rawCode);
  if (!CODE_RE.test(code)) return { ok: false, reason: 'format' };
  if (!syncEnabled()) { setProfile({ code }); return { ok: true, profile: state.profile }; }
  try {
    const r = await rpc('al_student_login', { p_code: code });
    if (!r.ok) return { ok: false, reason: 'server' };
    const j = await r.json();
    if (!j) return { ok: false, reason: 'unknown' };
    setProfile({ code, cohort: j.cohort });
    setTaught(j.taught);
    if (j.settings && Object.keys(j.settings).length) { state.settings = { ...j.settings, ...state.settings }; write(); }
    flush();
    return { ok: true, profile: state.profile };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

// Refresh the taught list quietly when the app opens online.
export async function refresh() {
  if (!syncEnabled() || !state.profile || globalThis.navigator?.onLine === false) return;
  try {
    const r = await rpc('al_student_login', { p_code: state.profile.code });
    if (r.ok) { const j = await r.json(); if (j) setTaught(j.taught); }
  } catch { /* offline: keep the cached list */ }
  flush();
}

export function saveSettingsRemote() {
  if (!syncEnabled() || !state.profile) return;
  rpc('al_student_save_settings', { p_code: state.profile.code, p_settings: state.settings }).catch(() => {});
}

export function exportJson() {
  const { profile, completions, attempts } = state;
  return JSON.stringify({ kind: 'alevel-chem-export', exportedAt: new Date().toISOString(), code: profile?.code, completions: Object.values(completions), attempts: Object.values(attempts).flat() }, null, 1);
}
export function resetAll() { state = blank(); write(); }
// Tests only: reload state from storage.
export function reloadForTests() { state = read(); }
