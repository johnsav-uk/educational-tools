-- Local stand-in for the Supabase bits the schema relies on, plus a copy of
-- the 100 Days tables so the test can prove they are left alone.
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated;
create table public.students(student_id text primary key);
create table public.attempts(id serial primary key, student_id text);
create index attempts_student_idx on public.attempts(student_id);
grant select, insert on public.students to authenticated;
create function public.submit_attempt(r jsonb) returns void language sql as $$ select $$;
grant execute on function public.submit_attempt(jsonb) to anon;
