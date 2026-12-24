'use strict';
// There's Nae Bus Yam Marra: everything you see is drawn here. Positions are in a 384x216 space, painted at RS times that.
const W = 384, H = 216, GY = 142, ZMAX = 64; // GY: screen y of the back edge of the walkable ground

const RS = 3, snap = v => Math.round(v * RS) / RS;
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// a canvas you draw on in game units, and blit() to put one on another
const mkLayer = (w, h) => { const c = mkCanvas(Math.round(w * RS), Math.round(h * RS)); c.getContext('2d').scale(RS, RS); return c; };
const blit = (g, c, x, y) => g.drawImage(c, x, y, c.width / RS, c.height / RS);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const hex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const dark = (h, t = .3) => hex(mix(rgb(h), [28, 10, 60], t)), light = (h, t = .3) => hex(mix(rgb(h), [255, 246, 220], t));
const lutCache = {};
function lut(h) { // 64 shades, shadows leaning purple and lights leaning warm
  if (lutCache[h]) return lutCache[h];
  const b = rgb(h), tone = [mix(b.map(v => v * .4), [40, 14, 84], .38), mix(b.map(v => v * .74), [60, 24, 90], .15), b, mix(b, [255, 244, 210], .4)], at = [6, 20, 38, 58], o = new Uint8Array(192);
  for (let i = 0; i < 64; i++) { let k = 0; while (k < 2 && i > at[k + 1]) k++; let t = clamp((i - at[k]) / (at[k + 1] - at[k]), 0, 1); t = lerp(t, t * t * (3 - 2 * t), .8); mix(tone[k], tone[k + 1], t).forEach((v, j) => { o[i * 3 + j] = v; }); }
  return lutCache[h] = o;
}
// repeatable random numbers for scenery
function seeded(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/* ---------- lettering: capitals 7 units high, never wider than 6 units a letter ---------- */
const FONT = px => `800 ${px}px Overpass, "Arial Narrow", Arial, sans-serif`;
const textW = (s, k = 1) => (s.length * 6 - 1) * k;
let textCache = new Map();
function textImg(s, cols, k, out) {
  const key = s + '|' + cols + '|' + k + '|' + out;
  let c = textCache.get(key);
  if (c) return c;
  if (textCache.size > 500) textCache.clear();
  const px = 10 * k * RS, pad = 3 + k, m = mkCanvas(1, 1).getContext('2d'); m.font = FONT(px);
  const w = m.measureText(s).width || 1, sx = Math.min(1, textW(s, k) * RS / w), lean = k >= 4 ? -.14 : 0;
  c = mkCanvas(Math.ceil(w * sx + pad * 2 * RS), Math.ceil((7 * k + pad * 2) * RS)); c.tw = w * sx / RS; c.pad = pad;
  const g = c.getContext('2d'), list = Array.isArray(cols) ? cols : [cols];
  g.setTransform(sx, 0, lean, 1, pad * RS + (lean ? k * RS * .5 : 0), (pad + 7 * k) * RS); g.font = FONT(px); g.lineJoin = 'round';
  if (out) { g.strokeStyle = out; g.lineWidth = (k > 2 ? 3.4 : 2.2) * RS; g.strokeText(s, 0, 0); }
  if (list.length > 1) { const q = g.createLinearGradient(0, -7 * k * RS, 0, 0); list.forEach((v, i) => q.addColorStop(i / (list.length - 1), v)); g.fillStyle = q; } else g.fillStyle = list[0];
  g.fillText(s, 0, 0);
  textCache.set(key, c);
  return c;
}
function text(g, s, x, y, col = '#fff', o = {}) {
  s = String(s).toUpperCase(); if (!s) return;
  const c = textImg(s, col, o.k || 1, o.out === undefined ? '#150a26' : o.out);
  if (o.al === 'c') x -= c.tw / 2; else if (o.al === 'r') x -= c.tw;
  blit(g, c, snap(x) - c.pad, snap(y) - c.pad);
}
// the lettering arrives a moment after the page: redo anything written before it did
if (document.fonts && document.fonts.load) document.fonts.load(FONT(30), 'NAE BUS £').then(() => { textCache.clear(); thingCache.clear(); for (const k in placeCache) delete placeCache[k]; }).catch(() => { });

/* ---------- figures ---------- */
const SW = 150, SH = 112, OX = 75, OY = 104, PW = SW * RS, PH = SH * RS, OUT = [24, 11, 40];
const sheet = new ImageData(PW, PH), lit = new Uint8Array(PW * PH), owner = new Uint8Array(PW * PH); // shared: one figure is painted at a time
class Spr {
  constructor() { sheet.data.fill(0); owner.fill(0); this.id = 0; this.a = 0; this.cx = 0; this.cy = 0; this.dx = 0; this.dy = 0; this.box = [PW, PH, 0, 0]; }
  T(x, y) { // turn the whole body about the hip, for falls
    if (!this.a) return [x + OX, y + OY];
    const s = Math.sin(this.a), c = Math.cos(this.a), u = x - this.cx, v = y - this.cy;
    return [u * c - v * s + this.cx + this.dx + OX, u * s + v * c + this.cy + this.dy + OY];
  }
  each(sh, grow, fn) { // fn(index, normal x, normal y, how much of the pixel is covered)
    const lim = (x0, y0, x1, y1) => { const b = [Math.max(0, Math.floor(x0 * RS)), Math.max(0, Math.floor(y0 * RS)), Math.min(PW - 1, Math.ceil(x1 * RS)), Math.min(PH - 1, Math.ceil(y1 * RS))], q = this.box; q[0] = Math.min(q[0], b[0]); q[1] = Math.min(q[1], b[1]); q[2] = Math.max(q[2], b[2]); q[3] = Math.max(q[3], b[3]); return b; };
    if (sh.e) { // ellipse {e:[cx,cy,rx,ry,angle]}
      const [cx, cy] = this.T(sh.e[0], sh.e[1]), rx = sh.e[2], ry = sh.e[3], an = (sh.e[4] || 0) + this.a, m = Math.max(rx, ry) + grow + .5, s = Math.sin(an), c = Math.cos(an), mn = (Math.min(rx, ry) + grow) * RS, [x0, y0, x1, y1] = lim(cx - m, cy - m, cx + m, cy + m);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = (x + .5) / RS - cx, v = (y + .5) / RS - cy, a = (u * c + v * s) / (rx + grow), b = (-u * s + v * c) / (ry + grow), k = (1 - Math.sqrt(a * a + b * b)) * mn + .5;
        if (k > 0) fn(y * PW + x, a * c - b * s, a * s + b * c, k < 1 ? k : 1);
      }
    } else { // capsule {l:[x1,y1,r1,x2,y2,r2]}
      const q = sh.l, [ax, ay] = this.T(q[0], q[1]), [bx, by] = this.T(q[3], q[4]), r1 = q[2], r2 = q[5], M = Math.max(r1, r2) + grow + .5, ex = bx - ax, ey = by - ay, n = ex * ex + ey * ey || 1, [x0, y0, x1, y1] = lim(Math.min(ax, bx) - M, Math.min(ay, by) - M, Math.max(ax, bx) + M, Math.max(ay, by) + M);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = (x + .5) / RS - ax, v = (y + .5) / RS - ay; let t = (u * ex + v * ey) / n; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const rr = r1 + (r2 - r1) * t, a = u - ex * t, b = v - ey * t, k = (rr + grow - Math.sqrt(a * a + b * b)) * RS + .5;
        if (k > 0) fn(y * PW + x, a / rr, b / rr, k < 1 ? k : 1);
      }
    }
  }
  mark(i, r, g, b, k) {
    const d = sheet.data, j = i * 4, o = d[j + 3] / 255 * (1 - k), n = k + o;
    d[j] = (r * k + d[j] * o) / n; d[j + 1] = (g * k + d[j + 1] * o) / n; d[j + 2] = (b * k + d[j + 2] * o) / n; d[j + 3] = n * 255;
  }
  part(shapes) { // a group of shapes that belong together, inked all round
    const id = ++this.id;
    for (const s of shapes) this.each(s, .8, (i, nx, ny, k) => { this.mark(i, OUT[0], OUT[1], OUT[2], k); if (k > .5) owner[i] = 0; });
    for (const s of shapes) { const q = lut(s.c), dk = (s.dk || 0) * 13; this.each(s, 0, (i, nx, ny, k) => { let l = 34 - (nx * .55 + ny * .75) * 31 - dk; l = l < 0 ? 0 : l > 63 ? 63 : l | 0; const j = l * 3; this.mark(i, q[j], q[j + 1], q[j + 2], k); if (k > .5) { lit[i] = l; owner[i] = id; } }); }
    return id;
  }
  tint(id, s) { const q = lut(s.c); this.each(s, 0, (i, nx, ny, k) => { if (owner[i] === id) { const j = lit[i] * 3; this.mark(i, q[j], q[j + 1], q[j + 2], k); } }); }
  ink(s, col, al = 1) { const [r, g, b] = rgb(col); this.each(s, 0, (i, nx, ny, k) => { if (sheet.data[i * 4 + 3] > 127) this.mark(i, r, g, b, k * al); }); } // flat colour on top of what is there
  px(x, y, col) { this.ink({ e: [x, y, .7, .7] }, col); }
  canvas(flash) {
    const d = sheet.data, [x0, y0, x1, y1] = this.box, c = mkCanvas(x1 - x0 + 1, y1 - y0 + 1);
    if (flash) for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { d[i] = 255 - (255 - d[i]) * .1; d[i + 1] = 255 - (255 - d[i + 1]) * .3; d[i + 2] = 255 - (255 - d[i + 2]) * .55; }
    c.getContext('2d').putImageData(sheet, -x0, -y0, x0, y0, c.width, c.height); c.ox = x0 / RS - OX; c.oy = y0 / RS - OY;
    return c;
  }
}
// two-bone joint: where the knee or elbow goes
function joint(ax, ay, tx, ty, l1, l2, bend) {
  let dx = tx - ax, dy = ty - ay, d = Math.hypot(dx, dy) || .01; const max = l1 + l2 - .2;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; tx = ax + dx; ty = ay + dy; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * bend;
  return [ax + dx / d * a + dy / d * h, ay + dy / d * a - dx / d * h, tx, ty];
}

// pose: hipX hipY lean | near hand | far hand (from shoulders) | near foot | far foot | turn, head tilt, weapon angle
const POSE = {
  idle0: [0, 0, 2, 10, 1, 10, -4, -8, 0, 8, 0], idle1: [0, 1, 2.5, 10, 2, 10, -3, -8, 0, 8, 0], idle2: [0, 1.6, 3, 10, 2.6, 10, -2, -8, 0, 8, 0],
  jabW: [-1, 1, 1, 6, 2, 6, -1, -8, 0, 8, 0], jab: [3, 1, 5, 5, 2, 22, -3, -9, 0, 9, 0],
  crossW: [-2, 1, -1, -5, 1, 9, -3, -8, 0, 8, 0], cross: [5, 2, 8, 23, -2, 3, 3, -10, 0, 11, 0],
  upperW: [1, 7, 6, 5, 13, 9, -2, -8, 0, 9, 0], upper: [5, -2, 1, 13, -18, 2, 6, -7, 0, 9, 0],
  kickW: [1, 0, -2, 3, 4, 8, -2, 4, -17, 1, 0], kick: [3, -1, -10, -6, 8, 8, 3, 32, -40, 1, 0],
  jump: [0, -2, 3, 8, 6, 10, 2, -5, -10, 7, -14], jumpF: [0, 0, 3, -4, -12, 10, -10, -7, -4, 6, -8],
  jkick: [0, -2, -7, -8, 5, 7, 1, 28, -17, 5, -19],
  hold: [2, 0, 3, 15, -2, 14, -3, -9, 0, 7, 0], knee: [5, -2, -4, 15, 2, 14, 1, 17, -26, 1, 0],
  thr0: [0, 6, 4, 13, 7, 12, 5, -9, 0, 9, 0], thr1: [0, -1, -2, 7, -19, 5, -19, -9, 0, 9, 0], thr2: [-3, 3, -12, -16, -9, -12, -14, -9, 0, 9, 0],
  hurt0: [-3, 1, -8, 6, 9, 9, 6, -8, 0, 7, 0, 0, -3], hurt1: [-3, 4, 9, 5, 9, 4, 10, -8, 0, 7, 0, 0, 3], held: [0, 1, -3, 3, 15, 5, 15, -6, 0, 7, 0, 0, -2],
  fall0: [0, 2, -3, 12, -10, 14, -6, 6, -10, 14, -8, -.75, -2], fall1: [0, 10, -4, 6, -17, 12, -13, 2, -6, 12, -10, -1.35, -2],
  lie: [0, 22, -1, -7, 14, 9, -15, -5, 0, 5, -3, -1.5, 0], getup: [0, 15, 10, 6, 17, 8, 14, -10, 0, 7, 0, 0, 3],
  spread: [0, 2, 0, -20, -3, 20, -3, -10, 0, 10, 0], slide: [-6, 20, -15, -10, 8, 9, 3, 24, -1, 10, -1],
  charge: [4, 4, 13, 9, 3, 8, 6, -13, -3, 11, 0], slamW: [0, -3, -4, -3, -20, 4, -20, -6, -12, 8, -14], slam: [2, 13, 11, 13, 15, 13, 14, -11, 0, 11, 0],
  swW: [-2, 1, -4, -5, -17, 5, -14, -9, 0, 8, 0, 0, 0, -2.4], sw: [5, 3, 9, 22, 2, 9, 4, -11, 0, 12, 0, 0, 0, .12], sw2: [5, 4, 9, 14, 13, 9, 7, -11, 0, 12, 0, 0, 0, 1.1],
  pick: [2, 14, 13, 9, 19, 6, 9, -9, 0, 9, 0], win: [0, 0, 0, 3, -20, 4, 15, -8, 0, 8, 0], stand: [0, 0, 0, 2, 19, 2, 19, -5, 0, 6, 0, 0, 0, 1.45]
};
const STEPS = 12; // drawings in a walk or run
for (let i = 0; i < STEPS; i++) {
  const a = i / STEPS * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  POSE['walk' + i] = [0, 1 - Math.abs(s) * 1.6, 3, 9 - c * 3, 3, 10 + c * 3, -1, c * 10, -Math.max(0, -s) * 5, -c * 10, -Math.max(0, s) * 5];
  POSE['run' + i] = [0, 3 - Math.abs(s) * 3, 9, 3 - c * 11, 7 - Math.abs(c) * 4, 3 + c * 11, 7 - Math.abs(c) * 4, c * 16, -Math.max(0, -s) * 12, -c * 16, -Math.max(0, s) * 12];
}

// k height, b bulk; top torso, slv upper arm, arm forearm, hand, leg thigh, shin, boot
const BODY = {
  shaz: { k: 1, b: .9, skin: '#d8884c', top: '#f0409c', slv: '#d8884c', arm: '#d8884c', hand: '#d8884c', leg: '#2c2840', shin: '#2c2840', boot: '#f8f4f8', head: 'glam', hair: '#f8dc78', belt: '#f8e060', fem: 1 },
  deano: { k: .94, b: .88, skin: '#f0b890', top: '#58a8d8', slv: '#58a8d8', arm: '#58a8d8', hand: '#f0b890', leg: '#a0a4b4', shin: '#a0a4b4', boot: '#f8f8f8', head: 'bala', lid: '#242034', hoodie: '#58a8d8', stripe: '#f4f4f8' },
  nev: { k: 1.12, b: 1.56, skin: '#f0ac88', top: '#6c3c22', slv: '#6c3c22', arm: '#f0ac88', hand: '#f0ac88', leg: '#2c7cc8', shin: '#6c3c22', boot: '#282030', head: 'scrum', lid: '#30303c', hair: '#5c3828', hoops: '#f8c030', hoopW: 2.5, hoopIn: '#2c7cc8', stubble: 1 }, // chocolate, blue and gold
  nip: { k: .94, b: .9, skin: '#e8a880', top: '#5c8a3c', slv: '#5c8a3c', arm: '#5c8a3c', hand: '#e8a880', leg: '#4a4e60', shin: '#4a4e60', boot: '#e8e4e8', head: 'hood', lid: '#5c8a3c', stripe: '#d8e070' },
  nip2: { from: 'nip', top: '#b83838', slv: '#b83838', arm: '#b83838', lid: '#b83838', stripe: '#f0c8a0' },
  chav: { k: 1.02, b: .97, skin: '#f0c0a0', top: '#2c4888', slv: '#2c4888', arm: '#2c4888', hand: '#f0c0a0', leg: '#2c4888', shin: '#2c4888', boot: '#f8f8fc', head: 'cap', lid: '#f4f0e8', hair: '#8c6038', stripe: '#f8f8fc', chain: 1 },
  chav2: { from: 'chav', top: '#7c2848', slv: '#7c2848', arm: '#7c2848', leg: '#c8ccd4', shin: '#c8ccd4', lid: '#30303c', hair: '#302028', skin: '#e0a480', hand: '#e0a480' },
  skid: { k: .95, b: .82, skin: '#d89468', top: '#f0a020', slv: '#f0a020', arm: '#f0a020', hand: '#d89468', leg: '#f0a020', shin: '#f0a020', boot: '#f4f0f4', head: 'pony', hair: '#3a1c30', stripe: '#582860', belt: '#582860', fem: 1 },
  chuck: { k: .97, b: 1.02, skin: '#f0b890', top: '#4a9aa0', slv: '#4a9aa0', arm: '#f0b890', hand: '#f0b890', leg: '#b09468', shin: '#f0b890', boot: '#7c5030', head: 'bucket', lid: '#e8d8a0', hair: '#8c5a30', hoops: '#f0f0e0' },
  shamm: { k: 1.2, b: 1.56, skin: '#e8a888', top: '#262a38', slv: '#262a38', arm: '#262a38', hand: '#e8a888', leg: '#1c1c28', shin: '#1c1c28', boot: '#14121a', head: 'bald', hair: '#4c342c', stubble: 1, belt: '#4c526c', bomber: 1 }, // Big Shamm: door staff, gone wrong
  lump: { k: 1.12, b: 1.48, skin: '#e8a484', top: '#e4e0e8', slv: '#e8a484', arm: '#e8a484', hand: '#e8a484', leg: '#684a70', shin: '#684a70', boot: '#30242c', head: 'bald', hair: '#7c4838', braces: '#c83c3c' },
  lump2: { from: 'lump', skin: '#7c4a34', slv: '#7c4a34', arm: '#7c4a34', hand: '#7c4a34', top: '#383c48', leg: '#48683c', shin: '#48683c', braces: '#f0c030' },
  scaff: { k: 1.14, b: 1.4, skin: '#e09870', top: '#c8e030', slv: '#38405c', arm: '#e09870', hand: '#a86c30', leg: '#4c5068', shin: '#4c5068', boot: '#b87838', head: 'hard', lid: '#f8c020', hair: '#6a4030', stripe: '#f0f0f8', belt: '#7a4a28', stubble: 1 },
  gristle: { k: 1.2, b: 1.66, skin: '#f0b494', top: '#c02c50', slv: '#f0b494', arm: '#f0b494', hand: '#7a4a30', leg: '#c02c50', shin: '#f0b494', boot: '#503060', head: 'tash', hair: '#382030', hoops: '#f4e8d0', belt: '#e8b030' },
  sandra: { k: 1.12, b: 1.42, skin: '#f0b898', top: '#e070a8', slv: '#e070a8', arm: '#e070a8', hand: '#f0b898', leg: '#e070a8', shin: '#f0b898', boot: '#f4f0f8', head: 'rollers', hair: '#b07838', coat: 1, belt: '#f8e8f0' },
  kev: { k: 1.1, b: 1.14, skin: '#f0b898', top: '#f0f0f4', slv: '#f0f0f4', arm: '#f0f0f4', hand: '#f0b898', leg: '#f0f0f4', shin: '#f0f0f4', boot: '#2858b0', head: 'mullet', hair: '#c08038', stripe: '#2858b0', belt: '#2858b0' },
  trev: { from: 'kev', boot: '#c83040', stripe: '#c83040', belt: '#c83040', hair: '#3c2830', top: '#34384c', slv: '#34384c', arm: '#34384c', leg: '#34384c', shin: '#34384c' },
  insp: { k: 1.16, b: 1.16, skin: '#d8c0b0', top: '#283058', slv: '#283058', arm: '#283058', hand: '#f0f0f0', leg: '#283058', shin: '#1f2340', boot: '#181420', head: 'peak', lid: '#283058', hair: '#a8a8b8', coat: 1, belt: '#c89830', buttons: 1 }
};
for (const k in BODY) if (BODY[k].from) BODY[k] = { ...BODY[BODY[k].from], ...BODY[k] };

function drawHead(s, d, x, y, tilt, hurt) {
  const k = Math.min(1.12, d.k) * (d.b > 1.3 ? 1.08 : 1), S = d.skin, E = (dx, dy, rx, ry, c, a) => ({ e: [x + dx * k, y + dy * k, rx * k, ry * k, a || 0], c });
  const hd = d.head;
  if (hd === 'glam') s.part([{ l: [x - 4, y - 4, 4, x - 8, y + 7, 3.2], c: d.hair }, { l: [x - 8, y + 7, 3.2, x - 8, y + 14, 1.6], c: d.hair }]); // long bleached hair
  if (d.hoodie) s.part([{ l: [x - 7, y + 7, 3.4, x + 1, y + 8, 2.6], c: d.hoodie }]);
  if (hd === 'pony') s.part([{ l: [x - 5, y - 3, 2.4, x - 11, y + 5, 1.4], c: d.hair }]);
  if (hd === 'helmet') s.part([{ l: [x - 4, y + 2, 2.6, x - 8, y + 9, 1.6], c: d.hair }]);

  if (hd === 'chef') s.part([E(-3, -9, 4.4, 3.6, '#f8f4ec'), E(2.5, -10, 4.6, 3.8, '#f8f4ec'), E(0, -6, 5.4, 3, '#f8f4ec')]);
  const id = s.part([E(0, 0, 5.6, 6.4, S), E(1.4, 3, 4.4, 3.8, S)]);
  if (hd === 'flat') { s.tint(id, E(-1.5, -4.4, 8, 3.2, d.hair)); s.tint(id, E(-4.6, -1, 2, 4, d.hair)); s.part([{ l: [x - 3.5, y - 6.4, 2, x + 3.6, y - 6.8, 1.8], c: d.hair }]); }
  if (hd === 'pony') { s.tint(id, E(-3, -4, 7.4, 4, d.hair)); s.tint(id, E(-5, 0, 2.6, 5, d.hair)); }
  if (hd === 'cap') s.tint(id, E(-5, .6, 2.4, 3.6, d.hair));
  if (hd === 'bald') { s.tint(id, E(1.5, 5, 4, 2, d.hair)); }
  if (d.stubble) s.tint(id, E(2, 4.4, 4.6, 2.4, '#a87058'));
  if (hd === 'chef') { s.part([E(2, 4.6, 5, 4.2, d.hair)]); s.tint(s.id, E(3, 3.2, 1.8, .9, '#80302c')); s.tint(id, E(-5, 0, 2.4, 4, d.hair)); }
  if (hd === 'tash') { s.part([{ l: [x + 3, y + 2.6, 1.6, x + 8, y + .6, .9], c: d.hair }, { l: [x + 2, y + 2.6, 1.6, x - 3, y + 1.4, .9], c: d.hair }]); s.tint(id, E(-5, 0, 2, 3, d.hair)); }
  if (hd === 'peak') { s.tint(id, E(-5, 1, 2.6, 4, d.hair)); s.tint(id, { l: [x + 1, y + 2.6, .8, x + 6, y + 2.4, .8], c: '#707088' }); }
  if (hd === 'rollers') { s.tint(id, E(-2, -4.4, 7, 3.4, d.hair)); s.tint(id, E(-5, 0, 2.6, 5, d.hair)); s.part([E(-6, -2, 2.6, 2.6, '#f060a0'), E(-4.6, -6.4, 2.8, 2.8, '#f8a0c8'), E(0, -8.4, 2.8, 2.8, '#f060a0'), E(4.4, -6.6, 2.4, 2.4, '#f8a0c8')]); }
  if (hd === 'mullet') { s.part([{ l: [x - 4, y - 1, 3.2, x - 7.5, y + 9, 2], c: d.hair }]); s.part([E(-1.2, -5, 6.2, 3, d.hair)]); s.tint(id, { l: [x + 1, y + 2.6, .7, x + 6, y + 2.4, .7], c: d.hair }); }
  if (hd === 'glam') { s.tint(id, E(-2.4, -5, 7.4, 3, d.hair)); s.tint(id, E(-5, 1, 2.2, 6, d.hair)); s.part([E(-3.4, -3.4, 5.4, 6.6, d.hair, .1), E(0, -5.8, 5.6, 3, d.hair, .15), { l: [x - 6, y + 1, 3, x - 7.6, y + 8, 2.4], c: d.hair }]); for (const [a, b] of [[-6, -1], [-4.4, 1], [-7.4, 3]]) s.ink({ l: [x + a, y + b, .35, x + a - 1.6, y + b + 9, .25] }, '#c89038'); s.ink({ l: [x - 6, y - 7, .35, x + 1, y - 5.4, .3] }, '#c89038'); s.ink({ l: [x - 4, y - 8, .35, x + 3, y - 6.6, .3] }, '#fff4c0'); s.ink({ e: [x - 3.4, y + 6, 1.9, 2.1] }, '#f8d040'); s.ink({ e: [x - 3.4, y + 6, 1.1, 1.3] }, S); }
  if (hd === 'bala') { s.part([E(0, 0, 6, 6.8, d.lid), E(1, 3.4, 4.8, 4, d.lid)]); s.tint(s.id, E(3, -.6, 4.6, 2, S)); }
  if (hd === 'scrum') { s.part([E(-1.4, -3.6, 6.8, 4.8, d.lid), { l: [x - 4.4, y - 2, 2.6, x - 3, y + 4, 1.8], c: d.lid }]); s.tint(s.id, E(-1.4, -5, 1, 5, '#606074')); s.tint(s.id, E(-1, -3, 7, .8, '#606074')); s.part([E(6, 1.4, 1.8, 1.5, S)]); }
  // face
  const ex = x + 3.4 * k, ey = y - .6, INK = '#201028', O = (a, b, rx, ry, c, al) => s.ink({ e: [ex + a, ey + b, rx, ry] }, c, al), ln = (a, b, r1, c2, d2, r2, c) => s.ink({ l: [ex + a, ey + b, r1, ex + c2, ey + d2, r2] }, c);
  const shade = hex(mix(rgb(S), [120, 30, 60], .42));
  if (!/glam|pony|bala|scrum|hood|rollers|helmet/.test(hd)) { s.ink({ e: [x - 2.6 * k, y + .8, 1.5, 2] }, shade); s.ink({ e: [x - 2.4 * k, y + .7, .9, 1.3] }, S); } // ear
  if (hd !== 'bala') { ln(.7, .4, .45, 1.5, 2, .75, shade); O(1.1, 1.5, .55, .5, light(S, .35)); } // nose
  if (hurt) { for (const o of [-2.2, 1.3]) { ln(o - 1, -.9, .4, o + .9, .1, .4, INK); ln(o - 1, .9, .4, o + .9, .1, .4, INK); } if (hd !== 'bala') { O(.4, 4.4, 1.5, 1.2, '#701c2c'); O(.4, 3.8, 1, .4, '#fff4ec'); } }
  else {
    for (const o of [-2.2, 1.6]) { O(o, -.4, 1.35, 1.05, '#fff8f0'); O(o + .45, -.3, .75, .95, hd === 'glam' ? '#2868a8' : INK); O(o + .55, -.3, .42, .6, INK); O(o + .2, -.7, .28, .28, '#ffffff'); }
    if (hd !== 'glam') { ln(-3.8, -1.7, .5, -1.2, -1.9, .6, d.fem ? INK : '#3a1c28'); ln(.6, -1.9, .6, 2.9, -1.8, .5, d.fem ? INK : '#3a1c28'); }
    if (!/chef|tash|bala|glam/.test(hd)) { ln(-1, 4.2, .42, 1.6, 3.9, .42, '#803040'); ln(-.4, 5.2, .3, 1, 5.1, .3, shade); }
  }
  if (hd === 'glam') { // lashes out to here, and the lips
    if (!hurt) for (const o of [-2.2, 1.6]) { ln(o - 1.4, -1.2, .5, o + 1.3, -1.3, .55, '#180818'); for (const q of [-1.5, -.5, .5, 1.5]) ln(o + q * .8, -1.4, .32, o + q * 1.35, -2.9, .16, '#180818'); ln(o - 1.2, -3.6, .3, o + 1.2, -3.7, .3, '#8c5c28'); }
    O(-2.6, 2.2, 1.7, 1, '#f07080', .5); O(-.35, 3.7, 1.25, .85, '#e02868'); O(1.05, 3.7, 1.15, .85, '#e02868'); O(.35, 5, 2.1, 1.25, '#f0407c'); ln(-1.5, 4.25, .25, 2, 4.2, .25, '#901040'); O(.1, 5, .8, .35, '#ffc0d8');
  }
  // hats sit over the brow
  if (hd === 'helmet') { s.part([E(-1.2, -3.6, 6.8, 4.8, d.lid)]); s.tint(s.id, E(-1, -5, 1.4, 6, '#f8e060')); s.px(x - 2, y + 4, '#203040'); s.px(x - 1, y + 5, '#203040'); }
  if (hd === 'hood') { s.part([E(-3.2, -.6, 4.4, 7.4, d.lid), { l: [x - 4, y - 5.6, 2.6, x + 2.6, y - 6, 2.2], c: d.lid }]); }
  if (hd === 'cap') { s.part([E(-.8, -4.6, 6.4, 4.2, d.lid), { l: [x + 3, y - 3.4, 1.2, x + 10.5, y - 2.6, .9], c: d.lid }]); s.tint(s.id, E(1.6, -5.4, 1.6, 1.4, '#d83848')); }
  if (hd === 'bucket') s.part([E(-.6, -5.6, 5.8, 3.8, d.lid), { l: [x - 7, y - 2.6, 1.4, x + 7, y - 3, 1.4], c: d.lid }]);
  if (hd === 'hard') { s.part([E(-.6, -4.6, 7, 4.8, d.lid), { l: [x - 5, y - 2.8, 1.2, x + 9, y - 2.8, 1.2], c: d.lid }]); s.tint(s.id, E(-1, -7, 1.2, 4, '#fff0a0')); }
  if (hd === 'peak') { s.part([E(-.6, -6.6, 7.8, 3, d.lid), { l: [x - 5.5, y - 3.8, 1.7, x + 5, y - 3.8, 1.7], c: '#c03040' }, { l: [x + 4, y - 2.8, 1, x + 9, y - 2, .8], c: '#282030' }]); s.px(x + 3, y - 6, '#ffe070'); s.px(x + 4, y - 6, '#ffe070'); s.px(x + 3, y - 7, '#ffe070'); }
}

function drawFigure(d, name, wp, flash) {
  const p = POSE[name], s = new Spr(), k = d.k, b = d.b, L = 15 * k, A = 10.6 * k, rot = p[11] || 0;
  let hx = rot ? 0 : p[0], hy = -30.5 * k + (rot ? 0 : p[1]);
  s.a = rot; s.cx = hx; s.cy = hy; s.dx = rot ? p[0] : 0; s.dy = rot ? p[1] * (rot < -1.4 ? k + (b - 1) * -.08 : 1) : 0;
  const nx = hx + p[2] * k, ny = hy - 17.5 * k, g = Math.sqrt(b);
  const sN = [nx - 4.4 * b, ny + 3.5], sF = [nx + 4.2 * b, ny + 3.5];
  const leg = (ox, fx, fy, dk) => {
    const ax = hx + ox, [jx, jy, tx, ty] = joint(ax, hy, fx * k, fy * k - 3, L, L, 1), id = s.part([
      { l: [ax, hy, 5 * g, jx, jy, 3.9 * g], c: d.leg, dk }, { l: [jx, jy, 3.8 * g, tx, ty, 2.8 * g], c: d.shin, dk },
      { l: [tx - 1.2, ty + .6, 2.9, tx + 4.6 * g, ty + 1.2, 2.1], c: d.boot, dk }, { l: [jx + (tx - jx) * .72, jy + (ty - jy) * .72, 3.2 * g, tx, ty, 3 * g], c: d.boot, dk }]);
    if (d.stripe && /cap|bala|hood|mullet/.test(d.head)) { s.tint(id, { l: [ax - .4, hy + 3, .7, jx - .4, jy, .7], c: d.stripe }); s.tint(id, { l: [jx - .4, jy, .7, jx + (tx - jx) * .68, jy + (ty - jy) * .68, .6], c: d.stripe }); }
    s.ink({ l: [tx - 2.6, ty + 3, .45, tx + 4.4 * g, ty + 3, .4] }, dark(d.boot, dk ? .7 : .5)); s.ink({ l: [tx + 1.2, ty - 1.2, .3, tx + 2.8, ty + .2, .3] }, dark(d.boot, .45));
    if (d.pads) s.part([{ e: [jx + .8, jy, 3.4, 3.4], c: '#38c8c0', dk }]);
    if (d.pads) s.tint(id, { l: [jx + (tx - jx) * .45, jy + (ty - jy) * .45, 1, jx + (tx - jx) * .5, jy + (ty - jy) * .5, 1], c: '#e0308c' });
    if (d.skates) for (const o of [-2, 1, 4]) { s.px(tx + o, ty + 3.4, '#f8e060'); }
    if (d.stripe && d.head === 'pony') s.tint(id, { l: [ax, hy, .8, jx, jy, .8], c: d.stripe });
  };
  const arm = (o, hxx, hyy, dk, near) => {
    const [jx, jy, tx, ty] = joint(o[0], o[1], o[0] + hxx * k, o[1] + hyy * k, A, A, -1);
    if (near && wp) {
      const an = p[13] !== undefined ? p[13] : -1.05, c = Math.cos(an), q = Math.sin(an), W2 = { shovel: [22, 1.4, '#b08048', 7], pole: [50, 1.8, '#c0ccd8', 18], cane: [32, 1.2, '#7a4a28', 2], crook: [31, 1.2, '#a87444', 8], pan: [22, 1.6, '#3c3444', 3] }[wp];
      if (W2) {
        s.part([{ l: [tx - c * W2[3], ty - q * W2[3], W2[1], tx + c * W2[0], ty + q * W2[0], W2[1]], c: W2[2] }]);
        if (wp === 'shovel') s.part([{ e: [tx + c * 27, ty + q * 27, 7.5, 4.8, an], c: '#a8b4c4' }]);
        if (wp === 'crook') { const hk = []; let px = tx + c * 31, py = ty + q * 31; for (let v = 1; v < 7; v++) { const aa = an + v * .62, ax = px + Math.cos(aa) * 3.4, ay = py + Math.sin(aa) * 3.4; hk.push({ l: [px, py, 1.3, ax, ay, 1.3], c: '#e0c898' }); px = ax; py = ay; } s.part(hk); }
        if (wp === 'pan') { s.part([{ e: [tx + c * 27, ty + q * 27, 8.5, 6.5, an], c: '#585868' }]); s.tint(s.id, { e: [tx + c * 27, ty + q * 27, 5.5, 4, an], c: '#30303c' }); }
        if (wp === 'cane') s.part([{ e: [tx - c * 2, ty - q * 2, 2, 2], c: '#f0c040' }]);
      }
    }
    s.part([{ l: [o[0], o[1], 4.3 * g, jx, jy, 3.3 * g], c: d.slv, dk }, { l: [jx, jy, 3.2 * g, tx, ty, 2.5 * g], c: d.arm, dk }, { e: [tx + .4, ty, 3.3 * g, 3.1 * g], c: d.hand, dk }]);
    if (d.stripe && /cap|bala|hood|mullet/.test(d.head)) s.tint(s.id, { l: [o[0], o[1], .7, jx, jy, .6], c: d.stripe });
    if (d.bomber) { // one armband on the near arm, ribbed cuffs on both: thin lines straight across the sleeve
      const across1 = (ax, ay, bx, by, t, r, c) => { const l = Math.hypot(bx - ax, by - ay) || 1, u = -(by - ay) / l * 6.4, v = (bx - ax) / l * 6.4, x = ax + (bx - ax) * t, y = ay + (by - ay) * t; s.tint(s.id, { l: [x - u, y - v, r, x + u, y + v, r], c }); };
      if (near) { across1(o[0], o[1], jx, jy, .55, 2.3, '#f87820'); across1(o[0], o[1], jx, jy, .55, .6, '#fff4d8'); }
      across1(jx, jy, tx, ty, .62, .8, '#5c6480');
    }
    if (g < 2) for (const q of [-.9, .5]) s.ink({ l: [tx + 1.6 * g, ty + q, .25, tx + 3.1 * g, ty + q, .22] }, dark(d.hand, dk ? .6 : .4)); // knuckles
  };
  arm(sF, p[5], p[6], 1, false);
  leg(2 * b, p[9], p[10], 1);
  leg(-2 * b, p[7], p[8], 0);
  if (d.coat) s.part([{ l: [hx - 1, hy - 2, 7.2, hx - 3, hy + 15, 8.4], c: d.top }]);
  const wst = d.fem ? 4.6 : 5.6 * b, tid = s.part([
    { l: [hx, hy - 1, 5.4 * b + (d.fem ? 1 : 0), hx, hy - 1, 5.4 * b], c: d.leg },
    { l: [nx, ny + 6.4 * g, 7 * b, hx, hy - 5, wst], c: d.top }]);
  const at = (t, o) => [lerp(nx, hx, t) + o * b, lerp(ny, hy, t)];
  const band = (t, r, c) => { const [x, y] = at(t, 0); s.tint(tid, { l: [x - 12 * b, y, r, x + 12 * b, y, r], c }); };
  const strip = (o, r, c, t0 = .02, t1 = .85) => { const u = at(t0, o), v = at(t1, o); s.tint(tid, { l: [u[0], u[1], r, v[0], v[1], r], c }); };
  if (d.hoops) for (const t of [.2, .42, .64]) { band(t, d.hoopW || 1.1, d.hoops); if (d.hoopIn) band(t, 1.3, d.hoopIn); }
  if (d.shirt) strip(d.apron ? -7 : 2.4, d.apron ? 2.6 : 2.2, d.shirt);
  if (d.stripe && d.head !== 'pony') band(.5, 1.3, d.stripe);
  if (d.stripe && d.head === 'pony') strip(2.4, .7, d.stripe);
  if (d.bib) { band(.62, 3.4, d.bib); strip(-3.6, 1, d.bib, 0, .5); strip(4.6, 1, d.bib, 0, .5); }
  if (d.braces) { strip(-2.6, .9, d.braces); strip(4.4, .9, d.braces); }
  if (d.belt) band(.88, 1.2, d.belt);
  if (d.bomber) { strip(4.2, .5, '#aab0c8'); strip(-3, 1.6, '#383e54', .1, .7); }
  if (d.star) { const [x, y] = at(.34, 2); for (const [a, c] of [[0, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [1, 1]]) s.px(x + a, y + c, '#fff4a0'); }
  if (d.buttons) for (const t of [.22, .42, .62]) { const [x, y] = at(t, 2.6); s.px(x, y, '#ffe070'); s.px(x + 3, y, '#ffe070'); }
  if (d.apron) s.part([{ l: [hx + 3, hy, 4.4 * b, hx + 3, hy + 9, 4 * b], c: d.apron }]);
  s.part([{ l: [nx + .6, ny + 3, 2.9 * g, nx + 1.2, ny - 2, 2.7 * g], c: d.skin }]);
  if (d.chain) for (let i = -4; i < 6; i++) { const q = 5 - Math.abs(i - .5) * .9; s.px(nx + i + .6, ny + 2 + q, i % 2 ? '#fff0a0' : '#e8b020'); }
  drawHead(s, d, nx + 1.6 + (p[12] || 0) * .5, ny - 7.4 * Math.min(1.1, k), p[12] || 0, /hurt|fall|lie|held/.test(name));
  if (d.bomber) { const ex = nx - 1.6 + (p[12] || 0) * .5, ey = ny - 7.4 * Math.min(1.1, k) + 1; s.ink({ e: [ex, ey, 1, 1.2] }, '#20222c'); for (let i = 0; i < 6; i++) s.ink({ l: [ex - .9 - i * .25 + (i % 2) * .9, ey + 1.2 + i * 1.3, .28, ex - 1.1 - i * .25 + ((i + 1) % 2) * .9, ey + 2.5 + i * 1.3, .28] }, '#30343f'); } // earpiece and its curly wire
  arm(sN, p[3], p[4], 0, true);
  return s.canvas(flash);
}
const figCache = new Map();
function figure(id, pose, wp, flash) {
  const key = id + '|' + pose + '|' + (wp || '') + (flash ? '|f' : '');
  let c = figCache.get(key);
  if (c) { figCache.delete(key); figCache.set(key, c); } // most recently used goes last
  else { figCache.set(key, c = drawFigure(BODY[id], pose, wp, flash)); if (figCache.size > 420) figCache.delete(figCache.keys().next().value); }
  return c;
}
function putFigure(g, id, pose, x, y, face, wp, flash) {
  const c = figure(id, pose, wp, flash);
  x = snap(x); y = snap(y);
  if (face < 0) { g.save(); g.translate(x, y); g.scale(-1, 1); blit(g, c, c.ox, c.oy); g.restore(); } else blit(g, c, x + c.ox, y + c.oy);
}

// a herring gull. wing: -1 up, 0 level, 1 down, 2 folded back for the dive
function putGull(g, x, y, face, wing, tilt) {
  const key = 'gull|' + wing + '|' + tilt; let c = figCache.get(key);
  if (!c) {
    const s = new Spr(), Y = -50, W1 = '#98a4b8', tip = '#282434'; s.a = tilt; s.cx = 0; s.cy = Y;
    const wg = (ox, dk) => { const [ex, ey, tx, ty] = { '-1': [-3, -9, -9, -17], 0: [-6, -5, -17, -4], 1: [-4, 5, -10, 12], 2: [-9, -4, -19, -2] }[wing]; s.part([{ l: [ox + 1, Y - 1, 3.2, ox + ex, Y + ey, 2.7], c: W1, dk }, { l: [ox + ex, Y + ey, 2.7, ox + tx, Y + ty, 1.1], c: W1, dk }, { l: [ox + (ex + tx * 2) / 3, Y + (ey + ty * 2) / 3, 1.8, ox + tx, Y + ty, 1.1], c: tip, dk }]); };
    wg(4, 1); s.part([{ l: [-7, Y + 1, 2.4, -13, Y + 1, 2], c: '#f4f4f8' }, { e: [0, Y, 8.5, 4.6], c: '#f4f4f8' }]);
    s.part([{ l: [11, Y - 2, 1.5, 15.5, Y - 1, .9], c: '#f8b820' }]); s.part([{ e: [8, Y - 3, 4.1, 3.8], c: '#ffffff' }]);
    s.px(9, Y - 4, '#201028'); s.px(10, Y - 4, '#201028'); s.px(9, Y - 5, '#201028'); s.px(8, Y - 6, '#201028'); s.px(14, Y - 1, '#d83030'); wg(-1, 0);
    figCache.set(key, c = s.canvas());
  }
  g.save(); g.translate(snap(x), snap(y)); if (face < 0) g.scale(-1, 1); blit(g, c, c.ox, c.oy + 50); g.restore();
}

/* ---------- things on the pavement ---------- */
function R(g, x, y, w, h, c) { g.fillStyle = c; const a = snap(x), b = snap(y); g.fillRect(a, b, snap(x + w) - a, snap(y + h) - b); }
function rr(g, x, y, w, h, q) { q = Math.min(q, w / 2, h / 2); g.beginPath(); g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q); g.closePath(); }
function poly(g, pts, c) { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); }
function line(g, pts, w, c) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }
function oval(g, x, y, rx, ry, c) { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }
function fade(g, x, y, rx, ry, col, a) { // a soft pool of colour. col: 'r,g,b'
  g.save(); g.translate(x, y); g.scale(1, ry / rx); const q = g.createRadialGradient(0, 0, 0, 0, 0, rx); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(.5, `rgba(${col},${a * .42})`); q.addColorStop(1, `rgba(${col},0)`); g.fillStyle = q; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}
const across = (g, x, w, c) => { const q = g.createLinearGradient(x, 0, x + w, 0); q.addColorStop(0, light(c, .12)); q.addColorStop(.28, light(c, .38)); q.addColorStop(.6, c); q.addColorStop(1, dark(c, .45)); return q; };
const down = (g, y, h, c) => { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, light(c, .4)); q.addColorStop(.4, c); q.addColorStop(1, dark(c, .4)); return q; };
const thingCache = new Map();
function drawThing(g, kind, x, y) {
  let c = thingCache.get(kind); if (!c) { c = mkLayer(48, 48); paintThing(c.getContext('2d'), kind); thingCache.set(kind, c); }
  blit(g, c, snap(x) - 24, snap(y) - 42);
}
function paintThing(g, kind) {
  const I = '#160a24', x = 24, y = 42;
  const box = (a, b, w, h, q, c, flat) => { rr(g, x + a, y + b, w, h, q); g.fillStyle = flat ? c : w > h * 1.6 ? down(g, y + b, h, c) : across(g, x + a, w, c); g.fill(); g.strokeStyle = I; g.lineWidth = 1; g.stroke(); };
  const ball = (a, b, q, c) => { const m = g.createRadialGradient(x + a - q * .35, y + b - q * .4, q * .1, x + a, y + b, q * 1.05); m.addColorStop(0, light(c, .6)); m.addColorStop(.45, c); m.addColorStop(1, dark(c, .5)); oval(g, x + a, y + b, q + .6, q + .6, I); oval(g, x + a, y + b, q, q, m); };
  const L = (w, c, ...p) => line(g, p.map(([a, b]) => [x + a, y + b]), w, c), P = (c, ...p) => poly(g, p.map(([a, b]) => [x + a, y + b]), c);
  if (kind === 'bin') { box(-9, -25, 18, 25, 2, '#46866a'); for (const q of [-5.4, -1.8, 1.8, 5.4]) L(.8, 'rgba(16,40,32,.55)', [q, -22], [q, -2]); box(-10.5, -28.5, 21, 5, 2.4, '#58a080'); box(-3, -31, 6, 2.6, 1.2, '#58a080'); box(-5.5, -17, 11, 6.5, 1, '#f0ece0', 1); L(1, '#3c7050', [-3, -14.6], [3, -14.6]); L(.7, '#a0b0a0', [-3, -12.8], [3, -12.8]); }
  if (kind === 'barrel') {
    const side = k => { g.beginPath(); g.moveTo(x - 9 * k, y - 27); g.quadraticCurveTo(x - 15 * k, y - 13.5, x - 9 * k, y - .5); g.lineTo(x + 9 * k, y - .5); g.quadraticCurveTo(x + 15 * k, y - 13.5, x + 9 * k, y - 27); g.closePath(); };
    side(1); g.fillStyle = across(g, x - 12, 24, '#a86c38'); g.fill(); g.save(); g.clip(); for (const k of [.72, .4, .06]) { side(k); g.strokeStyle = 'rgba(70,32,16,.6)'; g.lineWidth = .7; g.stroke(); } for (const q of [-23.5, -6.5]) { g.fillStyle = across(g, x - 12, 24, '#8890a4'); g.fillRect(x - 13, y + q, 26, 2.8); g.fillStyle = 'rgba(20,10,36,.5)'; g.fillRect(x - 13, y + q + 2.8, 26, .6); } g.restore(); side(1); g.strokeStyle = I; g.lineWidth = 1; g.stroke();
    oval(g, x, y - 27, 9, 2, I); oval(g, x, y - 27, 8.2, 1.4, '#c89058'); text(g, 'RUM', x, y - 17.5, '#fff0cc', { al: 'c', out: '#5c3018' });
  }
  if (kind === 'cone') { box(-9, -3.6, 18, 3.4, 1, '#e06020'); P(I, [-2.2, -22], [2.2, -22], [7.2, -3], [-7.2, -3]); g.save(); g.beginPath(); g.moveTo(x - 1.4, y - 21); g.lineTo(x + 1.4, y - 21); g.lineTo(x + 6.2, y - 3.4); g.lineTo(x - 6.2, y - 3.4); g.clip(); g.fillStyle = across(g, x - 6, 12, '#f07828'); g.fillRect(x - 8, y - 22, 16, 20); g.fillStyle = across(g, x - 6, 12, '#f0ece4'); g.fillRect(x - 8, y - 15, 16, 5); g.restore(); }
  if (kind === 'sausage') { const p = []; for (let a = 1; a < 16.6; a += .1) p.push([Math.cos(a) * a * .44, -7.4 + Math.sin(a) * a * .42]); L(4, I, ...p); L(2.9, '#a04c30', ...p); L(1.5, '#c87048', ...p.map(([a, b]) => [a - .2, b - .3])); L(.5, '#ffc890', ...p.map(([a, b]) => [a - .4, b - .7])); }
  if (kind === 'tatie') { box(-12, -8, 24, 3, 1.4, '#b85c34'); box(-9.5, -9.5, 19, 9.5, 3, '#b85c34'); oval(g, x, y - 10, 9.8, 3.4, I); oval(g, x, y - 10, 9, 2.8, '#7c4020'); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28, q = i % 3 ? 1 : .45; oval(g, x + Math.cos(a) * 6 * q, y - 10.6 + Math.sin(a) * 1.8 * q, 2.7, 1.5, '#a86828'); oval(g, x + Math.cos(a) * 6 * q, y - 10.9 + Math.sin(a) * 1.8 * q, 2.4, 1.2, i % 2 ? '#f0bc58' : '#fce088'); } L(.8, 'rgba(255,255,255,.4)', [-3, -20], [-4.4, -17.6], [-3, -15.4]); L(.8, 'rgba(255,255,255,.4)', [3, -21], [1.6, -18.6], [3, -16]); }
  if (kind === 'nicky') { P(I, [-11, -7.6], [11, -7.6], [8, .4], [-8, .4]); P('#d89c50', [-9.6, -6.6], [9.6, -6.6], [7.2, -.6], [-7.2, -.6]); for (let i = -6; i < 8; i += 2.6) L(.5, '#a86c30', [i, -5.6], [i * .82, -1]); oval(g, x, y - 7.6, 11, 3.6, I); oval(g, x, y - 7.8, 10.2, 3, '#f0c878'); oval(g, x, y - 7.8, 8.2, 2.1, '#582c1c'); for (const q of [-5, -1.6, 1.8, 5.2]) { L(1.1, '#f4d088', [q - 1.6, -9.3], [q + 1.6, -6.3]); L(1.1, '#e8b868', [q + 1.6, -9.3], [q - 1.6, -6.3]); } }
  if (kind === 'apple') for (const [q, h] of [[-4.6, 4], [4.4, 4], [0, 10]]) { ball(q, -h, 3.8, '#94bc3c'); oval(g, x + q + 1.4, y - h + .4, 1.4, 1.9, 'rgba(208,56,48,.55)'); L(.8, '#5c3820', [q, -h - 3], [q + .8, -h - 5.4]); }
  if (kind === 'butter') { box(-7, -10.5, 14, 5.5, 1.6, '#f4cc60'); box(-9, -6.4, 18, 6, 2.4, '#f0f0f8'); L(1, '#3868b0', [-7.4, -4], [7.4, -4]); L(.8, '#fff8d8', [-4, -9.2], [2, -9.2]); }
  if (kind === 'ball') { ball(0, -7.4, 7.2, '#a4643a'); g.strokeStyle = '#5c3020'; g.lineWidth = .8; for (const q of [-4, 4]) { g.beginPath(); g.ellipse(x + q * 1.6, y - 7.4, 4.4, 7, 0, q < 0 ? -1.2 : Math.PI - 1.2, q < 0 ? 1.2 : Math.PI + 1.2); g.stroke(); } L(.8, '#5c3020', [0, -11], [0, -3.8]); for (const q of [-10, -8.2, -6.4, -4.6]) L(.8, '#f4e4c0', [-1.4, q], [1.4, q]); }
  if (kind === 'cash') { box(-10.5, -8.5, 21, 8.5, 1.4, '#e09858'); rr(g, x - 9, y - 7.2, 18, 6, .8); g.strokeStyle = 'rgba(120,50,30,.6)'; g.lineWidth = .5; g.stroke(); text(g, '£10', x, y - 7.1, '#5c2430', { al: 'c', out: null, k: .8 }); }
  if (kind === 'bait') { L(1.8, I, [-3.6, -9], [-3, -12.4], [3, -12.4], [3.6, -9]); L(.9, '#c0c8d8', [-3.6, -9], [-3, -12.4], [3, -12.4], [3.6, -9]); box(-10, -9.4, 20, 9.4, 2.4, '#98a4b8'); L(.7, '#4c5870', [-9.4, -5.6], [9.4, -5.6]); box(-1.8, -7, 3.6, 3, .8, '#e8c040'); }
  if (kind === 'shovel') { L(3, I, [-15, -3], [8, -3]); L(1.8, '#b08048', [-15, -3], [8, -3]); L(.6, '#e0b478', [-14, -3.4], [7, -3.4]); L(3, I, [-15.6, -5.6], [-15.6, -.6]); L(1.7, '#d0a060', [-15.6, -5.6], [-15.6, -.6]); g.beginPath(); g.moveTo(x + 6, y - 6.8); g.lineTo(x + 13, y - 7); g.quadraticCurveTo(x + 19.5, y - 3, x + 13, y + .6); g.lineTo(x + 6, y + .4); g.closePath(); g.fillStyle = down(g, y - 7, 8, '#a8b4c4'); g.fill(); g.strokeStyle = I; g.lineWidth = 1; g.stroke(); }
  if (kind === 'crook') { const h = [[12, -2.4], [16, -4], [17.4, -7.4], [15, -10.4], [11, -10], [10, -7.6]]; L(2.8, I, [-16, -2.4], [12, -2.4]); L(3.2, I, ...h); L(1.6, '#a87444', [-16, -2.4], [12, -2.4]); L(2, '#e0c898', ...h); L(.6, '#fff4d8', [13, -3.2], [15.6, -4.6], [16.8, -7.2]); }
}

const busCache = new Map();
function drawBus(g, x, y, night, blind = 'NAE SERVICE') { // a white double decker with blue, red and orange bands, 150 x 88, y is the ground
  const key = night + blind + textCacheKey(); let c = busCache.get(key);
  if (!c) { if (busCache.size > 12) busCache.clear(); c = mkLayer(158, 94); paintBus(c.getContext('2d'), night, blind); busCache.set(key, c); }
  blit(g, c, snap(x) - 4, snap(y) - 91);
}
const textCacheKey = () => document.fonts && document.fonts.check && document.fonts.check(FONT(30)) ? 1 : 0;
function paintBus(g, night, blind) {
  const x = 4, y = 3, I = '#180c28', B = (a, b, w, h, c) => R(g, x + a, y + b, w, h, c);
  g.save(); rr(g, x + .5, y + .5, 149, 79, 6); g.clip();
  { const q = g.createLinearGradient(0, y, 0, y + 80); q.addColorStop(0, '#ffffff'); q.addColorStop(.5, '#f0f0ee'); q.addColorStop(1, '#d4d4e0'); g.fillStyle = q; g.fillRect(x, y, 150, 80); }
  B(0, 4, 150, .7, '#c8ccd8'); B(0, 29.5, 150, .7, '#c0c4d4'); g.fillStyle = down(g, y + 32, 15, '#1c4ca4'); g.fillRect(x, y + 33, 150, 13); B(0, 46, 150, 1.4, '#f08020');
  poly(g, [[x, y + 68], [x + 60, y + 68], [x + 84, y + 70], [x + 150, y + 70], [x + 150, y + 74], [x, y + 74]], '#f08020'); poly(g, [[x, y + 71], [x + 60, y + 71], [x + 90, y + 73], [x + 150, y + 73], [x + 150, y + 76], [x, y + 76]], '#d82c38'); B(0, 75, 150, 5, '#1c4ca4');
  const win = (a, b, w, h) => {
    rr(g, x + a, y + b, w, h, 2.2); g.fillStyle = I; g.fill(); const q = g.createLinearGradient(0, y + b, 0, y + b + h); if (night) { q.addColorStop(0, '#fff6cc'); q.addColorStop(.5, '#fbdc84'); q.addColorStop(1, '#e8a850'); } else { q.addColorStop(0, '#a4c8e0'); q.addColorStop(1, '#40608c'); }
    g.save(); rr(g, x + a + .8, y + b + .8, w - 1.6, h - 1.6, 1.6); g.fillStyle = q; g.fill(); g.clip(); g.fillStyle = night ? 'rgba(120,60,50,.55)' : 'rgba(20,30,60,.5)'; if (w > 17) for (const s of [.3, .74]) { rr(g, x + a + w * s - 2.6, y + b + h - 6, 5.2, 9, 1.8); g.fill(); } poly(g, [[x + a + w * .5, y + b], [x + a + w * .74, y + b], [x + a + w * .36, y + b + h], [x + a + w * .12, y + b + h]], 'rgba(255,255,255,.2)'); g.restore();
  };
  for (let i = 0; i < 6; i++) win(7 + i * 23, 9, 20.5, 19); for (let i = 0; i < 5; i++) win(7 + i * 23, 49, 20.5, 17);
  win(124, 49, 18.5, 17); rr(g, x + 130, y + 57.6, 7, 8, 2.4); g.fillStyle = '#38305c'; g.fill(); oval(g, x + 133.8, y + 55, 2.3, 2.6, '#d8a078'); rr(g, x + 131, y + 51.6, 6.4, 2, .8); g.fillStyle = '#283058'; g.fill(); // the driver
  win(144.4, 49, 5, 17); g.restore();
  rr(g, x + .5, y + .5, 149, 79, 6); g.strokeStyle = I; g.lineWidth = 1.2; g.stroke();
  rr(g, x + 146, y + 68, 3.4, 5, 1.2); g.fillStyle = '#fff4b8'; g.fill(); rr(g, x + .8, y + 66, 2, 6, .8); g.fillStyle = '#f03848'; g.fill(); if (night) { fade(g, x + 149, y + 70.5, 7, 7, '255,240,170', .7); fade(g, x + 1, y + 69, 6, 6, '255,60,60', .55); }
  rr(g, x + 44, y + 35, 70, 9.4, 1.4); g.fillStyle = '#120a1c'; g.fill(); text(g, blind, x + 79, y + 36.3, '#ffc838', { al: 'c', out: null });
  for (const q of [30, 106]) { oval(g, x + q + .5, y + 79.5, 12.6, 12, '#120a20'); const m = g.createRadialGradient(x + q - 2, y + 75, 1, x + q, y + 79, 11); m.addColorStop(0, '#5c546c'); m.addColorStop(1, '#241c30'); oval(g, x + q + .5, y + 79, 9.6, 9.6, m); oval(g, x + q + .5, y + 79, 5.2, 5.2, '#c8c8d8'); oval(g, x + q + .5, y + 79, 3.4, 3.4, '#888898'); for (let i = 0; i < 6; i++) oval(g, x + q + .5 + Math.cos(i * 1.047) * 4.2, y + 79 + Math.sin(i * 1.047) * 4.2, .45, .45, '#504860'); }
}
function disc(g, cx, cy, r) { g.beginPath(); g.arc(cx + .5, cy + .5, Math.max(.1, r + .3), 0, 7); g.fill(); }

/* ---------- scenery ---------- */
function skyFade(g, w, h, cols) { const q = g.createLinearGradient(0, 0, 0, h); cols.forEach((c, i) => q.addColorStop(i / (cols.length - 1), c)); g.fillStyle = q; g.fillRect(0, 0, w, h); }
function clouds(g, seed, col, a) { const r = seeded(seed); for (let i = 0; i < 16; i++) { const x = r() * W, y = 8 + r() * 74, w = 34 + r() * 66; for (let j = 0; j < 4; j++) fade(g, x + (r() - .5) * w, y + (r() - .5) * 7, w * (.4 + r() * .5), 3 + r() * 5, col, a); } }
function moonGlow(g, x, y, q, col) { fade(g, x, y, q * 4.6, q * 4.6, col, .42); }
function ridge(g, w, top, col, edge) { const p = [[0, 130]]; for (let x = 0; x <= w; x++) p.push([x, top(x)]); p.push([w, 130]); poly(g, p, col); line(g, p.slice(1, -1), 1.4, edge); const q = g.createLinearGradient(0, 30, 0, 130); q.addColorStop(0, 'rgba(255,255,255,.05)'); q.addColorStop(1, 'rgba(0,0,20,.3)'); g.fillStyle = q; g.globalCompositeOperation = 'source-atop'; g.fillRect(0, 0, w, 130); g.globalCompositeOperation = 'source-over'; }
function mirror(c, g, len, a) { // the street upside down in a wet road
  for (let j = 0; j < 56 * RS; j++) { const u = j / RS; g.globalAlpha = a * (1 - u / 66); g.drawImage(c, 0, Math.max(0, Math.floor((128 - u * 1.2) * RS)), c.width, 1, Math.sin(u * .9) * 1.6 * (.4 + u / 50), 160 + u, len, 1 / RS); } g.globalAlpha = 1;
}
// last coat for a street: depth on the walls, glow round everything lit, pools of light under the lamps
function finishStreet(c, len) {
  const g = c.getContext('2d'), sw = Math.ceil(len / 2), sh = H / 2, a = mkCanvas(sw, sh), q = a.getContext('2d', { willReadFrequently: true });
  q.drawImage(c, 0, 0, sw, sh); const im = q.getImageData(0, 0, sw, sh), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const R1 = d[i], G1 = d[i + 1], B1 = d[i + 2], warm = R1 > 205 && G1 > 140 && R1 - B1 > 52, tv = B1 > 215 && B1 - R1 > 70; if (!(warm || tv) || i / 4 / sw > 67) d[i + 3] = 0; } q.putImageData(im, 0, 0);
  const wall = g.createLinearGradient(0, 0, 0, H); wall.addColorStop(0, 'rgba(22,10,58,.42)'); wall.addColorStop(.36, 'rgba(22,10,58,.1)'); wall.addColorStop(.6, 'rgba(22,10,58,.16)'); wall.addColorStop(.74, 'rgba(22,10,58,0)'); wall.addColorStop(1, 'rgba(16,6,44,.4)');
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = wall; g.fillRect(0, 0, len, H);
  const kerb = g.createLinearGradient(0, 131, 0, 140); kerb.addColorStop(0, 'rgba(14,6,36,.5)'); kerb.addColorStop(1, 'rgba(14,6,36,0)'); g.fillStyle = kerb; g.fillRect(0, 131, len, 9); // where the walls meet the flags
  g.globalCompositeOperation = 'lighter';
  for (const [k, al] of [[3, .3], [7, .38], [16, .42]]) { let s = a; while (s.width > sw / k) { const w = Math.ceil(s.width / 2), h = Math.ceil(s.height / 2), n = mkCanvas(w, h); n.getContext('2d').drawImage(s, 0, 0, w, h); s = n; } while (s.width < sw / 2) { const n = mkCanvas(s.width * 2, s.height * 2); n.getContext('2d').drawImage(s, 0, 0, n.width, n.height); s = n; } g.globalAlpha = al; g.drawImage(s, 0, 0, len, H); }
  g.globalAlpha = 1; for (const x of c.lamps || []) { fade(g, x - 8, 150, 46, 15, '255,220,140', .34); fade(g, x - 9, 150 - 92 + 2, 15, 13, '255,236,170', .75); }
  g.globalCompositeOperation = 'source-over'; return c;
}
function sign(g, x, y, w, s, bg, fg) { R(g, x, y, w, 13, '#160a24'); R(g, x + 1, y + 1, w - 2, 11, bg); text(g, s, x + w / 2, y + 3, fg, { al: 'c', out: null }); }
function lamp(g, x, y, h) { (g.canvas.lamps = g.canvas.lamps || []).push(x); g.fillStyle = across(g, x - 1, 4, '#54607c'); g.fillRect(x - .4, y - h, 2.4, h); rr(g, x - 2.4, y - 6, 6.4, 6, 1); g.fillStyle = across(g, x - 2.4, 6.4, '#48546c'); g.fill(); line(g, [[x + .8, y - h + 5], [x, y - h + .6], [x - 4, y - h - .8], [x - 11, y - h - .6]], 1.8, '#3c4660'); rr(g, x - 14, y - h - .8, 9, 2.6, 1.2); g.fillStyle = '#fff4c4'; g.fill(); const q = g.createLinearGradient(0, y - h, 0, y); q.addColorStop(0, 'rgba(255,232,150,.3)'); q.addColorStop(1, 'rgba(255,232,150,.03)'); poly(g, [[x - 13, y - h + 2], [x - 6, y - h + 2], [x + 17, y], [x - 36, y]], q); }

let pubDoor = 0; // where Big Shamm steps out
function highStreet(len) {
  const c = mkLayer(len, H), g = c.getContext('2d'), r = seeded(77);
  const shops = [["RICHARDSON'S", '#2c5038', '#f0d070', '#ffd890'], ['BAKERY', '#d8883c', '#fff4d8', '#ffd878'], ['TANNING SHOP', '#f0b020', '#7c1c50', '#ff90c0'], ['PHONE REPAIRS', '#2858b0', '#c8f0ff', '#90d0ff'], ['HAIR SALON', '#c04c98', '#fff0e0', '#ffc0e0'], ['WOOL SHOP', '#3c8c78', '#f8f0d0', '#a8e0c8'], ['JAM EATERS CAFE', '#b83058', '#fff0e0', '#ffc0d0'], ['BUTCHERS', '#a02c38', '#fff4e8', '#f0a890'], ["MARRA'S BARBERS", '#38405c', '#f8e8d0', '#c8e0f0'], ['CHARITY SHOP', '#2c7c9c', '#f0fff8', '#ffe098'], ['BOOKMAKERS', '#30704c', '#f8f0c0', '#d8f0b0'], ['VAPES', '#6040a0', '#c0ffe8', '#c0b0ff'], ['OPTICIANS', '#2c6cb0', '#ffffff', '#d0ecff'], ['CARD SHOP', '#d05878', '#fff4f0', '#ffd0d8'], ['THE THIRSTY MARRA', '#5c2430', '#f8d070', '#e8a040'], ['SHOE SHOP', '#8c5c38', '#fff0d8', '#ffdca0'], ['NEWSAGENTS', '#c83838', '#fff4c8', '#f0c870']]; // Richardson's is a real one; the pub is made up
  const walls = [['#5c80a0', '#48688c', '#7498b4'], ['#b88c50', '#a07444', '#cca468'], ['#a85c60', '#904c58', '#bc7474'], ['#a8a090', '#908878', '#bcb4a4'], ['#5c8c74', '#4c7868', '#74a488']]; // painted render
  let x = 0, n = 0;
  while (x < len) {
    const [nm, bg, fg, glow] = shops[n % shops.length], w = Math.max(96, textW(nm) + 22) + Math.floor(r() * 14), top = 10 + Math.floor(r() * 15), wl = walls[n % 5];
    R(g, x, top, w, 132 - top, wl[0]); for (let i = 0; i < w * 1.5; i++) R(g, x + r() * (w - 3), top + r() * 60, 3, 1, r() > .5 ? wl[1] : wl[2]);
    for (let j = top + 6; j < 64; j += 8) { R(g, x + 1, j, j % 16 < 8 ? 6 : 4, 6, '#e8dccc'); R(g, x + w - (j % 16 < 8 ? 8 : 6), j, j % 16 < 8 ? 6 : 4, 6, '#e8dccc'); } // corner stones
    if (n % 2) { R(g, x + 10, top - 9, 12, 10, '#1c0e2c'); R(g, x + 11, top - 8, 10, 9, wl[1]); for (const q of [12, 17]) { R(g, x + q, top - 13, 4, 5, '#1c0e2c'); R(g, x + q + 1, top - 12, 2, 4, '#d08050'); } }
    R(g, x, top, w, 3, '#f0e4d4'); R(g, x, top + 3, w, 1, '#1c0e2c'); R(g, x + w - 1, top, 1, 124, '#1c0e2c');
    for (let i = 0; i < 3; i++) { const wx = x + 12 + i * (w - 24) / 3, on = r() > .5; R(g, wx - 2, top + 10, 22, 30, '#f0e4d4'); R(g, wx, top + 12, 18, 26, '#1c0e2c'); R(g, wx + 1, top + 13, 16, 24, on ? '#f0b858' : '#2c3458'); R(g, wx + 1, top + 13, 16, 5, on ? '#ffe090' : '#445080'); R(g, wx + 8, top + 13, 1, 24, '#1c0e2c'); R(g, wx + 1, top + 25, 16, 1, '#f0e4d4'); R(g, wx + 5, top + 13, 1, 24, '#1c0e2c'); R(g, wx + 12, top + 13, 1, 24, '#1c0e2c'); R(g, wx - 2, top + 38, 22, 2, '#a89ca8'); if (on && r() > .5) { R(g, wx + 11, top + 24, 4, 13, '#402038'); R(g, wx + 11, top + 20, 4, 4, '#402038'); } }
    const sy = 66; sign(g, x + 5, sy, w - 10, nm, bg, fg);
    R(g, x + 5, sy + 14, w - 10, 52, '#1c0e2c');
    if (n % 5 === 3) { for (let j = 0; j < 50; j += 4) { R(g, x + 7, sy + 15 + j, w - 14, 3, '#78809c'); R(g, x + 7, sy + 15 + j, w - 14, 1, '#a0a8c0'); } text(g, 'SHUT!', x + w / 2, sy + 34, '#e03858', { al: 'c', k: 2, out: null }); }
    else if (nm === 'THE THIRSTY MARRA') {
      const I = '#1c0e2c', ww = w - 52, dx = x + w - 41; pubDoor = dx + 16; R(g, x + 5, sy + 14, w - 10, 52, bg);
      R(g, x + 9, sy + 17, ww, 34, I); R(g, x + 10, sy + 18, ww - 2, 32, glow); R(g, x + 10, sy + 18, ww - 2, 6, '#ffe098'); for (let i = 1; i < 4; i++) R(g, x + 9 + i * ww / 4, sy + 17, 1, 34, I); R(g, x + 9, sy + 30, ww, 1, I);
      for (let i = 0; i < 4; i++) { const q = x + 17 + i * ww / 4.4, b = 12 + (i * 5) % 7; R(g, q, sy + 50 - b, 9, b, '#5c2c40'); oval(g, q + 4.5, sy + 48 - b, 3.6, 4, '#5c2c40'); }
      for (let i = 0; i < 4; i++) { R(g, x + 11 + i * ww / 4, sy + 54, ww / 4 - 4, 9, dark(bg, .75)); }
      R(g, dx, sy + 15, 32, 51, I); R(g, dx + 2, sy + 17, 28, 49, '#ffc860'); R(g, dx + 2, sy + 17, 28, 5, '#fff0b8'); poly(g, [[dx + 2, sy + 17], [dx + 9, sy + 20], [dx + 9, sy + 66], [dx + 2, sy + 66]], '#7c3040'); poly(g, [[dx + 30, sy + 17], [dx + 23, sy + 20], [dx + 23, sy + 66], [dx + 30, sy + 66]], '#7c3040'); // both doors wide open
      for (const q of [dx - 7, dx + 37]) { R(g, q - 1, 116, 2.4, 22, '#d8a838'); oval(g, q + .2, 115.4, 2, 2, '#ffe080'); oval(g, q + .2, 138, 3.6, 1.4, '#a87828'); } // rope posts
    }
    else {
      R(g, x + 7, sy + 15, w - 40, 42, glow); R(g, x + 7, sy + 15, w - 40, 3, '#fffbe8'); R(g, x + 7, sy + 57, w - 40, 8, bg);
      for (let i = 0; i < (w - 48) / 11; i++) { const hh = 7 + Math.floor(r() * 16); R(g, x + 11 + i * 11, sy + 57 - hh, 8, hh, [bg, '#7c3c6c', '#385080', '#a85838'][Math.floor(r() * 4)]); R(g, x + 11 + i * 11, sy + 57 - hh, 8, 2, '#fff0d0'); }
      R(g, x + w - 30, sy + 15, 22, 51, bg); R(g, x + w - 27, sy + 18, 16, 32, glow); R(g, x + w - 13, sy + 40, 2, 5, '#fff');
    }
    if (n % 3 === 0) lamp(g, x + w - 2, 141, 92);
    if (n % 4 === 1) { const q = x + w / 2; R(g, q - 41, 53, 82, 11, '#1c0e2c'); R(g, q - 40, 54, 80, 9, '#f4f0e4'); text(g, 'LOWTHER ST', q, 55, '#201828', { al: 'c', out: null }); }
    x += w; n++;
  }
  // pavement, kerb, road
  R(g, 0, 132, len, 22, '#685e80'); R(g, 0, 132, len, 1, '#38284c');
  for (let i = -40; i < len; i += 22) line(g, [[i, 132], [i + 11, 154]], .7, '#50466c'); R(g, 0, 141, len, 1, '#50466c');
  R(g, 0, 154, len, 3, '#a89cb4'); R(g, 0, 157, len, 2, '#241838'); R(g, 0, 159, len, H - 159, '#342c4c');
  for (let i = 0; i < len * 1.6; i++) R(g, r() * len, 160 + r() * 56, 1.4, .67, r() > .5 ? '#40365c' : '#2a2240');
  for (let i = 20; i < len; i += 90) { for (let j = 0; j < 5; j++) R(g, i + j, 186 + j, 44, 1, '#c8bc98'); }
  mirror(c, g, len, .36);
  return c;
}
// the hill at the back of the harbour: Kells lights, the Candlestick chimney
function hill(w) {
  const c = mkLayer(w, 130), g = c.getContext('2d'), r = seeded(23), P = Math.PI * 2 / w, top = x => 70 - Math.sin(x * P) * 16 - Math.sin(x * P * 2 + 1) * 7 - Math.sin(x * P * 5) * 2;
  ridge(g, w, top, '#1c2450', '#344478');
  for (let i = 0; i < 26; i++) { const x = Math.floor(r() * (w - 14)), y = Math.round(top(x + 5)) - 3 + Math.floor(r() * 26); R(g, x, y, 11, 7, '#141a3c'); R(g, x + 1, y - 2, 9, 2, '#2c3868'); R(g, x + 2, y + 2, 2, 3, r() > .35 ? '#f8d078' : '#2c3868'); R(g, x + 7, y + 2, 2, 3, r() > .5 ? '#f8d078' : '#2c3868'); }
  const X = 196, base = Math.round(top(X)) + 14; // the Candlestick
  R(g, X - 12, base - 4, 24, 14, '#48527c'); R(g, X - 12, base - 4, 24, 1, '#8890b0');
  for (let j = 0; j < 52; j++) { const q = 4 + (j > 44 ? 2 : 0) + (52 - j < 4 ? 1 : 0) + (j < 10 ? 1 : 0); R(g, X - q - 1, base - 4 - j, q * 2 + 2, 1, '#141a3c'); R(g, X - q, base - 4 - j, q * 2, 1, '#8c88a0'); R(g, X - q, base - 4 - j, 3, 1, '#bcb4bc'); R(g, X + q - 2, base - 4 - j, 2, 1, '#5c5c80'); }
  for (let q = -6; q < 7; q += 4) R(g, X + q, base - 59, 2, 4, '#8c88a0'); R(g, X - 7, base - 48, 14, 1, '#5c5c80');
  return c;
}
function lighthouse(g, x, y, t) { // Whitehaven's West Pier light: cream stone, red gallery, black rails, green copper dome. y is the foot
  x = snap(x); const I = '#141a3c', on = t % 200 < 90, stone = across(g, x - 8, 16, '#efe6d2'), red = across(g, x - 9, 18, '#d02c30');
  poly(g, [[x - 9.6, y + 1], [x - 9, y - 5], [x + 9, y - 5], [x + 9.6, y + 1]], red);
  g.beginPath(); g.moveTo(x - 8, y - 5); g.lineTo(x - 6, y - 35); g.quadraticCurveTo(x - 6, y - 37, x - 8, y - 38.5); g.lineTo(x + 8, y - 38.5); g.quadraticCurveTo(x + 6, y - 37, x + 6, y - 35); g.lineTo(x + 8, y - 5); g.closePath(); g.fillStyle = stone; g.fill(); g.strokeStyle = I; g.lineWidth = .5; g.stroke();
  R(g, x + 4.4, y - 26, 1.4, 5, '#d02c30'); R(g, x + 5.2, y - 13, 1.4, 5, '#d02c30'); R(g, x - 1.4, y - 20, 2.4, 1, '#3c3440'); // window surrounds
  R(g, x - 4.4, y - 45, 8.8, 6, across(g, x - 4.4, 8.8, '#e4dac4')); rr(g, x - 8.8, y - 40, 17.6, 1.8, .8); g.fillStyle = red; g.fill();
  R(g, x - 8, y - 44.4, 16, .5, '#181420'); R(g, x - 8, y - 42.4, 16, .35, '#181420'); for (let i = 0; i <= 8; i++) R(g, x - 8 + i * 1.95, y - 44.4, .4, 4.6, '#181420');
  R(g, x - 4, y - 53, 8, 8, on ? '#fff6b8' : '#4c5058'); for (let i = 0; i < 5; i++) R(g, x - 4 + i * 1.9, y - 53, .4, 8, '#1c2c30'); for (let j = 0; j < 4; j++) R(g, x - 4, y - 53 + j * 2.5, 8, .4, '#1c2c30');
  g.beginPath(); g.moveTo(x - 5, y - 53); g.quadraticCurveTo(x - 4.6, y - 56.6, x - 1.4, y - 57.4); g.quadraticCurveTo(x - .5, y - 58, x, y - 60.4); g.quadraticCurveTo(x + .5, y - 58, x + 1.4, y - 57.4); g.quadraticCurveTo(x + 4.6, y - 56.6, x + 5, y - 53); g.closePath(); g.fillStyle = across(g, x - 5, 10, '#3c8070'); g.fill(); oval(g, x, y - 60.4, 1, 1, '#4c9480');
  if (on) { for (const k of [-1, 1]) { const q = g.createLinearGradient(x, 0, x + k * 110, 0); q.addColorStop(0, 'rgba(255,248,192,.42)'); q.addColorStop(1, 'rgba(255,248,192,0)'); poly(g, [[x + k * 3, y - 51], [x + k * 110, y - 60], [x + k * 110, y - 38], [x + k * 3, y - 47]], q); } fade(g, x, y - 49, 20, 20, '255,248,192', .6); }
}
function boat(g, x, y, col, mast) {
  { const h = (a, b, c) => { g.beginPath(); g.moveTo(x + a, y + b); g.lineTo(x + 61 - a, y + b); g.quadraticCurveTo(x + 55, y + 10, x + 48, y + 13); g.lineTo(x + 9, y + 13); g.quadraticCurveTo(x + 2, y + 9, x + a, y + b); g.fillStyle = c; g.fill(); }; h(0, 0, down(g, y, 13, col)); R(g, x + .6, y, 59.6, 2.4, '#f4ecdc'); line(g, [[x, y], [x + 61, y]], .8, '#141a3c'); }
  R(g, x + 10, y - 12, 23, 13, '#141a3c'); R(g, x + 11, y - 11, 21, 11, '#f4ecdc'); R(g, x + 13, y - 9, 7, 5, '#f8d078'); R(g, x + 22, y - 9, 7, 5, '#507098'); R(g, x + 9, y - 13, 25, 2, col);
  R(g, x + 38, y - mast, 2, mast, '#d8ccc0'); R(g, x + 39, y - mast, 1, mast, '#8c80a0'); line(g, [[x + 39 - mast * .5, y], [x + 39, y - mast], [x + 39 + mast * .3, y]], .5, '#a8a0b8'); R(g, x + 38, y - mast - 2, 2, 2, '#ff6060');
}
function flag(g, k, x, y, w, h) {
  const B = (a, b, c, d, col) => R(g, x + a * w, y + b * h, c * w, d * h, col); R(g, x - 1, y - 1, w + 2, h + 2, '#1c0e2c');
  if (k === 'es') { B(0, 0, 1, 1, '#c82030'); B(0, .25, 1, .5, '#f8c820'); }
  if (k === 'de') { B(0, 0, 1, .34, '#181418'); B(0, .333, 1, .34, '#d82028'); B(0, .666, 1, .334, '#f8c820'); }
  if (k === 'fr') { B(0, 0, .34, 1, '#2840a0'); B(.333, 0, .34, 1, '#f4f4f4'); B(.666, 0, .334, 1, '#e02c38'); }
  if (k === 'nl') { B(0, 0, 1, .34, '#b82030'); B(0, .333, 1, .34, '#f4f4f4'); B(0, .666, 1, .334, '#2848a0'); }
  if (k === 'gr') { for (let i = 0; i < 9; i++) B(0, i / 9, 1, 1 / 9, i % 2 ? '#f4f4f4' : '#2860b0'); B(0, 0, .37, 5 / 9, '#2860b0'); B(.148, 0, .074, 5 / 9, '#f4f4f4'); B(0, 2 / 9, .37, 1 / 9, '#f4f4f4'); }
  if (k === 'jm') { B(0, 0, 1, 1, '#188040'); poly(g, [[x, y], [x + w / 2, y + h / 2], [x, y + h]], '#181418'); poly(g, [[x + w, y], [x + w / 2, y + h / 2], [x + w, y + h]], '#181418'); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); line(g, [[x, y], [x + w, y + h]], 1.8, '#f8d030'); line(g, [[x + w, y], [x, y + h]], 1.8, '#f8d030'); g.restore(); }
}
function stallFood(g, k, x, y) { // somebody serving, and what they're serving. y is the counter
  const I = '#1c0e2c', steam = (a, b) => { for (const q of [-5, 0, 5]) line(g, [[a + q, b], [a + q - 1.4, b - 3], [a + q + .8, b - 6], [a + q - .6, b - 9]], .8, 'rgba(255,255,255,.35)'); };
  oval(g, x - 17, y - 21, 3.6, 4.2, '#d89c7c'); rr(g, x - 21.4, y - 29, 8.8, 5, 2); g.fillStyle = '#f4f4f4'; g.fill(); rr(g, x - 23, y - 16.4, 12, 18, 4); g.fillStyle = '#e8e4ec'; g.fill();
  if (k === 'paella') { oval(g, x + 4, y - 3, 20, 5.4, I); oval(g, x + 4, y - 3.6, 19, 4.6, '#585468'); oval(g, x + 4, y - 4, 17, 3.7, '#f0b020'); for (let i = 0; i < 22; i++) { const a = i * 2.4, m = Math.sqrt(i / 22); oval(g, x + 4 + Math.cos(a) * 15 * m, y - 4 + Math.sin(a) * 3 * m, 1.3, .7, ['#e85030', '#48903c', '#ffe080', '#302838'][i % 4]); } steam(x + 4, y - 10); }
  if (k === 'gyros') { R(g, x + 5.4, y - 30, 1.4, 30, '#a8b0c0'); poly(g, [[x - 2, y - 27], [x + 14, y - 27], [x + 10, y - 4], [x + 2, y - 4]], across(g, x - 2, 16, '#a85c30')); for (let j = 0; j < 7; j++) line(g, [[x - 1 + j * .5, y - 24 + j * 3], [x + 13 - j * .5, y - 23 + j * 3]], .7, j % 2 ? '#d89050' : '#6c3018'); oval(g, x + 6, y - 2, 9, 2, '#8890a0'); fade(g, x + 18, y - 15, 9, 16, '255,90,30', .8); R(g, x + 17, y - 27, 2, 24, '#ff7838'); }
  if (k === 'curry') { for (const [a, c] of [[-4, '#a86820'], [15, '#e8dcb8']]) { oval(g, x + a, y - 11, 9, 2.6, I); rr(g, x + a - 9, y - 11, 18, 11, 3); g.fillStyle = across(g, x + a - 9, 18, '#6c7088'); g.fill(); oval(g, x + a, y - 11, 8, 2, c); for (let i = 0; i < 5; i++) oval(g, x + a - 5 + i * 2.5, y - 11 + (i % 2) * .8 - .4, 1.2, .6, a < 0 ? '#5c3010' : '#a83c30'); } steam(x - 4, y - 14); }
  if (k === 'sausages') { rr(g, x - 9, y - 5, 34, 5, 1); g.fillStyle = '#30303c'; g.fill(); fade(g, x + 8, y - 4, 20, 6, '255,100,30', .7); for (let i = 0; i < 6; i++) line(g, [[x - 5 + i * 5.2, y - 6], [x - 2 + i * 5.2, y - 9.4]], 2.8, i % 2 ? '#b86030' : '#d08848'); steam(x + 8, y - 12); }
  if (k === 'crepes') { rr(g, x - 8, y - 4, 22, 4, 1.4); g.fillStyle = '#404050'; g.fill(); oval(g, x + 3, y - 4.4, 10, 2.4, '#f4d488'); oval(g, x + 3, y - 4.6, 7, 1.4, '#d8a050'); poly(g, [[x + 17, y - 1], [x + 26, y - 14], [x + 29, y - 2]], '#f0cc80'); line(g, [[x + 19, y - 3], [x + 26, y - 12]], 1, '#583020'); }
  if (k === 'waffles') for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) { const a = x + 3 + j * 11 + i * 5.5, b = y - 3 - i * 5; oval(g, a, b, 6, 2.8, '#7c4418'); oval(g, a, b - .7, 5.4, 2.2, '#e0a048'); line(g, [[a - 3, b - 1.6], [a + 3, b + .4]], .4, '#8c5020'); line(g, [[a + 3, b - 1.6], [a - 3, b + .4]], .4, '#8c5020'); }
}
function harbour(len) {
  const c = mkLayer(len, H), g = c.getContext('2d'), r = seeded(41);
  const st = [['PAELLA', '#d83c30', '#f8d040', 'paella', 'es'], ['GYROS', '#2c6cc0', '#f0f8ff', 'gyros', 'gr'], ['GOAT CURRY', '#2c8848', '#f8d838', 'curry', 'jm'], ['BRATWURST', '#30283c', '#f0b838', 'sausages', 'de'], ['CREPES', '#3c58a8', '#fff0f0', 'crepes', 'fr'], ['DUTCH WAFFLES', '#e07828', '#fff0d8', 'waffles', 'nl']];
  for (let x = 6, n = 0; x < len; x += 78 + Math.floor(r() * 26), n++) boat(g, x, 108, ['#c83848', '#2c6cb0', '#2c8868', '#e0a030'][n % 4], 50 + Math.floor(r() * 26));
  R(g, 0, 121, len, 14, '#544c6c'); R(g, 0, 121, len, 2, '#a89cb0'); for (let x = 0; x < len; x += 18) { R(g, x, 123, 1, 11, '#38304c'); R(g, x + 9, 128, 1, 6, '#38304c'); } R(g, 0, 128, len, 1, '#38304c');
  for (let x = 14; x < len; x += 58) { R(g, x, 112, 3, 12, '#141a3c'); R(g, x, 111, 2, 12, '#e8e0f0'); { const p = []; for (let i = 0; i <= 55; i += 5) p.push([x + 2 + i, 113 + Math.sin(i / 55 * Math.PI) * 4]); line(g, p, .8, '#b8b0c8'); } }
  let n = 0;
  for (let x = 262; x < len - 460; x += 166 + Math.floor(r() * 16)) {
    const [nm, a, b, food, nation] = st[n++ % st.length], w = 100;
    R(g, x - 1, 62, w + 2, 72, '#1c0e2c'); R(g, x, 63, w, 70, a); R(g, x + 5, 78, w - 10, 34, '#2c1840'); R(g, x + 5, 78, w - 10, 3, '#ffe890');
    fade(g, x + 60, 98, 44, 22, '255,214,130', .5); stallFood(g, food, x + 68, 112);
    R(g, x + 12, 84, 30, 14, '#141a28'); text(g, '£' + (2 + Math.floor(r() * 7)), x + 27, 88, '#f0f4e8', { al: 'c', out: null }); // the chalk board
    R(g, x - 2, 112, w + 4, 4, '#f4e8d0'); for (let i = 0; i < w; i += 14) R(g, x + i, 116, 7, 17, b); flag(g, nation, x + 36, 119, 28, 12);
    for (let i = 0; i < w + 8; i += 8) { const cc = i / 8 % 2 ? '#f8f0e8' : a; R(g, x - 4 + i, 58, 8, 15, cc); R(g, x - 3 + i, 73, 6, 2, cc); R(g, x - 4 + i, 58, 8, 2, '#fff'); }
    sign(g, x + 4, 42, w - 8, nm, '#241040', b);
    const q = x + w + 14; // crab pots and a gull
    for (let k = 0; k < 3; k++) { const px = q + [0, 20, 10][k], py = [133, 133, 120][k]; R(g, px, py - 13, 19, 13, '#1c0e2c'); R(g, px + 1, py - 12, 17, 11, '#3c5868'); for (let i = 0; i < 17; i += 4) R(g, px + 1 + i, py - 12, 1, 11, '#e0a848'); for (let j = 0; j < 11; j += 4) R(g, px + 1, py - 12 + j, 17, 1, '#e0a848'); }
    R(g, q + 15, 100, 9, 6, '#f8f8f8'); R(g, q + 14, 101, 6, 3, '#98a0b8'); R(g, q + 22, 96, 5, 6, '#f8f8f8'); R(g, q + 27, 98, 3, 2, '#f8a830'); R(g, q + 24, 97, 1, 1, '#201028'); R(g, q + 17, 106, 1, 2, '#f8a830'); R(g, q + 20, 106, 1, 2, '#f8a830');
  }
  { const p = []; for (let x = 226; x <= 1190; x += 2) p.push([x, 27 + Math.abs(Math.sin((x - 226) / 80 * Math.PI)) * 11]); line(g, p, .6, '#e8e0f0'); // bunting from end to end
    for (let i = 4; i < p.length - 4; i += 5) { const [a, b] = p[i]; poly(g, [[a - 3, b], [a + 3, b], [a, b + 6.5]], ['#e84048', '#f8d040', '#3c8cd8', '#f4f4f4', '#40a060'][i / 5 % 5 | 0]); } }
  R(g, 211, 14, 2, 120, '#30283c'); sign(g, 214, 14, 124, 'CONTINENTAL MARKET', '#8c2440', '#fff0c0');
  theStandard(g); busStop(g, len - 232);
  // stone setts, with the old coal wagon rails still in them
  R(g, 0, 134, len, H - 134, '#66607c'); R(g, 0, 134, len, 1, '#30284c');
  for (let j = 0, y = 135; y < H; j++) { const h = 4 + Math.floor(j * .6), w = 12 + j * 2; for (let x = -(j % 2) * w / 2; x < len; x += w) { const q = r(); R(g, x, y, w - 1, h, q > .8 ? '#787090' : q > .55 ? '#6e6886' : q < .12 ? '#585270' : '#66607c'); } R(g, 0, y + h, len, 1, '#48405e'); y += h + 1; }
  for (const y of [168, 184]) { R(g, 0, y, len, 4, '#38304c'); R(g, 0, y + 1, len, 2, '#a8a0b8'); }
  for (let x = 40; x < len; x += 210) { R(g, x - 6, 125, 12, 16, '#141020'); R(g, x - 5, 126, 10, 14, '#30303c'); R(g, x - 8, 122, 16, 5, '#141020'); R(g, x - 7, 123, 14, 3, '#e8e0d0'); }
  for (let x = 236; x < len; x += 210) lamp(g, x, 140, 84);
  return c;
}
function depot(len) {
  const c = mkLayer(len, H), g = c.getContext('2d'), r = seeded(19);
  R(g, 0, 0, len, 134, '#3c4c5c'); for (let x = 0; x < len; x += 6) { R(g, x, 26, 1, 108, '#304050'); R(g, x + 1, 26, 1, 108, '#50647a'); }
  R(g, 0, 0, len, 26, '#1c2434'); for (let x = 0; x < len; x += 64) { for (let i = 0; i < 32; i++) { R(g, x + i, 4 + i * .6, 3, 2, '#586c80'); R(g, x + 32 + i, 23 - i * .6, 3, 2, '#586c80'); } } R(g, 0, 2, len, 3, '#7890a4'); R(g, 0, 23, len, 3, '#7890a4');
  for (let x = 30; x < len; x += 110) { R(g, x, 27, 50, 4, '#141c28'); R(g, x + 2, 29, 46, 3, '#f0fff0'); g.globalAlpha = .07; g.fillStyle = '#d8ffe8'; for (let j = 0; j < 100; j++) g.fillRect(Math.round(x - j * .3), 32 + j, Math.round(50 + j * .6), 1); g.globalAlpha = 1; }
  R(g, 0, 118, len, 16, '#d8a828'); for (let x = 0; x < len; x += 20) for (let j = 0; j < 16; j++) R(g, x + j, 133 - j, 10, 1, '#241c28');
  for (let x = 24, n = 0; x < len - 160; x += 206, n++) {
    if (n % 3 === 2) { R(g, x + 6, 50, 120, 84, '#141c28'); for (let j = 0; j < 82; j += 5) { R(g, x + 8, 51 + j, 116, 4, '#a05840'); R(g, x + 8, 51 + j, 116, 1, '#c87c58'); } text(g, 'BAY ' + (n + 1), x + 66, 80, '#f8e8c0', { al: 'c', k: 2, out: null }); }
    else drawBus(g, x, 134, n % 2 === 0);
    const q = x + 160; R(g, q, 62, 34, 24, '#141c28'); R(g, q + 1, 63, 32, 22, '#f0ead8'); text(g, ['NAE', 'BAIT', 'OIL?', 'MIND'][n % 4], q + 17, 65, '#c03048', { al: 'c', out: null }); text(g, ['BUS', '3PM', 'NAH', 'HEID'][n % 4], q + 17, 75, '#343c58', { al: 'c', out: null });
    R(g, q + 4, 104, 12, 30, '#141c28'); R(g, q + 5, 105, 10, 28, '#c84838'); R(g, q + 5, 105, 3, 28, '#e87858'); R(g, q + 18, 110, 14, 24, '#141c28'); R(g, q + 19, 111, 12, 22, '#4878a0');
  }
  R(g, 0, 134, len, H - 134, '#6c7078'); R(g, 0, 134, len, 1, '#30343c');
  for (let i = 0; i < len * 1.2; i++) R(g, r() * len, 136 + r() * 80, 2, 1, r() > .5 ? '#7c808a' : '#5c6068');
  for (let x = -60; x < len; x += 128) for (let j = 0; j < 82; j++) R(g, x + j * .8, 135 + j, 4 + j * .03, 1, '#d8b848');
  for (let i = 0; i < len / 90; i++) { const x = r() * len, y = 156 + r() * 48, w = 14 + r() * 22; for (let j = -4; j <= 4; j++) { const q = w * Math.sqrt(1 - j * j / 20); R(g, x - q, y + j, q * 2, 1, j < -2 ? '#544c6c' : '#40404c'); } }
  return c;
}

// ---- the walk yam: council semis, terraces, grass banks and Cleator Moor ----
function fell(w, seed, col, edge, lights, base) { // dark fells, some with house lights
  const c = mkLayer(w, 130), g = c.getContext('2d'), r = seeded(seed), P = Math.PI * 2 / w, top = x => base - Math.sin(x * P + seed) * 15 - Math.sin(x * P * 2 + seed * 2) * 9 - Math.sin(x * P * 7) * 1.5;
  ridge(g, w, top, col, edge);
  for (let i = 0; i < lights; i++) { const x = Math.floor(r() * w), y = top(x) + 8 + r() * 34; R(g, x, y, 2, 2, r() > .4 ? '#f8d078' : '#e89850'); }
  return c;
}
function plate(g, s, x, y) { const w = textW(s) + 10; R(g, x - w / 2 - 1, y - 1, w + 2, 13, '#1c0e2c'); R(g, x - w / 2, y, w, 11, '#f4f0e4'); text(g, s, x, y + 2, '#201828', { al: 'c', out: null }); }
function pane(g, x, y, w, h, r, o) { // a window: lit, dark, telly-blue or boarded
  const q = r(), I = '#1c0e2c'; R(g, x - 1, y - 1, w + 2, h + 2, '#e8e4e0'); R(g, x, y, w, h, I);
  if (o.boards && q < o.boards) { for (let j = 0; j < h; j += 4) { R(g, x + 1, y + j, w - 2, 3, '#8c6040'); R(g, x + 1, y + j, w - 2, 1, '#b08458'); } return; }
  const lit = q > (o.lit || .55), tv = q > (o.tv || .86), c = tv ? '#70b0f0' : lit ? '#f0b858' : '#2c3458';
  R(g, x + 1, y + 1, w - 2, h - 2, c); R(g, x + 1, y + 1, w - 2, 3, tv ? '#b8dcff' : lit ? '#ffe090' : '#445080');
  if (lit) { const k = ['#c85878', '#5878b0', '#68986c'][Math.floor(r() * 3)]; R(g, x + 1, y + 1, 3, h - 2, k); R(g, x + w - 4, y + 1, 3, h - 2, k); if (r() > .7) { R(g, x + w / 2 - 2, y + h - 9, 5, 8, '#402038'); R(g, x + w / 2 - 1, y + h - 13, 3, 4, '#402038'); } }
  if (o.smash && !lit && r() < o.smash) { const a = x + w * (.3 + r() * .4), b = y + h * (.3 + r() * .4), p = []; for (let i = 0; i < 12; i++) { const m = i % 2 ? 2 : 4 + r() * 3; p.push([a + Math.cos(i * .524) * m, b + Math.sin(i * .524) * m]); } poly(g, p, '#0a0614'); for (let i = 0; i < 5; i++) { const v = r() * 6.28; line(g, [[a, b], [clamp(a + Math.cos(v) * 9, x + 1, x + w - 1), clamp(b + Math.sin(v) * 9, y + 1, y + h - 1)]], .35, 'rgba(200,210,235,.6)'); } } // a brick's been through it
  R(g, x + w / 2, y, 1, h, '#e8e4e0'); R(g, x - 2, y + h + 1, w + 4, 2, '#b8b0b8');
}
function house(g, x, w, homes, wl, o, r) {
  const e = 50, I = '#1c0e2c', rf = o.roof; // e: the eaves
  { const k = o.terrace ? 0 : 15, sh = m => [[x - 3 + k - m, e - 27 - m], [x + w + 3 - k + m, e - 27 - m], [x + w + 3 + m, e], [x - 3 - m, e]]; poly(g, sh(.8), I); g.save(); poly(g, sh(0), down(g, e - 27, 40, rf[0])); g.beginPath(); sh(0).forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.clip(); for (let j = 3; j < 27; j += 4) { R(g, x - 4, e - 27 + j, w + 8, .7, rf[1]); for (let i = (j % 8 < 4 ? 0 : 3); i < w + 6; i += 6) R(g, x - 3 + i, e - 27 + j, .5, 4, rf[1]); } R(g, x - 4, e - 27, w + 8, 1.6, rf[2]); g.restore(); }
  for (let i = 0; i <= homes; i++) if (!o.terrace ? i === homes / 2 || homes === 1 : i % 2 === 0) { const cx = clamp(x + i * w / homes - 7, x + 4, x + w - 18); R(g, cx - 1, e - 40, 16, 18, I); R(g, cx, e - 39, 14, 17, wl[1]); R(g, cx, e - 39, 14, 2, wl[2]); for (const q of [2, 8]) { R(g, cx + q, e - 45, 5, 6, I); R(g, cx + q + 1, e - 44, 3, 5, '#c07048'); } }
  R(g, x - 1, e, w + 2, 84, I); R(g, x, e, w, 83, wl[0]);
  if (o.stone) for (let j = 0; j < 83; j += 6) { R(g, x, e + j + 5, w, 1, wl[1]); for (let i = (j / 6 % 2) * 6; i < w; i += 12 + Math.floor(r() * 4)) { R(g, x + i, e + j, 1, 5, wl[1]); if (r() > .7) R(g, x + i + 1, e + j, Math.min(9, w - i - 1), 5, wl[2]); } }
  else for (let i = 0; i < w * 11; i++) R(g, x + r() * (w - 1), e + r() * 83, .67, .67, r() > .5 ? wl[1] : wl[2]);
  R(g, x - 2, e, w + 4, 3, '#e8e4e0'); R(g, x - 2, e + 3, w + 4, 1, wl[1]);
  const hw = w / homes;
  for (let i = 0; i < homes; i++) {
    const a = x + i * hw, flip = i % 2; if (i) R(g, a, e + 4, 1, 79, wl[1]);
    pane(g, a + hw * .14, e + 11, 15, 20, r, o); pane(g, a + hw * .58, e + 11, 15, 20, r, o);
    const dx = a + (flip ? hw - 21 : 6), wx = a + (flip ? 7 : 27), ww = Math.min(26, hw - 36); pane(g, wx, e + 44, ww, 23, r, o);
    const dc = ['#c83848', '#2c6cb0', '#38805c', '#e8e4e0', '#7a4a90'][Math.floor(r() * 5)]; R(g, dx - 1, e + 41, 16, 42, I); R(g, dx, e + 42, 14, 41, dc); R(g, dx + 3, e + 46, 8, 11, r() > .5 ? '#f0c870' : '#445080'); R(g, dx + 10, e + 64, 2, 2, '#f8e060'); if (!o.terrace) { R(g, dx - 4, e + 36, 22, 4, I); R(g, dx - 3, e + 37, 20, 2, rf[2]); }
    if (r() > .45) { const sx = a + hw * .45, sy = e + 36; g.fillStyle = I; disc(g, Math.round(sx), sy, 6); g.fillStyle = '#c8ccd8'; disc(g, Math.round(sx), sy, 5); R(g, sx - 1, sy, 6, 1, '#606878'); }
  }
}
function ground(c, g, len, r, o) { // pavement, kerb and road
  const P = o.pave, T = o.tar;
  R(g, 0, 132, len, 22, P[0]); R(g, 0, 132, len, 1, P[2]); for (let i = -40; i < len; i += 22) line(g, [[i, 132], [i + 11, 154]], .7, P[1]); R(g, 0, 141, len, 1, P[1]);
  R(g, 0, 154, len, 3, P[3]); R(g, 0, 157, len, 2, P[2]); R(g, 0, 159, len, H - 159, T[0]);
  for (let i = 0; i < len * 1.6; i++) R(g, r() * len, 160 + r() * 56, 1.4, .67, r() > .5 ? T[1] : T[2]);
  for (let i = 0; i < len / 110; i++) { const x = r() * len, y = 168 + r() * 40, w = 9 + r() * 15; oval(g, x, y, w, 3.4, T[2]); oval(g, x, y + .8, w * .94, 2.6, T[3]); } // potholes
  if (o.wet) mirror(c, g, len, .34);
}
function fence(g, x, w, a, b) { for (let i = 0; i < w; i += 6) { R(g, x + i, 103 + (i / 6 % 2), 5, 30, a); R(g, x + i + 4, 103, 1, 30, b); } R(g, x, 109, w, 2, b); R(g, x, 124, w, 2, b); }
function estate(o) {
  return len => {
    const c = mkLayer(len, H), g = c.getContext('2d'), r = seeded(o.seed); let x = o.start || -20, n = 0;
    while (x < len) {
      const ex = o.extra && o.extra(g, x, n, r, len); // something other than a house here?
      if (ex) { x += ex; n++; continue; }
      const homes = o.terrace ? 4 : 2, w = homes * (o.terrace ? 58 : 66), gap = o.gap + Math.floor(r() * 14);
      fence(g, x + w, gap + 2, o.fence[0], o.fence[1]); house(g, x, w, homes, o.walls[n % o.walls.length], o, r);
      if (o.front) o.front(g, x, w, r); if (n % (o.dark ? 4 : 2) === 0) lamp(g, x + w + gap / 2, 141, 92); x += w + gap; n++;
    }
    if (o.after) o.after(g, len, r);
    ground(c, g, len, r, o); if (o.last) o.last(g, len, r); return c;
  };
}
const gardenWall = (a, b) => (g, x, w) => { R(g, x, 118, w, 14, '#1c0e2c'); R(g, x, 119, w, 13, a); R(g, x, 119, w, 2, b); for (let i = 0; i < w; i += 9) R(g, x + i, 121 + (i % 18 ? 0 : 5), 1, 5, '#38304c'); };
// a row of shops with flats above. shop: [name, sign colour, lettering, shutters down?]
function parade(g, x, r, shops, wall, seam, o = {}) {
  const ws = shops.map(s => Math.max(64, textW(s[0]) + 14)), w = ws.reduce((a, b) => a + b, 0);
  R(g, x - 1, 24, w + 2, 109, '#1c0e2c'); R(g, x, 25, w, 107, wall); for (let j = 25; j < 70; j += 4) R(g, x, j + 3, w, 1, seam); R(g, x - 3, 22, w + 6, 5, '#d8d0d0');
  const fl = Math.floor(w / 34); for (let i = 0; i < fl; i++) pane(g, x + (i + .5) * w / fl - 10, 34, 20, 20, r, o); R(g, x - 2, 62, w + 4, 6, '#c8c0c0'); R(g, x - 2, 67, w + 4, 2, '#58485c');
  let q = x; shops.forEach(([s, a, b, shut], i) => {
    const u = ws[i]; sign(g, q + 2, 70, u - 4, s, a, b); R(g, q + 2, 84, u - 4, 48, '#1c0e2c');
    if (shut) for (let j = 0; j < 46; j += 4) { R(g, q + 4, 85 + j, u - 8, 3, '#78809c'); R(g, q + 4, 85 + j, u - 8, 1, '#a0a8c0'); }
    else { const v = u - 29; R(g, q + 4, 86, v, 34, '#ffe098'); R(g, q + 4, 86, v, 3, '#fffbe8'); if (o.menu) { // menu boards, somebody serving, and the counter
      const bw = Math.min(17, (v - 8) / 3); for (let k = 0; k < 3; k++) { const mx = q + 6 + k * (bw + 2); R(g, mx, 89, bw, 9, '#2c1c2c'); R(g, mx + 1, 90, bw - 2, 2, ['#f8c840', '#f07050', '#70c890'][k]); for (let m = 0; m < 2; m++) { R(g, mx + 1, 93.4 + m * 2, bw * .5, .7, '#e8e0d8'); R(g, mx + bw - 4, 93.4 + m * 2, 3, .7, '#f8c840'); } }
      const px = q + 4 + v * (.35 + r() * .4); oval(g, px, 103.5, 2.8, 3.2, '#7c4c40'); rr(g, px - 4.6, 106.5, 9.2, 10, 3); g.fillStyle = '#f0ece8'; g.fill(); R(g, q + 4, 112, v, 8, '#c8ccd8'); R(g, q + 4, 112, v, 1, '#ffffff'); for (let k = 5; k < v - 6; k += 8) R(g, q + 4 + k, 114, 5, 3, ['#d89040', '#b85838', '#e8c060'][k % 3]);
    } else for (let k = 0; k < Math.floor((v - 3) / 9); k++) { const hh = 6 + Math.floor(r() * 14); R(g, q + 6 + k * 9, 120 - hh, 7, hh, [a, '#7c3c6c', '#385080'][k % 3]); } R(g, q + 4, 120, v, 11, a); R(g, q + u - 22, 86, 17, 45, a); R(g, q + u - 19, 90, 11, 22, '#ffe098'); }
    q += u;
  });
  return w;
}
const mirehouse = estate({ seed: 31, start: -30, gap: 22, roof: ['#5c4458', '#48344c', '#7c5c68'], fence: ['#7c5c50', '#50383c'], wet: 1, pave: ['#685e80', '#50466c', '#38284c', '#a89cb4'], tar: ['#342c4c', '#40365c', '#2a2240', '#241c38'],
  walls: [['#b0a898', '#948c84', '#c8c0b0'], ['#a89078', '#8c7468', '#c0a88c'], ['#90989c', '#788088', '#a8b0b0']], front: gardenWall('#8c7c88', '#b0a0a8'),
  extra(g, x, n, r) { // the parade of shops, flats above
    if (n % 4 !== 2) return 0; const w = parade(g, x, r, n === 2 ? [['MIREHOUSE PHARMACY', '#2c8060', '#f4fff4'], ['COD & CO', '#2858b0', '#fff4c0'], ['LITTLE INDIAN', '#d86c28', '#fff4d0'], ['OCEAN TREASURES', '#2c88a0', '#f0ffff']] // real ones
      : [['ARLECDONER', '#d83c50', '#fff4c0'], ['TANNING SHOP', '#e08030', '#fff0d0', 1], ['HAIR SALON', '#8c4098', '#ffe0f8'], ['HARDWARE', '#507030', '#f0ffd0']], '#a07868', '#80584c');
    fence(g, x + w, 26, '#7c5c50', '#50383c'); return w + 26;
  }, after(g) { plate(g, 'MIREHOUSE', 62, 104); } });
const woodhouse = estate({ seed: 57, start: -10, gap: 58, terrace: 1, roof: ['#54506c', '#403c58', '#747090'], fence: ['#5c5870', '#3c3854'], pave: ['#605c80', '#4c4868', '#302848', '#a09cb4'], tar: ['#30304c', '#3c3c5c', '#262640', '#20203a'],
  walls: [['#a85c50', '#8c4848', '#bc7464'], ['#b8a890', '#9c8c7c', '#d0c0a4'], ['#8c5c58', '#744850', '#a47068']],
  extra(g, x, n, r) { // Woodhouse Stores is real
    if (n !== 1) return 0; const w = parade(g, x, r, [['WOODHOUSE STORES', '#2c6cb0', '#ffffff'], ['SHOE REPAIRS', '#a83848', '#fff0d0'], ['BOOKMAKERS', '#40704c', '#f8f0c0']], '#9c6458', '#7c4844'); fence(g, x + w, 40, '#5c5870', '#3c3854'); return w + 40; },
  front(g, x, w, r) { const y = 98; // washing left out across the gap
    { const p = []; for (let i = 0; i <= 62; i += 4) p.push([x + w - 2 + i, y + Math.sin(i / 62 * Math.PI) * 4]); line(g, p, .7, '#e8e4f0'); } ['#f0f0f8', '#e05878', '#58a0d0', '#f0c050'].forEach((c, i) => { const q = x + w + 4 + i * 14, t = y + 3; R(g, q, t, 10, 13, '#1c0e2c'); R(g, q + 1, t, 8, 12, c); if (i % 2) R(g, q + 4, t + 5, 2, 7, '#1c0e2c'); });
    for (let i = 0; i < 4; i += 2) { const q = x + i * 58 + 50; R(g, q, 112, 13, 20, '#141a28'); R(g, q + 1, 113, 11, 18, i ? '#3c7050' : '#48506c'); R(g, q, 110, 14, 4, '#141a28'); R(g, q + 1, 111, 12, 2, '#6c9880'); } }, after(g) { plate(g, 'WOODHOUSE', 92, 80); } });
function tree(g, x, y, r) {
  poly(g, [[x - 2, y - 42], [x + 2, y - 42], [x + 3.4, y], [x - 3.4, y]], across(g, x - 3, 6, '#5c4448')); line(g, [[x, y - 26], [x + 9, y - 42]], 1.6, '#5c4448'); line(g, [[x, y - 30], [x - 9, y - 44]], 1.6, '#5c4448');
  for (let i = 0; i < 70; i++) { const a = r() * 6.28, m = Math.sqrt(r()), px = x + Math.cos(a) * 21 * m, py = y - 52 + Math.sin(a) * 17 * m, up = clamp((y - 36 - py) / 34, 0, 1); oval(g, px, py, 3.5 + r() * 3.5, 3 + r() * 2.5, hex(mix([24, 60, 58], [84, 150, 112], up * .8 * (.6 + r() * .5)))); }
}
const greenbank = estate({ seed: 83, start: 40, gap: 34, roof: ['#8c5450', '#704448', '#ac7060'], fence: ['#507058', '#304c48'], pave: ['#6c7488', '#586078', '#303850', '#b0b8c4'], tar: ['#3c4458', '#48506a', '#30384c', '#283044'],
  walls: [['#c8c0a8', '#aca490', '#dcd4bc'], ['#b09c94', '#94807c', '#c8b4a8'], ['#a8b4a8', '#8c988c', '#c0ccbc']],
  front(g, x, w, r) { R(g, x - 34, 116, w + 68, 16, '#1c3c38'); R(g, x - 34, 117, w + 68, 15, '#3c7c58'); R(g, x - 34, 117, w + 68, 2, '#60a070'); for (let i = 0; i < w; i += 2) R(g, x - 34 + r() * (w + 68), 119 + r() * 12, 1, 2, r() > .5 ? '#58986c' : '#2c6048'); for (const q of [.12, .88]) { const s = x + w * q - 9; for (let j = 0; j < 4; j++) { R(g, s - j, 116 + j * 4, 16 + j * 2, 4, '#a8a8b0'); R(g, s - j, 119 + j * 4, 16 + j * 2, 1, '#606878'); } } },
  extra(g, x, n, r) { // a bit of grass with swings
    if (n === 3) { const w = parade(g, x, r, [['HAIRDRESSERS', '#c04c98', '#fff0f8'], ['BAKERY', '#d88828', '#fff4d8'], ['NEWSAGENTS', '#38608c', '#e8f4ff']], '#b0a48c', '#90846c'); fence(g, x + w, 34, '#507058', '#304c48'); return w + 34; }
    if (n % 3 !== 1) return 0; const w = 176; R(g, x, 104, w, 28, '#1c3c38'); { const p = [[x, 132]]; for (let i = 0; i <= w; i += 4) p.push([x + i, 105 - Math.sin(i / w * Math.PI) * 7]); p.push([x + w, 132]); poly(g, p, down(g, 88, 50, '#34705a')); line(g, p.slice(1, -1), 1.4, '#60a070'); for (let i = 0; i < 260; i++) { const q = 4 + r() * (w - 8); R(g, x + q, 106 + r() * 25, .5, 1.6, r() > .5 ? '#58986c' : '#2c6048'); } }
    tree(g, x + 22, 108, r); tree(g, x + w - 18, 110, r);
    for (const q of [54, 122]) { line(g, [[x + q + 1, 62], [x + q + 10, 120]], 1.8, '#a87830'); line(g, [[x + q + 1, 62], [x + q - 8, 120]], 1.8, '#e0b040'); } R(g, x + 52, 60, 74, 3, '#1c0e2c'); R(g, x + 52, 60, 74, 2, '#e0b040');
    for (const q of [70, 96]) { line(g, [[x + q + .5, 63], [x + q + .5, 103]], .5, '#c8d0e0'); line(g, [[x + q + 11.5, 63], [x + q + 11.5, 103]], .5, '#c8d0e0'); R(g, x + q - 1, 103, 14, 3, '#1c0e2c'); R(g, x + q, 103, 12, 2, '#c83848'); }
    return w; }, after(g) { plate(g, 'GREENBANK', 20 + 42, 104); } });
const BLEAK = { boards: .5, lit: .88, tv: .96, smash: .55 };
const cleator = estate({ seed: 13, start: -14, gap: 16, terrace: 1, stone: 1, dark: 1, ...BLEAK, roof: ['#2c2030', '#1e1626', '#443040'], fence: ['#4c3440', '#2c1c30'], wet: 1, pave: ['#6c4c5c', '#54384c', '#2c1830', '#a47c80'], tar: ['#48283c', '#5c3444', '#381c30', '#301428'],
  walls: [['#5c4852', '#40303c', '#6c5660'], ['#4e3e4e', '#362838', '#5e4c5c'], ['#644444', '#482e34', '#745250']],
  last(g, len, r) { // bricks, slates and rubbish along the wall foot, weeds in the flags
    for (let i = 0; i < len / 5; i++) { const x = r() * len, y = 133 + r() * 8, w = 1.5 + r() * 3.5; R(g, x, y, w, 1.4, ['#6c4040', '#3c3038', '#8c7c7c', '#54403c'][Math.floor(r() * 4)]); }
    for (let i = 0; i < len / 26; i++) { const x = r() * len; for (let j = -2; j < 3; j++) line(g, [[x, 134], [x + j * 1.2, 130 - r() * 4]], .5, '#4c5c3c'); } },
  extra(g, x, n, r) { // the square: civic building with a clock stuck at midnight
    const row = { 3: [['WATH BROW CHIPPY', '#2858a0', '#fff4c0'], ['KEBABS + PIZZA', '#b82c34', '#fff0c0'], ['CHINESE TAKEAWAY', '#a82028', '#ffd850'], ['FRIED CHICKEN', '#c86020', '#fff4d8', 1]], // the chippy is real
      5: [['CURRY HOUSE', '#7c3080', '#ffe0a0'], ['BURGERS', '#50303c', '#c8b0a8', 1], ['KEBAB HOUSE', '#207050', '#f0ffd8'], ['PIZZA', '#486030', '#c8d0a8', 1]],
      7: [['FISH BAR', '#34485c', '#b0c0cc', 1], ['CHICKEN + RIBS', '#c03828', '#fff0c0'], ['NOODLES', '#4c3858', '#b8a8c4', 1], ['KEBABS', '#c08020', '#fff4d0']] }[n];
    if (row) { const w = parade(g, x, r, row, '#54404a', '#3c2c36', { ...BLEAK, menu: 1 }); fence(g, x + w, 20, '#4c3440', '#2c1c30'); return w + 20; }
    if (n !== 1) return 0; const w = 190, I = '#1c0e2c'; R(g, x, 126, w, 6, '#2c1830');
    R(g, x + 19, 36, 152, 97, I); R(g, x + 20, 37, 150, 95, '#947078'); for (let j = 37; j < 132; j += 7) R(g, x + 20, j, 150, 1, '#745060'); R(g, x + 15, 33, 160, 5, I); R(g, x + 16, 34, 158, 3, '#c0989c');
    poly(g, [[x + 64, 34], [x + 95, 11], [x + 126, 34]], I); poly(g, [[x + 66.5, 33.4], [x + 95, 12.4], [x + 123.5, 33.4]], '#a87c84'); R(g, x + 85, 2, 20, 22, I); R(g, x + 86, 3, 18, 21, '#a87c84');
    g.fillStyle = I; disc(g, x + 95, 13, 7); g.fillStyle = '#f8f0c0'; disc(g, x + 95, 13, 6); R(g, x + 95, 8, 1, 6, I); R(g, x + 96, 9, 1, 5, I);
    for (let i = 0; i < 5; i++) { const q = x + 28 + i * 29; pane(g, q, 48, 18, 26, r, { ...BLEAK, boards: .7 }); if (i !== 2) pane(g, q, 88, 18, 30, r, { ...BLEAK, boards: .7 }); } R(g, x + 82, 84, 26, 48, I); R(g, x + 84, 86, 22, 46, '#5c2434'); R(g, x + 94, 86, 1, 46, I); R(g, x + 78, 79, 34, 5, '#c0989c');
    return w; }, after(g, len) { plate(g, 'CLEATOR MOOR', 100, 82); R(g, 46, 97, 108, 16, '#1c0e2c'); for (let i = 0; i < 106; i += 13) R(g, 47 + i, 98, 12.4, 14, i % 26 ? '#5c4640' : '#4e3a38'); text(g, 'TURN BACK MARRA', 100, 101.5, '#ffe860', { al: 'c', out: null }); } });
function theStandard(g) { // where the night starts
  const I = '#1c0e2c', x = 8, w = 196, r = seeded(12);
  poly(g, [[x + 3, 0], [x + w - 3, 0], [x + w + 5, 13], [x - 5, 13]], down(g, -4, 20, '#4c4868')); for (const q of [18, 160]) { R(g, x + q, -2, 18, 12, I); R(g, x + q + 1, -2, 16, 11, '#a85c50'); }
  R(g, x - 1, 13, w + 2, 121, I); R(g, x, 14, w, 119, '#f0e8d4'); for (let i = 0; i < 500; i++) R(g, x + r() * w, 14 + r() * 56, 2, 1, r() > .5 ? '#dcd0bc' : '#fcf8ec'); for (let j = 18; j < 64; j += 8) for (const q of [0, w - (j % 16 < 8 ? 9 : 6)]) R(g, x + q, j, j % 16 < 8 ? 9 : 6, 6, '#2c4c78'); R(g, x - 3, 12, w + 6, 4, '#2c4c78');
  for (let i = 0; i < 4; i++) { const q = x + 20 + i * 45; R(g, q - 3, 23, 26, 34, '#2c4c78'); R(g, q, 26, 20, 28, I); R(g, q + 1, 27, 18, 26, i === 2 ? '#2c3458' : '#f0b858'); R(g, q + 1, 27, 18, 5, i === 2 ? '#445080' : '#ffe090'); R(g, q + 10, 27, 1, 26, '#f0e8d4'); R(g, q + 1, 40, 18, 1, '#f0e8d4'); }
  R(g, x + 1, 64, w - 2, 69, '#2c4c78'); R(g, x - 2, 62, w + 4, 18, I); R(g, x - 1, 63, w + 2, 16, '#1c3054'); R(g, x - 1, 63, w + 2, 1, '#e0b040'); R(g, x - 1, 78, w + 2, 1, '#e0b040'); text(g, 'THE STANDARD', x + w / 2, 64, ['#fff0a0', '#e0a830'], { k: 2, al: 'c', out: null });
  for (const q of [10, 122]) { R(g, x + q, 84, 64, 36, I); R(g, x + q + 1, 85, 62, 34, '#f8b850'); R(g, x + q + 1, 85, 62, 6, '#ffe8a0'); for (let i = 1; i < 4; i++) R(g, x + q + i * 16, 85, 1, 34, I); R(g, x + q + 1, 97, 62, 1, I); for (const [a, b] of [[9, 17], [27, 14], [45, 18]]) { R(g, x + q + a, 119 - b, 9, b, '#5c2c40'); g.fillStyle = '#5c2c40'; disc(g, x + q + a + 4, 117 - b, 4); } }
  R(g, x + 84, 83, 28, 50, I); R(g, x + 86, 85, 24, 48, '#8c3040'); R(g, x + 98, 85, 1, 48, I); R(g, x + 89, 89, 7, 16, '#ffd880'); R(g, x + 101, 89, 7, 16, '#ffd880'); R(g, x + 94, 110, 2, 4, '#f8e060'); R(g, x + 101, 110, 2, 4, '#f8e060');
  R(g, x + w, 28, 20, 2, I); R(g, x + w + 4, 30, 16, 20, I); R(g, x + w + 5, 31, 14, 18, '#1c3054'); R(g, x + w + 8, 33, 1, 14, '#e8e0d0'); R(g, x + w + 9, 33, 8, 7, '#d83848'); R(g, x + w + 9, 36, 8, 1, '#ffffff'); // hanging sign: a flag on a pole
}
function busStop(g, x) { R(g, x, 74, 4, 68, '#141020'); R(g, x + 1, 75, 2, 66, '#a8b0c0'); R(g, x - 9, 70, 22, 18, '#141020'); R(g, x - 8, 71, 20, 16, '#f4f4f0'); text(g, 'BUS', x + 2, 73, '#1c4ca4', { al: 'c', out: null }); R(g, x - 8, 82, 20, 5, '#d82c38'); R(g, x - 5, 100, 14, 18, '#141020'); R(g, x - 4, 101, 12, 16, '#f4f0e4'); for (let i = 0; i < 5; i++) R(g, x - 2, 103 + i * 3, 8, 1, '#686880'); }
let fogImg;
function drawFog(g, t, cam) {
  if (!fogImg) { fogImg = mkLayer(512, 90); const q = fogImg.getContext('2d'), r = seeded(9); for (let i = 0; i < 46; i++) { const x = r() * 512, y = 16 + r() * 58, w = 50 + r() * 80, a = .07 + r() * .07; for (const o of [-512, 0, 512]) fade(q, x + o, y, w, 13, '216,150,150', a); } }
  for (const [v, y, m] of [[.35, 108, .8], [-.22, 134, 1.1]]) { const o = ((snap(t * v - cam * m) % 512) + 512) % 512; blit(g, fogImg, o - 512, y); blit(g, fogImg, o, y); }
}

// each place: a static sky, a far layer, the street itself and a few moving things
const PLACES = {
  high: () => { const sky = mkLayer(W, H), g = sky.getContext('2d'); skyFade(g, W, 150, ['#120a30', '#28145c', '#602878', '#b84878']); clouds(g, 5, '220,110,170', .1); return { sky, far: hill(512), farY: -22, street: highStreet }; },
  harbour: () => { const sky = mkLayer(W, H), g = sky.getContext('2d'); skyFade(g, W, 104, ['#070c28', '#101c4c', '#203c78', '#386c98']); const r = seeded(8); for (let i = 0; i < 70; i++) R(g, r() * W, r() * 60, .7, .7, '#d8f0ff'); clouds(g, 6, '120,160,210', .09); moonGlow(g, 306, 38, 12, '255,248,216'); g.fillStyle = '#fff8d8'; disc(g, 306, 38, 12); g.fillStyle = '#e8d8a8'; disc(g, 302, 35, 3); disc(g, 310, 43, 2); return { sky, far: hill(512), farY: 14, street: harbour }; },
  mire: () => { const sky = mkLayer(W, H); const g = sky.getContext('2d'); skyFade(g, W, 150, ['#0c0c2c', '#20205c', '#48387c', '#80507c']); clouds(g, 7, '130,120,180', .16); return { sky, far: fell(512, 4, '#1c1c48', '#30306c', 60, 66), farY: 4, street: mirehouse }; },
  wood: () => { const sky = mkLayer(W, H), g = sky.getContext('2d'); skyFade(g, W, 104, ['#060a24', '#141c50', '#2c3c80', '#5068a0']); const r = seeded(15); for (let i = 0; i < 80; i++) R(g, r() * W, r() * 70, .7, .7, '#d8f0ff'); return { sky, far: hill(512), farY: 24, street: woodhouse }; },
  green: () => { const sky = mkLayer(W, H); const g = sky.getContext('2d'); skyFade(g, W, 130, ['#08182c', '#104048', '#287068', '#80a878']); clouds(g, 9, '150,210,190', .09); return { sky, far: fell(512, 7, '#10303c', '#285c5c', 26, 58), farY: 0, street: greenbank }; },
  moor: () => { const sky = mkLayer(W, H), g = sky.getContext('2d'); skyFade(g, W, 130, ['#0a0412', '#260a1e', '#541826', '#983828']); clouds(g, 10, '20,6,16', .34); moonGlow(g, 250, 42, 27, '255,130,80'); g.fillStyle = '#f08050'; disc(g, 250, 42, 27); g.fillStyle = '#f8b070'; disc(g, 247, 39, 23); g.fillStyle = '#e07048'; disc(g, 240, 34, 5); disc(g, 256, 46, 6); disc(g, 246, 52, 3); return { sky, far: fell(512, 11, '#280c28', '#5c1c34', 9, 60), farY: 2, street: cleator }; },
  depot: () => { const sky = mkLayer(W, H); return { sky, far: null, street: depot }; }
};
// Cleator Moor's fires. They burn behind the fighting, so nobody has to walk round them
const FIRES = [[236, 'drum'], [640, 'car'], [1010, 'drum'], [1352, 'pallets'], [1700, 'drum']];
function flame(g, x, y, w, h, t, seed) {
  for (const [k, c] of [[1, '#d83c18'], [.72, '#f88820'], [.42, '#ffe070']]) for (let i = -1; i < 2; i++) {
    const a = seed + i * 2.1, hh = h * k * (i ? .62 : 1) * (.82 + .18 * Math.sin(t / 5 + a) + .12 * Math.sin(t / 2.7 + a * 3)), ww = w * k * .42, cx = x + i * w * .3, tip = cx + Math.sin(t / 7 + a) * w * .14;
    g.fillStyle = c; g.beginPath(); g.moveTo(cx - ww, y); g.quadraticCurveTo(cx - ww * 1.1, y - hh * .45, tip, y - hh); g.quadraticCurveTo(cx + ww * 1.1, y - hh * .45, cx + ww, y); g.quadraticCurveTo(cx, y + 2, cx - ww, y); g.fill();
  }
}
let wreck;
function burntCar() { // 92 x 40, down on its rims
  wreck = mkLayer(100, 44); const g = wreck.getContext('2d'), I = '#0e080e', r = seeded(21), body = [[4, 34], [3, 22], [8, 18], [26, 16], [36, 4], [64, 4], [76, 16], [92, 19], [95, 25], [94, 34]];
  poly(g, body, down(g, 4, 32, '#3c3034')); line(g, [...body, body[0]], 1.3, I);
  poly(g, [[31, 16], [38, 6.4], [49, 6.4], [49, 16]], '#160c12'); poly(g, [[52, 6.4], [62, 6.4], [71, 16], [52, 16]], '#160c12'); // no glass left
  poly(g, [[34, 16], [35, 11], [40, 10], [42, 16]], '#2c2226'); poly(g, [[55, 16], [56, 11], [61, 10], [63, 16]], '#2c2226'); // seat frames
  poly(g, [[76, 16], [92, 5], [94, 6.4], [80, 18]], '#30262a'); line(g, [[76, 16], [92, 5], [94, 6.4], [80, 18]], .8, I); // bonnet up
  for (let i = 0; i < 90; i++) { const x = 6 + r() * 86, y = 19 + r() * 14; oval(g, x, y, .6 + r() * 2.2, .4 + r() * 1.1, ['rgba(150,72,40,.5)', 'rgba(20,12,16,.6)', 'rgba(110,96,96,.35)'][i % 3]); }
  for (const x of [30, 50.5, 72]) line(g, [[x, 17], [x, 32]], .6, I); line(g, [[56, 21], [60, 21]], .9, '#6c5c5c');
  for (const x of [20, 78]) { oval(g, x, 34, 9, 8.4, I); oval(g, x, 35, 5.4, 5.4, '#4c4044'); oval(g, x, 35, 2, 2, '#1c1418'); for (let i = 0; i < 5; i++) line(g, [[x, 35], [x + Math.cos(i * 1.257) * 5, 35 + Math.sin(i * 1.257) * 5]], .7, '#6c5450'); }
  poly(g, [[4, 41], [12, 37], [30, 40], [50, 38], [70, 40], [92, 38], [97, 41]], '#1a1016'); // ash
}
function drawFires(g, cam, t) {
  FIRES.forEach(([fx, kind], n) => {
    const x = snap(fx - cam), Y = 140, flick = .84 + .16 * Math.sin(t / 4 + n * 2) * Math.sin(t / 9 + n); if (x < -130 || x > W + 130) return;
    const car = kind === 'car', top = car ? Y - 26 : kind === 'drum' ? Y - 22 : Y - 9, hx = car ? x + 28 : x;
    for (let i = 0; i < 7; i++) { const u = (t / 150 + i / 7 + n * .3) % 1; fade(g, hx + Math.sin(u * 5 + i) * 7 + u * 26, top - 12 - u * 92, 9 + u * 24, 8 + u * 16, '14,8,16', .5 * Math.sin(Math.PI * Math.min(1, u * 1.1 + .05)) + .02); } // smoke
    g.save(); g.globalCompositeOperation = 'lighter'; fade(g, hx, top - 6, 74, 60, '255,110,30', .34 * flick); fade(g, hx, Y + 14, 80, 20, '255,120,40', .42 * flick); g.restore();
    if (car) { if (!wreck) burntCar(); blit(g, wreck, x - 50, Y - 40); flame(g, x + 30, Y - 23, 17, 19, t, 1); flame(g, x - 8, Y - 25, 13, 12, t, 4); }
    if (kind === 'drum') { flame(g, x, Y - 20, 13, 23, t, n); g.fillStyle = across(g, x - 8, 16, '#5c4038'); rr(g, x - 8, Y - 22, 16, 23, 1.6); g.fill(); g.strokeStyle = '#120a10'; g.lineWidth = 1; g.stroke(); for (const q of [-15, -8]) R(g, x - 8, Y + q, 16, .8, '#2c1c1c'); for (const [a, b] of [[-4, -12], [0, -11], [4, -12], [-2, -5], [3, -5]]) oval(g, x + a, Y + b, .9, 1.2, '#ffa030'); }
    if (kind === 'pallets') { for (let i = 0; i < 4; i++) { R(g, x - 17 + i % 2 * 3, Y - 3 - i * 3, 32, 2.2, i % 2 ? '#3c2820' : '#54382a'); R(g, x - 12 + i * 5, Y - 5 - i * 2, 4, 4, '#2c1c18'); } oval(g, x + 21, Y - 3, 7, 4, '#120c14'); oval(g, x + 21, Y - 4, 3, 1.4, '#3c3038'); flame(g, x - 2, Y - 6, 25, 32, t, n); }
    for (let i = 0; i < 6; i++) { const u = (t / 70 + i * .37) % 1; oval(g, hx + Math.sin(i * 9 + u * 6) * (5 + u * 12), top - 6 - u * 48, .55, .55, `rgba(255,${190 - u * 90 | 0},80,${1 - u})`); } // sparks
  });
}
const placeCache = {};
function place(id, len) { const k = id + len; if (!placeCache[k]) { const old = Object.keys(placeCache); if (old.length > 2) delete placeCache[old[0]]; const p = PLACES[id](); p.img = p.street(len); if (p.img !== p.sky) finishStreet(p.img, len); placeCache[k] = p; } return placeCache[k]; } // streets are big: keep three
function drawPlace(g, id, len, cam, t) {
  const p = place(id, len); cam = snap(cam);
  blit(g, p.sky, 0, 0);
  if (p.far) { const o = snap(cam * .16) % 512; blit(g, p.far, -o, p.farY); blit(g, p.far, 512 - o, p.farY); }
  if (id === 'harbour' || id === 'wood') {
    R(g, 0, 98, W, 40, '#143458'); const px = snap(330 - cam * .22); // the pier wall and its light
    R(g, px - 150, 92, 176, 9, '#141a3c'); R(g, px - 149, 93, 174, 8, '#6c4c50'); R(g, px - 149, 93, 174, 1, '#a88884'); R(g, px - 149, 96.6, 174, .5, '#4c343c'); for (let i = 0; i < 24; i++) R(g, px - 146 + i * 7.2 + (i % 2) * 2, i % 2 ? 94 : 97, .5, 3, '#4c343c'); lighthouse(g, px, 92, t);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 9; i++) { const x = ((i * 53 + j * 31 - cam * .3 + Math.sin(t / 40 + j + i) * 5) % W + W) % W; R(g, x, 102 + j * 3, 8 + j * 2, .67, j % 3 ? '#2c5c88' : '#80b0c8'); }
  }
  g.drawImage(p.img, Math.round(cam * RS), 0, W * RS, H * RS, 0, 0, W, H);
  if (id === 'moor') drawFires(g, cam, t);
}
