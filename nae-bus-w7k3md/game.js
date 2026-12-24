'use strict';
/* ---------- controls ---------- */
const BTN = ['l', 'r', 'u', 'd', 'a', 'j', 's'];
const keys = {}, touch = {}, tapped = {}, // tapped: pressed since the last tick, so quick taps count
   inp = [{}, {}];
// left-hand set, right-hand set. With one player, both work.
const KEYS = [
  { l: ['KeyA'], r: ['KeyD'], u: ['KeyW'], d: ['KeyS'], a: ['KeyF'], j: ['KeyG'], s: ['KeyH'] },
  { l: ['ArrowLeft'], r: ['ArrowRight'], u: ['ArrowUp'], d: ['ArrowDown'], a: ['KeyJ'], j: ['KeyK'], s: ['KeyL'] }
];
const gameKeys = new Set(KEYS.flatMap(k => Object.values(k).flat()).concat('Enter', 'Space'));
let startHit = false;
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  Snd.wake();
  if (e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) return;
  if (gameKeys.has(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = tapped[e.code] = 1;
  if (e.code === 'Enter' || e.code === 'Space') startHit = true;
  if (e.code === 'KeyM') setMute();
  if (e.code === 'KeyP' || e.code === 'Escape') pause();
});
addEventListener('keyup', e => { keys[e.code] = 0; });
function dropKeys() { for (const k in keys) keys[k] = 0; for (const k in touch) touch[k] = 0; }
addEventListener('blur', () => { dropKeys(); if (G.mode === 'play') G.paused = true; });
document.addEventListener('visibilitychange', () => { Snd.sleep(document.hidden); if (document.hidden && G.mode === 'play') G.paused = true; });
function readInput() {
  let pads = []; try { pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean); } catch (e) { }
  const solo = G.players < 2, now = [{}, {}];
  let st = startHit; startHit = false;
  KEYS.forEach((set, i) => { for (const b of BTN) if (set[b].some(c => keys[c] || tapped[c])) now[solo ? 0 : i][b] = 1; });
  for (const b of BTN) if (touch[b] || tapped[b]) now[0][b] = 1; for (const k in tapped) delete tapped[k];
  pads.slice(0, 2).forEach((p, i) => {
    const o = now[solo ? 0 : i], B = n => p.buttons[n] && p.buttons[n].pressed, [x = 0, y = 0] = p.axes;
    if (x < -.4 || B(14)) o.l = 1; if (x > .4 || B(15)) o.r = 1; if (y < -.4 || B(12)) o.u = 1; if (y > .4 || B(13)) o.d = 1;
    if (B(2)) o.a = 1; if (B(0)) o.j = 1; if (B(1) || B(3)) o.s = 1;
    if (B(9) && !p9[i]) { G.mode === 'play' ? pause() : st = true; } p9[i] = B(9);
  });
  now.forEach((n, i) => { const o = inp[i]; for (const b of BTN) { o['_' + b] = !!n[b] && !o[b]; o[b] = !!n[b]; } });
  inp.start = st;
}
const p9 = [];

/* ---------- moves ---------- */
// f: [pose, ticks, turned round?]; on: ticks when it can hit; r reach, d damage, kd knocks down, v forward speed
const MV = {
  jab: { f: [['jabW', 3], ['jab', 6], ['jabW', 4]], on: [3, 7], r: 34, d: 4 },
  jab2: { f: [['crossW', 3], ['cross', 7], ['jabW', 4]], on: [3, 7], r: 36, d: 5 },
  upper: { f: [['upperW', 5], ['upper', 11], ['idle0', 4]], on: [5, 9], r: 32, d: 9, kd: 1, up: 4.2 },
  kick: { f: [['kickW', 4], ['kick', 8], ['kickW', 4]], on: [4, 8], r: 44, d: 6 },
  round: { f: [['kickW', 4], ['kick', 5], ['kick', 5, 1], ['kick', 7], ['kickW', 4]], on: [4, 15], r: 44, d: 10, kd: 1, both: 1 },
  hay: { f: [['crossW', 7], ['cross', 12], ['jabW', 6]], on: [7, 11], r: 38, d: 12, kd: 1, v: 1.2 },
  jkick: { f: [['jkick', 90]], on: [2, 60], r: 36, d: 9, kd: 1, low: 1 },
  dash: { f: [['charge', 5], ['cross', 12], ['jabW', 6]], on: [3, 14], r: 38, d: 11, kd: 1, v: 3 },
  swing: { f: [['swW', 7], ['sw', 6], ['sw2', 8]], on: [7, 12], r: 60, d: 12, kd: 1, wp: 1 },
  pick: { f: [['pick', 14]], on: [99, 99], r: 0, d: 0 },
  // specials
  s_shaz: { f: [['upperW', 7], ['upper', 22], ['jumpF', 8]], on: [7, 24], r: 42, d: 20, kd: 1, up: 5.4, v: 1.8, hop: 4.6, safe: 1, both: 1 },
  s_deano: { f: [['kickW', 4], ...Array.from({ length: 8 }, (_, i) => ['kick', 4, i % 2]), ['kickW', 5]], on: [4, 36], r: 46, d: 7, kd: 1, v: 1.5, safe: 1, both: 1, again: 11 },
  s_nev: { f: [['crossW', 5], ...Array.from({ length: 8 }, (_, i) => ['spread', 4, i % 2]), ['idle1', 6]], on: [5, 37], r: 48, d: 26, kd: 1, up: 4.6, v: .9, safe: 1, both: 1 },
  // the Shutters
  e_jab: { f: [['jabW', 15], ['jab', 8], ['jabW', 10]], on: [15, 19], r: 32, d: 6 },
  e_kick: { f: [['kickW', 17], ['kick', 9], ['kickW', 12]], on: [17, 21], r: 42, d: 8 },
  e_slide: { f: [['upperW', 16], ['slide', 22], ['getup', 14]], on: [17, 36], r: 34, d: 8, kd: 1, v: 3.4, low: 1 },
  e_can: { f: [['swW', 20], ['sw', 14]], on: [99, 99], r: 0, d: 0, shoot: 20 },
  e_hay: { f: [['crossW', 24], ['cross', 12], ['jabW', 16]], on: [24, 29], r: 40, d: 14, kd: 1, v: 1 },
  e_rush: { f: [['upperW', 24], ['charge', 34], ['getup', 20]], on: [25, 56], r: 28, d: 13, kd: 1, v: 3.2 },
  b_pole: { f: [['swW', 26], ['sw', 7], ['sw2', 18]], on: [26, 32], r: 78, d: 16, kd: 1, zr: 16 },
  b_slam: { f: [['upperW', 18], ['slamW', 34], ['slam', 30]], on: [99, 99], r: 0, d: 0, hop: 6.4, hopAt: 18, quake: 1 },
  b_cane: { f: [['swW', 16], ['sw', 7], ['swW', 11], ['sw', 7], ['sw2', 14]], on: [16, 40], r: 58, d: 9, again: 18, v: .6 },
  b_tick: { f: [['swW', 20], ['sw', 8], ['swW', 12], ['sw', 14]], on: [99, 99], r: 0, d: 0, shoot: 20, shoot2: 40 },
  b_dash: { f: [['charge', 22], ['charge', 20], ['sw', 14]], on: [22, 44], r: 40, d: 14, kd: 1, v: 5, vAt: 22 }
};
for (const k in MV) MV[k].len = MV[k].f.reduce((a, f) => a + f[1], 0);

const HEROES = {
  shaz: { name: 'Shazza', job: 'Nivver cold', chain: ['jab', 'jab2', 'jab2', 'upper'], sp: 1.45, pow: 1, hp: 100, bars: [3, 3, 3] },
  deano: { name: 'Deano', job: "La'al radge, 19", chain: ['jab', 'jab', 'kick', 'round'], sp: 1.85, pow: .85, hp: 90, bars: [2, 5, 2] },
  nev: { name: 'Big Nev', job: 'Prop forward', chain: ['jab2', 'jab2', 'hay'], sp: 1.15, pow: 1.35, hp: 125, bars: [5, 1, 5] }
};
const HK = Object.keys(HEROES);
// what's for eating: how much health it gives back, and what gets shouted
const EATS = { apple: [.2, 'Crab apple!'], sausage: [.4, 'Cumberland!'], nicky: [.6, 'Rum nicky!'], tatie: [1, 'Tatie pot!'] };
const money = n => '£' + (n / 100).toFixed(2); // the score is lowie, kept in pence
const FOES = {
  nip: { name: "La'al Nipper", hp: 20, sp: .8, atk: ['e_jab'], pts: 100 }, nip2: { name: 'Gaz', hp: 28, sp: .95, atk: ['e_jab', 'e_kick'], pts: 150 },
  chav: { name: 'Baz', hp: 34, sp: .9, atk: ['e_kick', 'e_jab'], pts: 200 }, chav2: { name: 'Shane-o', hp: 44, sp: 1, atk: ['e_kick', 'e_jab'], pts: 300 },
  skid: { name: 'Skidmark', hp: 28, sp: 1.25, atk: ['e_jab'], far: 'e_slide', fr: [46, 100], pts: 250 },
  chuck: { name: 'Lobber', hp: 24, sp: .85, atk: ['e_jab'], far: 'e_can', fr: [70, 170], pts: 200 },
  lump: { name: 'Lump', hp: 66, sp: .62, atk: ['e_hay'], far: 'e_rush', fr: [60, 130], pts: 400, big: 1 }, lump2: { name: 'Big Bev', hp: 84, sp: .7, atk: ['e_hay'], far: 'e_rush', fr: [60, 130], pts: 500, big: 1 },
  shamm: { name: 'Big Shamm', hp: 180, sp: .8, atk: ['e_hay', 'e_jab'], far: 'e_rush', fr: [60, 150], pts: 3000, boss: 1, ar: 36 },
  scaff: { name: 'Scaff', hp: 200, sp: .85, atk: ['b_pole'], far: 'e_rush', fr: [80, 170], pts: 3000, boss: 1, wp: 'pole', ar: 66 },
  gristle: { name: 'The Gurner', hp: 160, sp: .7, atk: ['e_hay'], far: 'b_slam', fr: [30, 180], pts: 5000, boss: 1, ar: 34 },
  sandra: { name: 'Our Sandra', hp: 230, sp: .95, atk: ['b_cane'], far: 'e_rush', fr: [70, 170], pts: 6000, boss: 1, wp: 'pan', ar: 42 },
  kev: { name: 'Kev', hp: 125, sp: 1.15, atk: ['e_kick', 'e_jab'], far: 'e_slide', fr: [50, 120], pts: 4000, boss: 1, ar: 34 }, trev: { name: 'Trev', hp: 125, sp: .95, atk: ['e_hay', 'e_kick'], far: 'e_rush', fr: [60, 150], pts: 4000, boss: 1, ar: 34 },
  insp: { name: 'The Inspector', hp: 290, sp: 1.1, atk: ['b_cane'], far: 'b_tick', far2: 'b_dash', fr: [60, 200], pts: 9000, boss: 1, wp: 'cane', ar: 48, calls: ['nip2', 'skid'] }
};
// bus: where the bus waits, if the level ends at a stop. done: what the level-clear banner says
const STAGES = [
  { id: 'harbour', name: 'The Harbour', time: '00:03', len: 1760, gulls: 1, bus: 1540, song: 'pier', say: ["Last orders at The Standard.", "Last bus is stood at t'stop.", 'Leg it along the harbour, marra.'], done: "Shanks's pony, then",
    waves: [[40, 'nip nip'], [310, 'nip nip2 nip'], [620, 'chuck nip nip2'], [970, 'gristle nip', 'boss']],
    things: [[300, 'bin', 'sausage'], [480, 'barrel', 'shovel'], [640, 'cone', 'cash'], [840, 'bin', 'tatie'], [930, 'barrel', 'crook'], [1240, 'barrel', 'apple'], [1420, 'bin', 'cash']] },
  { id: 'high', name: 'Lowther Street', time: '00:22', len: 1720, song: 'low', say: ["There's nae bus yam, marra.", "Shutters 'ave nicked t'rest an' all.", "Best foot forrard, up Lowther Street."], done: 'Out of town!',
    waves: [[50, 'nip nip2'], [330, 'chav nip2 nip'], [640, 'chuck nip2 nip2'], [960, 'chav nip chav'], [1336, 'shamm nip2', 'boss']],
    things: [[240, 'bin', 'sausage'], [500, 'barrel', 'crook'], [730, 'cone', 'cash'], [900, 'bin', 'nicky'], [1130, 'barrel', 'shovel'], [1250, 'bin', 'tatie'], [1500, 'bin', 'apple']] },
  { id: 'mire', name: 'Mirehouse', time: '00:41', len: 1640, rain: 1, song: 'high', say: ['Mirehouse, and here comes t\'rain.', "Shutters are on ivvery corner.", 'Keep gannin, marra.'], done: 'Out of Mirehouse!',
    waves: [[50, 'nip2 nip2 nip'], [330, 'chav nip2 nip'], [640, 'skid skid nip2'], [930, 'chav chuck skid nip2'], [1256, 'scaff nip2', 'boss']],
    things: [[240, 'bin', 'cash'], [520, 'barrel', 'shovel'], [700, 'bin', 'nicky'], [900, 'cone', 'butter'], [1100, 'bin', 'tatie'], [1200, 'barrel', 'crook'], [1420, 'bin', 'sausage']] },
  { id: 'wood', name: 'Woodhouse', time: '01:28', len: 1640, song: 'depot', say: ["Up t'bank to Woodhouse.", 'Grand view. Shame aboot the welcome.', "Whisht! Thoo'll wake our Sandra."], done: 'Out of Woodhouse!',
    waves: [[50, 'chav2 nip2 chuck'], [330, 'lump nip2 nip2'], [640, 'skid chav2 skid'], [930, 'lump chav chuck chuck'], [1256, 'sandra nip2 nip2', 'boss']],
    things: [[230, 'bin', 'apple'], [500, 'barrel', 'crook'], [760, 'bin', 'cash'], [900, 'bin', 'tatie'], [1120, 'barrel', 'bait'], [1210, 'barrel', 'shovel'], [1440, 'bin', 'nicky']] },
  { id: 'green', name: 'Greenbank', time: '02:15', len: 1640, song: 'green', say: ['Greenbank. Leafy, like.', 'Kev and Trev run it.', 'They divvent like visitors.'], done: 'Out of Greenbank!',
    waves: [[50, 'skid skid chav2'], [330, 'lump chav2 nip2'], [640, 'chuck chuck lump2'], [930, 'chav2 skid chav2 nip2'], [1256, 'kev trev', 'boss']],
    things: [[240, 'barrel', 'shovel'], [510, 'bin', 'sausage'], [740, 'cone', 'ball'], [900, 'bin', 'tatie'], [1130, 'barrel', 'crook'], [1220, 'bin', 'butter'], [1450, 'bin', 'nicky']] },
  { id: 'moor', name: 'Cleator Moor', time: '03:33', len: 1960, fog: 1, song: 'moor', say: ['Cleator Moor.', 'Nae lights. Just t\'fires.', "And t'Inspector 'as thi bus."], done: 'Nearly yam!',
    waves: [[50, 'chav2 chav2 chuck'], [330, 'lump2 skid nip2'], [620, 'skid skid chuck chuck'], [920, 'lump lump2 chav2'], [1240, 'chav2 skid chav2 lump2'], [1576, 'insp', 'boss']],
    things: [[230, 'barrel', 'shovel'], [500, 'bin', 'nicky'], [790, 'cone', 'butter'], [880, 'barrel', 'shovel'], [1080, 'bin', 'tatie'], [1390, 'barrel', 'bait'], [1500, 'bin', 'tatie'], [1640, 'barrel', 'sausage'], [1900, 'bin', 'tatie']] }
];
// name, how hard they hit, how many swing at once, how keen, extra keenness each level, breather between swings
const LEVELS = [['Easy', .45, 1, .85, .03, 1.5], ['Normal', .75, 2, .95, .05, 1.3], ['Hard', 1.5, 3, 1.3, .09, 1]];

/* ---------- state ---------- */
let hi = 0; try { hi = +localStorage.getItem('lbh-hi') || 0; } catch (e) { }
const G = { mode: 'title', t: 0, mt: 0, players: 1, level: 1, menu: 0, pick: [0, 1], ok: [false, false], stage: 0, cam: 0, ps: [], es: [], th: [], shots: [], gulls: [], gullT: 0, fx: [], wave: 0, locked: false, stop: 0, shake: 0, credits: 3, paused: false, last: null, lastT: 0, slow: 0 };
const rnd = (a, b) => a + Math.random() * (b - a);
const pickOf = a => a[Math.floor(Math.random() * a.length)];
let uid = 0;

function mkPlayer(i, id) { const h = HEROES[id]; return { hero: h, id, pl: i, team: 0, x: 60, z: 30 + i * 18, h: 0, vx: 0, vz: 0, vh: 0, face: 1, st: 'idle', t: 0, hp: h.hp, max: h.hp, lives: 3, score: 0, nextLife: 20000, power: 0, chain: 0, chT: 99, buf: 0, inv: 0, hits: 0, hitT: 0, wp: null, wpN: 0, tapT: 99, tapD: 0, uid: ++uid }; }
function mkFoe(id, x, z) { const f = FOES[id], m = f.boss ? (G.players > 1 ? 1.5 : 1) : 1; return { foe: f, id, team: 1, x, z, h: 0, vx: 0, vz: 0, vh: 0, face: -1, st: 'idle', t: 0, hp: f.hp * m, max: f.hp * m, cd: rnd(20, 80), inv: 0, wp: f.wp || null, tok: false, side: x < G.cam + W / 2 ? -1 : 1, arm: 0, called: 0, uid: ++uid }; }

function setMode(m) { G.mode = m; G.mt = 0; }
function startGame() {
  G.ps = []; for (let i = 0; i < G.players; i++) G.ps.push(mkPlayer(i, HK[G.pick[i]]));
  G.credits = 3; G.stage = 0; startStage();
}
function startStage() {
  const s = STAGES[G.stage]; G.cam = 0; G.wave = 0; G.locked = false; G.es = []; G.shots = []; G.gulls = []; G.gullT = 420; G.busX = s.bus || 0; G.busV = 0; G.fx = []; G.last = null; G.slow = 0; G.stop = 0; G.shake = 0;
  G.th = s.things.map(([x, kind, gives], i) => ({ x, z: [6, 20, 50, 12][i % 4], kind, gives, solid: 1 }));
  G.ps.forEach((p, i) => { Object.assign(p, { x: 50 - i * 22, z: 26 + i * 18, h: 0, vx: 0, vz: 0, vh: 0, st: p.lives > 0 ? 'idle' : 'out', t: 0, face: 1, vic: null, inv: 0 }); if (p.lives > 0) p.hp = p.max; });
  place(s.id, s.len); Snd.music(s.song); setMode('card');
}
function pause() { if (G.mode === 'play') { G.paused = !G.paused; Snd.fx('move'); } }

/* ---------- fighting ---------- */
function set(f, st) { f.st = st; f.t = 0; }
function start(f, mv) { set(f, 'atk'); f.mn = mv; f.mv = MV[mv]; f.hit = new Map(); if (f.mv.hop && !f.mv.hopAt) { f.vh = f.mv.hop; f.h = .1; } if (f.mv.d) Snd.fx(f.mv.safe ? 'special' : 'whoosh'); }
function letGo(p) { if (p.vic) { if (p.vic.st === 'held') { set(p.vic, 'idle'); p.vic.cd = 40; } p.vic = null; } }
function spark(x, z, h, kind) { G.fx.push({ x, z, h, kind, t: 0, s: Math.random() * 6 }); }
function word(s, x, z, h, c) { G.fx.push({ word: s, x, z, h, t: 0, c }); }
function points(p, n) { if (!p) return; p.score += n; if (p.score >= p.nextLife) { p.nextLife += 30000; p.lives++; word('Extra life!', p.x, p.z, 70, '#8cf08c'); Snd.fx('eat'); } }

function strike(f, by, d, o = {}) {
  if (f.inv > 0 || f.st === 'fall' || f.st === 'lie' || f.st === 'out' || f.st === 'getup' || (f.mv && f.st === 'atk' && f.mv.safe)) return false;
  const src = by || f, dir = o.dir || (f.x >= src.x ? 1 : -1);
  if (f.team === 0) d *= LEVELS[G.level][1];
  f.hp = Math.max(0, f.hp - d);
  const heavy = o.kd || d >= 9;
  Snd.fx(o.clang ? 'clang' : heavy ? 'heavy' : 'hit'); spark(f.x - dir * 6, f.z + 1, 40 + (o.low ? -16 : 0) + f.h, heavy ? 1 : 0);
  G.stop = heavy ? 6 : 3; if (heavy) G.shake = Math.max(G.shake, 5);
  f.flash = 4; f.tok = false;
  if (by && by.team === 0) { points(by, Math.round(d) * 10); by.power = Math.min(100, by.power + d * .9); G.last = f; G.lastT = 160; if (f.hp <= 0) points(by, f.foe.pts); }
  if (f.team === 0) { letGo(f); f.hits = f.hitT > 0 ? f.hits + 1 : 1; f.hitT = 50; G.lastT = Math.max(G.lastT, 0); if (by && by.foe) { G.last = by; G.lastT = 160; } }
  const boss = f.foe && f.foe.boss;
  if (boss && f.hp > 0) {
    f.arm += d;
    if (f.arm < 34) { if (f.st !== 'atk') { set(f, 'hurt'); f.stun = 8; } return true; } // bosses shrug off small hits
    f.arm = 0; o.kd = 1;
  }
  if (f.st === 'held' && !o.kd && f.hp > 0) { f.t = 0; return true; }
  for (const p of G.ps) if (p.vic === f && (o.kd || f.hp <= 0)) { p.vic = null; if (p.st === 'hold') set(p, 'idle'); }
  if (o.kd || f.h > 0 || f.hp <= 0 || f.hits >= 3) {
    set(f, 'fall'); f.hits = 0; f.vh = o.up || 3.4; f.vx = dir * (o.push || 2); f.face = -dir; f.bounced = false; f.thrown = o.thrown || null;
    if (f.hp <= 0) { Snd.fx('ko'); if (boss && !G.es.some(e => e !== f && e.foe.boss && e.hp > 0)) { G.slow = 70; G.stop = 14; for (const e of G.es) if (e !== f && e.st !== 'fall') { e.hp = 0; set(e, 'fall'); e.vh = 3; e.vx = rnd(-1, 1); e.bounced = false; } } }
    if (f.team === 0 && f.wp) { G.th.push({ x: f.x, z: f.z, kind: f.wp, item: 1, n: f.wpN }); f.wp = null; }
  } else { set(f, 'hurt'); f.stun = f.team ? 20 : 15; f.low = Math.random() > .5; f.x += dir * 2.5; f.face = -dir; }
  return true;
}

function sweep(f) { // does the current move touch anybody?
  const m = f.mv; if (f.t < m.on[0] || f.t > m.on[1]) return;
  const foes = f.team ? G.ps : G.es, pow = f.hero ? f.hero.pow : 1;
  for (const e of foes) {
    const seen = f.hit.get(e); if (seen !== undefined && !(m.again && f.t - seen >= m.again)) continue;
    const dx = (e.x - f.x) * f.face, r = m.r + (e.foe && e.foe.big ? 6 : 0);
    if (Math.abs(e.z - f.z) > (m.zr || 11) || dx > r || dx < (m.both ? -r : -8) || Math.abs(e.h - f.h) > 44) continue;
    if (strike(e, f, m.d * pow, { kd: m.kd, up: m.up, low: m.low, clang: m.wp && f.wp === 'shovel' })) {
      f.hit.set(e, f.t);
      if (m.wp && f.team === 0 && --f.wpN <= 0) { f.wp = null; Snd.fx('smash'); start(f, 'pick'); return; }
    }
  }
  if (!f.team) for (const q of G.gulls) if (!q.huff && Math.abs(q.z - f.z) < 16 && q.h > f.h - 4 && q.h < f.h + 74) { const dx = (q.x - f.x) * f.face; if (dx < m.r + 8 && dx > (m.both ? -m.r - 8 : -12)) swat(q, f); }
  if (!f.team) for (const t of G.th) if (t.solid && !t.gone && Math.abs(t.z - f.z) < 18 && Math.abs(t.x - f.x - f.face * m.r * .4) < m.r * .75) { smash(t); points(f, 50); }
}
function smash(t) {
  t.gone = 1; Snd.fx('smash'); G.shake = 3;
  for (let i = 0; i < 9; i++) G.fx.push({ bit: ['#b07c40', '#58a070', '#f07828', '#dca860'][i % 4], x: t.x + rnd(-8, 8), z: t.z, h: rnd(4, 22), vx: rnd(-1.8, 1.8), vh: rnd(1, 3.6), t: 0 });
  G.th.push({ x: t.x, z: t.z, kind: t.gives, item: 1, vh: 2.4, h: 8 });
}
function shoot(f) {
  const tgt = nearest(f), base = { x: f.x + f.face * 14, z: f.z, h: 44, team: f.team, by: f, t: 0 };
  if (f.id === 'insp') for (const a of [-1, 0, 1]) G.shots.push({ ...base, kind: 'ticket', vx: f.face * 3, vz: a * .55, vh: 0, d: 8 });
  else { const T = 34, dx = tgt ? tgt.x - base.x : f.face * 90; G.shots.push({ ...base, kind: 'can', vx: clamp(dx / T, -5, 5), vz: 0, vh: .7, gr: .11, d: 7 }); }
  Snd.fx('whoosh');
}
const alive = f => f.hp > 0 && f.st !== 'out';
function nearest(e) { let b = null, bd = 1e9; for (const p of G.ps) if (alive(p)) { const d = Math.abs(p.x - e.x) + Math.abs(p.z - e.z) * 1.5; if (d < bd) { bd = d; b = p; } } return b; }

/* ---------- one tick of a body: shared by everyone ---------- */
function body(f) {
  f.t++; if (f.inv > 0) f.inv--; if (f.flash > 0) f.flash--; if (f.hitT > 0) f.hitT--; else f.hits = 0;
  if (f.st === 'atk') {
    const m = f.mv;
    if (m.v && f.t >= (m.vAt || m.on[0]) && f.t <= m.on[1]) f.x += f.face * m.v;
    if (m.hopAt === f.t) { f.vh = m.hop; f.h = .1; const p = nearest(f); f.vx = p ? clamp((p.x - f.x) / 46, -3, 3) : 0; f.vz = p ? clamp((p.z - f.z) / 46, -1, 1) : 0; Snd.fx('jump'); }
    if (m.shoot === f.t || m.shoot2 === f.t) shoot(f);
    if (f.mn === 'jkick') { f.x += f.vx; }
    if (m.quake && f.h > 0) { f.x += f.vx; f.z += f.vz; }
    if (f.h > 0) { f.h += f.vh; f.vh -= m.quake ? .27 : .24; if (f.h <= 0) { f.h = 0; f.vh = 0; if (f.mn === 'jkick') { set(f, 'idle'); return; } if (m.quake) { quake(f); f.t = Math.max(f.t, m.len - 30); } } }
    if (m.quake && f.h > 0 && f.t > m.len - 31) f.t = m.len - 31;
    if (m.d) sweep(f); if (f.st !== 'atk') return;
    if (f.t >= f.mv.len) { if (f.h > 0) { set(f, 'jump'); f.vx = 0; } else set(f, 'idle'); f.cd = rnd(35, 95) * (f.foe && f.foe.boss ? .55 : 1) * LEVELS[G.level][5]; }
  } else if (f.st === 'hurt') { if (f.t >= f.stun) set(f, 'idle'); }
  else if (f.st === 'fall') {
    f.h += f.vh; f.vh -= .24; f.x += f.vx;
    if (f.thrown) for (const e of G.es) if (e !== f && !f.thrown.seen.has(e) && Math.abs(e.x - f.x) < 20 && Math.abs(e.z - f.z) < 13 && e.h < 30) { f.thrown.seen.add(e); strike(e, f.thrown.by, 9, { kd: 1, dir: Math.sign(f.vx) || 1 }); }
    if (f.h <= 0) {
      f.h = 0; Snd.fx('thud'); G.fx.push({ dust: 1, x: f.x, z: f.z, h: 0, t: 0 });
      if (f.thrown && f.hp > 0) { f.hp = Math.max(0, f.hp - 8); if (f.hp <= 0) { points(f.thrown.by, f.foe.pts); Snd.fx('ko'); } } f.thrown = null;
      if (!f.bounced) { f.bounced = true; f.vh = 1.5; f.h = .1; f.vx *= .5; } else { set(f, 'lie'); f.vx = 0; }
    }
  } else if (f.st === 'lie') { if (f.hp > 0 && f.t > (f.team ? 32 : 22)) set(f, 'getup'); else if (f.hp <= 0 && f.t > 50) f.dead = true; }
  else if (f.st === 'getup') { if (f.t > 14) { set(f, 'idle'); f.inv = f.team ? 12 : 70; if (f.team) f.cd = rnd(10, 40); } }
  else if (f.st === 'held') { if (!G.ps.some(p => p.vic === f)) set(f, 'idle'); }
  f.z = clamp(f.z, 0, ZMAX);
}
function quake(f) { Snd.fx('heavy'); G.shake = 9; for (const a of [-1, 1]) G.fx.push({ wave: a, x: f.x, z: f.z, h: 0, t: 0 }); for (const p of G.ps) if (alive(p) && p.h < 10 && Math.abs(p.x - f.x) < 66 && Math.abs(p.z - f.z) < 26) strike(p, f, 16, { kd: 1, low: 1 }); }

/* ---------- players ---------- */
function player(p) {
  const k = inp[p.pl];
  if (p.st === 'out') return;
  if (p.dead) { // back in, dropping from above and flattening the crowd
    p.dead = false; p.lives--; if (p.lives <= 0) { set(p, 'out'); return; }
    Object.assign(p, { hp: p.max, h: 110, vh: 0, vx: 0, inv: 150, x: clamp(p.x, G.cam + 40, G.cam + W - 40), power: Math.max(p.power, 50), drop: 1 }); set(p, 'jump'); return;
  }
  if (k._a) p.buf = 9; else if (p.buf > 0) p.buf--;
  p.chT++; p.tapT++;
  const dx = (k.r ? 1 : 0) - (k.l ? 1 : 0), dz = (k.d ? 1 : 0) - (k.u ? 1 : 0), sp = p.hero.sp;
  const special = () => { const m = 's_' + p.id; if (p.power >= 100) p.power = 0; else if (p.hp > 10) p.hp -= 9; else return false; letGo(p); if (dx) p.face = dx; start(p, m); word(p.power ? '' : 'now!', p.x, p.z, 72, '#ffe060'); return true; };
  if (p.st === 'idle' || p.st === 'walk' || p.st === 'run') {
    if (k._s && special()) return void body(p);
    if (k._j) { set(p, 'jump'); p.vh = 4.7; p.h = .1; p.vx = dx * sp * (p.st === 'run' ? 1.9 : 1.15); if (dx) p.face = dx; Snd.fx('jump'); return; }
    if (p.buf) {
      p.buf = 0; if (dx) p.face = dx;
      const it = G.th.find(t => t.item && !t.gone && !t.h && Math.abs(t.x - p.x) < 20 && Math.abs(t.z - p.z) < 11 && (t.kind === 'shovel' || t.kind === 'crook') && !p.wp);
      if (it) { it.gone = 1; p.wp = it.kind; p.wpN = it.n || 9; Snd.fx('grab'); start(p, 'pick'); return; }
      if (p.run) { p.run = 0; start(p, p.wp ? 'swing' : 'dash'); return; }
      if (p.wp) { start(p, 'swing'); return; }
      if (p.chT > 26) p.chain = 0;
      start(p, p.hero.chain[p.chain]); return;
    }
    if (p.pl === 0 && touch.run && dx) p.run = p.stickRun = 1; else if (p.stickRun) p.run = p.stickRun = 0;
    if ((k._l || k._r) && dx) { if (p.tapT < 14 && p.tapD === dx) p.run = 1; p.tapT = 0; p.tapD = dx; }
    if (!dx) p.run = 0;
    if (dx || dz) {
      const s = p.run ? 2.1 : 1; if (dx) p.face = dx; p.x += dx * sp * s; p.z += dz * sp * .62; const st = p.run ? 'run' : 'walk'; if (p.st !== st) set(p, st);
      if (dx && !p.run && !p.wp) { // walk into someone to grab them
        const e = G.es.find(e => !e.foe.boss && e.hp > 0 && !e.h && ['idle', 'walk', 'hurt'].includes(e.st) && (e.x - p.x) * dx > 4 && (e.x - p.x) * dx < 21 && Math.abs(e.z - p.z) < 7);
        if (e) { if (++p.near > 5) { p.near = 0; p.vic = e; p.kn = 0; p.kneeT = 0; set(p, 'hold'); set(e, 'held'); e.tok = false; Snd.fx('grab'); } } else p.near = 0;
      }
    } else if (p.st !== 'idle') set(p, 'idle');
  } else if (p.st === 'atk') {
    const m = p.mv, i = p.hero.chain.indexOf(p.mn);
    if (p.buf && i >= 0 && p.t >= m.on[1] + 1 && p.hit.size) { p.buf = 0; p.chain = (p.chain + 1) % p.hero.chain.length; start(p, p.hero.chain[p.chain]); }
    else if (i >= 0 && p.t === m.len - 1) { p.chain = p.hit.size ? (p.chain + 1) % p.hero.chain.length : 0; p.chT = 0; }
  } else if (p.st === 'jump') {
    p.x += p.vx + dx * .35; p.h += p.vh; p.vh -= .24;
    if (p.buf && p.h > 6 && !p.drop) { p.buf = 0; if (dx) p.face = dx; const v = p.vx, h = p.h, vh = p.vh; start(p, 'jkick'); p.vx = v; p.h = h; p.vh = vh; }
    else if (p.h <= 0) { p.h = 0; if (p.drop) { p.drop = 0; Snd.fx('heavy'); G.shake = 7; for (const e of G.es) if (Math.abs(e.x - p.x) < 130) strike(e, null, e.foe.boss ? 0 : 5, { kd: 1, dir: e.x > p.x ? 1 : -1 }); } set(p, 'idle'); }
  } else if (p.st === 'hold') {
    const e = p.vic;
    if (!e || e.st !== 'held') { p.vic = null; set(p, 'idle'); }
    else {
      e.x = p.x + p.face * 19; e.z = p.z - .3; e.face = -p.face; if (p.kneeT > 0) p.kneeT--;
      if (k._s && special()) return void body(p);
      if (k._j || (p.buf && dx === -p.face)) { p.buf = 0; set(p, 'throw'); }
      else if (p.buf && !p.kneeT) { p.buf = 0; p.kneeT = 15; p.kn++; p.t = 0; const last = p.kn >= 3; strike(e, p, 7 * p.hero.pow, { kd: last, dir: p.face }); if (last) { p.vic = null; set(p, 'idle'); } }
      else if (p.t > 100) { letGo(p); set(p, 'idle'); }
    }
  } else if (p.st === 'throw') {
    const e = p.vic;
    if (e) { if (p.t < 8) { e.x = p.x + p.face * 15; e.h = p.t * 2; } else if (p.t < 14) { e.x = p.x + p.face * (14 - (p.t - 8) * 4); e.h = 26 + (p.t - 8) * 3; } else { p.vic = null; e.st = 'idle'; e.x = p.x - p.face * 12; const seen = new Set([e]); strike(e, p, 10 * p.hero.pow, { kd: 1, dir: -p.face, push: 4.2, up: 2, thrown: { by: p, seen } }); } }
    if (p.t > 24) set(p, 'idle');
  }
  body(p);
  p.x = clamp(p.x, G.cam + 14, G.cam + W - 14);
  for (const t of G.th) if (t.item && !t.gone && !t.h && p.h < 8 && p.st !== 'fall' && p.st !== 'lie' && Math.abs(t.x - p.x) < 15 && Math.abs(t.z - p.z) < 9) {
    const e = EATS[t.kind];
    if (e) { p.hp = Math.min(p.max, p.hp + p.max * e[0]); word(e[1], p.x, p.z, 70, '#ffd070'); Snd.fx('eat'); }
    else if (t.kind === 'butter') { p.power = 100; word('Rum butter! Special', p.x, p.z, 70, '#70f0e8'); Snd.fx('eat'); }
    else if (t.kind === 'bait') { p.lives++; word('Bait tin! Extra life', p.x, p.z, 70, '#8cf08c'); Snd.fx('eat'); }
    else if (t.kind === 'cash') { points(p, 1000); word('Lowie! +£10', p.x, p.z, 70, '#8cf08c'); Snd.fx('cash'); }
    else if (t.kind === 'ball') { points(p, 5000); word("Uppies' ball! +£50", p.x, p.z, 70, '#8cf08c'); Snd.fx('cash'); }
    else continue;
    t.gone = 1;
  }
}

/* ---------- the Shutters ---------- */
function foe(e) {
  body(e);
  if (e.st !== 'idle' && e.st !== 'walk') return;
  const f = e.foe, p = nearest(e); if (!p) { if (e.st !== 'idle') set(e, 'idle'); return; }
  const dx = p.x - e.x, dz = p.z - e.z, ax = Math.abs(dx), boss = f.boss, lv = LEVELS[G.level], hurry = lv[3] + Math.max(0, G.stage - 1) * lv[4];
  e.face = dx > 0 ? 1 : -1; e.cd -= hurry;
  const inView = e.x > G.cam + 8 && e.x < G.cam + W - 8, down = ['fall', 'lie', 'getup'].includes(p.st);
  if (boss && f.calls && e.called < 2 && e.hp < e.max * (e.called ? .3 : .65)) { e.called++; word('Tickets, marra!', e.x, e.z, 84, '#ffe060'); f.calls.forEach((c, i) => G.es.push(mkFoe(c, i ? G.cam - 24 : G.cam + W + 24, rnd(5, 60)))); }
  if (!e.tok && e.cd <= 0 && !down) { if (boss || G.es.filter(o => o.tok || (o.st === 'atk' && !o.foe.boss)).length < LEVELS[G.level][2] + (G.players > 1 ? 1 : 0)) e.tok = true; }
  if (e.tok && inView && !down) {
    if (f.far && ax > f.fr[0] && ax < f.fr[1] && Math.abs(dz) < 9 && Math.random() < .06) { start(e, f.far2 && Math.random() < .45 ? f.far2 : f.far); e.tok = false; return; }
    const mv = e.next || (e.next = pickOf(f.atk)), r = f.ar || MV[mv].r - 6;
    if (ax < r && Math.abs(dz) < 7 && p.h < 30) { start(e, mv); e.tok = false; e.next = null; return; }
  }
  if (Math.random() < .004) e.side = -e.side;
  let tx, tz;
  if (e.tok) { const keep = f.id === 'chuck' ? 110 : (f.ar || 30) * .75; tx = p.x - Math.sign(dx || 1) * keep; tz = p.z; }
  else { const s = e.side; tx = p.x + s * (62 + (e.uid % 4) * 17); tz = p.z + Math.sin(e.uid * 2.4 + G.t / 110) * 26; if (tx < G.cam + 16 || tx > G.cam + W - 16) e.side = -s; }
  tx = clamp(tx, G.cam + 12, G.cam + W - 12); // never wait out of sight
  const mx = tx - e.x, mz = clamp(tz, 0, ZMAX) - e.z, sp = f.sp * (e.tok ? hurry : .8), go = Math.abs(mx) > 3 || Math.abs(mz) > 3;
  if (go) { if (Math.abs(mx) > 2) e.x += Math.sign(mx) * sp; if (Math.abs(mz) > 1.5) e.z += Math.sign(mz) * sp * .6; if (e.st !== 'walk') set(e, 'walk'); e.back = Math.sign(mx) !== e.face; } else if (e.st !== 'idle') set(e, 'idle');
  for (const o of G.es) if (o !== e && o.uid < e.uid && Math.abs(o.x - e.x) < 16 && Math.abs(o.z - e.z) < 7) { e.x += o.x > e.x ? -.6 : .6; e.z += o.z > e.z ? -.5 : .5; }
}

/* ---------- the gulls: they hover, shriek, then dive at a player or at food left on the ground ---------- */
const FOOD = ['sausage', 'tatie', 'nicky', 'apple'];
function gulls() {
  if (!STAGES[G.stage].gulls) return;
  for (const t of G.th) if (t.item && FOOD.includes(t.kind)) t.age = (t.age || 0) + 1;
  if (--G.gullT <= 0) {
    G.gullT = rnd(300, 560) * [1.5, 1, .7][G.level];
    const on = G.ps.filter(alive); if (on.length && G.gulls.length < 2) { const s = Math.random() < .5 ? -1 : 1; G.gulls.push({ st: 'in', t: 0, side: s, x: G.cam + W / 2 + s * (W / 2 + 30), z: 30, h: 108, face: -s, mark: pickOf(on) }); }
  }
  for (const q of G.gulls) {
    q.t++;
    if (q.st === 'in') { // hang over the mark, warn, then go
      const snack = !q.food && G.th.find(t => t.item && !t.gone && !t.h && FOOD.includes(t.kind) && t.age > 260 && t.x > G.cam + 20 && t.x < G.cam + W - 20); if (snack) q.food = snack;
      if (q.food && q.food.gone) q.food = null;
      if (!q.food && !alive(q.mark)) { q.st = 'off'; q.t = 0; continue; }
      const m = q.food || q.mark, x = clamp(m.x + q.side * 88, G.cam + 18, G.cam + W - 18);
      q.x += clamp((x - q.x) * .08, -3.4, 3.4); q.z += clamp(m.z - q.z, -1.2, 1.2); q.h = 104 + Math.sin(q.t / 9) * 3; q.face = m.x > q.x ? 1 : -1;
      if (q.t === 62) Snd.fx('skree');
      if (q.t > 100) { q.st = 'dive'; q.t = 0; q.x0 = q.x; q.h0 = q.h; q.tx = m.x; q.low = q.food ? 9 : 40; q.bit = false; }
    } else if (q.st === 'dive') {
      const u = q.t / 46; q.x = q.x0 + (q.tx - q.x0) * 2 * u; q.h = q.h0 - (q.h0 - q.low) * Math.sin(Math.PI * u) ** 1.4;
      if (q.food && !q.carry && q.t >= 22 && !q.food.gone) { q.food.gone = 1; q.carry = q.food.kind; word("Oi! Me " + ({ tatie: 'tatie pot!', nicky: 'nicky!', apple: 'apple!' }[q.carry] || 'sausage!'), q.x, q.z, 40, '#ffb0b0'); Snd.fx('grab'); }
      if (!q.bit && !q.carry) for (const p of G.ps) if (alive(p) && Math.abs(p.x - q.x) < 13 && Math.abs(p.z - q.z) < 10 && q.h > p.h - 6 && q.h < p.h + 62 && strike(p, q, 6, { dir: q.face })) { q.bit = true; feathers(q, 3); break; }
      if (q.t >= 46) { q.st = 'off'; q.t = 0; }
    } else { q.x += q.face * (q.huff ? 3.6 : 2.6); q.h += q.huff ? 2.2 : 1.1; if (q.h > 190 || q.x < G.cam - 50 || q.x > G.cam + W + 50) q.gone = 1; }
  }
  G.gulls = G.gulls.filter(q => !q.gone);
}
function feathers(q, n) { for (let i = 0; i < n; i++) G.fx.push({ bit: '#f4f4f8', x: q.x + rnd(-8, 8), z: q.z, h: q.h + rnd(-4, 6), vx: rnd(-1.4, 1.4), vh: rnd(0, 2), t: 0 }); }
function swat(q, p) { // a clout sends it off in a huff, and it drops what it pinched
  Snd.fx('hit'); Snd.fx('skree'); spark(q.x, q.z, q.h, 0); feathers(q, 9); points(p, 300); word('+£3', q.x, q.z, q.h + 10, '#8cf08c'); G.stop = 3;
  if (q.carry) { G.th.push({ x: clamp(q.x, G.cam + 20, G.cam + W - 20), z: q.z, kind: q.carry, item: 1, h: Math.max(4, q.h), vh: 1 }); q.carry = null; }
  q.st = 'off'; q.huff = 1; q.t = 0; q.face = p.face;
}

/* ---------- the world ---------- */
function world() {
  const s = STAGES[G.stage];
  if (G.stop > 0) { G.stop--; for (const p of G.ps) if (inp[p.pl]._a) p.buf = 9; return; }
  if (G.slow > 0 && G.slow-- && G.t % 3) return;
  if (G.lastT > 0) G.lastT--; if (G.shake > 0) G.shake--;
  G.ps.forEach(player); G.es.forEach(foe); gulls();
  for (const e of G.es) if (G.locked) e.x = clamp(e.x, G.cam - 40, G.cam + W + 40);
  G.es = G.es.filter(e => !e.dead);
  for (const q of G.shots) {
    q.t++; q.x += q.vx; q.z += q.vz; q.h += q.vh; if (q.gr) q.vh -= q.gr;
    for (const p of G.ps) if (alive(p) && Math.abs(p.x - q.x) < 10 && Math.abs(p.z - q.z) < 9 && q.h > p.h && q.h < p.h + 62) if (strike(p, q.by, q.d, { dir: Math.sign(q.vx) })) { q.dead = 1; break; }
    if (q.h <= 0) { q.dead = 1; Snd.fx('hit'); spark(q.x, q.z, 3, 0); } if (q.t > 150) q.dead = 1;
  }
  G.shots = G.shots.filter(q => !q.dead);
  for (const t of G.th) if (t.h > 0) { t.h += t.vh; t.vh -= .24; if (t.h <= 0) t.h = 0; }
  G.th = G.th.filter(t => !t.gone);
  for (const f of G.fx) { f.t++; if (f.bit) { f.x += f.vx; f.h += f.vh; f.vh -= .22; if (f.h < 0) f.t = 99; } }
  G.fx = G.fx.filter(f => f.t < (f.word !== undefined ? 45 : f.bit ? 70 : f.wave ? 18 : 14));
  // camera and waves
  const on = G.ps.filter(p => p.st !== 'out'), w = s.waves[G.wave];
  if (!G.locked && on.length) {
    const want = on.reduce((a, p) => a + p.x, 0) / on.length - W * .42, back = Math.min(...on.map(p => p.x)) - 16, max = w ? w[0] : s.len - W;
    G.cam = clamp(Math.max(G.cam, Math.min(want, back, G.cam + 3)), 0, Math.min(max, s.len - W));
    if (w && G.cam >= w[0] - .5) {
      G.locked = true; w[1].split(' ').forEach((id, i) => { const left = i % 3 === 1, e = mkFoe(id, left ? G.cam - 22 - i * 9 : G.cam + W + 18 + i * 12, 8 + (i * 23) % 52); if (id === 'shamm' && pubDoor) { e.x = pubDoor; e.z = 0; e.cd = 90; word("Nut on t'list, marra!", e.x - 20, 0, 92, '#ffe060'); } G.es.push(e); }); // he comes out of the pub
      if (G.players > 1 && !w[2]) G.es.push(mkFoe(w[1].split(' ')[0], G.cam - 40, 40));
      if (w[2]) { Snd.music('boss'); G.boss = G.es.find(e => e.foe.boss); }
    }
  }
  if (G.locked && !G.es.length) { G.locked = false; G.wave++; if (G.wave >= s.waves.length) { G.boss = null; if (s.bus) { Snd.music(s.song); Snd.fx('go'); G.go = 200; } else finish(); } else { Snd.fx('go'); G.go = 150; } }
  if (G.go > 0) G.go--;
  if (s.bus && G.wave >= s.waves.length && on.some(p => p.x > s.bus - 40 && !p.h)) { missBus(); return; }
  if (!on.length) { setMode('continue'); Snd.music(null); }
}
function finish() {
  G.gulls = []; setMode('clear'); Snd.music('end'); Snd.fx('horn');
  G.ps.forEach(p => { if (p.st !== 'out') { set(p, STAGES[G.stage].bus ? 'idle' : 'win'); p.h = 0; p.bonus = Math.round(p.hp / p.max * 5000 / 100) * 100; points(p, p.bonus); } });
}
// the end of the first level: thoo gets to the stop, and off it goes
function missBus() { setMode('bus'); G.gulls = []; G.go = 0; Snd.music(null); G.ps.forEach(p => { if (p.st !== 'out') { if (p.hp <= 0) p.hp = 1; p.dead = false; p.h = 0; p.inv = 0; p.vic = null; p.face = 1; set(p, 'idle'); } }); }
function busScene(any) {
  const on = G.ps.filter(p => p.st !== 'out'); on.forEach(p => p.t++); for (const f of G.fx) f.t++; G.fx = G.fx.filter(f => f.t < 45);
  if (G.mt === 25) Snd.fx('horn');
  if (G.mt === 45) { word('Hod on!', on[0].x, on[0].z, 72, '#ffe060'); on.forEach(p => set(p, 'run')); }
  if (G.mt > 45) { G.busV = Math.min(5, G.busV + .045); G.busX += G.busV; if (G.mt % 7 === 0 && G.mt < 150) G.fx.push({ dust: 1, x: G.busX - 6, z: 2, h: 2, t: 0 }); }
  if (G.mt < 150) on.forEach((p, i) => { if (p.st === 'run') p.x = Math.min(p.x + 1.9, G.cam + W - 90 - i * 34); });
  if (G.mt === 150) { on.forEach(p => set(p, 'idle')); word('Oi!', on[0].x, on[0].z, 72, '#ffb0b0'); Snd.fx('ko'); }
  if ((any && G.mt > 220) || G.mt > 400) finish();
}
function saveHi() { const m = Math.max(...G.ps.map(p => p.score)); if (m > hi) { hi = m; try { localStorage.setItem('lbh-hi', hi); } catch (e) { } } }

// tapping or clicking the picture itself: menus pick what was tapped, every other screen carries on
let tap = null;
const isTouch = () => document.body.classList.contains('touch');
const havePad = () => { try { return [...navigator.getGamepads()].some(Boolean); } catch (e) { return false; } };
function titleRows() { return isTouch() && !havePad() ? [0, 2] : [0, 1, 2]; } // two can't share one phone without a gamepad
const ROW = () => isTouch() ? 24 : 13;
function onTap() {
  if (!tap) return; const { x, y } = tap; tap = null;
  if (G.mode === 'title') { const m = titleRows(), i = Math.floor((y - 100) / ROW()); if (y > 92 && i < m.length + .5) { G.menu = m[clamp(i, 0, m.length - 1)]; inp.start = true; } }
  else if (G.mode === 'select') { const i = clamp(Math.floor((x - 12) / 121), 0, 2), p = G.ok[0] && G.players > 1 ? 1 : 0; if (!G.ok[p] && G.mt > 12) { G.pick[p] = i; G.ok[p] = true; G.okT = G.t; Snd.fx('ok'); } }
  else if (G.mode !== 'play' || G.paused) inp.start = true;
}
function update() {
  G.t++; readInput(); G.mt++; onTap();
  const a = inp[0], ok = a._a || a._j || inp.start, any = ok || inp[1]._a;
  if (G.mode === 'title') {
    Snd.music('title');
    const m = titleRows(), n = m.length, at = Math.max(0, m.indexOf(G.menu)); G.menu = m[at]; if (a._u) { G.menu = m[(at + n - 1) % n]; Snd.fx('move'); } if (a._d) { G.menu = m[(at + 1) % n]; Snd.fx('move'); }
    if (G.menu === 2 && (a._l || a._r || ok)) { G.level = (G.level + (a._l ? 2 : 1)) % 3; Snd.fx('move'); }
    else if (ok && G.mt > 15) { G.players = G.menu + 1; G.ok = [false, false]; Snd.fx('ok'); setMode('select'); }
  } else if (G.mode === 'select') {
    for (let i = 0; i < G.players; i++) {
      const k = inp[i], yes = k._a || k._j || (i === 0 && inp.start);
      if (!G.ok[i]) { if (k._l) { G.pick[i] = (G.pick[i] + 2) % 3; Snd.fx('move'); } if (k._r) { G.pick[i] = (G.pick[i] + 1) % 3; Snd.fx('move'); } if (yes && G.mt > 12) { G.ok[i] = true; G.okT = G.t; Snd.fx('ok'); } else if (k._s) { setMode('title'); G.players = 1; return; } }
    }
    if (G.ok.slice(0, G.players).every(Boolean) && G.t - G.okT > 35) startGame();
  } else if (G.mode === 'card') { if ((any && G.mt > 25) || G.mt > 330) { setMode('play'); G.go = 100; } }
  else if (G.mode === 'play') { if (G.paused) { if (inp.start || ok) G.paused = false; } else world(); }
  else if (G.mode === 'bus') busScene(any);
  else if (G.mode === 'clear') {
    for (const p of G.ps) p.t++;
    if ((any && G.mt > 80) || G.mt > 420) { saveHi(); if (++G.stage >= STAGES.length) { setMode('end'); Snd.music('end'); } else startStage(); }
  } else if (G.mode === 'continue') {
    if (G.credits > 0 && any && G.mt > 30) { G.credits--; Snd.fx('ok'); G.ps.forEach(p => { p.lives = 4; p.dead = true; set(p, 'lie'); p.score = 0; p.nextLife = 20000; }); Snd.music(G.es.some(e => e.foe.boss) ? 'boss' : STAGES[G.stage].song); setMode('play'); }
    else if (G.credits < 1 || G.mt > 600) { saveHi(); setMode('over'); }
  } else if (G.mode === 'over') { if ((any && G.mt > 60) || G.mt > 500) { setMode('title'); G.players = 1; } }
  else if (G.mode === 'end') { if (any && G.mt > 240) { setMode('title'); G.players = 1; } }
}

/* ---------- drawing ---------- */
const cv = document.getElementById('game'), g = cv.getContext('2d');
g.scale(RS, RS);
function poseOf(f) {
  const cyc = (n, a, k) => n + Math.floor(f.t / k) % a;
  switch (f.st) {
    case 'idle': return f.team === 0 && G.mode === 'clear' && !STAGES[G.stage].bus ? 'win' : 'idle' + [0, 1, 2, 1][Math.floor((f.t + (f.uid || 0) * 7) / 9) % 4];
    case 'walk': return 'walk' + (f.back ? STEPS - 1 - Math.floor(f.t / 3) % STEPS : Math.floor(f.t / 3) % STEPS);
    case 'run': return cyc('run', STEPS, 2);
    case 'atk': { let t = f.t; for (const q of f.mv.f) { if (t < q[1]) { f.turn = q[2]; return q[0]; } t -= q[1]; } return f.mv.f.at(-1)[0]; }
    case 'jump': return f.vh > 0 ? 'jump' : 'jumpF';
    case 'hold': return f.kneeT > 4 ? 'knee' : 'hold';
    case 'throw': return f.t < 6 ? 'thr0' : f.t < 13 ? 'thr1' : 'thr2';
    case 'hurt': return f.low ? 'hurt1' : 'hurt0';
    case 'fall': return f.bounced || f.vh < -1 ? 'fall1' : 'fall0';
    case 'lie': return 'lie'; case 'getup': return 'getup'; case 'held': return f.h > 0 ? 'fall1' : f.t < 9 ? 'hurt1' : 'held'; case 'win': return 'win';
  }
  return 'idle0';
}
function shadow(x, y, w) { fade(g, snap(x), snap(y), w * 1.25, 5.5, '12,4,28', .8); }
function drawFighter(f) {
  if (f.st === 'out' || (f.dead && f.team === 0)) return;
  const x = f.x - G.cam, y = GY + f.z; f.turn = 0; const po = poseOf(f);
  shadow(x, y, Math.max(6, (/lie|fall/.test(po) ? 24 : 13) * (BODY[f.id].b > 1.3 ? 1.25 : 1) - f.h * .08));
  if (f.hp <= 0 && f.st === 'lie' && f.t > 20 && f.t % 6 < 3) return;
  if (f.inv > 14 && G.t % 4 < 2) return;
  putFigure(g, f.id, po, x, y - f.h, f.turn ? -f.face : f.face, /lie|fall|pick/.test(po) && f.team === 0 ? null : f.wp, f.flash > 1);
}
function drawFx(f) {
  const x = snap(f.x - G.cam), y = snap(GY + f.z - f.h);
  if (f.word !== undefined) { if (f.word) text(g, f.word, clamp(x, 40, W - 40), y - f.t * .4, f.c, { al: 'c' }); return; }
  if (f.bit) { g.save(); g.translate(x, y); g.rotate(f.t * .3 + f.vx); rr(g, -2, -1.3, 4, 2.6, .7); g.fillStyle = f.bit; g.fill(); g.strokeStyle = '#160a24'; g.lineWidth = .7; g.stroke(); g.restore(); return; }
  if (f.dust) { const q = f.t * 1.5; for (const a of [-1, 1]) for (let i = 0; i < 3; i++) fade(g, x + a * (8 + q + i * 4), y - i * 2 - f.t * .5, 5 + f.t * .5, 4 + f.t * .4, '216,204,224', .7 * (1 - f.t / 14)); return; }
  if (f.wave) { const q = x + f.wave * f.t * 4; for (let i = 0; i < 4; i++) { R(g, q - f.wave * i * 7, y - 12 + i * 2, 5, 14 - i * 2, i % 2 ? '#fff4c0' : '#f0a040'); } return; }
  const n = f.kind ? 10 : 7, r0 = f.t * (f.kind ? 2.1 : 1.4), L = Math.max(0, (f.kind ? 9 : 6) - f.t);
  g.save(); g.globalCompositeOperation = 'lighter'; const al = Math.max(0, 1 - f.t / 10), R1 = (f.kind ? 26 : 17) * (.6 + f.t * .06); fade(g, x, y, R1, R1, f.kind ? '255,140,50' : '255,220,110', .85 * al); g.restore();
  if (f.t < 5) { g.fillStyle = '#ffffff'; disc(g, x, y, (f.kind ? 7 : 4.5) - f.t); }
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + f.s, c = Math.cos(a), q = Math.sin(a); if (L > 0) { line(g, [[x + c * r0, y + q * r0], [x + c * (r0 + L * 1.3), y + q * (r0 + L * 1.3)]], f.kind ? 1.7 : 1.2, f.kind ? '#ff9838' : '#ffe468'); line(g, [[x + c * r0, y + q * r0], [x + c * (r0 + L * .5), y + q * (r0 + L * .5)]], .9, '#ffffff'); } }
}
function bar(x, y, w, v, m, cols, right) {
  rr(g, x - 1.2, y - 1.2, w + 2.4, 8.4, 2.4); g.fillStyle = '#150a26'; g.fill(); rr(g, x, y, w, 6, 1.6); g.fillStyle = '#5c1c40'; g.fill(); const q = clamp(v / m, 0, 1) * w, a = right ? x + w - q : x;
  if (q > 0) { const k = g.createLinearGradient(0, y, 0, y + 6); k.addColorStop(0, cols[0]); k.addColorStop(.45, cols[1]); k.addColorStop(1, cols[2]); rr(g, a, y, q, 6, 1.6); g.fillStyle = k; g.fill(); }
}
const GOLD = ['#fff4a0', '#f8c830', '#c87818'];
function mug(id, x, y, flip) { g.save(); g.beginPath(); g.rect(x, y, 22, 22); R(g, x - 1, y - 1, 24, 24, '#f4e8c8'); R(g, x, y, 22, 22, '#7038a0'); g.clip(); const top = Math.round((30.5 + 17.5 + 7.4) * BODY[id].k); if (flip) putFigure(g, id, 'stand', x + 12, y + 12 + top, -1); else putFigure(g, id, 'stand', x + 10, y + 12 + top, 1); g.restore(); }
function hud() {
  G.ps.forEach((p, i) => {
    const R2 = i === 1, x = R2 ? W - 30 : 8, bx = R2 ? W - 136 : 35;
    mug(p.id, x, 8, R2);
    if (p.st === 'out') { text(g, 'gone yam', R2 ? W - 36 : 36, 12, '#f0a0b0', { al: R2 ? 'r' : 'l' }); return; }
    text(g, p.hero.name, R2 ? W - 36 : 36, 5, '#fff', { al: R2 ? 'r' : 'l' }); text(g, 'x' + Math.max(0, p.lives), R2 ? bx : bx + 100, 5, '#ffe060', { al: R2 ? 'l' : 'r' });
    bar(bx, 15, 100, p.hp, p.max, p.hp < p.max * .3 && G.t % 20 < 10 ? ['#fff', '#ff6060', '#c02040'] : GOLD, R2);
    R(g, bx - 1, 23, 102, 4, '#150a26'); const q = Math.round(p.power), full = q >= 100; R(g, R2 ? bx + 100 - q : bx, 24, q, 2, full && G.t % 10 < 5 ? '#ffffff' : '#50e0d8');
    text(g, money(p.score), R2 ? W - 36 : 36, 30, '#c8f0f0', { al: R2 ? 'r' : 'l' });
    if (p.wp) text(g, p.wp + ' ' + p.wpN, R2 ? W - 90 : 92, 30, '#f8c0a0', { al: R2 ? 'r' : 'l' });
  });
  const bs = G.es.filter(e => e.foe.boss);
  if (bs.length) bs.forEach((b, i) => { const w = bs.length > 1 ? 130 : 200, x = W / 2 + (i - (bs.length - 1) / 2) * 144; text(g, b.foe.name, x, 196, '#ffb0b0', { al: 'c' }); bar(x - w / 2, 206, w, b.hp, b.max, ['#ffa0a0', '#e83050', '#901840']); });
  else if (G.last && G.lastT > 0 && G.last.foe) { const x = G.players > 1 ? 142 : W - 108; text(g, G.last.foe.name, x, 5, '#ffb8b8'); bar(x, 15, 98, G.last.hp, G.last.max, ['#ffa0a0', '#e83050', '#901840']); }
  if (G.go > 0 && !G.locked && G.t % 30 < 20) { text(g, 'GAN ON', W - 28, 66, ['#fff4a0', '#f8a030'], { k: 2, al: 'r' }); for (let i = 0; i < 9; i++) R(g, W - 22 + i, 64 + i, 2, 19 - i * 2, '#f8c830'); }
}
function scene() {
  const s = STAGES[G.stage]; g.save(); if (G.shake > 0 && !G.paused) g.translate(0, Math.round((G.t % 2 ? 1 : -1) * Math.min(3, G.shake * .5)));
  drawPlace(g, s.id, s.len, G.cam, G.t);
  const l = [];
  if (s.bus && G.busX < G.cam + W + 20) l.push([-20, () => { const x = G.busX - G.cam, y = GY + 6 + (G.busV > 0 ? G.t >> 2 & 1 : 0); R(g, x + 4, GY + 5, 142, 4, 'rgba(16,6,32,.5)'); drawBus(g, x, y, true, G.busV > 0 ? 'SORRY MARRA' : 'LAST BUS YAM'); }]);
  if (s.fog) l.push([-20, () => drawBus(g, s.len - 168 - G.cam, GY - 2, true, 'YAM')]);
  for (const t of G.th) if (t.x > G.cam - 30 && t.x < G.cam + W + 30) l.push([t.z - .1, () => { shadow(t.x - G.cam, GY + t.z, 11); drawThing(g, t.kind, t.x - G.cam, GY + t.z - (t.h || 0)); if (t.item && G.t % 40 < 6) { R(g, t.x - G.cam + 3, GY + t.z - 12, 1, 5, '#fff'); R(g, t.x - G.cam + 1, GY + t.z - 10, 5, 1, '#fff'); } }]);
  for (const f of [...G.es, ...G.ps]) l.push([f.z + (f.st === 'lie' ? -3 : 0), () => drawFighter(f)]);
  for (const q of G.shots) l.push([q.z, () => { const x = q.x - G.cam, y = GY + q.z; shadow(x, y, 4); if (q.kind === 'ticket') { R(g, x - 5, y - q.h - 3, 11, 7, '#160a24'); R(g, x - 4, y - q.h - 2, 9, 5, q.t % 8 < 4 ? '#fff8d0' : '#f0b8c8'); R(g, x - 2, y - q.h, 5, 1, '#c03050'); } else { const v = q.t >> 2 & 1; R(g, x - (v ? 4 : 3), y - q.h - (v ? 3 : 4), v ? 8 : 6, v ? 6 : 8, '#160a24'); R(g, x - (v ? 3 : 2), y - q.h - (v ? 2 : 3), v ? 6 : 4, v ? 4 : 6, '#58d0c8'); R(g, x - 1, y - q.h - 1, 2, 2, '#fff'); } }]);
  for (const q of G.gulls) l.push([q.z + .5, () => {
    const x = q.x - G.cam, y = GY + q.z - q.h, down = q.st === 'dive' && q.t < 22; shadow(x, GY + q.z, clamp(13 - q.h * .06, 5, 12));
    if (q.carry) drawThing(g, q.carry, x + q.face * 12, y + 13);
    putGull(g, x, y, q.face, down ? 2 : [-1, 0, 1, 0][Math.floor(q.t / (q.huff ? 3 : 5)) % 4], down ? .5 : q.st === 'in' ? 0 : -.3);
    if (q.st === 'in' && q.t > 55 && q.t % 12 < 8) text(g, '!', x, y - 28, '#ff6060', { al: 'c', k: 2 });
  }]);
  l.sort((a, b) => a[0] - b[0]).forEach(q => q[1]());
  G.fx.forEach(drawFx);
  if (s.fog) { drawFog(g, G.t, G.cam); const k = G.t % 620; if (k < 24) { g.fillStyle = `rgba(255,170,150,${.2 * (1 - k / 24)})`; g.fillRect(0, 0, W, H); } } // fog and slow far-off lightning
  if (s.rain) for (let i = 0; i < 46; i++) { const x = ((i * 97 + G.t * 2.2 - G.cam * .6) % (W + 20) + W + 20) % (W + 20), y = (i * 61 + G.t * 7.5) % H; line(g, [[x, y], [x - 1.6, y + 9]], .45, 'rgba(176,184,236,.6)'); if (i % 4 === 0) { g.strokeStyle = 'rgba(190,190,236,.5)'; g.lineWidth = .4; g.beginPath(); const k = G.t % 8; g.ellipse((i * 53 + (G.t >> 3) * 71) % W, 162 + (i * 29 + (G.t >> 3) * 17) % 50, 1 + k * .5, .4 + k * .2, 0, 0, 7); g.stroke(); } }
  g.restore();
}
function dim(a) { g.fillStyle = `rgba(16,6,36,${a})`; g.fillRect(0, 0, W, H); }
function logo(y) {
  const c = ['#fffbe0', '#ffe878', '#ffb830', '#f07028', '#c03058'];
  for (const [s, k, dy] of [["There's nae bus", 4, 0], ['yam marra', 6, 36]]) { text(g, s, W / 2 + 2, y + dy + 3, '#3c1468', { k, al: 'c', out: '#150a26' }); text(g, s, W / 2, y + dy, c, { k, al: 'c' }); }
}
function draw() {
  const blink = G.t % 50 < 34, press = isTouch() ? 'Tap' : 'Press Enter or J';
  if (G.mode === 'title') {
    drawPlace(g, 'high', 1720, 200 + (G.t * .35) % 1000, G.t); dim(.28);
    const bx = (G.t * 1.6) % 900 - 170; drawBus(g, bx, 212, true, 'SORRY MARRA'); // the one that got away
    if (bx > 60) HK.forEach((h, i) => putFigure(g, h, 'run' + (Math.floor(G.t / 2.5) + i * 4) % STEPS, bx - 54 - i * 46, 210, 1));
    logo(13);
    const rh = ROW(), big = rh > 13; titleRows().forEach((q, i) => { const on = G.menu === q, s = q === 2 ? 'Level: ' + LEVELS[G.level][0] : q ? '2 players' : big ? 'Start' : '1 player'; if (on || big) R(g, W / 2 - (big ? 76 : 58), 102 + i * rh, big ? 152 : 116, rh - (big ? 3 : 1), on ? '#7038a0' : '#2a1248'); text(g, s, W / 2, 105 + i * rh, on ? '#ffe878' : '#fff', { al: 'c', k: big ? 2 : 1 }); });
    if (hi) text(g, 'Best ' + money(hi), W - 8, 146, '#c8f0f0', { al: 'r' });
  } else if (G.mode === 'select') {
    drawPlace(g, 'depot', 2000, 120, G.t); dim(.35); text(g, "Who's missed t'bus?", W / 2, 9, ['#fff4a0', '#f8a030'], { k: 2, al: 'c' });
    HK.forEach((id, i) => {
      const x = 14 + i * 121, h = HEROES[id], sel = []; for (let p = 0; p < G.players; p++) if (G.pick[p] === i) sel.push(p); const on = sel.length;
      R(g, x - 2, 30, 118, 172, on ? (sel[0] ? '#50e0d8' : '#ffd040') : '#150a26'); R(g, x, 32, 114, 168, on ? '#7038a0' : '#342050');
      shadow(x + 57, 122, 24); const done = sel.some(p => G.ok[p]); g.globalAlpha = on ? 1 : .6;
      putFigure(g, id, done ? 'win' : on ? 'idle' + [0, 1, 2, 1][Math.floor(G.t / 9) % 4] : 'stand', x + 57, 122, 1); g.globalAlpha = 1;
      text(g, h.name, x + 57, 134, '#fff', { al: 'c', k: 2 }); text(g, h.job, x + 57, 153, '#f4e8c8', { al: 'c' });
      ['Power', 'Speed', 'Health'].forEach((s, j) => { text(g, s, x + 8, 166 + j * 11, '#c8b0e8'); for (let q = 0; q < 5; q++) R(g, x + 54 + q * 11, 167 + j * 11, 9, 5, q < h.bars[j] ? '#ffd040' : '#241040'); });
      sel.forEach(p => text(g, 'P' + (p + 1), x + 6 + p * 88, 37, p ? '#50e0d8' : '#ffd040', { k: 1 }));
    });
  } else if (G.mode === 'card') {
    const s = STAGES[G.stage]; scene(); dim(.72); R(g, 0, 50, W, 34, '#f4e8c8'); R(g, 0, 52, W, 30, '#7038a0');
    text(g, s.name, 24, 60, ['#fffbe0', '#ffd860', '#f8a030'], { k: 2 }); text(g, s.time, W - 24, 60, '#ffd040', { k: 2, al: 'r' });
    s.say.forEach((t, i) => { if (G.mt > 20 + i * 45) text(g, t, 24, 102 + i * 16, '#fff'); }); if (blink && G.mt > 60) text(g, press, W - 24, 194, '#50e0d8', { al: 'r' });
  } else if (G.mode === 'end') {
    const sky = place('end', 1); drawEnd(G.mt);
  } else {
    scene(); hud();
    if (G.paused) { dim(.6); text(g, 'Hod on', W / 2, 80, ['#fff4a0', '#f8a030'], { k: 3, al: 'c' }); text(g, press + ' to gan on', W / 2, 116, '#fff', { al: 'c' }); }
    if (G.mode === 'clear') { R(g, 0, 58, W, 26, '#7038a0'); R(g, 0, 58, W, 2, '#f4e8c8'); R(g, 0, 82, W, 2, '#f4e8c8'); text(g, STAGES[G.stage].done, W / 2, 64, ['#fffbe0', '#ffd860', '#f8a030'], { k: 2, al: 'c' }); G.ps.forEach((p, i) => { if (p.st !== 'out') text(g, p.hero.name + ' health bonus ' + money(p.bonus || 0), W / 2, 92 + i * 13, '#fff', { al: 'c' }); }); }
    if (G.mode === 'bus' && G.mt > 165) { dim(Math.min(.5, (G.mt - 165) / 50)); logo(46); if (blink && G.mt > 220) text(g, press, W / 2, 150, '#50e0d8', { al: 'c' }); }
    if (G.mode === 'continue') { dim(.72); text(g, 'Gan on, marra?', W / 2, 66, ['#fff4a0', '#f8a030'], { k: 3, al: 'c' }); text(g, String(Math.max(0, 9 - Math.floor(G.mt / 62))), W / 2, 100, '#fff', { k: 4, al: 'c' }); text(g, press + '. ' + G.credits + ' left', W / 2, 142, '#50e0d8', { al: 'c' }); }
    if (G.mode === 'over') { dim(.8); text(g, 'Nae bus. Nae luck.', W / 2, 82, ['#ffc0c0', '#e83050'], { k: 3, al: 'c' }); G.ps.forEach((p, i) => text(g, p.hero.name + '  ' + money(p.score), W / 2, 124 + i * 13, '#fff', { al: 'c' })); text(g, 'Best  ' + money(hi), W / 2, 156, '#c8f0f0', { al: 'c' }); }
  }
}
PLACES.end = () => { const sky = mkLayer(W, H), q = sky.getContext('2d'); skyFade(q, W, 160, ['#285098', '#7880b8', '#f0a0a0', '#ffe0a0']); clouds(q, 4, '255,220,210', .16); moonGlow(q, 292, 122, 24, '255,244,190'); q.fillStyle = '#fff8d0'; disc(q, 292, 122, 20); const r = seeded(3); { const p = [[0, 170]]; for (let i = 0; i <= W; i += 2) p.push([i, 128 + Math.sin(i / 30) * 8 + Math.sin(i / 11) * 2]); p.push([W, 170]); poly(q, p, down(q, 110, 70, '#5c7c78')); } { const x = 34, I = '#3c3050'; for (const [a, b] of [[1, 11.5], [19, 8.5], [19, 55]]) line(q, [[x + a, 78], [x + b, 144]], 1.8, I); for (let j = 0; j < 50; j += 10) R(q, x + 1, 80 + j, 18, 1, I); for (const cx of [x + 5, x + 17]) { const p = []; for (let a = 0; a < 6.4; a += .2) p.push([cx + Math.cos(a) * 7, 74 + Math.sin(a) * 7]); line(q, p, 1.2, I); for (let a = 0; a < 6.28; a += .785) line(q, [[cx, 74], [cx + Math.cos(a) * 7, 74 + Math.sin(a) * 7]], .5, I); } } // pit head
  for (let i = 0; i < 9; i++) { const x = 6 + i * 44, y = 136; R(q, x, y, 34, 32, i % 2 ? '#c87860' : '#d8a880'); poly(q, [[x - 3, y + 1], [x + 37, y + 1], [x + 20, y - 12], [x + 14, y - 12]], '#704858'); R(q, x + 5, y + 7, 7, 8, '#ffe8a0'); R(q, x + 21, y + 7, 7, 8, '#506890'); R(q, x + 14, y + 18, 7, 14, '#3c5078'); } R(q, 0, 166, W, 50, '#686078'); R(q, 0, 166, W, 4, '#a8a0b0'); for (let i = 0; i < W; i += 60) R(q, i, 196, 32, 3, '#e8dcb8'); return { sky, far: null, street: () => sky }; };
function drawEnd(t) {
  blit(g, place('end', 1).sky, 0, 0); const x = Math.min(118, -160 + t * 1.5); drawBus(g, x, 192 + (x < 118 ? t >> 3 & 1 : 0), true, 'YAM');
  if (x >= 118) G.ps.forEach((p, i) => { putFigure(g, p.id, G.t % 60 < 30 ? 'win' : 'idle0', 300 + i * 40, 206, i ? -1 : 1); });
  text(g, 'Yam at last', W / 2, 16, ['#fffbe0', '#ffd860', '#f07028'], { k: 3, al: 'c' });
  if (t > 190) { text(g, "T'buses are back on. Thoo drove one, marra.", W / 2, 48, '#fff', { al: 'c' }); G.ps.forEach((p, i) => text(g, p.hero.name + '  ' + money(p.score), W / 2, 66 + i * 12, '#ffe878', { al: 'c' })); text(g, 'Best  ' + money(hi), W / 2, 92, '#fff', { al: 'c' }); }
}

/* ---------- running it ---------- */
let prev = 0, acc = 0;
function frame(now) { acc += Math.min(100, now - prev); prev = now; let n = 0; while (acc >= 1000 / 60 && n++ < 6) { update(); acc -= 1000 / 60; } draw(); { const m = G.mode === 'play' && G.paused ? 'paused' : G.mode; if (document.body.dataset.m !== m) { document.body.dataset.m = m; letGoAll(); } } requestAnimationFrame(frame); }

// buttons on the page
const $ = id => document.getElementById(id);
function setMute() { const m = Snd.mute(); $('mute').textContent = m ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', m); }
$('mute').textContent = Snd.muted ? 'Sound off' : 'Sound on';
$('mute').onclick = e => { Snd.wake(); setMute(); e.currentTarget.blur(); };
$('pause').onclick = e => { pause(); e.currentTarget.blur(); };
$('full').onclick = e => { e.currentTarget.blur(); const el = $('cab'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen().then(() => isTouch() && screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => { }); };
if (!document.documentElement.requestFullscreen) $('full').hidden = true;
cv.addEventListener('pointerdown', () => { Snd.wake(); window.focus(); });
$('cab').addEventListener('click', e => { if (e.target.closest('button')) return; const b = cv.getBoundingClientRect(); tap = { x: (e.clientX - b.left) / b.width * W, y: (e.clientY - b.top) / b.height * H }; if (tap.y < 0 || tap.y > H) tap = null; });
for (const n of ['touchend', 'click']) document.addEventListener(n, () => Snd.wake(), { passive: true }); // iPhones only let sound start as a finger lifts

/* ---------- phones and tablets ---------- */
const btns = document.querySelector('.btns'), btnsHome = btns.nextElementSibling;
function setTouch(on) { if (isTouch() === on) return; document.body.classList.toggle('touch', on); on ? $('cab').insertBefore(btns, $('turn')) : $('info').insertBefore(btns, btnsHome); }
if (matchMedia('(pointer:coarse)').matches) setTouch(true);
addEventListener('touchstart', () => setTouch(true), { passive: true });
addEventListener('keydown', e => { if (gameKeys.has(e.code)) setTouch(false); });
// the stick comes to wherever the left thumb lands
const left = $('left'), right = $('right'), stick = $('stick'), nub = $('nub'); let thumb = null, ox = 0, oy = 0;
function steer(e) {
  const R0 = stick.offsetWidth / 2, x = (e.clientX - ox) / R0, y = (e.clientY - oy) / R0, m = Math.hypot(x, y), c = Math.min(1, m) / (m || 1);
  nub.style.transform = `translate(${x * c * R0 * .55}px,${y * c * R0 * .55}px)`; touch.l = x < -.28; touch.r = x > .28; touch.u = y < -.36; touch.d = y > .36;
  touch.run = Math.abs(x) > 1.25; stick.classList.toggle('run', touch.run);
}
function centre() { thumb = null; stick.style.transform = nub.style.transform = ''; stick.classList.remove('run'); touch.l = touch.r = touch.u = touch.d = touch.run = 0; }
left.addEventListener('pointerdown', e => {
  if (thumb !== null) return; e.preventDefault(); Snd.wake(); thumb = e.pointerId; try { left.setPointerCapture(thumb); } catch (q) { }
  stick.style.transform = ''; const b = stick.getBoundingClientRect(), z = left.getBoundingClientRect(), h = b.width / 2; ox = clamp(e.clientX, z.left + h, Math.max(z.left + h, z.right - h)); oy = clamp(e.clientY, z.top + h, Math.max(z.top + h, z.bottom - h));
  stick.style.transform = `translate(${ox - b.left - h}px,${oy - b.top - h}px)`; steer(e);
});
left.addEventListener('pointermove', e => { if (e.pointerId === thumb) steer(e); });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) left.addEventListener(n, e => { if (e.pointerId === thumb) centre(); });
// the right thumb gets the nearest button, and can roll from one to the next
const acts = [...document.querySelectorAll('[data-b]')], held = new Map();
function nearest3(e) { let best = null, d = 44; for (const b of acts) { const r = b.getBoundingClientRect(), q = Math.hypot(Math.max(0, Math.abs(e.clientX - r.left - r.width / 2) - (r.width - r.height) / 2), e.clientY - r.top - r.height / 2) - r.height / 2; if (q < d) { d = q; best = b; } } return best; }
function press(id, b) {
  if (held.get(id) === b) return; b ? held.set(id, b) : held.delete(id); if (b) tapped[b.dataset.b] = 1;
  for (const q of acts) { const on = [...held.values()].includes(q); touch[q.dataset.b] = on ? 1 : 0; q.classList.toggle('on', on); }
}
right.addEventListener('pointerdown', e => { e.preventDefault(); Snd.wake(); try { right.setPointerCapture(e.pointerId); } catch (q) { } press(e.pointerId, nearest3(e)); });
right.addEventListener('pointermove', e => { if (held.has(e.pointerId)) { const b = nearest3(e); if (b) press(e.pointerId, b); } });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) right.addEventListener(n, e => press(e.pointerId, null));
for (const n of ['touchstart', 'touchmove']) $('pad').addEventListener(n, e => e.preventDefault(), { passive: false }); // no zooming or scrolling under the thumbs
document.addEventListener('gesturestart', e => e.preventDefault());
function letGoAll() { centre(); for (const id of [...held.keys()]) press(id, null); }
matchMedia('(orientation:portrait)').addEventListener('change', () => { letGoAll(); if (G.mode === 'play') G.paused = true; });
document.addEventListener('contextmenu', e => { if (e.target.closest('#cab')) e.preventDefault(); });
requestAnimationFrame(t => { prev = t; frame(t); });
