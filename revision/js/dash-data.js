// Teacher dashboard data. Three ways in, all ending in the same shape:
//   { students: Map(code -> {code, classId, tier}), completions: [...], attempts: [...] }
// 1. Supabase (staff sign in; rows are read with the staff session token).
// 2. Files dropped in: student export files, a paper-slip CSV, a class list CSV.
// 3. Demo data, so the dashboard can be tried before anything is set up.
// Names never come from Supabase. A names file is read in this browser only.

import { SYNC } from '../config.js';
import { forTier, marksFor, blocksFor } from './core.js';

// Reads a tier from a class list: F or H for Combined, three letters (Biology,
// Chemistry, Physics) such as HFH for separate sciences, or words.
export function parseTier(v) {
  const t = String(v || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (/^[FH]{3}$/.test(t)) return t;
  if (t.startsWith('F')) return 'F';
  if (t.startsWith('H')) return 'H';
  return null;
}

export const emptyData = () => ({ students: new Map(), completions: [], attempts: [], roster: null });

// ---------- Supabase ----------
const TOKEN_KEY = 'gcse100.staff';
export const cloudConfigured = () => Boolean(SYNC.supabaseUrl && SYNC.supabaseAnonKey);

export function getSession() {
  // Back from "Sign in with Microsoft": the token arrives in the URL hash.
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (h.get('access_token')) {
    const s = { token: h.get('access_token'), expires: Date.now() + Number(h.get('expires_in') || 3600) * 1000 };
    try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s)); } catch { /* private window */ }
    history.replaceState(null, '', location.pathname + location.search);
    return s;
  }
  try {
    const s = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
    return s && s.expires > Date.now() ? s : null;
  } catch { return null; }
}
export function signOut() { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }

export function microsoftEnabled() {
  return SYNC.microsoftSignIn === true;
}

export function microsoftSignInUrl() {
  const back = location.origin + location.pathname;
  return `${SYNC.supabaseUrl}/auth/v1/authorize?provider=azure&redirect_to=${encodeURIComponent(back)}`;
}

export async function passwordSignIn(email, password) {
  const r = await fetch(`${SYNC.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SYNC.supabaseAnonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error('Sign-in failed. Check the email and password.');
  const j = await r.json();
  // Accounts start with a temporary password from the school; until the
  // member of staff picks their own, we ask them to change it.
  const s = { token: j.access_token, expires: Date.now() + (j.expires_in || 3600) * 1000,
    password: true, mustChange: !j.user?.user_metadata?.password_set };
  saveSession(s);
  return s;
}
function saveSession(s) { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(s)); } catch { /* private window */ } }

export async function changePassword(session, password) {
  const r = await fetch(`${SYNC.supabaseUrl}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: SYNC.supabaseAnonKey, Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, data: { password_set: true } }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const code = j.error_code || j.code || '';
    if (r.status === 401) throw new Error('Your sign-in has expired. Sign out and sign in again.');
    if (code === 'same_password') throw new Error('Choose a password that is different from your temporary one.');
    if (code === 'weak_password') throw new Error(`That password is too weak. ${j.msg || j.message || ''}`.trim());
    if (code === 'reauthentication_needed') throw new Error('Supabase needs you to confirm by email first. Ask the dashboard owner to reset your password instead.');
    throw new Error(j.msg || j.message || `Could not change the password (${r.status}).`);
  }
  session.mustChange = false;
  saveSession(session);
}

const camel = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const snake = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()), v]));

async function readAll(table, token, select = '*') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${SYNC.supabaseUrl}/rest/v1/${table}?select=${select}&limit=1000&offset=${offset}`, {
      headers: { apikey: SYNC.supabaseAnonKey, Authorization: `Bearer ${token}` },
    });
    if (r.status === 401) throw new Error('Your sign-in has expired. Sign in again.');
    if (!r.ok) throw new Error(`Could not read ${table} (${r.status}).`);
    const rows = await r.json();
    out.push(...rows.map(camel));
    if (rows.length < 1000) return out;
  }
}

export async function fromSupabase(session) {
  const [students, completions, attempts, roster] = await Promise.all([
    readAll('students', session.token),
    readAll('day_completions', session.token),
    readAll('attempts', session.token, 'student_id,day_number,task_id,score,max_score,unit_id,is_review'),
    readRoster(session),
  ]);
  const d = emptyData();
  students.forEach((s) => d.students.set(s.studentId, { code: s.studentId, classId: s.classId, tier: s.tier }));
  // The class list teachers uploaded: pupils who haven't signed in yet show as
  // not started, and the teacher's class wins over the one a pupil picked.
  d.roster = roster;
  (roster || []).forEach((r) => {
    const s = d.students.get(r.studentId);
    if (s) { if (r.classId) s.classId = r.classId; } else d.students.set(r.studentId, { code: r.studentId, classId: r.classId || '?', tier: '' });
  });
  d.completions = completions;
  d.attempts = attempts;
  return d;
}

// ---------- class lists (the roster table, see supabase-roster.sql) ----------
// Codes and classes only: names stay in the teacher's spreadsheet.
// Returns null when the roster table hasn't been set up yet.
export async function readRoster(session) {
  try { return await readAll('roster', session.token, 'student_id,class_id'); }
  catch (e) { if (/expired/.test(e.message)) throw e; return null; }
}

export async function saveRoster(session, rows) {
  const r = await fetch(`${SYNC.supabaseUrl}/rest/v1/roster?on_conflict=student_id`, {
    method: 'POST',
    headers: { apikey: SYNC.supabaseAnonKey, Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows.map((p) => ({ student_id: p.code, class_id: p.cls || null }))),
  });
  if (r.status === 401) throw new Error('Your sign-in has expired. Sign in again.');
  if (!r.ok) throw new Error(`Saving to 100 Days failed (${r.status}). ${r.status === 404 ? 'The class list table is not set up yet (see supabase-roster.sql).' : ''}`);
}

export async function saveSlipsToSupabase(session, rows) {
  const r = await fetch(`${SYNC.supabaseUrl}/rest/v1/day_completions`, {
    method: 'POST',
    headers: { apikey: SYNC.supabaseAnonKey, Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows.map(snake)),
  });
  if (!r.ok) throw new Error(`Saving failed (${r.status}).`);
}

// ---------- files ----------
function parseCsv(text) {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(/[,\t;]/).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const pick = (o, ...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== '') return o[k]; return ''; };

// Returns { kind, count } and merges into data (and names, which stay in memory).
export function importFile(name, text, data, names, ctx) {
  const t = text.trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    if (j.kind !== 'student-export') throw new Error(`${name} is not a student export file.`);
    if (j.studentId) mergeStudent(data, { code: j.studentId, classId: j.classId || '?', tier: j.tier || 'H' });
    j.completions.forEach((c) => upsert(data.completions, c, (x) => x.studentId === c.studentId && x.dayNumber === c.dayNumber));
    j.attempts.forEach((a) => upsert(data.attempts, a, (x) => x.studentId === a.studentId && x.taskId === a.taskId));
    return { kind: 'student export', count: j.completions.length };
  }
  const rows = parseCsv(t);
  if (!rows.length) throw new Error(`${name} has no rows.`);
  const cols = Object.keys(rows[0]);
  const code = (r) => pick(r, 'code', 'studentcode', 'studentid', 'id').toUpperCase();
  if (cols.some((c) => c === 'day' || c === 'daynumber') && cols.some((c) => /score|total/.test(c))) {
    let n = 0;
    for (const r of rows) {
      const c = code(r); const day = Number(pick(r, 'day', 'daynumber')); const score = Number(pick(r, 'score', 'totalscore', 'total'));
      if (!c || !day || Number.isNaN(score)) continue;
      const tier = data.students.get(c)?.tier || 'H';
      const max = ctx.content[day] ? marksFor(ctx.content[day], tier) : score;
      const conf = Number(pick(r, 'confidence', 'conf')) || null;
      if (data.completions.some((x) => x.studentId === c && x.dayNumber === day && x.mode === 'web')) continue;
      upsert(data.completions, { studentId: c, dayNumber: day, mode: 'paper', completed: true, totalScore: score, maxScore: max, overallConfidence: conf, source: 'slip-csv', enteredBy: 'staff', recordedAt: ctx.dateOf(day) + 'T16:00:00Z' },
        (x) => x.studentId === c && x.dayNumber === day);
      n++;
    }
    return { kind: 'paper slips', count: n };
  }
  if (cols.some((c) => /code|studentid/.test(c))) {
    let n = 0;
    for (const r of rows) {
      const c = code(r); if (!c) continue;
      const nm = pick(r, 'name', 'studentname', 'fullname') || [pick(r, 'firstname', 'forename'), pick(r, 'surname', 'lastname')].filter(Boolean).join(' ');
      if (nm) names.set(c, nm);
      const cls = pick(r, 'class', 'classid', 'group', 'form'); const tier = parseTier(pick(r, 'tier', 'tiers'));
      if (cls || tier) mergeStudent(data, { code: c, classId: cls || data.students.get(c)?.classId || '?', tier: tier || data.students.get(c)?.tier || 'H' });
      n++;
    }
    return { kind: names.size ? 'class list (names kept on this computer only)' : 'class list', count: n };
  }
  throw new Error(`${name}: I could not tell what this file is. See the help under "Data".`);
}
function upsert(list, row, same) { const i = list.findIndex(same); if (i >= 0) list[i] = row; else list.push(row); }
function mergeStudent(data, s) { data.students.set(s.code, { ...(data.students.get(s.code) || {}), ...s }); }

export function slipsCsv(rows) {
  return 'code,day,score,confidence\n' + rows.map((r) => [r.studentId, r.dayNumber, r.totalScore, r.overallConfidence ?? ''].join(',')).join('\n') + '\n';
}

// ---------- demo ----------
// Three made-up classes with realistic patterns: steady workers, students who
// fade after Christmas, paper-only students, and a few who never start.
export function demoData(ctx, asOf) {
  let seed = 8464;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const d = emptyData();
  const classes = [['11X1', 'SEP'], ['11X2', 'H'], ['11Y3', 'F']];
  const hard = { C05: 0.15, C06: 0.2, P04: 0.12, P06: 0.15, B11: 0.1, C10: 0.1, MS: 0.05 };
  const due = ctx.dueDays(asOf);
  let k = 0;
  for (const [cls, mainTier] of classes) {
    for (let i = 0; i < 24; i++) {
      const code = 'WA' + String(2700 + (k++ * 37) % 9000).padStart(4, '0');
      const tier = mainTier === 'SEP' ? (rnd() < 0.7 ? 'HHH' : ['HHF', 'HFH', 'FHH', 'HFF'][Math.floor(rnd() * 4)]) : mainTier === 'H' && rnd() < 0.12 ? 'F' : mainTier;
      d.students.set(code, { code, classId: cls, tier });
      const r = rnd();
      const habit = r < 0.05 ? 0 : r < 0.15 ? 0.35 : r < 0.38 ? 0.68 : 0.93; // chance of doing a day
      const fade = rnd() < 0.18; // tails off in the new year
      const paperFan = rnd() < 0.35;
      const ability = Math.min(0.92, Math.max(0.25, (tier.includes('H') ? 0.68 : 0.62) + (rnd() - 0.5) * 0.45));
      for (const n of due) {
        const date = ctx.dateOf(n);
        const p = habit * (fade && date > '2027-01-10' ? 0.4 : 1);
        if (rnd() > p) continue;
        const day = ctx.content[n];
        const web = paperFan ? rnd() < 0.25 : rnd() < 0.7;
        const tasks = blocksFor(day, tier).flatMap((b) => b.tasks);
        let total = 0; let max = 0;
        const attempts = tasks.map((t) => {
          const pen = hard[t.unitId] || (t.mathsSkillIds?.length ? hard.MS : 0);
          const pr = Math.max(0.05, ability - pen + (rnd() - 0.5) * 0.3);
          const score = Math.round(t.marks * Math.min(1, Math.max(0, pr + (rnd() - 0.5) * 0.4)));
          total += score; max += t.marks;
          return { studentId: code, dayNumber: n, taskId: t.taskId, mode: 'web', score, maxScore: t.marks, unitId: t.unitId, isReview: Boolean(t.reviewOf) };
        });
        const at = `${date}T${String(16 + Math.floor(rnd() * 5)).padStart(2, '0')}:10:00Z`;
        const conf = Math.min(3, Math.max(1, Math.round(1 + ability * 2.4 + (rnd() - 0.5))));
        if (web) {
          d.attempts.push(...attempts);
          d.completions.push({ studentId: code, dayNumber: n, mode: 'web', completed: true, totalScore: total, maxScore: max, confidence: day.focusUnits.map((u) => ({ unitId: u, rating: conf })), recordedAt: at });
        } else {
          d.completions.push({ studentId: code, dayNumber: n, mode: 'paper', completed: true, totalScore: total, maxScore: marksFor(day, tier), overallConfidence: conf, recordedAt: at });
        }
      }
    }
  }
  return d;
}
