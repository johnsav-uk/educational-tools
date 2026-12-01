// "Go further" links shown under a day's questions: John's Savage Science
// Tools (johnsav.co.uk) and this site's own practice tools.
// Only tools whose content sits inside Combined Science (8464) are linked.
// Left out on purpose: Titration Lab, the simple-cells part of Electrochemical
// Cells and most of the Molecule Builder (Triple-only), Plate Tectonics (not on
// the spec) and every A-level tool.
import { subjTier } from './core.js';

const SST = 'https://www.johnsav.co.uk/visualisations/';
const T = {
  atoms: { title: 'Development of the model of the atom', url: SST + 'atomic-model-timeline/', note: '3D steps from the solid sphere to the nuclear model.' },
  periodic: { title: 'Periodic Table Explorer', url: SST + 'aqa-periodic-table/', note: 'Groups 0, 1 and 7 are the GCSE part.' },
  bonding: { title: 'Ionic, covalent and metallic bonding', url: SST + 'chemical-bonding/', note: 'Watch electrons transfer and share.' },
  balancing: { title: 'Balancing equations', url: SST + 'balancing-equations/', note: 'Balance the scales atom by atom.' },
  aluminium: { title: 'Extraction of aluminium', url: SST + 'aluminium-extraction/', note: 'Electrolysis of molten aluminium oxide. Half equations are Higher only.' },
  rates: { title: 'Rate of reaction and collision theory', url: SST + 'rate-of-reaction-simulator/', note: 'Change temperature, concentration, surface area and catalyst.' },
  gas: { title: 'Measuring gas in reactions', url: SST + 'measuring-gas-production/', note: 'Gas syringe and mass loss. Rate from a tangent is Higher only.' },
  equilibrium: { title: 'Dynamic equilibrium lab', url: SST + 'dynamic-equilibrium-lab/', note: 'Le Chatelier is Higher only. Skip anything about Kc: that is A-level.' },
  fractions: { title: 'The fractionating column', url: SST + 'fractional-distillation-column/', note: 'See how crude oil separates by boiling point.' },
  atmosphere: { title: 'Evolution of the atmosphere', url: SST + 'atmosphere-evolution/', note: '4.6 billion years in one timeline.' },
  waves: { title: 'Waves: ripple tank and stretched string', url: SST + 'waves-required-practical/', note: 'Required practical 20. The site calls it RP8, its number on the separate Physics course. Interference and resonance go beyond GCSE.' },
  radioactivity: { title: 'Radioactivity: half-life and absorption', url: SST + 'radioactivity/', note: 'Random decay and what stops alpha, beta and gamma.' },
  weight: { title: 'Mass and weight across the Solar System', url: SST + 'mass-weight-solar-system/', note: 'W = mg on 11 worlds.' },
  labsketch: { title: 'LabSketch apparatus drawer', url: SST + 'labsketch-apparatus-drawer/', note: 'Draw the apparatus for this practical, then check it against your notes.' },
};

const BY_UNIT = {
  C01: ['atoms', 'balancing'], C02: ['periodic'], C03: ['bonding'], C04: ['bonding'], C05: ['balancing'],
  C09: ['aluminium'], C11: ['rates', 'gas'], C12: ['equilibrium'], C13: ['fractions'], C15: ['atmosphere'],
  P08: ['atoms', 'radioactivity'], P09: ['weight'], P14: ['waves'],
};
const BY_PRACTICAL = { RP11: ['rates', 'gas'], RP20: ['waves'] };

// This site's own practice tools register here (see practise.js).
export const INTERNAL = { byUnit: {}, byPractical: {}, any: [] };

export function goFurther(md, tier) {
  const keys = new Set();
  (md.focusUnits || []).forEach((u) => (BY_UNIT[u] || []).forEach((k) => keys.add(k)));
  (md.practicalIds || []).forEach((p) => { (BY_PRACTICAL[p] || []).forEach((k) => keys.add(k)); keys.add('labsketch'); });
  const ext = [...keys].map((k) => T[k]);
  const own = [];
  const seen = new Set();
  const add = (x, unit) => { if (x && !seen.has(x.url) && (!x.tier || x.tier === subjTier(tier, unit || 'P'))) { seen.add(x.url); own.push(x); } };
  (md.practicalIds || []).forEach((p) => (INTERNAL.byPractical[p] || []).forEach((x) => add(x)));
  (md.focusUnits || []).forEach((u) => (INTERNAL.byUnit[u] || []).forEach((x) => add(x, u)));
  INTERNAL.any.forEach((x) => add(x));
  if (!ext.length && !own.length) return '';
  const li = (x, extl) => `<li><a href="${x.url}"${extl ? ' target="_blank" rel="noopener"' : ''}>${x.title}</a><span class="meta"> · ${x.note}</span></li>`;
  return `<section class="card go-further" aria-labelledby="gf-h"><h2 id="gf-h">Go further</h2>
    <p class="meta">Optional, once today's questions are done.</p>
    <ul class="links">${own.map((x) => li(x, false)).join('')}${ext.map((x) => li(x, true)).join('')}</ul>
    ${ext.length ? '<p class="meta">Interactive models from Savage Science Tools open in a new tab.</p>' : ''}</section>`;
}
