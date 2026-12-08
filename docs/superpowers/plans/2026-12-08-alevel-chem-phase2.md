# A-Level Chemistry revision (alevel-chem) Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Year 13 AQA 7405 revision app at johnsav.co.uk/alevel-chem/: daily 35-minute active-recall sessions with spaced warm-ups, offline-first sync to Supabase, A4 print packs with a separate mark scheme booklet, and the RAG teacher dashboard with a "taught" tick-off.

**Architecture:** A copy of the 100 Days of Science engine (`revision/`), adapted for one course with no tiers. Content is static JSON in `alevel-chem/data/`; the calendar and per-student warm-ups are computed in the browser. Sync uses the existing Supabase project with new `al_`-prefixed tables and RPCs, so `revision/` is untouched.

**Tech Stack:** Plain ES modules, no build step, no CDN at run time (CLAUDE.md). Node 22 `node --test` for dev-only tests. Postgres 15+ (Supabase) SQL.

**Spec:** Phase 1 review page (approved 8 Dec 2026), files in `/mnt/project-files/alevel-chem/phase1/`: `curriculum-map.json` v1.2.0, `schema.sql`, `phase1-review.html`.

## Global Constraints

- AQA 7405 only. Every task carries `specCodes` that exist in the curriculum map. Never AS-pathway A2 content (no AS pathway yet, but the validator enforces tags).
- Original questions only. No AQA or Exampro past paper questions or close paraphrases.
- No names anywhere. Student id = pupil-codes format `^[A-Z0-9]{6,12}$` (reuses `pupil-codes/`).
- Sessions 30 to 40 minutes: warm-up 5, main block 20, exam question 10. Five study days a week; Saturday and Sunday are rest days (assumed).
- RAG: completion green ≥ 80, amber ≥ 50; accuracy green ≥ 70, amber ≥ 50.
- Holidays, mocks, exams and rest days never count against completion; sessions done on them still count.
- A section joins the cycle 7 days after a teacher marks it taught. Untaught at start: 3.1.12, 3.2.4, 3.2.5, 3.2.6. Fallback entry date: 2027-04-12.
- Exams: 7405/1 2027-05-28, 7405/2 2027-06-10, 7405/3 2027-06-17 (confirmed). All school dates carry `confirmed: false` until John confirms.
- Site conventions from CLAUDE.md: site bar (`sst.css`/`sst.js`), light and dark themes, vendored fonts, no file or folder starting with `_`, no fonts.googleapis.com. Plus the #WeAreWA skin already in `revision/css/app.css` and `revision/img/wa-crescent.png`, and a dyslexia-friendly font option.
- WCAG 2.2 AA. Plain Ctrl+P never prints a mark scheme.

## Review Focus

- A student opens the app on a rest day, holiday or mock day: show the next session and optional catch-up, never a "missed" state. Test in Task 3.
- A section is ticked taught after the student's last sync, or never ticked: warm-ups must not include it before taught + 7 days, and must include it from 2027-04-12. Test in Task 3.
- Offline for days, then online: the queue flushes once, duplicates are ignored server-side, nothing is lost if the server returns 5xx. Test in Tasks 2 and 4.
- A numeric answer typed as `1.2 x 10^-3`, `1.2e-3`, with a unit, or to the wrong significant figures. Test in Task 2.
- Two teachers sign in: both see the cohort and can tick off topics; a non-cohort account sees nothing. Test in Task 4.

---

### Task 1: Scaffold alevel-chem from revision/

**Files:**
- Create: `alevel-chem/` with `index.html`, `print.html`, `teacher.html`, `config.js`, `css/` (copied from `revision/css/`), `img/wa-crescent.png`, `fonts/` (Bebas Neue, Lato as in revision, plus OpenDyslexic woff2, OFL)
- Modify: `assets/sst/tools.js` (one entry, `kind: "Interactive"`, `levels: ["A-Level"]`, title "A-Level Chemistry Revision (beta)")

- [ ] Copy, rename brand strings to "A-Level Chemistry Revision", course "AQA A-level Chemistry (7405)". `config.js` keeps the same `SYNC` values as `revision/config.js`.
- [ ] Add a "Dyslexia-friendly font" setting that sets `data-font="dyslexic"` on `<html>`.
- [ ] Verify: `python -m http.server 8765` and both themes render the site bar and an empty Today page with no console errors.
- [ ] Commit.

### Task 2: Core: data loading, marking and store

**Files:**
- Create: `alevel-chem/js/core.js`, `alevel-chem/js/store.js`
- Test: `alevel-chem/tests/core.test.mjs`, `alevel-chem/tests/store.test.mjs`

**Interfaces:**
- Produces: `loadData() -> {map, calendar, sessions, bank, bySpec}`; `mark(task, response) -> {score, max, correct, detail}` (same contract as `revision/js/core.js`, tiers removed); `parseNumber(raw) -> number|null`; store `saveSession(sessionId, completion, attempts)`, `flush()`, `pendingCount()`, storage key `alchem.v1`, RPC `al_student_sync`.

- [ ] Tests: `parseNumber('1.2 x 10^-3') === 0.0012`, `parseNumber('1.2e-3') === 0.0012`; numeric with `tolerance {mode:'percent', value:1}` accepts 0.0121 for 0.012; `sigFigs: 3` gives max − 1; cloze accepts case-insensitively; selfAssessed `required` point caps at max − 1; `flush()` keeps the queue on a mocked 503 and clears it on 200 `{stored:[ids]}`.
- [ ] Implement by porting `revision/js/core.js` and `store.js`: drop tiers/separates; add `specCodes`; attempts carry a client UUID (`crypto.randomUUID()`); flush sends batches of up to 200 to `al_student_sync(p_code, p_sessions, p_attempts)`.
- [ ] Run `node --test alevel-chem/tests/`: all pass. Commit.

### Task 3: Calendar and spaced warm-ups

**Files:**
- Create: `alevel-chem/js/plan.js`, `alevel-chem/tools/build-calendar.mjs`, `alevel-chem/data/calendar-7405-2027.json`
- Test: `alevel-chem/tests/plan.test.mjs`

**Interfaces:**
- Produces: `dayInfo(isoDate, calendar) -> {kind:'study'|'rest'|'holiday'|'mock'|'exam', sessionId|null, confirmed}`; `nextSession(isoDate, calendar) -> sessionId`; `available(specCode, taughtMap, isoDate) -> boolean`; `warmup(history, bank, taughtMap, isoDate, n=8) -> taskId[]`.

- [ ] Tests: 2027-01-16 is `rest`; 2027-01-12 is `mock`; 2027-05-28 is `exam`; `available('3.1.12', {}, '2027-04-11') === false`, `available('3.1.12', {}, '2027-04-12') === true`, `available('3.1.12', {'3.1.12':'2027-02-01'}, '2027-02-08') === true` and `'2027-02-07'` false; `warmup` picks items due at gaps 1, 3, 7, 14, 28 days, caps high-yield gaps at 14, and returns none from unavailable sections.
- [ ] `build-calendar.mjs` writes the calendar from the Phase 1 stage table and assumed holidays (all `confirmed:false` except AQA dates). Session ids `S001…`.
- [ ] Run tests, commit.

### Task 4: Supabase A-level tables

**Files:**
- Create: `alevel-chem/supabase-alevel.sql` (Phase 1 `schema.sql` with tables and functions prefixed `al_`, student code check `^[A-Z0-9]{6,12}$`, `al_student_login` returning `taught`)
- Test: `alevel-chem/tests/sql/test.sql` run against local Postgres 16 with an `auth` stub

- [ ] Tests (psql): anon cannot select any `al_` table; `al_student_sync` re-send returns the same ids and inserts nothing; second teacher sees 0 rows in `al_v_student_rag`; ticking `3.1.12` shows in the login payload; existing `public.students`, `attempts`, `day_completions` are untouched.
- [ ] Run, commit. Do not run against the live project: John runs it in the SQL editor.

### Task 5: Student app

**Files:**
- Create: `alevel-chem/js/app.js` (port of `revision/js/app.js`), `alevel-chem/js/brand.js` (copied)

- [ ] Routes: `#/` Today (warm-up, main block, exam question; on non-study days "rest day" plus optional catch-up), `#/all` sessions list with status, `#/s/<id>`, `#/settings` (code, font, theme, text size).
- [ ] Sign-in takes a pupil code; works offline using the cached profile.
- [ ] Manual check at 360px and 1280px, both themes, keyboard only. Commit.

### Task 6: Print packs

**Files:**
- Create: `alevel-chem/js/print.js`, `alevel-chem/css/print.css` (port)

- [ ] Dialog of checkboxes: sessions range, questions booklet, answers and mark scheme booklet. `@page { size: A4 }`, no question split across pages; plain Ctrl+P prints questions only.
- [ ] Check print preview in Chrome. Commit.

### Task 7: Teacher dashboard

**Files:**
- Create: `alevel-chem/js/teacher.js`, `alevel-chem/js/dash-data.js` (port)

- [ ] RAG matrix, streaks, accuracy by spec section, intervention list (student < 50% after ≥ 4 attempts; cohort < 60%), and a "Taught" tab listing the four untaught sections' subtopics with a tick and date, saved to `al_cohort_taught`.
- [ ] Demo data mode works without Supabase. Commit.

### Task 8: First content batch and validator

**Files:**
- Create: `alevel-chem/tools/validate.mjs`, `alevel-chem/data/sessions-7405.json`, `alevel-chem/data/bank-7405.json`, `alevel-chem/data/curriculum-map-7405.json`

- [ ] Validator: unique ids; every `specCodes` in map; MCQ answers exist in options; numeric answers finite with units; each session's minutes 30 to 40; no session before its section's earliest availability uses 3.1.12 or 3.2.4 to 3.2.6.
- [ ] Content: the Christmas diagnostic (3 sessions) and the pre-mock week from 2027-01-05 (4 sessions) plus warm-up bank items for every taught section (at least 6 each). All original.
- [ ] `node alevel-chem/tools/validate.mjs` exits 0. Commit, push branch, open PR.

Later content batches (rebuild weeks, coverage cycle, run-in papers) follow as separate PRs, each validated the same way, at least two weeks ahead of the calendar.
