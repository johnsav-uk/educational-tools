// Teacher dashboard data for A-Level Chemistry Revision. Staff sign in with
// the same Supabase accounts as the 100 Days dashboard; rows are read from
// the al_ tables with the staff token, and RLS shows only cohorts the
// teacher has joined. Names never come from Supabase.
import { SYNC } from '../config.js';

export const emptyData = () => ({ cohort: null, students: [], sessions: [], attempts: [], taught: {} });

// ---------- Supabase sign-in (ported from revision/js/dash-data.js) ----------
const TOKEN_KEY = 'alchem.staff';
export const cloudConfigured = () => Boolean(SYNC.supabaseUrl && SYNC.supabaseAnonKey);

export function getSession() {
  try {
    const s = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
    return s && s.expires > Date.now() ? s : null;
  } catch { return null; }
}
export function signOut() { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }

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

// ---------- reading and writing ----------
const auth = (s) => ({ apikey: SYNC.supabaseAnonKey, Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' });
async function rest(session, path, opts = {}) {
  const r = await fetch(`${SYNC.supabaseUrl}/rest/v1/${path}`, { ...opts, headers: { ...auth(session), ...(opts.headers || {}) } });
  if (r.status === 401) throw new Error('Your sign-in has expired. Sign in again.');
  if (r.status === 404 && /al_/.test(path)) throw new Error('The A-level tables are not set up yet. Run alevel-chem/supabase-alevel.sql in the Supabase SQL editor.');
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || `Request failed (${r.status}).`); }
  return r.status === 204 ? null : r.json();
}
async function readAll(session, table, select = '*') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await rest(session, `${table}?select=${select}&limit=1000&offset=${offset}`);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// Cohorts this teacher has joined, and those they could join.
export async function myCohorts(session) { return rest(session, 'al_cohorts?select=id,label,exam_year&order=exam_year.desc'); }
export async function joinableCohorts(session) { return rest(session, 'rpc/al_list_cohorts', { method: 'POST', body: '{}' }); }
export async function joinCohort(session, cohortId, displayName) {
  return rest(session, 'rpc/al_join_cohort', { method: 'POST', body: JSON.stringify({ p_cohort: cohortId, p_display_name: displayName }) });
}

export async function fromSupabase(session, cohort) {
  const [students, sessions, attempts, taught] = await Promise.all([
    readAll(session, 'al_students', 'code,active,last_seen_at,cohort_id'),
    readAll(session, 'al_session_log', 'student_code,session_id,planned_day,completed_at,items_total,items_done'),
    readAll(session, 'al_attempts', 'student_code,item_id,spec_code,marking,score,max_score,answered_at'),
    readAll(session, 'al_cohort_taught', 'spec_code,taught_on,cohort_id'),
  ]);
  const mine = (r) => r.cohort_id === cohort.id;
  const codes = new Set(students.filter(mine).map((s) => s.code));
  return {
    cohort,
    students: students.filter((s) => mine(s) && s.active).map((s) => ({ code: s.code, lastSeen: s.last_seen_at })),
    sessions: sessions.filter((r) => codes.has(r.student_code)),
    attempts: attempts.filter((r) => codes.has(r.student_code)).map((a) => ({ ...a, score: Number(a.score), max_score: Number(a.max_score) })),
    taught: Object.fromEntries(taught.filter(mine).map((t) => [t.spec_code, t.taught_on])),
  };
}

// Mark a spec code taught on a date, or clear it (date null).
export async function setTaught(session, cohortId, specCode, date) {
  if (!date) return rest(session, `al_cohort_taught?cohort_id=eq.${cohortId}&spec_code=eq.${encodeURIComponent(specCode)}`, { method: 'DELETE' });
  return rest(session, 'al_cohort_taught?on_conflict=cohort_id,spec_code', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ cohort_id: cohortId, spec_code: specCode, taught_on: date }]),
  });
}

export const CODE_RE = /^[A-Z0-9]{6,12}$/;
// Add pupil codes (from pupil-codes/) to the cohort. Existing codes are skipped.
export async function addStudents(session, cohortId, codes) {
  const rows = [...new Set(codes)].filter((c) => CODE_RE.test(c)).map((code) => ({ code, cohort_id: cohortId }));
  if (!rows.length) return 0;
  await rest(session, 'al_students?on_conflict=code', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) });
  return rows.length;
}
