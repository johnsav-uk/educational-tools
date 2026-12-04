// Site settings. Edit this file only; nothing else needs changing to deploy.
//
// SYNC: leave both blank and the app runs fully local (progress is kept in the
// student's browser, and they can export a file to hand in). To feed the
// teacher dashboard, create a Supabase project, run tools/supabase-schema.sql,
// and paste the project URL and the public "publishable" (or legacy "anon")
// key here. Never paste the secret or service_role key. The publishable key is
// safe to publish: with it, the database only accepts checked submissions
// and never lets anyone read data. Staff sign in on teacher.html to read.
export const SYNC = {
  supabaseUrl: 'https://fqvuwhzrdbtpqbwvlfir.supabase.co',
  supabaseAnonKey: 'sb_publishable_Tfxoch4SI_IZCaU7RCeCNQ_mFQxJiHc',
  // Staff sign in on teacher.html with email and password. Set this to true
  // only after the Azure (Microsoft) provider is switched on in Supabase
  // (Authentication > Sign In / Providers > Azure); it adds a
  // "Sign in with Microsoft" button above the email form.
  microsoftSignIn: false,
};

export const SCHOOL = {
  name: 'Workington Academy',
  course: 'GCSE Combined Science: Trilogy (AQA 8464)',
  // School look. The colours themselves live in css/app.css (--brand).
  // logo: a path such as 'img/wa-logo.png' (put the file in revision/img/);
  // leave it blank to show the short name in a badge instead.
  short: 'WA',
  logo: 'img/wa-crescent.png',
  motto: 'Respect • Responsibility • Resilience',
  tag: '#WEAREWA',
};

// CLASSES: the classes pupils choose from when they first sign in, as a
// drop-down instead of typing. Leave it empty to let teachers supply their
// own: a link such as revision/?classes=11X1,11X2 (or ?class=11X1 for one
// class) fills the drop-down for whoever opens it. The pupil code creator
// (pupil-codes/) and the teacher dashboard's Data tab make these links.
// With no list from either, pupils type their class as before.
export const CLASSES = [];
