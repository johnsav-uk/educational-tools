\set ON_ERROR_STOP 1
-- staff accounts
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-1111-1111-1111-111111111111'), ('99999999-1111-1111-1111-111111111111');
select id as cohort from al_cohorts \gset
select count(*) as sections from al_spec_sections; select count(*) filter (where session_id is not null) as study_sessions from al_calendar_days;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select al_join_cohort(:'cohort', 'John');
insert into al_students(code, cohort_id) values ('BC7DF9', :'cohort'), ('KM3PQ8', :'cohort');
insert into al_cohort_taught(cohort_id, spec_code, taught_on) values (:'cohort', '3.1.12', '2027-02-01');
select set_config('request.jwt.claim.sub','22222222-1111-1111-1111-111111111111',false);
select al_join_cohort(:'cohort', 'Second teacher');
insert into al_cohort_taught(cohort_id, spec_code, taught_on) values (:'cohort', '3.2.5.2', '2027-03-01');
select count(*) as second_teacher_sees from al_students;
reset role;
set role anon;
select al_student_login('bc7-df9') -> 'taught' as taught;
do $$ begin perform 1 from al_students; raise exception 'anon read al_students'; exception when insufficient_privilege then raise notice 'anon blocked from al_students'; end $$;
select al_student_sync('BC7DF9', '[{"session_id":"S004","planned_day":"2027-01-05","started_at":"2027-01-05T10:00:00Z","completed_at":"2027-01-05T10:30:00Z","items_total":10,"items_done":10}]',
  '[{"id":"33333333-3333-3333-3333-333333333333","session_id":"S004","item_id":"q1","spec_code":"3.1.9.1","item_type":"numeric","marking":"auto","score":1,"max_score":1,"answered_at":"2027-01-05T10:05:00Z"}]') as first;
select al_student_sync('BC7DF9', '[]', '[{"id":"33333333-3333-3333-3333-333333333333","session_id":"S004","item_id":"q1","spec_code":"3.1.9.1","item_type":"numeric","marking":"auto","score":1,"max_score":1,"answered_at":"2027-01-05T10:05:00Z"}]') as resend;
do $$ begin perform al_student_sync('NOPE99', '[]', '[]'); raise exception 'unknown code accepted'; exception when sqlstate '28000' then raise notice 'unknown code refused'; end $$;
reset role;
select count(*) as attempts_rows from al_attempts;
set role authenticated;
select set_config('request.jwt.claim.sub','99999999-1111-1111-1111-111111111111',false);
select count(*) as outsider_sees from al_v_student_rag;
reset role;
-- 100 Days objects unchanged
select has_table_privilege('authenticated','public.students','insert') as gcse_grant_kept,
       has_function_privilege('anon','public.submit_attempt(jsonb)','execute') as gcse_rpc_kept,
       (select count(*) from pg_indexes where indexname='attempts_student_idx' and tablename='attempts') as gcse_index_kept;
