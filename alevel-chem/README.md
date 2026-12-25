# A-Level Chemistry Revision (alevel-chem)

Daily 35-minute active-recall revision for Year 13, AQA A-level Chemistry 7405,
from Christmas 2026 to Paper 3 on 17 June 2027. Built on the 100 Days of Science
engine in `revision/`, with no tiers and one course.

- `index.html`: the student app. Students sign in with a pupil code.
- `print.html`: question booklets and a separate answers and mark scheme booklet.
- `teacher.html`: the dashboard (RAG matrix, streaks, accuracy by spec section,
  who and what to act on, the "Taught" tick-off, adding codes).

## Setting it up (once)

1. In Supabase (the same project as 100 Days), open SQL Editor > New query,
   paste all of `supabase-alevel.sql` and Run. It only adds `al_` tables and
   functions; the 100 Days tables are not touched. It is safe to run again.
2. Open `teacher.html`, sign in with your 100 Days dashboard account and join
   "Year 13 Chemistry 2026-27". A second teacher does the same with their account.
3. Make codes with `pupil-codes/`, keep the names in your spreadsheet, and paste
   the codes into the dashboard's Data tab.
4. Give each student their code and the link `johnsav.co.uk/alevel-chem/`.

## How it decides what students see

- **Calendar** (`data/calendar-7405-2027.json`, built by `tools/build-calendar.mjs`):
  five sessions a week (Sunday to Thursday, Friday and Saturday off), mocks and holidays never count against
  anyone. AQA exam dates are confirmed; school dates are assumptions until
  confirmed. Change the lists at the top of the script and re-run it, then
  re-run `tools/build-seed.mjs` and the SQL so the dashboard matches.
- **Taught gating**: acids and bases (3.1.12) and A2 inorganic (3.2.4 to 3.2.6)
  join a student's revision 7 days after a teacher ticks them off on the
  Taught tab, and on 12 April 2027 at the latest.
- **Warm-up**: 5 minutes of questions from earlier, chosen per student at gaps of
  1, 3, 7, 14 and 28 days (high-yield sections at most 14), then new bank
  questions rotating through physical, inorganic and organic.

## Content

Sessions are in `data/sessions-7405.json` and warm-up questions in
`data/bank-7405.json`. All questions are original; none come from AQA or
Exampro past papers. Before committing content, run:

```bash
node alevel-chem/tools/validate.mjs
```

## Tests (developer machines with Node 22)

```bash
node --test 'alevel-chem/tests/*.test.mjs'
sh alevel-chem/tests/sql/run.sh   # needs a scratch Postgres and psql
```
