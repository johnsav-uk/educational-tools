// Site settings for A-Level Chemistry Revision. Edit this file only.
//
// SYNC: the same Supabase project as 100 Days of Science (revision/). The
// A-level data lives in its own al_* tables: run supabase-alevel.sql once in
// Supabase > SQL Editor. Leave both values blank and the app runs fully local
// (progress stays in the student's browser). Never paste the secret or
// service_role key: the publishable key is safe to publish, because students
// can only reach the checked al_student_* functions.
export const SYNC = {
  supabaseUrl: 'https://fqvuwhzrdbtpqbwvlfir.supabase.co',
  supabaseAnonKey: 'sb_publishable_Tfxoch4SI_IZCaU7RCeCNQ_mFQxJiHc',
};

export const SCHOOL = {
  name: 'Workington Academy',
  course: 'AQA A-level Chemistry (7405)',
  short: 'WA',
  logo: 'img/wa-crescent.png',
  motto: 'Respect • Responsibility • Resilience',
  tag: '#WEAREWA',
};

// COHORT: the cohort this site serves. Its id comes from the teacher
// dashboard (Data tab) after supabase-alevel.sql has been run.
export const COHORT = {
  label: 'Year 13 Chemistry 2026-27',
  examYear: 2027,
};
