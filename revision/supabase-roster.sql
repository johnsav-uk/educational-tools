-- 100 Days of Science: class lists (run once).
--
-- Supabase > SQL Editor > New query > paste all of this > Run.
-- Safe to run again: it changes nothing that is already set up.
--
-- Teachers upload a class list on the teacher dashboard. The page gives each
-- pupil a code and saves ONLY the code and class here. Names never leave the
-- teacher's spreadsheet.
--
-- Who can use it: the same people who can sign in to the teacher dashboard
-- (any signed-in account). Pupils use the public key, which cannot read or
-- change this table at all.

create table if not exists public.roster (
  student_id text primary key check (student_id ~ '^[A-Z0-9]{6,12}$'),
  class_id   text check (class_id is null or class_id ~ '^[0-9A-Za-z/-]{1,12}$'),
  added_at   timestamptz not null default now(),
  added_by   uuid default auth.uid()
);

alter table public.roster enable row level security;

revoke all on public.roster from anon;
grant select, insert, update on public.roster to authenticated;

drop policy if exists "staff read class lists" on public.roster;
create policy "staff read class lists" on public.roster
  for select to authenticated using (true);

drop policy if exists "staff add to class lists" on public.roster;
create policy "staff add to class lists" on public.roster
  for insert to authenticated with check (true);

drop policy if exists "staff update class lists" on public.roster;
create policy "staff update class lists" on public.roster
  for update to authenticated using (true) with check (true);
