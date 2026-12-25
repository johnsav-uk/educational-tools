// School branding for the page header and footer, from SCHOOL in config.js.
// Every field is optional, so an older config.js still works.
import { esc } from './core.js';

export function applyBrand(SCHOOL) {
  const $ = (s) => document.querySelector(s);
  const school = $('#school'); if (school) school.textContent = SCHOOL.name || '';
  const logo = $('.topbar .logo');
  if (logo) {
    if (SCHOOL.logo) {
      logo.classList.add('has-img');
      logo.innerHTML = `<img src="${esc(SCHOOL.logo)}" alt="">`;
    } else if (SCHOOL.short) logo.textContent = SCHOOL.short;
  }
  const foot = $('.foot');
  if (foot && (SCHOOL.motto || SCHOOL.tag) && !foot.querySelector('.motto')) {
    foot.insertAdjacentHTML('afterbegin', `<p class="motto">${esc(SCHOOL.motto || '')}${SCHOOL.tag ? ` <span class="tag-line">${esc(SCHOOL.tag).replace('ARE', '<b>ARE</b>')}</span>` : ''}</p>`);
  }
}
