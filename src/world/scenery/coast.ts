// Sunset Coast: beach and sea on the left, palms and beach huts on the right.
import { rng, Shape } from '../shapes';
import { along, CHUNK, clouds, EDGE, lamp, rail, ridge, waves } from './parts';
import type { Scenery } from './parts';

const WAVE = (Math.PI * 2) / CHUNK;
const shoreAt = (z: number) => 19 + Math.sin(z * WAVE) * 2.2 + Math.sin(z * WAVE * 3 + 1) * 0.9;

function palm(random: () => number): Shape {
  const s = new Shape();
  const lean = 0.5 + random() * 0.5;
  let x = 0;
  for (let i = 0; i < 5; i++) {
    const dx = lean * i * 0.16;
    s.cone(i % 2 ? '#7a564c' : '#6b4a45', 5, 0.25 - i * 0.025, 0.2 - i * 0.02, 1.5, x, i * 1.45, 0, [dx, 0]);
    x += dx;
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + random() * 0.3;
    const cos = Math.cos(a), sin = Math.sin(a);
    const droop = 0.7 + random() * 0.5;
    const at = (r: number, side: number, y: number) =>
      [x + cos * r - sin * side, 7.2 + y, sin * r + cos * side] as const;
    const [dark, light] = i % 2 ? ['#24584c', '#4f8a58'] : ['#2d6b52', '#6d9c5a'];
    for (const w of [0.42, -0.42]) {
      const flip = w > 0;
      const mid = at(1.5, w, 0.42), rootTop = at(0, 0, 0.1), spine = at(1.5, 0, 0.62), tip = at(3.1, 0, -droop);
      const tris = [[rootTop, mid, spine], [spine, mid, tip]] as const;
      for (const [p, q, r] of tris) {
        // Leaves are thin: both sides must be visible.
        if (flip) s.tri(p, q, r, light, dark, light); else s.tri(p, r, q, light, light, dark);
        if (flip) s.tri(p, r, q, dark); else s.tri(p, q, r, dark);
      }
    }
  }
  s.rock('#5b3a34', random, 0.3, 0.5, x, 6.8, 0, 5);
  return s;
}

function hut(random: () => number, wall: string, roof: string): Shape {
  const s = new Shape();
  s.box('#8a6a58', 4.4, 0.4, 5, 0, 0, 0)
    .box(wall, 3.6, 2.6, 3.6, 0, 0.4, 0)
    .box(roof, 4.8, 1.3, 4.8, 0, 3, 0, { taper: [0.12, 1] })
    .box('#fbe9cf', 1, 1.9, 0.1, -0.5, 0.4, 1.8)
    .box('#fbe9cf', 0.1, 1, 1.4, -1.82, 1.3, random() * 0.4 - 0.2)
    .box('#51475e', 0.12, 0.8, 1.15, -1.83, 1.4, 0);
  return s;
}

function parasol(s: Shape, paint: string, x: number, y: number, z: number) {
  s.beam('#f7ead6', 0.08, [x, y, z], [x + 0.2, y + 2, z]).cone(paint, 7, 1.35, 0, 0.65, x + 0.2, y + 1.75, z);
  s.box('#fff3dd', 0.7, 0.1, 1.8, x - 1.1, y + 0.05, z + 0.4, { turn: 0.3 });
}

function sailboat(s: Shape, x: number, z: number, size: number) {
  const y = -0.9;
  s.box(['#5a3f5c', '#fff1e0'], 1.6 * size, 0.8 * size, 4.4 * size, x, y, z, { taper: [1.25, 1.15] });
  s.beam('#6b4a45', 0.12 * size, [x, y, z], [x, y + 7.5 * size, z]);
  for (const [flip, dir] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const wide = dir > 0 ? 2.6 : 1.7;
    const a = [x, y + 1.2 * size, z] as const, b = [x + wide * size * dir, y + 1.2 * size, z + 0.4 * size] as const;
    const c = [x, y + 7.3 * size, z] as const;
    if (flip * dir > 0) s.tri(a, b, c, '#ffe3cc', '#fff4e4', '#ffd0b4'); else s.tri(a, c, b, '#ffe3cc', '#ffd0b4', '#fff4e4');
  }
}

export function buildCoast(): Scenery {
  const random = rng(11);
  const ground = new Shape(), solid = new Shape(), glow = new Shape();

  // Beach sloping into the sea.
  ground.terrain(-1, [EDGE, 11, 14, 17, 20, 24], CHUNK, 6,
    (o, z) => (o >= 24 ? -2 : -0.05 - Math.max(0, o - 13) * (0.9 / (shoreAt(z) - 13))),
    (o, z) => (o > shoreAt(z) - 1.6 ? '#b9825f' : o > 13 ? '#efc08f' : '#f3cb9c'));
  const sea = [[17, '#4f9aa0'], [32, '#3f7f98'], [70, '#7a7c9c'], [150, '#d6917f'], [300, '#f4a57c']] as const;
  sea.slice(1).forEach(([to, c1], i) => {
    const [from, c0] = sea[i]!;
    ground.tri([-to, -0.9, 0], [-from, -0.9, 0], [-from, -0.9, -CHUNK], c1, c0, c0)
      .tri([-to, -0.9, 0], [-from, -0.9, -CHUNK], [-to, -0.9, -CHUNK], c1, c0, c1);
  });
  along(6, (z) => {
    for (const [off, wide] of [[0.1, 0.7], [3.4, 0.35], [7.2, 0.25]] as const) {
      const a = shoreAt(z) + off, b = shoreAt(z - 6) + off;
      glow.quad([-a - wide, -0.86, z], [-a, -0.86, z], [-b, -0.86, z - 6], [-b - wide, -0.86, z - 6], off < 1 ? '#fff0dc' : '#f7c3a2');
    }
  });
  // Low sun glittering on the water.
  for (let i = 0; i < 90; i++) {
    const x = 26 + random() * random() * 120;
    glow.flat(random() < 0.5 ? '#ffd9a0' : '#ffb98c', 0.6 + x * 0.03 + random() * 1.4, 0.14 + x * 0.003, -x, -0.86, -random() * CHUNK);
  }
  sailboat(ground, -46, -30, 1);
  sailboat(ground, -88, -92, 1.5);
  parasol(solid, '#e8574f', -12.6, -0.05, -14);
  parasol(solid, '#fff0d8', -13.4, -0.05, -20);
  parasol(solid, '#2f8f9d', -12.4, -0.05, -76);
  parasol(solid, '#f2b33d', -13.8, -0.05, -83);
  for (const [x, z, r] of [[21, -47, 1.5], [23, -50, 2.2], [20, -103, 1.2], [26, -52, 1.3]] as const) {
    ground.rock(['#5d4a5c', '#a37a78'], random, r, r * 0.9, -x, -1.2, z);
  }

  // Sand and green dunes on the land side.
  const dune = (o: number, z: number) =>
    o < 24 ? -0.05 : Math.min(1, (o - 24) / 40) * (5 + 4 * Math.sin(z * WAVE + o * 0.05) + 2 * Math.sin(z * WAVE * 2 + o));
  ground.terrain(1, [EDGE, 13, 24, 34, 46, 64, 90, 140, 260], CHUNK, 12, dune,
    (o, _z, y) => (o < 14 ? '#edbb8b' : o < 30 ? '#e2aa7e' : y > 6 ? '#7d8a5c' : y > 3 ? '#a39364' : '#cf9d74'));

  rail(solid, -1, 8.1, '#efe3dc', '#a99aa2');
  rail(solid, 1, 8.1, '#efe3dc', '#a99aa2');
  along(40, (z) => lamp(solid, glow, 1, z - 6, '#5a5268', '#ffe9b8'));

  const palms = [palm(random), palm(random), palm(random)];
  const shadow = (x: number, y: number, z: number, r: number) => ground.patch('#c08a68', r, r * 0.45, x + r * 0.7, y, z - 0.4);
  along(15, (z, i) => {
    const x = 12.9 + (i % 3) * 1.6;
    solid.add(palms[i % 3]!, x, -0.1, z - 4, i * 2.4, 0.85 + ((i * 7) % 5) * 0.09);
    shadow(x, -0.03, z - 4, 2);
  });
  along(24, (z, i) => solid.add(palms[(i + 1) % 3]!, -12.6 - (i % 2) * 1.4, -0.1, z - 9, 2.8 + i, 0.9 + (i % 3) * 0.12));
  for (let i = 0; i < 9; i++) {
    const x = 28 + random() * 45, z = -random() * CHUNK;
    solid.add(palms[i % 3]!, x, dune(x, z) - 0.2, z, i, 0.9 + random() * 0.5);
  }
  const huts = [['#e8776a', '#fff0dc'], ['#4f9aa0', '#f7d9b0'], ['#f2c14e', '#a4546a'], ['#fbe9d4', '#d9604f']] as const;
  huts.forEach(([wall, roof], i) => {
    const z = -12 - i * 30, x = 20 + (i % 2) * 1.5;
    solid.add(hut(random, wall, roof), x, -0.1, z, 0);
    shadow(x, -0.03, z, 3.6);
  });
  for (let i = 0; i < 26; i++) {
    const x = 10.5 + random() * 22, z = -random() * CHUNK;
    solid.rock(random() < 0.6 ? ['#55704f', '#8fa061'] : ['#8a6b6a', '#c49a86'], random, 0.35 + random() * 0.5, 0.5 + random() * 0.4, x, dune(x, z) - 0.1, z, 5);
  }

  // Lighthouse on a rocky point.
  const light = new Shape(), beacon = new Shape();
  for (const [x, z, r, h] of [[-37, 0, 9, 4], [-31, 5, 5, 2.4], [-44, -6, 7, 3], [-33, -8, 5, 2.8]] as const) {
    light.rock(['#5d4a5c', '#b08a80'], random, r, h, x, -1.4, z, 8);
  }
  const bands = ['#fff1e0', '#d9544c', '#fff1e0', '#d9544c', '#fff1e0'];
  bands.forEach((c, i) => light.cone(c, 10, 2.3 - i * 0.22, 2.08 - i * 0.22, 3.4, -37, 2 + i * 3.4, 0));
  light.cone('#5a5268', 10, 2, 2, 0.3, -37, 19, 0).cone('#d9544c', 10, 1.4, 0, 1.5, -37, 21.3, 0);
  beacon.cone('#fff2b8', 8, 0.95, 0.95, 2, -37, 19.3, 0);

  const horizon = new Shape();
  clouds(horizon, '#ffd0a0', 0.75, [[-9, 9.6, 130, 5], [3, 8, 110, 4], [-1, 11.6, 90, 4.5], [14, 11, 150, 6], [-20, 12.5, 150, 7]]);
  clouds(horizon, '#a8557f', 0.55, [[-6, 15, 170, 8], [12, 17, 190, 10], [-40, 13, 220, 12], [42, 14, 230, 13], [-75, 12, 220, 10], [72, 13, 220, 12]]);
  ridge(horizon, { from: 8, to: 100, step: 2, radius: 400, haze: 20, paint: ['#e08a80', '#b5647e'], opacity: 0.85 },
    (a) => 18 + 62 * waves(a, 3, 0.7) * Math.min(1, (a - 6) / 16));
  ridge(horizon, { from: -100, to: -17, step: 2, radius: 400, haze: 20, paint: ['#e08a80', '#a85f80'], opacity: 0.8 },
    (a) => 14 + 52 * waves(a, 9, 0.7) * Math.min(1, (-15 - a) / 16));
  ridge(horizon, { from: 16, to: 100, step: 2.5, radius: 380, haze: 20, paint: ['#c26c78', '#8a4a72'] },
    (a) => 8 + 66 * waves(a, 5, 0.5) * Math.min(1, (a - 14) / 25));

  return { ground, solid, glow, landmark: { solid: light, glow: beacon, every: 640 }, horizon };
}
