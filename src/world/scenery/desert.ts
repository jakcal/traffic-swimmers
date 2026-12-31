// Desert Highway: red rock, cacti and telephone poles under a bright sky.
import { rng, Shape } from '../shapes';
import { along, CHUNK, CLEAR, clouds, EDGE, rail, ridge, waves, wire } from './parts';
import type { Scenery } from './parts';

const WAVE = (Math.PI * 2) / CHUNK;

function cactus(s: Shape, x: number, y: number, z: number, size: number, turn: number) {
  const skin = ['#4d7a4c', '#86a860'] as const;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  s.cone(skin, 7, 0.36 * size, 0.32 * size, 3.6 * size, x, y, z).rock('#86a860', () => 0.5, 0.36 * size, 0.35 * size, x, y + 3.5 * size, z);
  for (const [dir, from, up] of [[1, 1.5, 1.5], [-1, 2, 1.1]] as const) {
    const ax = x + cos * dir * 0.95 * size, az = z + sin * dir * 0.95 * size;
    s.beam('#5d8850', 0.36 * size, [x, y + from * size, z], [ax, y + (from + 0.12) * size, az]);
    s.cone(skin, 6, 0.21 * size, 0.18 * size, up * size, ax, y + (from - 0.05) * size, az);
  }
}

/** Table mountain in layers of red rock. */
function mesa(s: Shape, random: () => number, x: number, z: number, r: number, h: number) {
  const turn = random() * 3;
  const layers = [
    [1.5, 1.05, 0.34, '#c9774a', '#d98a56'],
    [1, 0.94, 0.3, '#a8512f', '#b85c38'],
    [0.93, 0.9, 0.12, '#e09a66', '#e8a872'],
    [0.88, 0.8, 0.24, '#b05a36', '#e2935c'],
  ] as const;
  let y = -1;
  for (const [r0, r1, tall, lo, hi] of layers) {
    s.cone([lo, hi], 9, r * r0, r * r1, h * tall, x, y, z, [0, 0], turn);
    y += h * tall;
  }
}

export function buildDesert(): Scenery {
  const random = rng(37);
  const ground = new Shape(), solid = new Shape();
  const dune = (o: number, z: number) =>
    o < 16 ? -0.06 : Math.min(1, (o - 16) / 50) * (3 + 2.6 * Math.sin(z * WAVE + o * 0.11) + 1.4 * Math.sin(z * WAVE * 2 - o * 0.07));
  for (const side of [-1, 1] as const) {
    ground.terrain(side, [EDGE, 12, 16, 24, 34, 48, 70, 110, 170, 300], CHUNK, 10, (o, z) => dune(o, z + side * 31),
      (o, z, y) => (o < 13 ? '#d9a26a' : y > 3.6 ? '#f0c68c' : Math.sin(z * WAVE * 3 + o) > 0.3 ? '#dba56c' : '#e6b57a'));
    rail(solid, side, 8.1, '#d9c3a8', '#8f7460');
    along(12, (z) => {
      solid.box('#f4ead8', 0.14, 0.8, 0.08, side * 8.26, 0, z - 3).box('#d9483b', 0.15, 0.16, 0.09, side * 8.26, 0.56, z - 3);
    });
    along(24, (z, i) => {
      const x = side * (11 + ((i * 5) % 7) * 0.9), at = z - 7 - (side > 0 ? 9 : 0);
      if (i % 2 === (side > 0 ? 0 : 1)) cactus(solid, x, -0.1, at, 1 + (i % 3) * 0.3, i * 1.3);
      else solid.rock(['#a8603c', '#dd9660'], random, 1.3 + random(), 1.4 + random(), x + side * 1.6, -0.3, at, 7);
    });
    for (let i = 0; i < 9; i++) {
      const o = 19 + random() * 40, z = -random() * CHUNK;
      cactus(solid, side * o, dune(o, z + side * 31) - 0.2, z, 0.9 + random() * 0.6, random() * 6);
    }
    for (let i = 0; i < 26; i++) {
      const o = 9.7 + random() * random() * 32, z = -random() * CHUNK;
      const bush = random() < 0.65;
      solid.rock(bush ? ['#7d7a48', '#b9a860'] : ['#a8603c', '#dd9660'], random, 0.3 + random() * 0.45, 0.35 + random() * 0.4, side * o, dune(o, z + side * 31) - 0.08, z, 5);
      if (bush) ground.patch('#bd8450', 0.8, 0.5, side * o - 0.3, dune(o, z + side * 31) + 0.02, z - 0.2, 6);
    }
  }
  // Telephone line on the left.
  const poleX = -CLEAR - 1.1, wood = '#6a4a38';
  along(40, (z) => {
    solid.cone(wood, 5, 0.17, 0.12, 8.6, poleX, -0.1, z).box(wood, 2.4, 0.16, 0.16, poleX, 7.6, z).box(wood, 1.7, 0.14, 0.14, poleX, 6.8, z);
    for (const dx of [-1.1, 1.1]) wire(solid, '#4a3a38', [poleX + dx, 7.75, z], [poleX + dx, 7.75, z - 40], 0.9);
  });
  mesa(solid, random, 74, -40, 17, 21);
  mesa(solid, random, 108, -92, 24, 25);
  mesa(solid, random, -66, -84, 13, 17);
  mesa(solid, random, -112, -24, 26, 25);
  solid.cone(['#a8512f', '#e2935c'], 7, 4, 2.4, 15, 46, -1, -96, [0.6, 0], 0.4).cone('#e2935c', 7, 3.2, 2.6, 2.5, 46.6, 14, -96);

  // Sandstone arch over the road.
  const arch = new Shape();
  const steps = 12;
  const rockAt = (k: number, r: number): [number, number] => {
    const a = Math.PI * (k / steps);
    return [Math.cos(a) * r * 1.12, Math.max(-1, Math.sin(a) * r)];
  };
  for (let k = 0; k < steps; k++) {
    const thick = (n: number) => 1 - 0.14 * Math.sin((n / steps) * Math.PI) + 0.05 * Math.sin(n * 5);
    const [ix0, iy0] = rockAt(k, 13.4), [ix1, iy1] = rockAt(k + 1, 13.4);
    const [ox0, oy0] = rockAt(k, 21 * thick(k)), [ox1, oy1] = rockAt(k + 1, 21 * thick(k + 1));
    const paint = k % 2 ? ['#a8512f', '#d9824f'] as const : ['#b35a36', '#e2935c'] as const;
    const d0 = 4.6, d1 = 3.4;
    arch.quad([ix1, iy1, d0], [ix0, iy0, d0], [ox0, oy0, d1], [ox1, oy1, d1], paint);
    arch.quad([ix0, iy0, -d0], [ix1, iy1, -d0], [ox1, oy1, -d1], [ox0, oy0, -d1], paint);
    arch.quad([ox1, oy1, d1], [ox0, oy0, d1], [ox0, oy0, -d1], [ox1, oy1, -d1], '#eba56c');
    arch.quad([ix0, iy0, d0], [ix1, iy1, d0], [ix1, iy1, -d0], [ix0, iy0, -d0], '#8a4028');
  }
  for (const side of [-1, 1]) {
    arch.rock(['#a8512f', '#dd9660'], random, 6, 5, side * 22, -1, 4, 8).rock(['#a8512f', '#dd9660'], random, 4, 3, side * 19.5, -1, -6, 7);
  }

  const horizon = new Shape();
  clouds(horizon, '#ffffff', 0.7, [[-13, 17, 95, 9], [-9, 15.4, 120, 7], [4, 20, 100, 7], [30, 15, 160, 11], [-42, 18, 170, 12], [66, 17, 190, 12]]);
  const flatTop = (a: number, seed: number) => {
    const h = waves(a, seed, 0.4);
    return h > 0.62 ? 1 : h > 0.46 ? 0.72 : h > 0.36 ? 0.35 : 0;
  };
  ridge(horizon, { from: -100, to: 100, step: 1.6, radius: 405, haze: 27, paint: ['#e3b48c', '#cf9f90'], opacity: 0.75 }, (a) => 20 + 62 * flatTop(a, 4));
  ridge(horizon, { from: -100, to: 100, step: 1.4, radius: 385, haze: 27, paint: ['#dd9a6c', '#b9694a'], opacity: 0.95 },
    (a) => (Math.abs(a) < 7 ? 0 : 54 * flatTop(a * 1.3 + 40, 7)));
  return { ground, solid, landmark: { solid: arch, every: 760 }, horizon };
}
