/*
 * Settings for the OptiMark web scanner. Safe to edit; no secrets live here
 * (anyone can read this file in the browser).
 */
window.OPTIMARK_CONFIG = {
  // Formspree form ID: the part after formspree.io/f/ in your form's
  // endpoint, e.g. "xyzzabcd". Leave empty to hide the "Send" button and
  // offer only the CSV download.
  formspreeId: '',

  // Shown next to the Send button so staff know where results go.
  sendToLabel: 'the results inbox',
};
