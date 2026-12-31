// Renders src/audio/files/*.m4a and src/audio/clips.json.
//   node scripts/render-audio.mjs [folder for downloaded sources]
// Engines, sirens, wind, road, pops and signals are synthesised here. Music and the other effects are cut
// from the CC0 recordings listed in SOURCES (see CREDITS.md). Needs ffmpeg, curl and unzip.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100;
const TAU = 2 * Math.PI;
const root = join(import.meta.dirname, '..');
const sourceDir = process.argv[2] ?? join(tmpdir(), 'traffic-swimmers-sources');

const OGA = 'https://opengameart.org/sites/default/files/';
const BSB = 'https://bigsoundbank.com/UPLOAD/mp3/';
const SOURCES = {
  'long_road.ogg': OGA, 'space_city_bpm115_0.ogg': OGA, 'warp_drive_0.mp3': OGA, 'ld47.mp3': OGA, 'elevate_0.ogg': OGA,
  'sfx_breaking_and_falling.zip': OGA,
  '0389.mp3': BSB, '0388.mp3': BSB, '1256.mp3': BSB, '1258.mp3': BSB, '1442.mp3': BSB, '0500.mp3': BSB,
  '2370.mp3': BSB, '0258.mp3': BSB, '0850.mp3': BSB, '0969.mp3': BSB, '2721.mp3': BSB, '2358.mp3': BSB, '0148.mp3': BSB,
};

// ---------- helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (i, n) => ((i % n) + n) % n;
const db = (v) => 10 ** (v / 20);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function biquad(type, freq, q = 0.707, gainDb = 0) {
  const w = (TAU * Math.min(freq, SR * 0.45)) / SR;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = 10 ** (gainDb / 40);
  let b;
  let a = [1 + alpha, -2 * cos, 1 - alpha];
  if (type === 'low') b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'high') b = [(1 + cos) / 2, -1 - cos, (1 + cos) / 2];
  else if (type === 'band') b = [alpha, 0, -alpha];
  else {
    b = [1 + alpha * A, -2 * cos, 1 - alpha * A]; // peak
    a = [1 + alpha / A, -2 * cos, 1 - alpha / A];
  }
  const [b0, b1, b2, a1, a2] = [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
  let z1 = 0;
  let z2 = 0;
  return (x) => {
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  };
}

/** Run `fn` over a periodic input until it settles, then keep one period: the loop has no seam. */
function periodic(length, fn, settle = 0.6) {
  const out = new Float32Array(length);
  const warm = Math.ceil((settle * SR) / length) * length;
  for (let i = 0; i < warm; i++) fn(i % length);
  for (let i = 0; i < length; i++) out[i] = fn(i);
  return out;
}

/** Loudness as heard: rms after a rough ear weighting (less bass, a little more presence). */
function loudness(x, bassCut = 160) {
  const hp = biquad('high', bassCut, 0.6);
  const peak = biquad('peak', 3000, 0.7, 4);
  let e = 0;
  for (const v of x) e += peak(hp(v)) ** 2;
  return 10 * Math.log10(e / x.length + 1e-12);
}

function scale(x, gain) {
  return x.map((v) => v * gain);
}

const peakOf = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Bring to a target loudness, with soft clipping instead of overs. */
function level(x, target, ceiling = 0.8) {
  const g = db(target - loudness(x));
  return x.map((v) => ceiling * Math.tanh((v * g) / ceiling));
}

function fade(x, inS, outS) {
  const a = inS * SR;
  const b = outS * SR;
  return x.map((v, i) => v * Math.sin((Math.min(1, i / a, (x.length - 1 - i) / b) * Math.PI) / 2) ** 2);
}

function filter(x, ...filters) {
  return x.map((v) => filters.reduce((y, f) => f(y), v));
}

// ---------- engines ----------
// Each cylinder sends a pressure pulse into its bank's pipe. The order and spacing of the pulses,
// unequal pipes and the resonances of the exhaust make the character of the engine.
const EVEN = (n) => Array.from({ length: n }, (_, i) => i / n);
const CROSS_V8 = [0, 1, 0, 0, 1, 0, 1, 1]; // L R L L R L R R: the V8 burble
const alternate = (n) => Array.from({ length: n }, (_, i) => i % 2);

const ENGINES = {
  // rough: cylinder differences, split: how far the banks differ, pipe: metres,
  // peaks: [Hz, Q, dB], cut: Hz low-pass on gas, rasp: saturation, noise: exhaust hiss
  gti: { redline: 6800, banks: [0, 0, 0, 0], rough: 0.16, split: 0, pipe: 2.6, peaks: [[190, 1.4, 7], [620, 1.6, 5], [1500, 1.5, 3]], cut: 3400, rasp: 1.5, noise: 0.5, intake: 0.5, turbo: 0.05 },
  m3e46: { redline: 8000, banks: alternate(6), rough: 0.12, split: 0.18, pipe: 2.1, peaks: [[260, 1.3, 5], [900, 1.4, 6], [2300, 1.4, 8]], cut: 6500, rasp: 2.6, noise: 0.4, intake: 0.9, turbo: 0 },
  m3gtr: { redline: 8000, banks: alternate(8), rough: 0.2, split: 0.2, pipe: 1.3, peaks: [[330, 1.2, 6], [1150, 1.4, 7], [2900, 1.3, 6]], cut: 8000, rasp: 3, noise: 0.5, intake: 0.7, turbo: 0, whine: 0.14 },
  m4: { redline: 7200, banks: alternate(6), rough: 0.18, split: 0.3, pipe: 2.8, peaks: [[150, 1.2, 7], [480, 1.4, 6], [1300, 1.4, 4]], cut: 4200, rasp: 2.4, noise: 0.5, intake: 0.4, turbo: 0.04 },
  p911: { redline: 9000, banks: alternate(6), rough: 0.14, split: 0.45, pipe: 1.1, peaks: [[300, 1.3, 5], [1050, 1.6, 7], [3100, 1.4, 6]], cut: 8000, rasp: 2.2, noise: 0.45, intake: 1, turbo: 0 },
  r34: { redline: 8000, banks: alternate(6), rough: 0.12, split: 0.1, pipe: 2.9, peaks: [[210, 1.3, 7], [700, 1.6, 7], [1700, 1.5, 3]], cut: 4600, rasp: 1.9, noise: 0.5, intake: 0.8, turbo: 0.06 },
  gtr: { redline: 7100, banks: alternate(6), rough: 0.24, split: 0.25, pipe: 2.3, peaks: [[170, 1.2, 6], [560, 1.3, 7], [1900, 1.4, 5]], cut: 4800, rasp: 2.6, noise: 0.7, intake: 0.5, turbo: 0.06 },
  supra: { redline: 7400, banks: EVEN(6).map(() => 0), rough: 0.14, split: 0, pipe: 3.2, peaks: [[140, 1.3, 7], [420, 1.6, 7], [1150, 1.5, 5]], cut: 4200, rasp: 2, noise: 0.55, intake: 0.5, turbo: 0.09 },
  rs6: { redline: 6800, banks: CROSS_V8, rough: 0.16, split: 0.85, pipe: 2.7, peaks: [[120, 1.2, 7], [390, 1.4, 6], [1100, 1.3, 4]], cut: 3600, rasp: 2, noise: 0.45, intake: 0.4, turbo: 0.04 },
  f40: { redline: 7750, banks: alternate(8), rough: 0.22, split: 0.35, pipe: 1.6, peaks: [[280, 1.2, 6], [950, 1.5, 7], [2400, 1.4, 5]], cut: 6200, rasp: 2.8, noise: 0.6, intake: 0.6, turbo: 0.1 },
  huracan: { redline: 8500, banks: alternate(10), rough: 0.14, split: 0.12, pipe: 1.2, peaks: [[360, 1.3, 5], [1250, 1.5, 7], [3300, 1.4, 6]], cut: 8500, rasp: 2.5, noise: 0.4, intake: 0.9, turbo: 0 },
  g63: { redline: 6600, banks: CROSS_V8, rough: 0.24, split: 1, pipe: 1.5, peaks: [[95, 1.1, 8], [310, 1.3, 6], [1000, 1.3, 5]], cut: 3800, rasp: 2.6, noise: 0.5, intake: 0.3, turbo: 0.03 },
};
const REV_POINTS = [0.3, 0.45, 0.67, 0.98]; // of redline

function engineLoop(e, rpm, load, seed) {
  const random = rng(seed);
  const cylinders = e.banks.length;
  const cycles = Math.round(((load ? 1.25 : 1) * rpm) / 120);
  const length = Math.round((cycles * 120 * SR) / rpm);
  const cycle = length / cycles; // samples per 720 degrees
  const exhaust = [new Float32Array(length), new Float32Array(length)];
  const intake = new Float32Array(length);
  const hiss = [new Float32Array(length), new Float32Array(length)];
  const strength = e.banks.map(() => 1 + (random() - 0.5) * 2 * e.rough);
  const header = e.banks.map((b) => (random() * 0.5 + b * e.split * 0.6) * 0.001 * SR);

  for (let k = 0; k < cycles; k++) {
    for (let c = 0; c < cylinders; c++) {
      const bank = e.banks[c];
      const jitter = 1 + (random() - 0.5) * (load ? 0.12 : 0.4);
      const amp = strength[c] * jitter;
      const start = k * cycle + (c / cylinders) * cycle + header[c];
      // The exhaust valve opens with a sharp blow-down, then the piston pushes out the rest.
      const rise = Math.max(cycle * 0.016, SR * 0.00035) * (load ? 1 : 1.9);
      const stroke = cycle * 0.27;
      for (let i = Math.ceil(start); i < start + stroke; i++) {
        const t = i - start;
        const blow = (t / rise) * Math.exp(1 - t / rise);
        const push = Math.sin((Math.PI * t) / stroke) ** 2;
        const p = amp * (blow + (load ? 0.22 : 0.3) * push);
        const n = mod(i, length);
        exhaust[bank][n] += p;
        hiss[bank][n] += p * (random() * 2 - 1);
      }
      const open = start + cycle * 0.5;
      const suck = cycle * 0.3;
      for (let i = Math.ceil(open); i < open + suck; i++) {
        intake[mod(i, length)] -= amp * Math.sin((Math.PI * (i - open)) / suck) * (1 + 0.25 * (random() - 0.5));
      }
    }
  }

  const banks = [0, 1].map((b) => {
    const delay = Math.round(((2 * e.pipe * (1 + b * e.split * 0.35)) / 520) * SR);
    const line = new Float32Array(delay);
    const soften = biquad('low', 1800);
    let at = 0;
    return (i) => {
      const v = exhaust[b][i] + e.noise * (load ? 0.35 : 0.16) * hiss[b][i] - 0.5 * soften(line[at]);
      line[at] = v;
      at = (at + 1) % delay;
      return v;
    };
  });
  const highs = [biquad('high', 45), biquad('high', 70)];
  const peaks = e.peaks.map(([f, q, g]) => biquad('peak', f, q, g));
  const body = [biquad('low', load ? e.cut : e.cut * 0.42), biquad('low', (load ? e.cut : e.cut * 0.42) * 1.7)];
  // Phone speakers carry little below 400 Hz, so the note has to live in the mids too.
  const presence = biquad('peak', 1500, 0.5, load ? 7 : 4);
  const airbox = biquad('band', 230 + rpm * 0.02, 1.6);
  const airbox2 = biquad('band', 520 + rpm * 0.05, 2);
  const whistle = biquad('band', 4200 + rpm * 0.55, 14);
  const valves = biquad('band', 3800, 1.2);
  const air = Float32Array.from({ length }, () => random() * 2 - 1);
  // Straight-cut gears: whole number of turns per loop keeps the loop seamless.
  const gearTurns = Math.round((length / SR) * (rpm / 60) * 9.7);

  const blockGain = 1 / Math.sqrt(cylinders);
  let mean = 0;
  for (let i = 0; i < length; i++) mean += (exhaust[0][i] + exhaust[1][i]) / length;

  return periodic(length, (i) => {
    const raw = (banks[0](i) + banks[1](i) * (1 - e.split * 0.7) - mean) * blockGain;
    const tip = highs.reduce((y, f) => f(y), raw);
    const drive = load ? e.rasp : e.rasp * 0.5;
    let v = Math.tanh(tip * drive + 0.18) / Math.sqrt(drive);
    v = peaks.reduce((y, f) => f(y), v);
    v = presence(body.reduce((y, f) => f(y), v));
    if (load) {
      v += e.intake * (airbox(intake[i]) * 0.8 + airbox2(intake[i]) * 0.7);
      v += e.turbo * whistle(air[i]) * 4 * (rpm / e.redline) ** 1.5;
    }
    v += valves(air[i]) * 0.035 * (0.4 + Math.abs(intake[i]));
    if (e.whine) {
      const a = (TAU * gearTurns * i) / length;
      v += e.whine * (load ? 1 : 0.6) * (Math.sin(a) + 0.35 * Math.sin(2 * a + 1) + 0.2 * Math.sin(3 * a));
    }
    return v;
  });
}

// ---------- generated one-shots and noise ----------
function pop(seed) {
  const random = rng(seed);
  const n = Math.round(0.32 * SR);
  const x = new Float32Array(n);
  const bursts = 1 + Math.floor(random() * 3);
  for (let b = 0; b < bursts; b++) {
    const start = b * (0.03 + random() * 0.035) * SR;
    const size = 1 - b * 0.25;
    for (let i = Math.ceil(start); i < n; i++) {
      const t = (i - start) / SR;
      x[i] += size * (Math.exp(-t * 260) * 1.4 + Math.exp(-t * 60) * (random() * 2 - 1) * 0.8);
    }
  }
  const y = filter(x, biquad('peak', 150 + random() * 60, 1.2, 10), biquad('peak', 700, 1.2, 6), biquad('low', 2600), biquad('high', 60));
  return fade(level(y, -17), 0.001, 0.1);
}

function noiseLoop(seed, seconds, filters, gust) {
  const random = rng(seed);
  const length = seconds * SR;
  const white = Float32Array.from({ length }, () => random() * 2 - 1);
  const phase = random() * TAU;
  return periodic(length, (i) => {
    const swell = 1 + gust * Math.sin((TAU * 2 * i) / length + phase) * Math.sin((TAU * 3 * i) / length);
    return filters.reduce((y, f) => f(y), white[i]) * swell;
  });
}

function tone(x, at, hz, seconds, gain, bright) {
  const start = Math.round(at * SR);
  for (let i = 0; i < seconds * SR && start + i < x.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.004) * Math.exp((-t * 5.5) / seconds);
    const index = bright * Math.exp(-t * 14);
    const a = TAU * hz * t;
    x[start + i] += gain * env * (Math.sin(a + index * Math.sin(2 * a)) + 0.3 * Math.sin(a * 1.004 + 0.5) + 0.12 * Math.sin(3 * a) * Math.exp(-t * 20));
  }
}

function echo(x, delay, feedback) {
  const d = Math.round(delay * SR);
  const low = biquad('low', 3000);
  const y = Float32Array.from(x);
  for (let i = d; i < y.length; i++) y[i] += feedback * low(y[i - d]);
  return y;
}

function chime() {
  const x = new Float32Array(0.8 * SR);
  tone(x, 0, 587.33, 0.5, 0.5, 1.2);
  tone(x, 0.05, 880, 0.55, 0.45, 1);
  return fade(level(echo(x, 0.11, 0.28), -18), 0.001, 0.2);
}

function fanfare() {
  const x = new Float32Array(1.9 * SR);
  [293.66, 440, 587.33, 739.99, 880].forEach((hz, i) => tone(x, i * 0.075, hz, 0.9, 0.35, 1.6));
  [293.66, 587.33, 880, 1174.66].forEach((hz) => tone(x, 0.4, hz, 1.3, 0.3, 1.1));
  const sub = new Float32Array(x.length);
  tone(sub, 0.4, 73.42, 0.9, 0.6, 0.3);
  return fade(level(echo(x, 0.15, 0.3).map((v, i) => v + sub[i]), -17), 0.001, 0.4);
}

// ---------- police ----------
const smooth = (t) => t * t * (3 - 2 * t);

/** Electronic siren sweeping between two pitches. A whole number of waves per loop keeps the loop seamless. */
function siren(seconds, sweeps, low, high) {
  const length = Math.round(seconds * SR);
  const hz = (i) => {
    const t = ((i / length) * sweeps) % 1;
    return low * (high / low) ** (t < 0.45 ? smooth(t / 0.45) : smooth((1 - t) / 0.55));
  };
  let waves = 0;
  for (let i = 0; i < length; i++) waves += hz(i) / SR;
  const fit = Math.round(waves) / waves;
  const phase = new Float64Array(length);
  for (let i = 1; i < length; i++) phase[i] = phase[i - 1] + (hz(i - 1) * fit) / SR;
  const horn = [biquad('high', 420), biquad('peak', 1150, 1, 5), biquad('low', 2600)];
  return periodic(length, (i) => horn.reduce((y, f) => f(y), Math.tanh(2.2 * Math.sin(TAU * phase[i]))), 0.1);
}

/** Radio call without words: the channel opens, short tones, the channel closes. */
function radio(tones) {
  const random = rng(40 + tones.length);
  const x = new Float32Array((0.16 + tones.length * 0.1 + 0.14) * SR);
  const end = 0.06 + tones.length * 0.1;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    const hiss = t < 0.045 ? 0.8 : t < end ? 0.06 : t < end + 0.11 ? 0.7 * Math.exp(-(t - end) * 14) : 0;
    x[i] = hiss * (random() * 2 - 1);
    const k = Math.floor((t - 0.06) / 0.1);
    const at = (t - 0.06) % 0.1;
    if (tones[k] && at < 0.075) x[i] += 0.5 * Math.min(1, at / 0.004, (0.075 - at) / 0.004) * (Math.sin(TAU * tones[k] * t) + 0.5 * Math.sin(TAU * tones[k] * 1.336 * t));
  }
  const y = filter(x, biquad('high', 600), biquad('low', 3200)).map((v) => Math.tanh(v * 2));
  return fade(level(y, -18), 0.001, 0.02);
}

function warning() {
  const x = new Float32Array(1.1 * SR);
  for (const at of [0, 0.36]) {
    tone(x, at, 987.77, 0.22, 0.5, 2);
    tone(x, at + 0.13, 739.99, 0.3, 0.5, 2);
  }
  return fade(level(echo(x, 0.09, 0.2), -17), 0.001, 0.15);
}

function escapedCue() {
  const x = new Float32Array(1.5 * SR);
  [440, 554.37, 659.25, 880, 1108.73].forEach((hz, i) => tone(x, i * 0.085, hz, 0.7, 0.4, 1.2));
  tone(x, 0.43, 1318.51, 0.9, 0.3, 0.8);
  return fade(level(echo(x, 0.13, 0.32), -17), 0.001, 0.35);
}

function bustedCue() {
  const x = new Float32Array(2.2 * SR);
  [[0, 587.33], [0.22, 554.37], [0.44, 440]].forEach(([at, hz]) => {
    tone(x, at, hz, 0.8, 0.45, 2.2);
    tone(x, at, hz / 2, 0.8, 0.4, 2.2);
  });
  [146.83, 293.66, 349.23, 440].forEach((hz) => tone(x, 0.72, hz, 1.4, 0.3, 1.8));
  // The siren winds down.
  let phase = 0;
  for (let i = 0; i < 1.5 * SR; i++) {
    const t = i / SR;
    phase += (320 + 700 * Math.exp(-t * 1.6)) / SR;
    x[i] += 0.12 * Math.tanh(2 * Math.sin(TAU * phase)) * (1 - t / 1.5);
  }
  return fade(level(echo(x, 0.12, 0.22), -16), 0.001, 0.4);
}

function ramHit() {
  const thump = Float32Array.from({ length: 0.3 * SR }, (_, i) => {
    const t = i / SR;
    return Math.sin(TAU * (60 * t + 8 * (1 - Math.exp(-t * 22)))) * Math.exp(-t * 14);
  });
  const x = mix(0.7, [[thump, 0, -18], [zipped('bfh1_metal_hit_05.ogg'), 0, -14], [zipped('bfh1_metal_hit_03.ogg'), 0.04, -20]]);
  return fade(level(x, -15), 0.001, 0.25);
}

function wreckHit() {
  const x = mix(1.8, [
    [recording('2358.mp3', 1.88, 1), 0, -15],
    [zipped('bfh1_metal_hit_03.ogg'), 0, -15],
    [recording('0148.mp3', 0, 1.4), 0.05, -16],
    [zipped('bfh1_breaking_02.ogg'), 0.12, -17],
    [zipped('bfh1_metal_falling_03.ogg'), 0.35, -20],
  ]);
  return fade(level(x, -15), 0.001, 0.6);
}

/** Steel dragged along steel: the barrier recording rubbed at an uneven pace. */
function grind() {
  const random = rng(77);
  const barrier = recording('2358.mp3', 1.9, 1);
  const n = Math.round(0.5 * SR);
  const x = new Float32Array(n);
  for (let at = 0; at < n; at += Math.round((0.006 + random() * 0.008) * SR)) {
    const from = Math.floor((0.02 + random() * 0.5) * SR);
    const long = Math.round(0.05 * SR);
    const size = (0.5 + random()) / Math.max(0.01, Math.sqrt(barrier.slice(from, from + long).reduce((e, v) => e + v * v, 0) / long));
    for (let i = 0; i < long && at + i < n; i++) x[at + i] += size * barrier[from + i] * Math.sin((Math.PI * i) / long) ** 2;
  }
  const y = filter(x, biquad('high', 500), biquad('peak', 2300, 2, 6), biquad('low', 6500));
  return fade(level(y.map((v, i) => v * Math.exp((-3 * i) / n)), -17), 0.004, 0.15);
}

/** One bar at 120 bpm that runs in step with the music while wanted: racing ticks and a heartbeat, no pitch. */
function tension() {
  const random = rng(55);
  const length = 2 * SR;
  const x = new Float32Array(length);
  const hit = (at, decay, size, wave) => {
    for (let i = 0; i < decay * 7 * SR; i++) x[mod(Math.round(at * SR) + i, length)] += size * wave(i / SR) * Math.min(1, i / 60) * Math.exp(-i / SR / decay);
  };
  const hat = biquad('high', 2500);
  for (let k = 0; k < 16; k++) hit(k / 8, 0.016, [0.75, 0.4, 0.55, 0.4][k % 4], () => hat(random() * 2 - 1));
  const skin = biquad('band', 700, 0.8);
  for (let beat = 0; beat < 4; beat++) for (const [late, size] of [[0, 1], [0.25, 0.65]]) {
    hit(beat / 2 + late, 0.06, size, (t) => 0.7 * Math.sin(TAU * (70 * t + 2.5 * (1 - Math.exp(-t * 40)))) + 1.2 * skin(random() * 2 - 1));
  }
  return level(x, -19);
}

// ---------- recordings ----------
function download() {
  mkdirSync(sourceDir, { recursive: true });
  for (const [name, base] of Object.entries(SOURCES)) {
    const path = join(sourceDir, name);
    if (existsSync(path)) continue;
    execFileSync('curl', ['-sfL', '-o', path, base + name]);
  }
}

function ffmpegRead(args, input, channels) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', ...args, '-ac', String(channels), '-ar', String(SR), '-f', 'f32le', '-'], { input, maxBuffer: 2 ** 30 });
  const all = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
  return Array.from({ length: channels }, (_, c) => {
    const x = new Float32Array(all.length / channels);
    for (let i = 0; i < x.length; i++) x[i] = all[i * channels + c];
    return x;
  });
}

function recording(name, from, seconds) {
  const [x] = ffmpegRead(['-i', join(sourceDir, name)], undefined, 1);
  return x.slice(Math.round(from * SR), Math.round((from + seconds) * SR));
}

function zipped(name) {
  const data = execFileSync('unzip', ['-p', join(sourceDir, 'sfx_breaking_and_falling.zip'), name], { maxBuffer: 2 ** 28 });
  return ffmpegRead(['-i', 'pipe:0'], data, 1)[0];
}

function mix(seconds, layers) {
  const x = new Float32Array(Math.round(seconds * SR));
  for (const [sound, at, target] of layers) {
    const y = scale(sound, db(target - loudness(sound)));
    const start = Math.round(at * SR);
    for (let i = 0; i < y.length && start + i < x.length; i++) x[start + i] += y[i];
  }
  return x;
}

function crash() {
  const random = rng(99);
  const thump = Float32Array.from({ length: 0.5 * SR }, (_, i) => {
    const t = i / SR;
    return Math.sin(TAU * (34 * t + 9 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 8) + 0.9 * (random() * 2 - 1) * Math.exp(-t * 38);
  });
  const x = mix(2.6, [
    [recording('2370.mp3', 1.35, 0.45), 0, -26],
    [thump, 0.03, -15],
    [recording('2358.mp3', 1.88, 1.2), 0.02, -13],
    [zipped('bfh1_metal_hit_03.ogg'), 0.03, -14],
    [zipped('bfh1_breaking_02.ogg'), 0.05, -15],
    [recording('0148.mp3', 0, 1.8), 0.07, -14],
    [zipped('bfh1_metal_hit_05.ogg'), 0.22, -18],
    [zipped('bfh1_glass_falling_02.ogg'), 0.4, -21],
    [zipped('bfh1_metal_falling_03.ogg'), 0.55, -21],
  ]);
  return fade(level(x, -14, 0.7), 0.001, 0.7);
}

/** Cut a noise-like loop: the end fades into what came before the start. */
function recordedLoop(name, from, seconds) {
  const overlap = Math.round(0.5 * SR);
  const x = recording(name, from, seconds + 0.5);
  const length = Math.round(seconds * SR);
  const y = x.slice(overlap, overlap + length);
  for (let i = 0; i < overlap; i++) {
    const a = ((i / overlap) * Math.PI) / 2;
    const j = length - overlap + i;
    y[j] = y[j] * Math.cos(a) + x[i] * Math.sin(a);
  }
  return y;
}

// Loops are bar-exact. Start points were found by comparing the bars before and after the seam.
const MUSIC = {
  coast: { file: 'long_road.ogg', bpm: 140, bars: 32, from: 121.52 },
  city: { file: 'space_city_bpm115_0.ogg', bpm: 115, bars: 24, from: 4 * 240 / 115 },
  desert: { file: 'warp_drive_0.mp3', bpm: 110, bars: 24, from: 144.89 },
  mountain: { file: 'ld47.mp3', bpm: 160, bars: 32, from: 4.53 },
  snow: { file: 'elevate_0.ogg', bpm: 174, bars: 40, from: 70.66 },
};

/** Even out loud and quiet parts around the loop, so no section drowns the game. */
function evenOut(channels, strength) {
  const n = channels[0].length;
  const block = Math.round(0.25 * SR);
  const blocks = Math.ceil(n / block);
  const energy = Array.from({ length: blocks }, (_, b) => {
    let e = 0;
    for (const x of channels) for (let i = b * block; i < Math.min(n, (b + 1) * block); i++) e += x[i] ** 2;
    return e / block;
  });
  const gain = energy.map((_, b) => {
    let e = 0;
    for (let k = -6; k <= 6; k++) e += energy[mod(b + k, blocks)] / 13;
    return clamp(e, 1e-5, 1) ** (-strength / 2);
  });
  return channels.map((x) => x.map((v, i) => {
    const p = i / block;
    const b = Math.floor(p);
    return v * (gain[b] + (p - b) * (gain[(b + 1) % blocks] - gain[b]));
  }));
}

function musicLoop({ file, bpm, bars, from }) {
  const length = Math.round(((bars * 240) / bpm) * SR);
  const start = Math.round(from * SR);
  const overlap = Math.min(start, Math.round(0.06 * SR));
  const source = ffmpegRead(['-i', join(sourceDir, file)], undefined, 2);
  const cut = source.map((x) => {
    const y = new Float32Array(length);
    for (let i = 0; i < length; i++) y[i] = x[start + i] ?? 0;
    for (let i = 0; i < overlap; i++) {
      const a = (i + 1) / overlap;
      const j = length - overlap + i;
      y[j] = y[j] * (1 - a) + x[start - overlap + i] * a;
    }
    return y;
  });
  let channels = evenOut(cut, 0.6);
  const target = -16;
  const now = 10 * Math.log10(channels.reduce((e, x) => e + 10 ** (loudness(x, 50) / 10), 0));
  const g = db(target - now);
  channels = channels.map((x) => x.map((v) => 0.85 * Math.tanh((v * g) / 0.85)));
  return channels;
}

// ---------- output ----------
const work = mkdtempSync(join(tmpdir(), 'render-audio-'));
const built = join(work, 'files');
mkdirSync(built);
const encoders = execFileSync('ffmpeg', ['-hide_banner', '-encoders']).toString();
const AAC = encoders.includes('aac_at') ? 'aac_at' : 'aac';

function encode(name, channels, bitrate) {
  const n = channels[0].length;
  const pcm = new Float32Array(n * channels.length);
  channels.forEach((x, c) => {
    for (let i = 0; i < n; i++) pcm[i * channels.length + c] = x[i];
  });
  const raw = join(work, 'raw.f32');
  writeFileSync(raw, Buffer.from(pcm.buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', String(channels.length), '-i', raw,
    '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', AAC, '-b:a', `${bitrate}k`, '-movflags', '+faststart', join(built, `${name}.m4a`)]);
  console.log(`${name}.m4a ${(statSync(join(built, `${name}.m4a`)).size / 1024).toFixed(0)} KB, peak ${peakOf(pcm).toFixed(2)}`);
}

/**
 * One file with many clips. A loop is stored with extra repeats at both ends: encoder padding or a
 * decoder that shifts everything by a few ms then still lands on a seamless stretch.
 */
const LEAD = 0.06;
const TAIL = 0.12;
function sheet(name, clips, bitrate) {
  const parts = [];
  const table = {};
  let at = 0;
  for (const [id, { data, loop }] of Object.entries(clips)) {
    const lead = Math.round(LEAD * SR);
    const tail = Math.round(TAIL * SR);
    const part = data.map((x) => {
      const y = new Float32Array(lead + x.length + tail);
      for (let i = 0; i < y.length; i++) {
        const j = i - lead;
        y[i] = loop ? x[mod(j, x.length)] : (x[j] ?? 0);
      }
      return y;
    });
    table[id] = [+((at + lead) / SR).toFixed(6), +(data[0].length / SR).toFixed(6)];
    at += part[0].length;
    parts.push(part);
  }
  const channels = parts[0].map((_, c) => {
    const x = new Float32Array(at);
    let o = 0;
    for (const p of parts) {
      x.set(p[c], o);
      o += p[c].length;
    }
    return x;
  });
  encode(name, channels, bitrate);
  return table;
}

const once = (x) => ({ data: [x], loop: false });
const loop = (x) => ({ data: [x], loop: true });

/** Loudness in LUFS, of everything or only of what a phone speaker plays. */
function lufs(name, phone) {
  const cut = phone ? 'highpass=f=400,highpass=f=400,' : '';
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(built, `${name}.m4a`), '-af', `${cut}ebur128=framelog=quiet`, '-f', 'null', '-']);
  return Number(stderr.toString().match(/I:\s+(-?[\d.]+) LUFS/)[1]);
}

/** Every world has to be about as loud as the others, also on a phone. */
function checkMusic() {
  for (const phone of [false, true]) {
    const levels = Object.keys(MUSIC).map((id) => [id, lufs(`music-${id}`, phone)]);
    const values = levels.map(([, v]) => v);
    console.log(phone ? 'above 400 Hz:' : 'full range:', levels.map(([id, v]) => `${id} ${v}`).join(', '));
    if (!(Math.max(...values) - Math.min(...values) <= 3)) throw new Error('The music differs by more than 3 LU');
  }
}

download();
const manifest = { engines: {}, music: {}, bars: {}, sfx: {} };

for (const [id, e] of Object.entries(ENGINES)) {
  const clips = {};
  REV_POINTS.forEach((p, i) => {
    for (const load of [1, 0]) {
      const x = engineLoop(e, e.redline * p, load, 1000 + i);
      clips[`${load ? 'on' : 'off'}${i}`] = loop(level(x, -19));
    }
  });
  const table = sheet(`engine-${id}`, clips, 64);
  manifest.engines[id] = {
    on: REV_POINTS.map((_, i) => table[`on${i}`]),
    off: REV_POINTS.map((_, i) => table[`off${i}`]),
  };
}

const pass = (name, from, seconds, peakAt) => {
  const x = filter(recording(name, from, seconds), biquad('high', 90));
  return once(fade(level(x, -16), peakAt * 0.8, (seconds - peakAt) * 0.8));
};
const horn = (name, from, seconds) => once(fade(level(recording(name, from, seconds), -17), 0.006, 0.06));
const squeal = (from) => once(fade(level(recording('0500.mp3', from, 0.42), -19), 0.03, 0.25));

manifest.sfx = sheet('sfx', {
  carPass0: pass('0389.mp3', 14.5, 1.5, 0.7),
  carPass1: pass('0388.mp3', 14.5, 1.5, 0.7),
  truckPass0: pass('1256.mp3', 6.1, 2.2, 1),
  truckPass1: pass('1258.mp3', 3.9, 2.2, 1),
  horn0: horn('0258.mp3', 0.02, 0.9),
  horn1: horn('0850.mp3', 0.16, 0.24),
  horn2: horn('0969.mp3', 0.19, 0.3),
  truckHorn: horn('2721.mp3', 0.02, 0.75),
  squeal0: squeal(0.35),
  squeal1: squeal(2.2),
  squeal2: squeal(3.8),
  pop0: once(pop(1)),
  pop1: once(pop(2)),
  pop2: once(pop(3)),
  pop3: once(pop(4)),
  chime: once(chime()),
  levelUp: once(fanfare()),
  crash: once(crash()),
  siren: loop(level(siren(4.4, 1, 480, 1150), -20)),
  yelp: loop(level(siren(1.2, 4, 620, 1250), -20)),
  radio1: once(radio([1180])),
  radio2: once(radio([1180, 1480])),
  radio3: once(radio([1180, 1480, 1180])),
  warning: once(warning()),
  escaped: once(escapedCue()),
  busted: once(bustedCue()),
  ram: once(ramHit()),
  wreck: once(wreckHit()),
  scrape: once(grind()),
  tension: loop(tension()),
  truckIdle: loop(level(filter(recordedLoop('1442.mp3', 5, 3), biquad('low', 900)), -20)),
  wind: loop(level(noiseLoop(5, 4, [biquad('band', 620, 0.5), biquad('low', 2600)], 0.35), -20)),
  road: loop(level(noiseLoop(6, 3, [biquad('low', 240), biquad('peak', 95, 1, 6), biquad('high', 40)], 0.15), -22)),
}, 72);

for (const [id, track] of Object.entries(MUSIC)) {
  manifest.music[id] = sheet(`music-${id}`, { track: { data: musicLoop(track), loop: true } }, 96).track;
  manifest.bars[id] = track.bars;
}
checkMusic();

const outDir = join(root, 'src/audio/files');
rmSync(outDir, { recursive: true, force: true });
cpSync(built, outDir, { recursive: true });
writeFileSync(join(root, 'src/audio/clips.json'), JSON.stringify(manifest, null, 1).replace(/\[\s+([\d.]+),\s+([\d.]+)\s+\]/g, '[$1, $2]') + '\n');
rmSync(work, { recursive: true, force: true });
