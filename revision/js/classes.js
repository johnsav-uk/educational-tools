// The class drop-down on the sign-in screen. Teachers supply the classes,
// either in config.js (CLASSES) or with a link: ?classes=11X1,11X2 lists
// those classes, ?class=11X1 lists one and picks it. A link's list is kept
// in this browser, so it still shows after the pupil reloads. Class codes
// are not personal data; pupils are still known only by their code.

import { CLASSES } from '../config.js';
import * as store from './store.js';

export const CLASS_RE = /^[0-9A-Za-z/-]{1,12}$/;

const clean = (arr) => {
  const seen = new Set();
  return arr.map((c) => String(c).trim()).filter((c) => {
    const k = c.toUpperCase();
    if (!CLASS_RE.test(c) || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 80);
};

// Read ?classes= / ?class= once at start-up, save them, then tidy the address bar.
export function readClassLink() {
  const q = new URLSearchParams(location.search);
  const many = q.get('classes');
  const one = q.get('class');
  if (many == null && one == null) return;
  const list = clean([...(many ? many.split(/[,;]/) : []), ...(one ? [one] : [])]);
  if (list.length) {
    store.setSetting('classList', list);
    store.setSetting('classPick', one && CLASS_RE.test(one.trim()) ? one.trim() : '');
  }
  try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* file:// */ }
}

// { list, pick }: the classes to offer (empty = type it) and the one to pre-select.
export function classChoices() {
  const s = store.getSettings();
  const list = clean(Array.isArray(s.classList) && s.classList.length ? s.classList : CLASSES || []);
  return { list, pick: s.classPick || '' };
}
