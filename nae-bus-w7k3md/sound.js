'use strict';
// All music and effects are made live with the Web Audio API: there are no sound files.
const Snd = (() => {
  let ac, out, mus, fx, noise, echo, song = null, wanted = null, step = 0, next = 0, muted = false;
  try { muted = localStorage.getItem('lbh-mute') === '1'; } catch (e) { }

  function wake() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC(); out = ac.createGain(); out.gain.value = muted ? 0 : .8;
      const cp = ac.createDynamicsCompressor(); out.connect(cp); cp.connect(ac.destination);
      mus = ac.createGain(); mus.gain.value = .42; mus.connect(out); fx = ac.createGain(); fx.gain.value = .8; fx.connect(out);
      echo = ac.createDelay(1); echo.delayTime.value = .27; const fb = ac.createGain(); fb.gain.value = .32; echo.connect(fb); fb.connect(echo); echo.connect(mus);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      setInterval(tick, 30);
      if (wanted) music(wanted);
    }
    if (ac.state !== 'running' && !document.hidden) ac.resume().catch(() => { });
  }
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  function osc(type, f0, f1, t, len, vol, dest, cut) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); let n = o;
    if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 7; f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(cut * .2, t + len); o.connect(f); n = f; }
    n.connect(g); g.connect(dest); o.start(t); o.stop(t + len + .02); return g;
  }
  function hiss(type, f, t, len, vol, dest, q = 1) {
    const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); s.connect(b); b.connect(g); g.connect(dest); s.start(t, Math.random() * .5); s.stop(t + len + .02);
  }

  // Original tunes. Numbers are semitones above the root, '.' rests; one character group per sixteenth.
  const S = s => s.trim().split(/\s+/).map(x => x === '.' ? null : +x);
  const SONGS = {
    title: { bpm: 104, root: 38, prog: [0, 0, 5, 3], bass: S('0 . . 0 . . 12 . 0 . 10 . 7 . 5 .'), kick: 'x.....x...x.....', snare: '....x.......x..x', hat: 'x.x.x.xxx.x.x.x.', chord: [0, 3, 7, 10], stab: '...x......x.....', lead: [S('. . 12 . 15 . . 14 . . 12 . 7 . . .'), S('. . 10 . 12 . . 7 . . . . 3 . 5 .'), S('. . 12 . 15 . . 17 . . 15 . 12 . . .'), S('10 . . 9 . . 7 . . . . . . . . .')] },
    high: { bpm: 122, root: 33, prog: [0, 0, -4, -2, 0, 0, 3, -2], bass: S('0 . 12 0 . 0 10 . 0 . 12 . 7 10 . 3'), kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...xx', chord: [0, 3, 7, 10], stab: 'x..x..x.....x...', lead: [S('24 . . 22 . . 19 . . . 22 . 24 . 27 .'), S('26 . . . 22 . . . 19 . . . . . . .'), S('24 . 24 . 27 . . 29 . . 27 . 24 . . .'), S('22 . . 19 . . 17 . 19 . . . . . . .')] },
    pier: { bpm: 128, root: 36, prog: [0, 5, 0, -2, 0, 5, 7, 0], bass: S('0 . . 7 . . 12 . 0 . 7 . 12 . 10 .'), kick: 'x..x..x...x.x...', snare: '....x..x....x...', hat: 'x.xxx.xxx.xxx.xx', chord: [0, 4, 7, 9], stab: '..x...x...x...x.', lead: [S('24 . 28 . 31 . 33 . 31 . 28 . 24 . . .'), S('26 . 28 . 26 . 24 . 21 . . . . . . .'), S('24 . 28 . 31 . 33 . 36 . 33 . 31 . . .'), S('28 . 26 . 24 . 21 . 24 . . . . . . .')] },
    depot: { bpm: 134, root: 31, prog: [0, 0, 1, 1, 0, 0, 3, 1], bass: S('0 0 . 0 12 . 0 . 0 0 . 13 . 12 7 .'), kick: 'x..x..x.x..x..x.', snare: '....x.......x.x.', hat: 'xxxxxxxxxxxxxxxx', chord: [0, 3, 7, 13], stab: 'x.....x.....x...', lead: [S('24 . . . . . 25 . . . 24 . 19 . . .'), S('. . 27 . . 25 . . 24 . . . . . . .'), S('24 . 24 . 25 . 27 . 31 . . 30 . . 27 .'), S('25 . . . 24 . . . . . . . . . . .')] },
    low: { bpm: 112, root: 35, prog: [0, 3, 5, 3, 0, 3, -2, 0], bass: S('0 . 0 . 12 . . 10 . 0 . 7 . 10 12 .'), kick: 'x..x..x.x..x....', snare: '....x.......x...', hat: 'x.xxx.x.x.xxx.x.', chord: [0, 3, 7, 10], stab: '..x..x....x.....', lead: [S('24 . 22 . 19 . . 22 . . 24 . . . 27 .'), S('29 . . 27 . . 24 . 22 . . . 19 . . .'), S('24 . 22 . 19 . . 17 . . 19 . . . 22 .'), S('19 . . 15 . . 17 . 12 . . . . . . .')] },
    green: { bpm: 116, root: 40, prog: [0, 3, -2, 5, 0, 3, -4, -2], bass: S('0 . . 0 . 7 . . 10 . . 12 . 7 . 3'), kick: 'x.....x.x.....x.', snare: '....x..x....x...', hat: 'x.x.x.x.x.x.x.xx', chord: [0, 3, 7, 14], stab: '....x..x......x.', lead: [S('. . 19 . 22 . 24 . . . 22 . 19 . . .'), S('17 . . 19 . . 15 . . . . . 12 . . .'), S('. . 19 . 22 . 26 . . . 24 . 22 . 19 .'), S('17 . 15 . 12 . . . 10 . . . 12 . . .')] },
    moor: { bpm: 108, root: 29, prog: [0, 0, 1, 0, 0, 6, 1, -1], bass: S('0 . . . 0 . 13 . . . 12 . 6 . 1 .'), kick: 'x..x......x.x...', snare: '....x.......x..x', hat: 'x...x.x.x...x.xx', chord: [0, 3, 6, 13], stab: 'x.........x.....', lead: [S('24 . . . . . 25 . . . . . 30 . . .'), S('. . . . 27 . . 25 . . 24 . . . . .'), S('31 . . 30 . . 25 . . . 24 . . . 18 .'), S('. . . . 19 . . . 18 . . . . . . .')] },
    boss: { bpm: 146, root: 33, prog: [0, 0, 1, 0, 0, 3, 1, -1], bass: S('0 0 12 0 0 11 0 10 0 0 12 0 7 6 5 3'), kick: 'x.x...x.x.x...x.', snare: '....x..x....x..x', hat: 'x.xxx.xxx.xxx.xx', chord: [0, 3, 6, 10], stab: 'x...x..x..x.....', lead: [S('24 . 25 . 24 . 22 . 24 . . 27 . . 30 .'), S('29 . . 27 . . 25 . 24 . . . . . . .'), S('31 . 30 . 27 . 24 . 25 . . . 27 . . .'), S('24 . . . 18 . . . 24 . . . . . . .')] },
    end: { bpm: 96, root: 41, prog: [0, -3, 5, 7], bass: S('0 . . . 7 . . . 12 . . . 7 . . .'), kick: 'x.......x.x.....', snare: '....x.......x...', hat: '..x...x...x...x.', chord: [0, 4, 7, 11], stab: 'x.......x.......', lead: [S('19 . . . 16 . 19 . 24 . . . . . . .'), S('23 . . 19 . . 16 . 14 . . . . . . .'), S('21 . . . 24 . 21 . 28 . . . 26 . . .'), S('24 . . . . . . . . . . . . . . .')] }
  };
  function tick() {
    if (!song || ac.state !== 'running') return;
    if (next < ac.currentTime - .2) next = ac.currentTime + .05;
    while (next < ac.currentTime + .14) { play(song, step, next); next += 60 / song.bpm / 4; step++; }
  }
  function play(s, n, t) {
    const i = n % 16, bar = Math.floor(n / 16), base = s.root + s.prog[bar % s.prog.length], sec = Math.floor(bar / 4) % 4, d = 60 / s.bpm / 4;
    if (s.kick[i] === 'x') osc('sine', 150, 42, t, .17, 1, mus);
    if (s.snare[i] === 'x') { hiss('bandpass', 1900, t, .15, .75, mus, .7); osc('triangle', 210, 120, t, .09, .4, mus); }
    if (s.hat[i] === 'x') hiss('highpass', 8200, t, i % 4 === 2 ? .09 : .035, .22, mus);
    const b = s.bass[i]; if (b !== null) { osc('sawtooth', hz(base + b), hz(base + b), t, d * 1.7, .4, mus, 1300); osc('square', hz(base + b), hz(base + b), t, d * 1.4, .13, mus); }
    if (s.stab[i] === 'x' && sec !== 0) for (const c of s.chord) { const g = osc('sawtooth', hz(base + 24 + c), hz(base + 24 + c), t, d * 2.2, .06, mus, 3200); g.connect(echo); }
    if (sec !== 2 && (sec > 0 || song === SONGS.boss)) { const l = s.lead[bar % 4][i]; if (l !== null) { const f = hz(s.root + 12 + l); osc('square', f, f, t, d * 2.8, .11, mus, 4200).connect(echo); osc('square', f * 1.006, f * 1.006, t, d * 2.4, .07, mus, 4200); } }
  }
  function music(name) { wanted = name; if (!ac) return; const s = SONGS[name] || null; if (s === song) return; song = s; step = 0; next = ac.currentTime + .06; }

  const FX = {
    whoosh: t => hiss('bandpass', 900, t, .1, .2, fx, 1.4),
    hit: t => { hiss('lowpass', 1500, t, .09, .9, fx); osc('square', 190, 60, t, .08, .35, fx); },
    heavy: t => { hiss('lowpass', 1000, t, .2, 1.1, fx); osc('sawtooth', 150, 35, t, .2, .6, fx); },
    clang: t => { osc('square', 1250, 1190, t, .22, .14, fx); osc('triangle', 1830, 1800, t, .3, .2, fx); hiss('highpass', 3000, t, .06, .4, fx); },
    thud: t => { osc('sine', 110, 38, t, .18, .8, fx); hiss('lowpass', 500, t, .12, .5, fx); },
    smash: t => { hiss('bandpass', 2500, t, .22, .8, fx, .6); osc('square', 320, 70, t, .15, .3, fx); },
    jump: t => osc('square', 210, 480, t, .12, .13, fx),
    grab: t => osc('square', 130, 210, t, .08, .22, fx),
    eat: t => [0, 4, 7, 12].forEach((n, i) => osc('square', hz(72 + n), hz(72 + n), t + i * .055, .1, .16, fx)),
    cash: t => { osc('square', hz(83), hz(83), t, .07, .15, fx); osc('square', hz(88), hz(88), t + .07, .22, .15, fx); },
    move: t => osc('square', 440, 440, t, .04, .14, fx),
    ok: t => { osc('square', 523, 523, t, .06, .18, fx); osc('square', 784, 784, t + .06, .16, .18, fx); },
    special: t => { osc('sawtooth', 120, 900, t, .32, .3, fx, 3000); hiss('bandpass', 1400, t, .35, .5, fx, .6); },
    ko: t => { osc('sawtooth', 380, 70, t, .35, .3, fx, 2200); osc('square', 300, 60, t, .3, .14, fx); },
    go: t => { osc('square', 880, 880, t, .07, .14, fx); osc('square', 880, 880, t + .13, .07, .14, fx); },
    skree: t => { for (const [o, f] of [[0, 1500], [.13, 1700], [.25, 1550], [.36, 1350]]) osc('sawtooth', f, f * .62, t + o, .12, .13, fx, 5200); },
    horn: t => { for (const o of [0, .22]) for (const f of [311, 392]) osc('sawtooth', f, f * .99, t + o, .2, .2, fx, 1900); }
  };
  return {
    wake, music,
    fx(n) { if (ac && ac.state === 'running' && FX[n]) FX[n](ac.currentTime); },
    mute() { muted = !muted; if (out) out.gain.value = muted ? 0 : .8; try { localStorage.setItem('lbh-mute', muted ? '1' : '0'); } catch (e) { } return muted; },
    get muted() { return muted; },
    sleep(on) { if (ac) on ? ac.suspend().catch(() => { }) : ac.resume().catch(() => { }); }
  };
})();
