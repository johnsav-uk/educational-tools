// Every equation a Combined Science (8464) student uses, with what they must
// recall and what is printed on the Physics equation sheet. Each equation can
// make endless calculation questions: gen() makes a consistent set of values
// in SI units, one is hidden, and solve[] finds it from the others.
// Triple-only equations (pressure, moments, transformers, F = mΔv/Δt,
// pV = constant, atom economy, percentage yield) are deliberately absent.

const r = (lo, hi, step = 1) => lo + step * Math.floor(Math.random() * (Math.floor((hi - lo) / step) + 1));
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

// v: symbol -> { name, unit, alt: [{unit, f}] where shown value = SI / f }
export const EQUATIONS = [
  // ---------- Physics: recall ----------
  { id: 'weight', unit: 'P09', words: 'weight = mass × gravitational field strength', show: 'W = m g', recall: true,
    v: { W: { name: 'weight', unit: 'N' }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, g: { name: 'gravitational field strength', unit: 'N/kg' } },
    gen: () => { const m = r(2, 950) / 10, g = pick([9.8, 9.8, 9.8, 1.6, 3.7, 24.8]); return { m, g, W: m * g }; },
    solve: { W: (x) => x.m * x.g, m: (x) => x.W / x.g, g: (x) => x.W / x.m },
    steps: { W: 'W = m × g', m: 'm = W ÷ g', g: 'g = W ÷ m' } },
  { id: 'work', unit: 'P09', words: 'work done = force × distance (moved along the line of action of the force)', show: 'W = F s', recall: true,
    v: { W: { name: 'work done', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, F: { name: 'force', unit: 'N' }, s: { name: 'distance', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }, { unit: 'km', f: 1000 }] } },
    gen: () => { const F = r(5, 900, 5), s = r(2, 250) / 10; return { F, s, W: F * s }; },
    solve: { W: (x) => x.F * x.s, F: (x) => x.W / x.s, s: (x) => x.W / x.F },
    steps: { W: 'W = F × s', F: 'F = W ÷ s', s: 's = W ÷ F' } },
  { id: 'spring', unit: 'P10', words: 'force = spring constant × extension', show: 'F = k e', recall: true,
    v: { F: { name: 'force', unit: 'N' }, k: { name: 'spring constant', unit: 'N/m' }, e: { name: 'extension', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }, { unit: 'mm', f: 0.001 }] } },
    gen: () => { const k = r(10, 400, 5), e = r(5, 300) / 1000; return { k, e, F: k * e }; },
    solve: { F: (x) => x.k * x.e, k: (x) => x.F / x.e, e: (x) => x.F / x.k },
    steps: { F: 'F = k × e', k: 'k = F ÷ e', e: 'e = F ÷ k' } },
  { id: 'speed', unit: 'P11', words: 'distance travelled = speed × time', show: 's = v t', recall: true,
    v: { s: { name: 'distance travelled', unit: 'm', alt: [{ unit: 'km', f: 1000 }] }, v: { name: 'speed', unit: 'm/s' }, t: { name: 'time', unit: 's', alt: [{ unit: 'minutes', f: 60 }] } },
    gen: () => { const v = r(5, 400) / 10, t = r(4, 600); return { v, t, s: v * t }; },
    solve: { s: (x) => x.v * x.t, v: (x) => x.s / x.t, t: (x) => x.s / x.v },
    steps: { s: 's = v × t', v: 'v = s ÷ t', t: 't = s ÷ v' } },
  { id: 'accel', unit: 'P11', words: 'acceleration = change in velocity ÷ time taken', show: 'a = Δv ÷ t', recall: true,
    v: { a: { name: 'acceleration', unit: 'm/s²' }, dv: { name: 'change in velocity', unit: 'm/s' }, t: { name: 'time taken', unit: 's' } },
    gen: () => { const dv = r(2, 60), t = r(2, 40) / 2; return { dv, t, a: dv / t }; },
    solve: { a: (x) => x.dv / x.t, dv: (x) => x.a * x.t, t: (x) => x.dv / x.a },
    steps: { a: 'a = Δv ÷ t', dv: 'Δv = a × t', t: 't = Δv ÷ a' } },
  { id: 'fma', unit: 'P12', words: 'resultant force = mass × acceleration', show: 'F = m a', recall: true,
    v: { F: { name: 'resultant force', unit: 'N', alt: [{ unit: 'kN', f: 1000 }] }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, a: { name: 'acceleration', unit: 'm/s²' } },
    gen: () => { const m = pick([r(1, 99) / 10, r(50, 2000, 10)]), a = r(2, 120) / 10; return { m, a, F: m * a }; },
    solve: { F: (x) => x.m * x.a, m: (x) => x.F / x.a, a: (x) => x.F / x.m },
    steps: { F: 'F = m × a', m: 'm = F ÷ a', a: 'a = F ÷ m' } },
  { id: 'momentum', unit: 'P13', tier: 'H', words: 'momentum = mass × velocity', show: 'p = m v', recall: true,
    v: { p: { name: 'momentum', unit: 'kg m/s' }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, v: { name: 'velocity', unit: 'm/s' } },
    gen: () => { const m = pick([r(1, 99) / 10, r(50, 1500, 10)]), v = r(5, 300) / 10; return { m, v, p: m * v }; },
    solve: { p: (x) => x.m * x.v, m: (x) => x.p / x.v, v: (x) => x.p / x.m },
    steps: { p: 'p = m × v', m: 'm = p ÷ v', v: 'v = p ÷ m' } },
  { id: 'ke', unit: 'P01', words: 'kinetic energy = 0.5 × mass × (speed)²', show: 'Eₖ = ½ m v²', recall: true,
    v: { Ek: { name: 'kinetic energy', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, v: { name: 'speed', unit: 'm/s' } },
    gen: () => { const m = pick([r(1, 99) / 10, r(40, 1500, 10)]), v = r(1, 30); return { m, v, Ek: 0.5 * m * v * v }; },
    solve: { Ek: (x) => 0.5 * x.m * x.v ** 2, m: (x) => (2 * x.Ek) / x.v ** 2, v: (x) => Math.sqrt((2 * x.Ek) / x.m) },
    steps: { Ek: 'Eₖ = 0.5 × m × v²', m: 'm = 2 × Eₖ ÷ v²', v: 'v = √(2 × Eₖ ÷ m)' } },
  { id: 'gpe', unit: 'P01', words: 'gravitational potential energy = mass × gravitational field strength × height', show: 'Eₚ = m g h', recall: true,
    v: { Ep: { name: 'gravitational potential energy', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, g: { name: 'gravitational field strength', unit: 'N/kg' }, h: { name: 'height', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }] } },
    gen: () => { const m = r(2, 900) / 10, h = r(5, 400) / 10; return { m, g: 9.8, h, Ep: m * 9.8 * h }; },
    fixed: ['g'],
    solve: { Ep: (x) => x.m * x.g * x.h, m: (x) => x.Ep / (x.g * x.h), h: (x) => x.Ep / (x.m * x.g) },
    steps: { Ep: 'Eₚ = m × g × h', m: 'm = Eₚ ÷ (g × h)', h: 'h = Eₚ ÷ (m × g)' } },
  { id: 'powerE', unit: 'P02', words: 'power = energy transferred ÷ time', show: 'P = E ÷ t', recall: true,
    v: { P: { name: 'power', unit: 'W', alt: [{ unit: 'kW', f: 1000 }] }, E: { name: 'energy transferred', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, t: { name: 'time', unit: 's', alt: [{ unit: 'minutes', f: 60 }] } },
    gen: () => { const P = r(20, 3000, 10), t = r(10, 600, 5); return { P, t, E: P * t }; },
    solve: { P: (x) => x.E / x.t, E: (x) => x.P * x.t, t: (x) => x.E / x.P },
    steps: { P: 'P = E ÷ t', E: 'E = P × t', t: 't = E ÷ P' } },
  { id: 'powerW', unit: 'P02', words: 'power = work done ÷ time', show: 'P = W ÷ t', recall: true,
    v: { P: { name: 'power', unit: 'W' }, W: { name: 'work done', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, t: { name: 'time', unit: 's' } },
    gen: () => { const P = r(10, 1500, 5), t = r(2, 120); return { P, t, W: P * t }; },
    solve: { P: (x) => x.W / x.t, W: (x) => x.P * x.t, t: (x) => x.W / x.P },
    steps: { P: 'P = W ÷ t', W: 'W = P × t', t: 't = W ÷ P' } },
  { id: 'efficiency', unit: 'P02', words: 'efficiency = useful output energy transfer ÷ total input energy transfer', show: 'efficiency = useful output ÷ total input', recall: true,
    v: { eff: { name: 'efficiency', unit: '%' }, Eu: { name: 'useful output energy', unit: 'J' }, Et: { name: 'total input energy', unit: 'J' } },
    gen: () => { const Et = r(100, 5000, 50), eff = r(10, 95); return { Et, eff, Eu: (Et * eff) / 100 }; },
    solve: { eff: (x) => (100 * x.Eu) / x.Et, Eu: (x) => (x.eff * x.Et) / 100, Et: (x) => (100 * x.Eu) / x.eff },
    steps: { eff: 'efficiency = useful ÷ total, then × 100 for a percentage', Eu: 'useful = (efficiency ÷ 100) × total', Et: 'total = useful ÷ (efficiency ÷ 100)' } },
  { id: 'charge', unit: 'P04', words: 'charge flow = current × time', show: 'Q = I t', recall: true,
    v: { Q: { name: 'charge flow', unit: 'C' }, I: { name: 'current', unit: 'A', alt: [{ unit: 'mA', f: 0.001 }] }, t: { name: 'time', unit: 's', alt: [{ unit: 'minutes', f: 60 }] } },
    gen: () => { const I = r(1, 120) / 10, t = r(5, 600, 5); return { I, t, Q: I * t }; },
    solve: { Q: (x) => x.I * x.t, I: (x) => x.Q / x.t, t: (x) => x.Q / x.I },
    steps: { Q: 'Q = I × t', I: 'I = Q ÷ t', t: 't = Q ÷ I' } },
  { id: 'ohm', unit: 'P04', words: 'potential difference = current × resistance', show: 'V = I R', recall: true,
    v: { V: { name: 'potential difference', unit: 'V' }, I: { name: 'current', unit: 'A', alt: [{ unit: 'mA', f: 0.001 }] }, R: { name: 'resistance', unit: 'Ω', alt: [{ unit: 'kΩ', f: 1000 }] } },
    gen: () => { const I = r(1, 50) / 10, R = r(2, 200); return { I, R, V: I * R }; },
    solve: { V: (x) => x.I * x.R, I: (x) => x.V / x.R, R: (x) => x.V / x.I },
    steps: { V: 'V = I × R', I: 'I = V ÷ R', R: 'R = V ÷ I' } },
  { id: 'powerVI', unit: 'P06', words: 'power = potential difference × current', show: 'P = V I', recall: true,
    v: { P: { name: 'power', unit: 'W', alt: [{ unit: 'kW', f: 1000 }] }, V: { name: 'potential difference', unit: 'V' }, I: { name: 'current', unit: 'A' } },
    gen: () => { const V = pick([1.5, 3, 6, 9, 12, 230]), I = r(1, 130) / 10; return { V, I, P: V * I }; },
    solve: { P: (x) => x.V * x.I, V: (x) => x.P / x.I, I: (x) => x.P / x.V },
    steps: { P: 'P = V × I', V: 'V = P ÷ I', I: 'I = P ÷ V' } },
  { id: 'powerI2R', unit: 'P06', words: 'power = (current)² × resistance', show: 'P = I² R', recall: true,
    v: { P: { name: 'power', unit: 'W' }, I: { name: 'current', unit: 'A' }, R: { name: 'resistance', unit: 'Ω' } },
    gen: () => { const I = r(1, 60) / 10, R = r(2, 120); return { I, R, P: I * I * R }; },
    solve: { P: (x) => x.I ** 2 * x.R, R: (x) => x.P / x.I ** 2, I: (x) => Math.sqrt(x.P / x.R) },
    steps: { P: 'P = I² × R', R: 'R = P ÷ I²', I: 'I = √(P ÷ R)' } },
  { id: 'energyPt', unit: 'P06', words: 'energy transferred = power × time', show: 'E = P t', recall: true,
    v: { E: { name: 'energy transferred', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }, { unit: 'MJ', f: 1e6 }] }, P: { name: 'power', unit: 'W', alt: [{ unit: 'kW', f: 1000 }] }, t: { name: 'time', unit: 's', alt: [{ unit: 'minutes', f: 60 }, { unit: 'hours', f: 3600 }] } },
    gen: () => { const P = r(5, 3000, 5), t = r(10, 1800, 10); return { P, t, E: P * t }; },
    solve: { E: (x) => x.P * x.t, P: (x) => x.E / x.t, t: (x) => x.E / x.P },
    steps: { E: 'E = P × t', P: 'P = E ÷ t', t: 't = E ÷ P' } },
  { id: 'energyQV', unit: 'P06', words: 'energy transferred = charge flow × potential difference', show: 'E = Q V', recall: true,
    v: { E: { name: 'energy transferred', unit: 'J' }, Q: { name: 'charge flow', unit: 'C' }, V: { name: 'potential difference', unit: 'V' } },
    gen: () => { const Q = r(2, 900), V = pick([1.5, 3, 4.5, 6, 9, 12, 230]); return { Q, V, E: Q * V }; },
    solve: { E: (x) => x.Q * x.V, Q: (x) => x.E / x.V, V: (x) => x.E / x.Q },
    steps: { E: 'E = Q × V', Q: 'Q = E ÷ V', V: 'V = E ÷ Q' } },
  { id: 'density', unit: 'P07', words: 'density = mass ÷ volume', show: 'ρ = m ÷ V', recall: true,
    v: { rho: { name: 'density', unit: 'kg/m³' }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, V: { name: 'volume', unit: 'm³' } },
    gen: () => { const rho = pick([920, 1000, 1030, 2700, 7800, 8900, 11300, 19300, 680, 1.2]), V = r(1, 90) / 1000; return { rho, V, m: rho * V }; },
    solve: { rho: (x) => x.m / x.V, m: (x) => x.rho * x.V, V: (x) => x.m / x.rho },
    steps: { rho: 'ρ = m ÷ V', m: 'm = ρ × V', V: 'V = m ÷ ρ' } },
  { id: 'wave', unit: 'P14', words: 'wave speed = frequency × wavelength', show: 'v = f λ', recall: true,
    v: { v: { name: 'wave speed', unit: 'm/s' }, f: { name: 'frequency', unit: 'Hz', alt: [{ unit: 'kHz', f: 1000 }] }, lam: { name: 'wavelength', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }] } },
    gen: () => { const f = r(2, 2000), lam = r(1, 400) / 100; return { f, lam, v: f * lam }; },
    solve: { v: (x) => x.f * x.lam, f: (x) => x.v / x.lam, lam: (x) => x.v / x.f },
    steps: { v: 'v = f × λ', f: 'f = v ÷ λ', lam: 'λ = v ÷ f' } },
  // ---------- Physics: on the equation sheet ----------
  { id: 'epe', unit: 'P10', words: 'elastic potential energy = 0.5 × spring constant × (extension)²', show: 'Eₑ = ½ k e²', recall: false,
    v: { Ee: { name: 'elastic potential energy', unit: 'J' }, k: { name: 'spring constant', unit: 'N/m' }, e: { name: 'extension', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }] } },
    gen: () => { const k = r(10, 500, 5), e = r(1, 40) / 100; return { k, e, Ee: 0.5 * k * e * e }; },
    solve: { Ee: (x) => 0.5 * x.k * x.e ** 2, k: (x) => (2 * x.Ee) / x.e ** 2, e: (x) => Math.sqrt((2 * x.Ee) / x.k) },
    steps: { Ee: 'Eₑ = 0.5 × k × e²', k: 'k = 2 × Eₑ ÷ e²', e: 'e = √(2 × Eₑ ÷ k)' } },
  { id: 'shc', unit: 'P02', words: 'change in thermal energy = mass × specific heat capacity × temperature change', show: 'ΔE = m c Δθ', recall: false,
    v: { E: { name: 'change in thermal energy', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, c: { name: 'specific heat capacity', unit: 'J/kg °C' }, dT: { name: 'temperature change', unit: '°C' } },
    gen: () => { const m = r(1, 50) / 10, c = pick([4200, 900, 390, 450, 2100, 130]), dT = r(2, 60); return { m, c, dT, E: m * c * dT }; },
    solve: { E: (x) => x.m * x.c * x.dT, m: (x) => x.E / (x.c * x.dT), c: (x) => x.E / (x.m * x.dT), dT: (x) => x.E / (x.m * x.c) },
    steps: { E: 'ΔE = m × c × Δθ', m: 'm = ΔE ÷ (c × Δθ)', c: 'c = ΔE ÷ (m × Δθ)', dT: 'Δθ = ΔE ÷ (m × c)' } },
  { id: 'latent', unit: 'P07', words: 'thermal energy for a change of state = mass × specific latent heat', show: 'E = m L', recall: false,
    v: { E: { name: 'energy for the change of state', unit: 'J', alt: [{ unit: 'kJ', f: 1000 }] }, m: { name: 'mass', unit: 'kg', alt: [{ unit: 'g', f: 0.001 }] }, L: { name: 'specific latent heat', unit: 'J/kg' } },
    gen: () => { const m = r(1, 40) / 10, L = pick([334000, 2260000, 200000, 23000]); return { m, L, E: m * L }; },
    solve: { E: (x) => x.m * x.L, m: (x) => x.E / x.L, L: (x) => x.E / x.m },
    steps: { E: 'E = m × L', m: 'm = E ÷ L', L: 'L = E ÷ m' } },
  { id: 'suvat', unit: 'P11', words: '(final velocity)² − (initial velocity)² = 2 × acceleration × distance', show: 'v² − u² = 2 a s', recall: false,
    v: { v: { name: 'final velocity', unit: 'm/s' }, u: { name: 'initial velocity', unit: 'm/s' }, a: { name: 'acceleration', unit: 'm/s²' }, s: { name: 'distance', unit: 'm' } },
    gen: () => { const u = pick([0, 0, r(1, 15)]), a = r(5, 100) / 10, s = r(5, 200); return { u, a, s, v: Math.sqrt(u * u + 2 * a * s) }; },
    solve: { v: (x) => Math.sqrt(x.u ** 2 + 2 * x.a * x.s), a: (x) => (x.v ** 2 - x.u ** 2) / (2 * x.s), s: (x) => (x.v ** 2 - x.u ** 2) / (2 * x.a) },
    steps: { v: 'v = √(u² + 2 × a × s)', a: 'a = (v² − u²) ÷ (2 × s)', s: 's = (v² − u²) ÷ (2 × a)' } },
  { id: 'period', unit: 'P14', words: 'period = 1 ÷ frequency', show: 'T = 1 ÷ f', recall: false,
    v: { T: { name: 'period', unit: 's', alt: [{ unit: 'ms', f: 0.001 }] }, f: { name: 'frequency', unit: 'Hz' } },
    gen: () => { const f = pick([2, 4, 5, 8, 10, 20, 25, 40, 50, 100, 200, 250, 500]); return { f, T: 1 / f }; },
    solve: { T: (x) => 1 / x.f, f: (x) => 1 / x.T },
    steps: { T: 'T = 1 ÷ f', f: 'f = 1 ÷ T' } },
  { id: 'motor', unit: 'P15', tier: 'H', words: 'force = magnetic flux density × current × length', show: 'F = B I l', recall: false,
    v: { F: { name: 'force', unit: 'N' }, B: { name: 'magnetic flux density', unit: 'T' }, I: { name: 'current', unit: 'A' }, l: { name: 'length of conductor', unit: 'm', alt: [{ unit: 'cm', f: 0.01 }] } },
    gen: () => { const B = r(5, 200) / 1000, I = r(1, 80) / 10, l = r(5, 80) / 100; return { B, I, l, F: B * I * l }; },
    solve: { F: (x) => x.B * x.I * x.l, B: (x) => x.F / (x.I * x.l), I: (x) => x.F / (x.B * x.l), l: (x) => x.F / (x.B * x.I) },
    steps: { F: 'F = B × I × l', B: 'B = F ÷ (I × l)', I: 'I = F ÷ (B × l)', l: 'l = F ÷ (B × I)' } },
  // ---------- Chemistry ----------
  { id: 'moles', unit: 'C06', tier: 'H', subject: 'chemistry', words: 'number of moles = mass ÷ relative formula mass', show: 'n = m ÷ Mᵣ', recall: true,
    v: { n: { name: 'number of moles', unit: 'mol' }, m: { name: 'mass', unit: 'g', alt: [{ unit: 'kg', f: 1000 }] }, Mr: { name: 'relative formula mass', unit: '' } },
    gen: () => { const Mr = pick([18, 32, 40, 44, 58.5, 74, 80, 98, 100, 159.5]), n = r(1, 60) / 20; return { Mr, n, m: Mr * n }; },
    solve: { n: (x) => x.m / x.Mr, m: (x) => x.n * x.Mr, Mr: (x) => x.m / x.n },
    steps: { n: 'n = m ÷ Mᵣ', m: 'm = n × Mᵣ', Mr: 'Mᵣ = m ÷ n' } },
  { id: 'conc', unit: 'C05', subject: 'chemistry', words: 'concentration (g/dm³) = mass of solute (g) ÷ volume (dm³)', show: 'concentration = mass ÷ volume', recall: true,
    v: { c: { name: 'concentration', unit: 'g/dm³' }, m: { name: 'mass of solute', unit: 'g' }, V: { name: 'volume of solution', unit: 'dm³', alt: [{ unit: 'cm³', f: 0.001 }] } },
    gen: () => { const V = pick([0.025, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2]), c = r(2, 150) / 2; return { V, c, m: c * V }; },
    solve: { c: (x) => x.m / x.V, m: (x) => x.c * x.V, V: (x) => x.m / x.c },
    steps: { c: 'concentration = mass ÷ volume', m: 'mass = concentration × volume', V: 'volume = mass ÷ concentration' } },
  { id: 'rf', unit: 'C14', subject: 'chemistry', words: 'Rf = distance moved by substance ÷ distance moved by solvent', show: 'Rf = substance distance ÷ solvent distance', recall: true,
    v: { Rf: { name: 'Rf value', unit: '' }, ds: { name: 'distance moved by the substance', unit: 'cm' }, dl: { name: 'distance moved by the solvent', unit: 'cm' } },
    gen: () => { const dl = r(50, 120) / 10, Rf = r(10, 90) / 100; return { dl, Rf, ds: dl * Rf }; },
    solve: { Rf: (x) => x.ds / x.dl, ds: (x) => x.Rf * x.dl, dl: (x) => x.ds / x.Rf },
    steps: { Rf: 'Rf = substance distance ÷ solvent distance', ds: 'substance distance = Rf × solvent distance', dl: 'solvent distance = substance distance ÷ Rf' } },
  { id: 'rate', unit: 'C11', subject: 'chemistry', words: 'mean rate of reaction = quantity of product formed ÷ time taken', show: 'mean rate = quantity ÷ time', recall: true,
    v: { rate: { name: 'mean rate of reaction', unit: 'cm³/s' }, q: { name: 'volume of gas made', unit: 'cm³' }, t: { name: 'time taken', unit: 's', alt: [{ unit: 'minutes', f: 60 }] } },
    gen: () => { const t = r(10, 300, 5), rate = r(1, 50) / 10; return { t, rate, q: rate * t }; },
    solve: { rate: (x) => x.q / x.t, q: (x) => x.rate * x.t, t: (x) => x.q / x.rate },
    steps: { rate: 'mean rate = quantity ÷ time', q: 'quantity = mean rate × time', t: 'time = quantity ÷ mean rate' } },
  // ---------- Biology ----------
  { id: 'mag', unit: 'B01', subject: 'biology', words: 'magnification = size of image ÷ size of real object', show: 'magnification = image size ÷ real size', recall: true,
    v: { M: { name: 'magnification', unit: '×' }, I: { name: 'image size', unit: 'mm' }, A: { name: 'real size', unit: 'mm', alt: [{ unit: 'µm', f: 0.001 }] } },
    gen: () => { const M = pick([40, 100, 200, 400, 1000, 1500, 2000]), A = r(2, 250) / 1000; return { M, A, I: M * A }; },
    solve: { M: (x) => x.I / x.A, I: (x) => x.M * x.A, A: (x) => x.I / x.M },
    steps: { M: 'magnification = image ÷ real', I: 'image = magnification × real', A: 'real = image ÷ magnification' } },
];

// tier: 'F'/'H' (Combined) or three letters for Biology, Chemistry, Physics (separates).
const subjT = (tier, unit) => (tier && tier.length === 3 ? tier['BCP'.indexOf(unit[0])] : tier);
export const forTier = (tier) => EQUATIONS.filter((e) => !e.tier || e.tier === subjT(tier, e.unit));
const subjectOf = (e) => e.subject || 'physics';
export { subjectOf };

// ---------- numbers ----------
export function sig(x, n = 3) {
  if (!Number.isFinite(x) || x === 0) return x;
  return Number(x.toPrecision(n));
}
export function fmt(x) {
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 1e6 || a < 1e-3) {
    const [m, e] = x.toExponential(2).split('e');
    return `${Number(m)} × 10${String(Number(e)).replace('-', '⁻').replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d])}`;
  }
  return String(sig(x, 3)).replace(/\B(?=(\d{3})+(?!\d))(?=[^.]*$)/g, ',');
}

// One calculation question. Values shown are rounded; the answer is worked out
// from the shown values so a student's careful working always matches.
export function makeQuestion(eq, tierKey) {
  const tier = subjT(tierKey, eq.unit);
  const vars = Object.keys(eq.v);
  const solvable = Object.keys(eq.solve);
  const main = vars[0];
  const unknown = tier === 'F' && Math.random() < 0.55 ? main : solvable[Math.floor(Math.random() * solvable.length)];
  const si = eq.gen();
  const given = [];
  const shown = {};
  for (const k of vars) {
    if (k === unknown) continue;
    if (k !== main && !(k in si)) continue;
    let val = sig(si[k], 3);
    let unit = eq.v[k].unit; let f = 1;
    const alts = eq.v[k].alt || [];
    if (alts.length && !(eq.fixed || []).includes(k) && Math.random() < (tier === 'H' ? 0.35 : 0.15)) {
      const a = alts[Math.floor(Math.random() * alts.length)];
      const v2 = sig(si[k] / a.f, 3);
      if (v2 >= 0.01 && v2 < 1000) { val = v2; unit = a.unit; f = a.f; }
    }
    shown[k] = val * f;
    given.push({ k, val, unit, converted: f !== 1, si: val * f });
  }
  const answer = eq.solve[unknown](shown);
  return { eq, unknown, given, answer, unit: eq.v[unknown].unit };
}

// Marks an answer. Returns { ok, hint }.
export function check(q, value) {
  if (!Number.isFinite(value)) return { ok: false, hint: 'Type a number.' };
  const close = (a, b, tol = 0.02) => Math.abs(a - b) <= tol * Math.abs(b) + 1e-12;
  if (close(value, q.answer)) return { ok: true };
  for (const f of [1000, 0.001, 1e6, 1e-6, 60, 1 / 60, 100, 0.01]) {
    if (close(value, q.answer * f, 0.02)) return { ok: false, hint: 'Your method looks right, but check your units. Convert every value to the units in the equation before you substitute.' };
  }
  if (q.eq.id === 'efficiency' && close(value * 100, q.answer)) return { ok: false, hint: 'Nearly. The question asks for a percentage, so multiply by 100.' };
  if (/[√²]/.test(q.eq.steps[q.unknown]) && (close(value, q.answer ** 2) || close(value ** 2, q.answer))) return { ok: false, hint: 'Check the squared or square-root step.' };
  return { ok: false, hint: 'Not quite. Compare your working with the worked answer below.' };
}

export function working(q) {
  const lines = [`Equation: ${q.eq.show}`];
  q.given.filter((g) => g.converted).forEach((g) => lines.push(`Convert ${q.eq.v[g.k].name}: ${fmt(g.val)} ${g.unit} = ${fmt(g.si)} ${q.eq.v[g.k].unit}`));
  if (q.unknown !== Object.keys(q.eq.v)[0]) lines.push(`Rearrange: ${q.eq.steps[q.unknown]}`);
  else lines.push(`Use: ${q.eq.steps[q.unknown]}`);
  lines.push(`Answer: ${fmt(q.answer)} ${q.unit}`.trim());
  return lines;
}
