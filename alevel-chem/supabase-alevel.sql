-- =====================================================================
-- A-Level Chemistry Revision (alevel-chem/): Supabase tables (run once).
--
-- Supabase > SQL Editor > New query > paste all of this > Run.
-- Safe to run again: it only creates what is missing and replaces its own
-- functions, views and policies. It never touches the 100 Days of Science
-- tables (students, day_completions, attempts, roster): everything here is
-- prefixed al_.
--
-- Privacy
--   * No names, emails or dates of birth. Students are known only by the
--     pupil code from pupil-codes/ (6-12 capitals and digits). The
--     code-to-name list stays in the school spreadsheet.
--   * The public (publishable) key cannot read or write any al_ table.
--     Students reach only al_student_login, al_student_save_settings and
--     al_student_sync, which check the code.
--   * Staff sign in on teacher.html (same accounts as the 100 Days
--     dashboard) and see only cohorts they have joined.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Reference data: specification sections
--    Loaded from curriculum-map.json by a seed script in Phase 2.
-- ---------------------------------------------------------------------
create table if not exists public.al_spec_sections (
  code        text primary key check (code ~ '^3\.[1-3]\.[0-9]+(\.[0-9]+)?$'),
  parent_code text references public.al_spec_sections(code),
  title       text not null,
  branch      text not null check (branch in ('physical', 'inorganic', 'organic')),
  level       text not null check (level in ('AS', 'A2')),
  papers      smallint[] not null check (papers <@ array[1,2,3]::smallint[]),
  high_yield  boolean not null default false
);

-- ---------------------------------------------------------------------
-- 2. Cohorts, al_teachers and al_students
-- ---------------------------------------------------------------------
create table if not exists public.al_cohorts (
  id          uuid primary key default gen_random_uuid(),
  label       text not null,                         -- e.g. 'Y13 Chemistry 2026-27'
  pathway     text not null check (pathway in ('AS', 'AL')),
  exam_year   smallint not null check (exam_year between 2026 and 2100),
  starts_on   date not null,
  ends_on     date not null,                         -- last revision day (final paper)
  purge_after date not null,                         -- all attempt data deleted after this date
  created_at  timestamptz not null default now(),
  check (ends_on > starts_on and purge_after >= ends_on)
);

create table if not exists public.al_teachers (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  created_at   timestamptz not null default now()
);

create table if not exists public.al_cohort_teachers (
  cohort_id uuid not null references public.al_cohorts(id) on delete cascade,
  user_id   uuid not null references public.al_teachers(user_id) on delete cascade,
  primary key (cohort_id, user_id)
);

-- Pupil codes from pupil-codes/: 6-12 capitals and digits, no vowels and
-- no look-alike characters, made at random in the teacher's browser.
create table if not exists public.al_students (
  code         text primary key
               check (code ~ '^[A-Z0-9]{6,12}$'),
  cohort_id    uuid not null references public.al_cohorts(id) on delete cascade,
  active       boolean not null default true,
  settings     jsonb not null default '{}'::jsonb,   -- font, theme, text size
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists al_students_cohort_idx on public.al_students (cohort_id);

-- ---------------------------------------------------------------------
-- 3. Calendar: one row per day per cohort
--    study    = one 30-40 minute session expected
--    rest     = no session expected, never counts against the student
--    holiday  = catch-up only, never counts against the student
--    mock     = school mock exam day, no session expected
--    exam     = AQA exam day, no session expected
--    confirmed = false for any date not yet verified with AQA or school
-- ---------------------------------------------------------------------
create table if not exists public.al_calendar_days (
  cohort_id  uuid not null references public.al_cohorts(id) on delete cascade,
  day        date not null,
  kind       text not null check (kind in ('study', 'rest', 'holiday', 'mock', 'exam')),
  session_id text,                                   -- planned session key in the static plan, null unless kind = 'study'
  confirmed  boolean not null default false,
  note       text,
  primary key (cohort_id, day),
  check ((kind = 'study') = (session_id is not null))
);

-- Teaching progress: a teacher marks a spec section or subsection as
-- taught. It joins the revision cycle 7 days later. Acids and bases and
-- A2 inorganic are taught in parallel by two al_teachers up to Easter, so
-- this is per section, not one date for the whole course.
create table if not exists public.al_cohort_taught (
  cohort_id uuid not null references public.al_cohorts(id) on delete cascade,
  spec_code text not null references public.al_spec_sections(code),
  taught_on date not null,
  marked_by uuid references public.al_teachers(user_id) on delete set null,
  primary key (cohort_id, spec_code)
);

-- ---------------------------------------------------------------------
-- 4. Student activity
-- ---------------------------------------------------------------------
-- One row per student per planned session they start.
create table if not exists public.al_session_log (
  student_code text not null references public.al_students(code) on delete cascade,
  session_id   text not null,
  planned_day  date not null,
  started_at   timestamptz not null,
  completed_at timestamptz,
  items_total  smallint not null check (items_total > 0),
  items_done   smallint not null default 0 check (items_done >= 0),
  primary key (student_code, session_id),
  check (items_done <= items_total)
);

-- One row per answered item. id is generated in the browser so that
-- al_attempts queued in localStorage while offline can be re-sent safely
-- (duplicates are ignored).
create table if not exists public.al_attempts (
  id           uuid primary key,
  student_code text not null references public.al_students(code) on delete cascade,
  session_id   text,
  item_id      text not null,                        -- key into the static question bank
  spec_code    text not null references public.al_spec_sections(code),
  item_type    text not null check (item_type in ('mcq', 'cloze', 'numeric', 'self_assess')),
  marking      text not null check (marking in ('auto', 'self')),
  score        numeric(5,1) not null check (score >= 0),
  max_score    numeric(5,1) not null check (max_score > 0),
  practical_id smallint check (practical_id between 1 and 12),
  maths_strand text,
  paper_ref    text,                                 -- e.g. 'FP1-P1' for full original papers
  time_s       integer check (time_s >= 0),
  answered_at  timestamptz not null,
  received_at  timestamptz not null default now(),
  check (score <= max_score)
);
create index if not exists al_attempts_student_idx on public.al_attempts (student_code, answered_at desc);
create index if not exists al_attempts_spec_idx on public.al_attempts (spec_code);

-- ---------------------------------------------------------------------
-- 5. Student-facing functions (callable with the anon key)
-- ---------------------------------------------------------------------

-- Sign in: returns the cohort settings or null if the code is unknown.
create or replace function public.al_student_login(p_code text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v jsonb;
begin
  update al_students set last_seen_at = now()
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and active
  returning jsonb_build_object(
    'code', code,
    'settings', settings,
    'taught', (select coalesce(jsonb_object_agg(ct.spec_code, ct.taught_on), '{}'::jsonb)
                 from al_cohort_taught ct where ct.cohort_id = al_students.cohort_id),
    'cohort', (select jsonb_build_object('id', c.id, 'label', c.label, 'pathway', c.pathway,
                                         'starts_on', c.starts_on, 'ends_on', c.ends_on)
                 from al_cohorts c where c.id = al_students.cohort_id)
  ) into v;
  return v;
end $$;

-- Save display settings (font, theme, text size).
create or replace function public.al_student_save_settings(p_code text, p_settings jsonb)
returns boolean
language sql security definer set search_path = public
as $$
  update al_students set settings = coalesce(p_settings, '{}'::jsonb)
   where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) and active
  returning true;
$$;

-- Sync a batch of sessions and al_attempts from the browser queue.
-- p_sessions: [{session_id, planned_day, started_at, completed_at, items_total, items_done}]
-- p_attempts: [{id, session_id, item_id, spec_code, item_type, marking, score, max_score,
--               practical_id, maths_strand, paper_ref, time_s, answered_at}]
-- Returns the attempt ids now stored, so the browser can clear them from its queue.
create or replace function public.al_student_sync(p_code text, p_sessions jsonb, p_attempts jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_ids  uuid[];
begin
  if not exists (select 1 from al_students where code = v_code and active) then
    raise exception 'unknown student code' using errcode = '28000';
  end if;
  if jsonb_array_length(coalesce(p_attempts, '[]')) > 500
     or jsonb_array_length(coalesce(p_sessions, '[]')) > 100 then
    raise exception 'batch too large' using errcode = '54000';
  end if;

  insert into al_session_log (student_code, session_id, planned_day, started_at, completed_at, items_total, items_done)
  select v_code, s.session_id, s.planned_day, s.started_at, s.completed_at, s.items_total, s.items_done
    from jsonb_to_recordset(coalesce(p_sessions, '[]')) as s(
         session_id text, planned_day date, started_at timestamptz, completed_at timestamptz,
         items_total smallint, items_done smallint)
  on conflict (student_code, session_id) do update
     set items_done   = greatest(al_session_log.items_done, excluded.items_done),
         completed_at = coalesce(al_session_log.completed_at, excluded.completed_at);

  insert into al_attempts (id, student_code, session_id, item_id, spec_code, item_type, marking,
                        score, max_score, practical_id, maths_strand, paper_ref, time_s, answered_at)
  select a.id, v_code, a.session_id, a.item_id, a.spec_code, a.item_type, a.marking,
         a.score, a.max_score, a.practical_id, a.maths_strand, a.paper_ref, a.time_s, a.answered_at
    from jsonb_to_recordset(coalesce(p_attempts, '[]')) as a(
         id uuid, session_id text, item_id text, spec_code text, item_type text, marking text,
         score numeric, max_score numeric, practical_id smallint, maths_strand text,
         paper_ref text, time_s integer, answered_at timestamptz)
  on conflict (id) do nothing;

  select array_agg(a.id) into v_ids
    from al_attempts a
   where a.student_code = v_code
     and a.id in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_attempts, '[]')) x);

  update al_students set last_seen_at = now() where code = v_code;
  return jsonb_build_object('stored', coalesce(to_jsonb(v_ids), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- 6. Teacher access (RLS)
-- ---------------------------------------------------------------------
create or replace function public.al_is_cohort_teacher(p_cohort uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from al_cohort_teachers
                  where cohort_id = p_cohort and user_id = auth.uid());
$$;

alter table public.al_spec_sections   enable row level security;
alter table public.al_cohorts         enable row level security;
alter table public.al_teachers        enable row level security;
alter table public.al_cohort_teachers enable row level security;
alter table public.al_students        enable row level security;
alter table public.al_calendar_days   enable row level security;
alter table public.al_session_log     enable row level security;
alter table public.al_attempts        enable row level security;
alter table public.al_cohort_taught   enable row level security;

drop policy if exists spec_read on public.al_spec_sections;
create policy spec_read on public.al_spec_sections for select to anon, authenticated using (true);

drop policy if exists teacher_self on public.al_teachers;
create policy teacher_self on public.al_teachers for select to authenticated using (user_id = auth.uid());
drop policy if exists ct_self on public.al_cohort_teachers;
create policy ct_self on public.al_cohort_teachers for select to authenticated using (user_id = auth.uid());

drop policy if exists cohort_read on public.al_cohorts;
create policy cohort_read on public.al_cohorts for select to authenticated using (public.al_is_cohort_teacher(id));
drop policy if exists cohort_write on public.al_cohorts;
create policy cohort_write on public.al_cohorts for update to authenticated using (public.al_is_cohort_teacher(id));

drop policy if exists student_read on public.al_students;
create policy student_read on public.al_students for select to authenticated using (public.al_is_cohort_teacher(cohort_id));
drop policy if exists student_write on public.al_students;
create policy student_write on public.al_students for update to authenticated using (public.al_is_cohort_teacher(cohort_id));

drop policy if exists cal_read on public.al_calendar_days;
create policy cal_read on public.al_calendar_days for select to authenticated using (public.al_is_cohort_teacher(cohort_id));
drop policy if exists cal_write on public.al_calendar_days;
create policy cal_write on public.al_calendar_days for all to authenticated
  using (public.al_is_cohort_teacher(cohort_id)) with check (public.al_is_cohort_teacher(cohort_id));

drop policy if exists taught_read on public.al_cohort_taught;
create policy taught_read on public.al_cohort_taught for select to authenticated using (public.al_is_cohort_teacher(cohort_id));
drop policy if exists taught_write on public.al_cohort_taught;
create policy taught_write on public.al_cohort_taught for all to authenticated
  using (public.al_is_cohort_teacher(cohort_id)) with check (public.al_is_cohort_teacher(cohort_id));

drop policy if exists log_read on public.al_session_log;
create policy log_read on public.al_session_log for select to authenticated using (
  exists (select 1 from al_students s where s.code = al_session_log.student_code and public.al_is_cohort_teacher(s.cohort_id)));
drop policy if exists att_read on public.al_attempts;
create policy att_read on public.al_attempts for select to authenticated using (
  exists (select 1 from al_students s where s.code = al_attempts.student_code and public.al_is_cohort_teacher(s.cohort_id)));

-- Anon has no table policies apart from al_spec_sections, so direct reads
-- and writes from the browser are refused. Grant function execution only.
-- Grants are named table by table: nothing here changes the 100 Days tables.
revoke all on public.al_spec_sections, public.al_cohorts, public.al_teachers, public.al_cohort_teachers,
  public.al_students, public.al_calendar_days, public.al_cohort_taught, public.al_session_log, public.al_attempts
  from anon, authenticated;
grant select on public.al_spec_sections to anon;
grant select on public.al_spec_sections, public.al_cohorts, public.al_teachers, public.al_cohort_teachers,
  public.al_students, public.al_calendar_days, public.al_cohort_taught, public.al_session_log, public.al_attempts
  to authenticated;                                                    -- RLS above limits rows
grant update (label, starts_on, ends_on, purge_after) on public.al_cohorts to authenticated;
grant insert, update (active, settings) on public.al_students to authenticated;
grant insert, update, delete on public.al_calendar_days to authenticated;
grant insert, update, delete on public.al_cohort_taught to authenticated;
revoke execute on function public.al_student_login(text), public.al_student_save_settings(text, jsonb),
  public.al_student_sync(text, jsonb, jsonb), public.al_is_cohort_teacher(uuid) from public;
grant execute on function public.al_student_login(text)                      to anon;
grant execute on function public.al_student_save_settings(text, jsonb)       to anon;
grant execute on function public.al_student_sync(text, jsonb, jsonb)         to anon;
grant execute on function public.al_is_cohort_teacher(uuid)                  to authenticated;

drop policy if exists student_add on public.al_students;
create policy student_add on public.al_students for insert to authenticated with check (public.al_is_cohort_teacher(cohort_id));

-- Staff: join a cohort as one of its teachers. Any signed-in staff account
-- can join, the same trust as the 100 Days dashboard (accounts are created
-- by the project owner only).
create or replace function public.al_join_cohort(p_cohort uuid, p_display_name text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  insert into al_teachers (user_id, display_name) values (auth.uid(), left(coalesce(nullif(trim(p_display_name), ''), 'Teacher'), 60))
  on conflict (user_id) do update set display_name = excluded.display_name;
  insert into al_cohort_teachers (cohort_id, user_id) values (p_cohort, auth.uid()) on conflict do nothing;
  return true;
end $$;
revoke execute on function public.al_join_cohort(uuid, text) from public, anon;
grant execute on function public.al_join_cohort(uuid, text) to authenticated;

-- Staff: list the cohorts there are to join (labels only).
create or replace function public.al_list_cohorts()
returns table (id uuid, label text, exam_year smallint)
language sql stable security definer set search_path = public
as $$ select id, label, exam_year from al_cohorts where auth.uid() is not null order by exam_year desc, label $$;
revoke execute on function public.al_list_cohorts() from public, anon;
grant execute on function public.al_list_cohorts() to authenticated;

-- ---------------------------------------------------------------------
-- 7. Dashboard views (security_invoker, so teacher RLS applies)
-- ---------------------------------------------------------------------

-- Completion: sessions completed (on any day, including catch-up in
-- holidays) divided by study days elapsed so far, capped at 100%.
-- Rest, holiday, mock and exam days are never in the denominator.
-- Accuracy: marks scored / marks available. Auto-marked and
-- self-assessed are reported separately and combined.
create or replace view public.al_v_student_rag
with (security_invoker = true) as
with expected as (
  select s.code, count(cd.day) filter (where cd.kind = 'study' and cd.day <= current_date) as due
    from al_students s
    left join al_calendar_days cd on cd.cohort_id = s.cohort_id
   where s.active
   group by s.code
),
done as (
  select student_code as code, count(*) filter (where completed_at is not null) as completed
    from al_session_log group by student_code
),
acc as (
  select student_code as code,
         sum(score) / nullif(sum(max_score), 0) as accuracy_all,
         sum(score) filter (where marking = 'auto') / nullif(sum(max_score) filter (where marking = 'auto'), 0) as accuracy_auto,
         sum(score) filter (where marking = 'self') / nullif(sum(max_score) filter (where marking = 'self'), 0) as accuracy_self,
         sum(score) filter (where answered_at > now() - interval '14 days')
           / nullif(sum(max_score) filter (where answered_at > now() - interval '14 days'), 0) as accuracy_14d,
         count(*) as attempts
    from al_attempts group by student_code
)
select s.code, s.cohort_id, s.last_seen_at,
       e.due as sessions_due,
       coalesce(d.completed, 0) as sessions_completed,
       least(1.0, coalesce(d.completed, 0)::numeric / nullif(e.due, 0)) as completion,
       a.accuracy_all, a.accuracy_auto, a.accuracy_self, a.accuracy_14d,
       coalesce(a.attempts, 0) as attempts,
       case when e.due = 0 then 'none'
            when least(1.0, coalesce(d.completed, 0)::numeric / e.due) >= 0.80 then 'green'
            when least(1.0, coalesce(d.completed, 0)::numeric / e.due) >= 0.50 then 'amber'
            else 'red' end as completion_rag,
       case when a.accuracy_all is null then 'none'
            when a.accuracy_all >= 0.70 then 'green'
            when a.accuracy_all >= 0.50 then 'amber'
            else 'red' end as accuracy_rag
  from al_students s
  join expected e on e.code = s.code
  left join done d on d.code = s.code
  left join acc  a on a.code = s.code
 where s.active;

-- Accuracy by student and spec section (top-level, e.g. 3.1.9).
create or replace view public.al_v_topic_accuracy
with (security_invoker = true) as
select a.student_code as code, s.cohort_id,
       coalesce(ss.parent_code, ss.code) as spec_code,
       count(*) as attempts,
       sum(a.score) / nullif(sum(a.max_score), 0) as accuracy,
       max(a.answered_at) as last_attempt
  from al_attempts a
  join al_students s       on s.code = a.student_code
  join al_spec_sections ss on ss.code = a.spec_code
 group by a.student_code, s.cohort_id, coalesce(ss.parent_code, ss.code);

-- Intervention targets: a student below 50% on a topic with at least
-- 4 al_attempts, or a topic where the cohort as a whole is below 60%.
create or replace view public.al_v_intervention
with (security_invoker = true) as
select 'student' as scope, t.code, t.cohort_id, t.spec_code, t.attempts, t.accuracy
  from al_v_topic_accuracy t
 where t.attempts >= 4 and t.accuracy < 0.50
union all
select 'cohort', null, t.cohort_id, t.spec_code, sum(t.attempts), sum(t.accuracy * t.attempts) / sum(t.attempts)
  from al_v_topic_accuracy t
 group by t.cohort_id, t.spec_code
having sum(t.attempts) >= 10 and sum(t.accuracy * t.attempts) / sum(t.attempts) < 0.60;

-- Streak: consecutive study days completed, counting back from the
-- most recent study day. Rest, holiday, mock and exam days are skipped,
-- so they never break a streak. Today only counts once it is done.
create or replace function public.al_student_streak(p_code text)
returns integer
language plpgsql stable security invoker set search_path = public
as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select cd.day, cd.session_id,
           exists (select 1 from al_session_log sl
                    where sl.student_code = p_code and sl.session_id = cd.session_id
                      and sl.completed_at is not null) as done
      from al_calendar_days cd
      join al_students s on s.cohort_id = cd.cohort_id and s.code = p_code
     where cd.kind = 'study' and cd.day <= current_date
     order by cd.day desc
  loop
    if r.done then n := n + 1;
    elsif r.day = current_date then continue;
    else exit;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.al_student_streak(text) from public, anon;
grant execute on function public.al_student_streak(text) to authenticated;

grant select on public.al_v_student_rag, public.al_v_topic_accuracy, public.al_v_intervention to authenticated;

-- ---------------------------------------------------------------------
-- 8. Data retention: delete all activity for a cohort after purge_after.
--    Run manually by the teacher, or by a scheduled job in Phase 3.
-- ---------------------------------------------------------------------
create or replace function public.al_purge_expired_cohorts()
returns integer
language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  with gone as (delete from al_cohorts where purge_after < current_date returning 1)
  select count(*) into n from gone;
  return n;
end $$;
revoke execute on function public.al_purge_expired_cohorts() from public, anon, authenticated;

-- ===== SEED: generated by tools/build-seed.mjs, do not edit below =====

-- Spec sections and subsections (AQA 7405), from data/curriculum-map-7405.json.
insert into public.al_spec_sections (code, parent_code, title, branch, level, papers, high_yield) values
('3.1.1', null, 'Atomic structure', 'physical', 'AS', '{1,3}', false),
('3.1.1.1', '3.1.1', 'Fundamental particles', 'physical', 'AS', '{1,3}', false),
('3.1.1.2', '3.1.1', 'Mass number and isotopes (incl. TOF mass spectrometry)', 'physical', 'AS', '{1,3}', false),
('3.1.1.3', '3.1.1', 'Electron configuration and ionisation energies', 'physical', 'AS', '{1,3}', false),
('3.1.2', null, 'Amount of substance', 'physical', 'AS', '{1,2,3}', true),
('3.1.2.1', '3.1.2', 'Relative atomic mass and relative molecular mass', 'physical', 'AS', '{1,2,3}', true),
('3.1.2.2', '3.1.2', 'The mole and the Avogadro constant', 'physical', 'AS', '{1,2,3}', true),
('3.1.2.3', '3.1.2', 'The ideal gas equation', 'physical', 'AS', '{1,2,3}', true),
('3.1.2.4', '3.1.2', 'Empirical and molecular formula', 'physical', 'AS', '{1,2,3}', true),
('3.1.2.5', '3.1.2', 'Balanced equations, percentage yield and atom economy', 'physical', 'AS', '{1,2,3}', true),
('3.1.3', null, 'Bonding', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.1', '3.1.3', 'Ionic bonding', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.2', '3.1.3', 'Nature of covalent and dative covalent bonds', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.3', '3.1.3', 'Metallic bonding', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.4', '3.1.3', 'Bonding and physical properties', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.5', '3.1.3', 'Shapes of simple molecules and ions', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.6', '3.1.3', 'Bond polarity', 'physical', 'AS', '{1,2,3}', true),
('3.1.3.7', '3.1.3', 'Forces between molecules', 'physical', 'AS', '{1,2,3}', true),
('3.1.4', null, 'Energetics', 'physical', 'AS', '{1,2,3}', true),
('3.1.4.1', '3.1.4', 'Energy changes in reactions', 'physical', 'AS', '{1,2,3}', true),
('3.1.4.2', '3.1.4', 'Calorimetry', 'physical', 'AS', '{1,2,3}', true),
('3.1.4.3', '3.1.4', 'Applications of Hess''s law', 'physical', 'AS', '{1,2,3}', true),
('3.1.4.4', '3.1.4', 'Bond enthalpies', 'physical', 'AS', '{1,2,3}', true),
('3.1.5', null, 'Kinetics', 'physical', 'AS', '{2,3}', false),
('3.1.5.1', '3.1.5', 'Collision theory', 'physical', 'AS', '{2,3}', false),
('3.1.5.2', '3.1.5', 'Maxwell-Boltzmann distribution', 'physical', 'AS', '{2,3}', false),
('3.1.5.3', '3.1.5', 'Effect of temperature on reaction rate', 'physical', 'AS', '{2,3}', false),
('3.1.5.4', '3.1.5', 'Effect of concentration and pressure', 'physical', 'AS', '{2,3}', false),
('3.1.5.5', '3.1.5', 'Catalysts', 'physical', 'AS', '{2,3}', false),
('3.1.6', null, 'Chemical equilibria, Le Chatelier''s principle and Kc', 'physical', 'AS', '{1,2,3}', true),
('3.1.6.1', '3.1.6', 'Chemical equilibria and Le Chatelier''s principle', 'physical', 'AS', '{1,2,3}', true),
('3.1.6.2', '3.1.6', 'Equilibrium constant Kc for homogeneous systems', 'physical', 'AS', '{1,2,3}', true),
('3.1.7', null, 'Oxidation, reduction and redox equations', 'physical', 'AS', '{1,3}', true),
('3.1.8', null, 'Thermodynamics', 'physical', 'A2', '{1,3}', true),
('3.1.8.1', '3.1.8', 'Born-Haber cycles', 'physical', 'A2', '{1,3}', true),
('3.1.8.2', '3.1.8', 'Gibbs free-energy change ΔG, and entropy change ΔS', 'physical', 'A2', '{1,3}', true),
('3.1.9', null, 'Rate equations', 'physical', 'A2', '{2,3}', true),
('3.1.9.1', '3.1.9', 'Rate equations (orders, rate constant, Arrhenius equation)', 'physical', 'A2', '{2,3}', true),
('3.1.9.2', '3.1.9', 'Determination of rate equation (initial rates, concentration-time graphs, rate-determining step)', 'physical', 'A2', '{2,3}', true),
('3.1.10', null, 'Equilibrium constant Kp for homogeneous systems', 'physical', 'A2', '{1,3}', true),
('3.1.11', null, 'Electrode potentials and electrochemical cells', 'physical', 'A2', '{1,3}', true),
('3.1.11.1', '3.1.11', 'Electrode potentials and cells', 'physical', 'A2', '{1,3}', true),
('3.1.11.2', '3.1.11', 'Commercial applications of electrochemical cells', 'physical', 'A2', '{1,3}', true),
('3.1.12', null, 'Acids and bases', 'physical', 'A2', '{1,3}', true),
('3.1.12.1', '3.1.12', 'Brønsted-Lowry acid-base equilibria in aqueous solution', 'physical', 'A2', '{1,3}', true),
('3.1.12.2', '3.1.12', 'Definition and determination of pH', 'physical', 'A2', '{1,3}', true),
('3.1.12.3', '3.1.12', 'The ionic product of water, Kw', 'physical', 'A2', '{1,3}', true),
('3.1.12.4', '3.1.12', 'Weak acids and bases: Ka for weak acids', 'physical', 'A2', '{1,3}', true),
('3.1.12.5', '3.1.12', 'pH curves, titrations and indicators', 'physical', 'A2', '{1,3}', true),
('3.1.12.6', '3.1.12', 'Buffer action', 'physical', 'A2', '{1,3}', true),
('3.2.1', null, 'Periodicity', 'inorganic', 'AS', '{1,3}', false),
('3.2.1.1', '3.2.1', 'Classification', 'inorganic', 'AS', '{1,3}', false),
('3.2.1.2', '3.2.1', 'Physical properties of Period 3 elements', 'inorganic', 'AS', '{1,3}', false),
('3.2.2', null, 'Group 2, the alkaline earth metals', 'inorganic', 'AS', '{1,3}', false),
('3.2.3', null, 'Group 7(17), the halogens', 'inorganic', 'AS', '{1,3}', false),
('3.2.3.1', '3.2.3', 'Trends in properties (incl. halide reactions with sulfuric acid, silver nitrate tests)', 'inorganic', 'AS', '{1,3}', false),
('3.2.3.2', '3.2.3', 'Uses of chlorine and chlorate(I)', 'inorganic', 'AS', '{1,3}', false),
('3.2.4', null, 'Properties of Period 3 elements and their oxides', 'inorganic', 'A2', '{1,3}', false),
('3.2.5', null, 'Transition metals', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.1', '3.2.5', 'General properties of transition metals', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.2', '3.2.5', 'Substitution reactions', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.3', '3.2.5', 'Shapes of complex ions', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.4', '3.2.5', 'Formation of coloured ions', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.5', '3.2.5', 'Variable oxidation states (incl. redox titrations)', 'inorganic', 'A2', '{1,3}', true),
('3.2.5.6', '3.2.5', 'Catalysts', 'inorganic', 'A2', '{1,3}', true),
('3.2.6', null, 'Reactions of ions in aqueous solution', 'inorganic', 'A2', '{1,3}', true),
('3.3.1', null, 'Introduction to organic chemistry', 'organic', 'AS', '{2,3}', false),
('3.3.1.1', '3.3.1', 'Nomenclature', 'organic', 'AS', '{2,3}', false),
('3.3.1.2', '3.3.1', 'Reaction mechanisms', 'organic', 'AS', '{2,3}', false),
('3.3.1.3', '3.3.1', 'Isomerism (structural and E/Z)', 'organic', 'AS', '{2,3}', false),
('3.3.2', null, 'Alkanes', 'organic', 'AS', '{2,3}', false),
('3.3.2.1', '3.3.2', 'Fractional distillation of crude oil', 'organic', 'AS', '{2,3}', false),
('3.3.2.2', '3.3.2', 'Modification of alkanes by cracking', 'organic', 'AS', '{2,3}', false),
('3.3.2.3', '3.3.2', 'Combustion of alkanes', 'organic', 'AS', '{2,3}', false),
('3.3.2.4', '3.3.2', 'Chlorination of alkanes (free-radical substitution)', 'organic', 'AS', '{2,3}', false),
('3.3.3', null, 'Halogenoalkanes', 'organic', 'AS', '{2,3}', true),
('3.3.3.1', '3.3.3', 'Nucleophilic substitution', 'organic', 'AS', '{2,3}', true),
('3.3.3.2', '3.3.3', 'Elimination', 'organic', 'AS', '{2,3}', true),
('3.3.3.3', '3.3.3', 'Ozone depletion', 'organic', 'AS', '{2,3}', true),
('3.3.4', null, 'Alkenes', 'organic', 'AS', '{2,3}', true),
('3.3.4.1', '3.3.4', 'Structure, bonding and reactivity', 'organic', 'AS', '{2,3}', true),
('3.3.4.2', '3.3.4', 'Addition reactions of alkenes (electrophilic addition, carbocation stability)', 'organic', 'AS', '{2,3}', true),
('3.3.4.3', '3.3.4', 'Addition polymers', 'organic', 'AS', '{2,3}', true),
('3.3.5', null, 'Alcohols', 'organic', 'AS', '{2,3}', true),
('3.3.5.1', '3.3.5', 'Alcohol production', 'organic', 'AS', '{2,3}', true),
('3.3.5.2', '3.3.5', 'Oxidation of alcohols', 'organic', 'AS', '{2,3}', true),
('3.3.5.3', '3.3.5', 'Elimination', 'organic', 'AS', '{2,3}', true),
('3.3.6', null, 'Organic analysis', 'organic', 'AS', '{2,3}', true),
('3.3.6.1', '3.3.6', 'Identification of functional groups by test-tube reactions', 'organic', 'AS', '{2,3}', true),
('3.3.6.2', '3.3.6', 'Mass spectrometry (high resolution, precise Mr)', 'organic', 'AS', '{2,3}', true),
('3.3.6.3', '3.3.6', 'Infrared spectroscopy', 'organic', 'AS', '{2,3}', true),
('3.3.7', null, 'Optical isomerism', 'organic', 'A2', '{2,3}', false),
('3.3.8', null, 'Aldehydes and ketones', 'organic', 'A2', '{2,3}', true),
('3.3.9', null, 'Carboxylic acids and derivatives', 'organic', 'A2', '{2,3}', true),
('3.3.9.1', '3.3.9', 'Carboxylic acids and esters (incl. hydrolysis, fats, biodiesel)', 'organic', 'A2', '{2,3}', true),
('3.3.9.2', '3.3.9', 'Acylation (nucleophilic addition-elimination)', 'organic', 'A2', '{2,3}', true),
('3.3.10', null, 'Aromatic chemistry', 'organic', 'A2', '{2,3}', true),
('3.3.10.1', '3.3.10', 'Bonding (delocalisation, stability of benzene)', 'organic', 'A2', '{2,3}', true),
('3.3.10.2', '3.3.10', 'Electrophilic substitution (nitration, Friedel-Crafts acylation)', 'organic', 'A2', '{2,3}', true),
('3.3.11', null, 'Amines', 'organic', 'A2', '{2,3}', false),
('3.3.11.1', '3.3.11', 'Preparation', 'organic', 'A2', '{2,3}', false),
('3.3.11.2', '3.3.11', 'Base properties', 'organic', 'A2', '{2,3}', false),
('3.3.11.3', '3.3.11', 'Nucleophilic properties', 'organic', 'A2', '{2,3}', false),
('3.3.12', null, 'Polymers', 'organic', 'A2', '{2,3}', false),
('3.3.12.1', '3.3.12', 'Condensation polymers', 'organic', 'A2', '{2,3}', false),
('3.3.12.2', '3.3.12', 'Biodegradability and disposal of polymers', 'organic', 'A2', '{2,3}', false),
('3.3.13', null, 'Amino acids, proteins and DNA', 'organic', 'A2', '{2,3}', false),
('3.3.13.1', '3.3.13', 'Amino acids', 'organic', 'A2', '{2,3}', false),
('3.3.13.2', '3.3.13', 'Proteins', 'organic', 'A2', '{2,3}', false),
('3.3.13.3', '3.3.13', 'Enzymes', 'organic', 'A2', '{2,3}', false),
('3.3.13.4', '3.3.13', 'DNA', 'organic', 'A2', '{2,3}', false),
('3.3.13.5', '3.3.13', 'Action of anticancer drugs', 'organic', 'A2', '{2,3}', false),
('3.3.14', null, 'Organic synthesis', 'organic', 'A2', '{2,3}', true),
('3.3.15', null, 'Nuclear magnetic resonance spectroscopy', 'organic', 'A2', '{2,3}', true),
('3.3.16', null, 'Chromatography', 'organic', 'A2', '{2,3}', false)
on conflict (code) do update set parent_code = excluded.parent_code, title = excluded.title, branch = excluded.branch,
  level = excluded.level, papers = excluded.papers, high_yield = excluded.high_yield;

-- The Year 13 cohort.
insert into public.al_cohorts (label, pathway, exam_year, starts_on, ends_on, purge_after)
select 'Year 13 Chemistry 2026-27', 'AL', 2027, '2026-12-19', '2027-06-17', '2027-08-31'
where not exists (select 1 from public.al_cohorts where label = 'Year 13 Chemistry 2026-27');

-- Its calendar, from data/calendar-7405-2027.json. Re-running replaces it.
with c as (select id from public.al_cohorts where label = 'Year 13 Chemistry 2026-27')
insert into public.al_calendar_days (cohort_id, day, kind, session_id, confirmed, note)
select c.id, v.day::date, v.kind, v.session_id, v.confirmed, v.note from c, (values
('2026-12-19', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-20', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-21', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-22', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-23', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-24', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-25', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-26', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-27', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-28', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-29', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-30', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2026-12-31', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2027-01-01', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2027-01-02', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2027-01-03', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2027-01-04', 'holiday', null, false, 'Christmas holiday (4 Jan INSET)'),
('2027-01-05', 'study', 'S004', false, null),
('2027-01-06', 'study', 'S005', false, null),
('2027-01-07', 'study', 'S006', false, null),
('2027-01-08', 'study', 'S007', false, null),
('2027-01-09', 'rest', null, false, null),
('2027-01-10', 'rest', null, false, null),
('2027-01-11', 'mock', null, false, 'Year 13 mocks'),
('2027-01-12', 'mock', null, false, 'Year 13 mocks'),
('2027-01-13', 'mock', null, false, 'Year 13 mocks'),
('2027-01-14', 'mock', null, false, 'Year 13 mocks'),
('2027-01-15', 'mock', null, false, 'Year 13 mocks'),
('2027-01-16', 'rest', null, false, null),
('2027-01-17', 'rest', null, false, null),
('2027-01-18', 'mock', null, false, 'Year 13 mocks'),
('2027-01-19', 'mock', null, false, 'Year 13 mocks'),
('2027-01-20', 'mock', null, false, 'Year 13 mocks'),
('2027-01-21', 'mock', null, false, 'Year 13 mocks'),
('2027-01-22', 'mock', null, false, 'Year 13 mocks'),
('2027-01-23', 'rest', null, false, null),
('2027-01-24', 'rest', null, false, null),
('2027-01-25', 'study', 'S008', false, null),
('2027-01-26', 'study', 'S009', false, null),
('2027-01-27', 'study', 'S010', false, null),
('2027-01-28', 'study', 'S011', false, null),
('2027-01-29', 'study', 'S012', false, null),
('2027-01-30', 'rest', null, false, null),
('2027-01-31', 'rest', null, false, null),
('2027-02-01', 'study', 'S013', false, null),
('2027-02-02', 'study', 'S014', false, null),
('2027-02-03', 'study', 'S015', false, null),
('2027-02-04', 'study', 'S016', false, null),
('2027-02-05', 'study', 'S017', false, null),
('2027-02-06', 'rest', null, false, null),
('2027-02-07', 'rest', null, false, null),
('2027-02-08', 'study', 'S018', false, null),
('2027-02-09', 'study', 'S019', false, null),
('2027-02-10', 'study', 'S020', false, null),
('2027-02-11', 'study', 'S021', false, null),
('2027-02-12', 'study', 'S022', false, null),
('2027-02-13', 'holiday', null, false, 'February half term'),
('2027-02-14', 'holiday', null, false, 'February half term'),
('2027-02-15', 'holiday', null, false, 'February half term'),
('2027-02-16', 'holiday', null, false, 'February half term'),
('2027-02-17', 'holiday', null, false, 'February half term'),
('2027-02-18', 'holiday', null, false, 'February half term'),
('2027-02-19', 'holiday', null, false, 'February half term'),
('2027-02-20', 'holiday', null, false, 'February half term'),
('2027-02-21', 'holiday', null, false, 'February half term'),
('2027-02-22', 'study', 'S023', false, null),
('2027-02-23', 'study', 'S024', false, null),
('2027-02-24', 'study', 'S025', false, null),
('2027-02-25', 'study', 'S026', false, null),
('2027-02-26', 'study', 'S027', false, null),
('2027-02-27', 'rest', null, false, null),
('2027-02-28', 'rest', null, false, null),
('2027-03-01', 'study', 'S028', false, null),
('2027-03-02', 'study', 'S029', false, null),
('2027-03-03', 'study', 'S030', false, null),
('2027-03-04', 'study', 'S031', false, null),
('2027-03-05', 'study', 'S032', false, null),
('2027-03-06', 'rest', null, false, null),
('2027-03-07', 'rest', null, false, null),
('2027-03-08', 'study', 'S033', false, null),
('2027-03-09', 'study', 'S034', false, null),
('2027-03-10', 'study', 'S035', false, null),
('2027-03-11', 'study', 'S036', false, null),
('2027-03-12', 'study', 'S037', false, null),
('2027-03-13', 'rest', null, false, null),
('2027-03-14', 'rest', null, false, null),
('2027-03-15', 'study', 'S038', false, null),
('2027-03-16', 'study', 'S039', false, null),
('2027-03-17', 'study', 'S040', false, null),
('2027-03-18', 'study', 'S041', false, null),
('2027-03-19', 'study', 'S042', false, null),
('2027-03-20', 'rest', null, false, null),
('2027-03-21', 'rest', null, false, null),
('2027-03-22', 'study', 'S043', false, null),
('2027-03-23', 'study', 'S044', false, null),
('2027-03-24', 'study', 'S045', false, null),
('2027-03-25', 'study', 'S046', false, null),
('2027-03-26', 'study', 'S047', false, null),
('2027-03-27', 'holiday', null, false, 'Easter holiday'),
('2027-03-28', 'holiday', null, false, 'Easter holiday'),
('2027-03-29', 'holiday', null, false, 'Easter holiday'),
('2027-03-30', 'holiday', null, false, 'Easter holiday'),
('2027-03-31', 'holiday', null, false, 'Easter holiday'),
('2027-04-01', 'holiday', null, false, 'Easter holiday'),
('2027-04-02', 'holiday', null, false, 'Easter holiday'),
('2027-04-03', 'holiday', null, false, 'Easter holiday'),
('2027-04-04', 'holiday', null, false, 'Easter holiday'),
('2027-04-05', 'holiday', null, false, 'Easter holiday'),
('2027-04-06', 'holiday', null, false, 'Easter holiday'),
('2027-04-07', 'holiday', null, false, 'Easter holiday'),
('2027-04-08', 'holiday', null, false, 'Easter holiday'),
('2027-04-09', 'holiday', null, false, 'Easter holiday'),
('2027-04-10', 'holiday', null, false, 'Easter holiday'),
('2027-04-11', 'holiday', null, false, 'Easter holiday'),
('2027-04-12', 'study', 'S049', false, null),
('2027-04-13', 'study', 'S050', false, null),
('2027-04-14', 'study', 'S051', false, null),
('2027-04-15', 'study', 'S052', false, null),
('2027-04-16', 'study', 'S053', false, null),
('2027-04-17', 'rest', null, false, null),
('2027-04-18', 'rest', null, false, null),
('2027-04-19', 'study', 'S054', false, null),
('2027-04-20', 'study', 'S055', false, null),
('2027-04-21', 'study', 'S056', false, null),
('2027-04-22', 'study', 'S057', false, null),
('2027-04-23', 'study', 'S058', false, null),
('2027-04-24', 'rest', null, false, null),
('2027-04-25', 'rest', null, false, null),
('2027-04-26', 'study', 'S059', false, null),
('2027-04-27', 'study', 'S060', false, null),
('2027-04-28', 'study', 'S061', false, null),
('2027-04-29', 'study', 'S062', false, null),
('2027-04-30', 'study', 'S063', false, null),
('2027-05-01', 'rest', null, false, null),
('2027-05-02', 'rest', null, false, null),
('2027-05-03', 'holiday', null, false, 'Early May bank holiday'),
('2027-05-04', 'study', 'S064', false, null),
('2027-05-05', 'study', 'S065', false, null),
('2027-05-06', 'study', 'S066', false, null),
('2027-05-07', 'study', 'S067', false, null),
('2027-05-08', 'rest', null, false, null),
('2027-05-09', 'rest', null, false, null),
('2027-05-10', 'study', 'S068', false, null),
('2027-05-11', 'study', 'S069', false, null),
('2027-05-12', 'study', 'S070', false, null),
('2027-05-13', 'study', 'S071', false, null),
('2027-05-14', 'study', 'S072', false, null),
('2027-05-15', 'rest', null, false, null),
('2027-05-16', 'rest', null, false, null),
('2027-05-17', 'study', 'S073', false, null),
('2027-05-18', 'study', 'S074', false, null),
('2027-05-19', 'study', 'S075', false, null),
('2027-05-20', 'study', 'S076', false, null),
('2027-05-21', 'study', 'S077', false, null),
('2027-05-22', 'rest', null, false, null),
('2027-05-23', 'rest', null, false, null),
('2027-05-24', 'study', 'S078', false, null),
('2027-05-25', 'study', 'S079', false, null),
('2027-05-26', 'study', 'S080', false, null),
('2027-05-27', 'study', 'S081', false, null),
('2027-05-28', 'exam', null, true, '7405/1 Paper 1 (AM)'),
('2027-05-29', 'holiday', null, false, 'May half term'),
('2027-05-30', 'holiday', null, false, 'May half term'),
('2027-05-31', 'holiday', null, false, 'May half term'),
('2027-06-01', 'holiday', null, false, 'May half term'),
('2027-06-02', 'holiday', null, false, 'May half term'),
('2027-06-03', 'holiday', null, false, 'May half term'),
('2027-06-04', 'holiday', null, false, 'May half term'),
('2027-06-05', 'holiday', null, false, 'May half term'),
('2027-06-06', 'holiday', null, false, 'May half term'),
('2027-06-07', 'study', 'S083', false, null),
('2027-06-08', 'study', 'S084', false, null),
('2027-06-09', 'study', 'S085', false, null),
('2027-06-10', 'exam', null, true, '7405/2 Paper 2 (AM)'),
('2027-06-11', 'study', 'S086', false, null),
('2027-06-12', 'rest', null, false, null),
('2027-06-13', 'rest', null, false, null),
('2027-06-14', 'study', 'S087', false, null),
('2027-06-15', 'study', 'S088', false, null),
('2027-06-16', 'study', 'S089', false, null),
('2027-06-17', 'exam', null, true, '7405/3 Paper 3 (AM)')
) as v(day, kind, session_id, confirmed, note)
on conflict (cohort_id, day) do update set kind = excluded.kind, session_id = excluded.session_id,
  confirmed = excluded.confirmed, note = excluded.note;
