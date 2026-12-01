// Site settings. Edit this file only; nothing else needs changing to deploy.
//
// SYNC: leave both blank and the app runs fully local (progress is kept in the
// student's browser, and they can export a file to hand in). To feed the
// teacher dashboard, create a Supabase project, run tools/supabase-schema.sql,
// and paste the project URL and the public "anon" key here. The anon key is
// safe to publish: with it, the database only accepts checked submissions
// and never lets anyone read data. Staff sign in on teacher.html to read.
export const SYNC = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};

export const SCHOOL = {
  name: 'Workington Academy',
  course: 'GCSE Combined Science: Trilogy (AQA 8464)',
};
