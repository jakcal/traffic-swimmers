// Neon City: towers with lit windows, signs in the street, lamps every few metres.
import { rng, Shape } from '../shapes';
import type { Point } from '../shapes';
import { along, CHUNK, CLEAR, clouds, EDGE, lamp, ridge } from './parts';
import type { Scenery } from './parts';

const NEON = ['#ff3d8b', '#25e0ff', '#ffd23d', '#a45cff', '#3dffa8', '#ff7a2f'] as const;
const WINDOW_W = 2.2;
const FLOOR = 3.2;

/** Tower whose walls use the window texture: 8 windows by 16 floors per repeat. */
function tower(walls: Shape, solid: Shape, random: () => number, w: number, h: number, l: number, x: number, y: number, z: number, tint: string) {
  const u = Math.floor(random() * 8) / 8, v = Math.floor(random() * 16) / 16;
  const corners: Point[] = [[x - w / 2, y, z + l / 2], [x + w / 2, y, z + l / 2], [x + w / 2, y, z - l / 2], [x - w / 2, y, z - l / 2]];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4]!;
    const wide = Math.max(1, Math.round((i % 2 ? l : w) / WINDOW_W)) / 8;
    walls.mapped(a, b, [b[0], y + h, b[2]], [a[0], y + h, a[2]], tint, [u + i / 4, v, u + i / 4 + wide, v + Math.round(h / FLOOR) / 16]);
  });
  solid.box('#2b2750', w + 0.5, 0.7, l + 0.5, x, y + h, z);
}

/** Upright sign with abstract lettering, facing the driver. */
function sign(solid: Shape, glow: Shape, random: () => number, side: number, x: number, y: number, z: number, h: number, color: string) {
  solid.box('#17142c', 1.9, h, 0.35, x, y, z);
  const face = z + 0.2;
  for (const dx of [-0.86, 0.86]) glow.box(color, 0.09, h, 0.08, x + dx, y, face);
  for (const dy of [0, h - 0.1]) glow.box(color, 1.8, 0.1, 0.08, x, y + dy, face);
  for (let row = 0.7; row < h - 1; row += 1.35) {
    const kind = Math.floor(random() * 3);
    glow.box('#fff2fb', 1, 0.16, 0.08, x, y + row + 0.7, face);
    if (kind !== 1) glow.box('#fff2fb', 0.16, 0.8, 0.08, x - 0.4, y + row, face);
    if (kind !== 2) glow.box('#fff2fb', 0.16, 0.8, 0.08, x + 0.4, y + row, face);
    if (kind !== 0) glow.box('#fff2fb', 1, 0.16, 0.08, x, y + row, face);
  }
  solid.box('#17142c', 1.4, 0.15, 0.15, x + side * 1.4, y + h * 0.7, z);
}

export function buildCity(): Scenery {
  const random = rng(23);
  const ground = new Shape(), solid = new Shape(), glow = new Shape(), walls = new Shape(), pools = new Shape();
  const tints = ['#ffffff', '#c9d2ff', '#ffd9ec', '#ffe9c8', '#cfe9ff'];

  for (const side of [-1, 1] as const) {
    ground.terrain(side, [EDGE, 9.6, 15, 15.01, 90, 260], CHUNK, 60, (o) => (o < 9.3 ? -0.05 : 0.12),
      (o) => (o < 9.7 ? '#6d6590' : o < 15.005 ? '#4a4470' : '#1c1936'));
    along(6, (z) => ground.flat('#393358', 5, 0.12, side * 12.3, 0.13, z));

    // Concrete barrier with a light line on top.
    const x = side * 8.15;
    solid.box('#6a6488', 0.62, 0.35, CHUNK, x, 0, -CHUNK / 2, { taper: [0.62, 1] })
      .box('#7d779c', 0.36, 0.45, CHUNK, x, 0.35, -CHUNK / 2, { taper: [0.7, 1] });
    along(10, (z, i) => glow.box(side < 0 ? '#ff3d8b' : '#25e0ff', 0.1, 0.07, i % 2 ? 5 : 9.4, x, 0.8, z - 5));

    along(30, (z) => {
      const at = z - (side < 0 ? 5 : 20);
      lamp(solid, glow, side, at, '#565078', '#ffe2b0');
      pools.mapped(...patch(side * 5.2, 0.02, at, 9.5, 15), '#ffc27a').fade(0.3, 0.3);
      pools.mapped(...patch(side * 12, 0.15, at, 6, 10), '#ffc27a').fade(0.22, 0.22);
    });

    // First row of buildings, right at the pavement.
    for (let z = 0, i = 0; z > -CHUNK + 1; i++) {
      const l = Math.min(12 + Math.floor(random() * 4) * 2.2, CHUNK + z);
      const w = 13, h = FLOOR * (4 + Math.floor(random() * 8));
      const mid = z - l / 2;
      const depth = l < 8 ? 3 : 0;
      const cx = side * (15.4 + depth + w / 2);
      tower(walls, solid, random, w, h, l - 0.8, cx, 3.8, mid, tints[i % tints.length]!);
      solid.box('#221e3e', w, 3.7, l - 0.8, cx, 0.1, mid);
      // Shop fronts light up the pavement.
      const color = NEON[Math.floor(random() * NEON.length)]!;
      const front = side * (15.33 + depth);
      const warm = random() < 0.5 ? '#ffd9a0' : '#bfe6ff';
      glow.box(warm, 0.1, 1.9, l - 3.4, front, 0.6, mid).box(color, 0.16, 0.42, l - 2.4, front, 3.15, mid);
      for (let k = 2.6; k < l - 2; k += 2.4) solid.box('#221e3e', 0.2, 2, 0.24, front, 0.55, z - k);
      pools.mapped(...patch(side * 13, 0.16, mid, 8, l + 4), color).fade(0.3, 0.3);
      if (l > 10) sign(solid, glow, random, side, side * (13.4 + depth), 5.2, z - 1.4, 5 + random() * 5, NEON[(i * 2 + (side > 0 ? 1 : 4)) % NEON.length]!);
      if (random() < 0.6) {
        const y = 3.8 + h + 0.7, bw = 9, bh = 4.4, c2 = NEON[(i + 3) % NEON.length]!;
        for (const dx of [-3, 3]) solid.box('#3c3668', 0.25, 1.4, 0.25, cx + dx, y, z - 2);
        solid.box('#17142c', bw, bh, 0.4, cx, y + 1.2, z - 2);
        glow.box([c2, '#fff0ff'], bw - 0.6, bh - 0.6, 0.1, cx, y + 1.5, z - 1.78);
        solid.cone('#17142c', 12, 1.2, 1.2, 0.01, cx - 2.2, y + 3.4, z - 1.7);
        solid.box('#17142c', 3.4, 0.45, 0.06, cx + 1.4, y + 3.7, z - 1.7).box('#17142c', 2.4, 0.45, 0.06, cx + 0.9, y + 2.7, z - 1.7);
      }
      z -= l;
    }
    // Taller towers behind.
    along(30, (z, i) => {
      const h = FLOOR * (9 + Math.floor(random() * 5));
      const x2 = side * (40 + random() * 8), w = 13 + random() * 5;
      tower(walls, solid, random, w, h, 17, x2, 0, z - 14, tints[(i + 2) % tints.length]!);
      const c = NEON[(i + (side > 0 ? 0 : 3)) % NEON.length]!;
      glow.box(c, 0.25, h * 0.8, 0.25, x2 - side * (w / 2 + 0.1), h * 0.15, z - 5.4);
      glow.box(c, w, 0.3, 0.2, x2, h - 0.6, z - 5.4);
    });
    along(20, (z) => {
      const tx = side * (CLEAR + 1.7), tz = z - 12;
      solid.cone('#3a2f4c', 5, 0.14, 0.1, 2, tx, 0.1, tz);
      solid.rock(['#2c5a5c', '#5a8a7a'], random, 1.2, 2.3, tx, 1.8, tz);
    });
  }

  // Elevated train crossing the road.
  const line = new Shape(), train = new Shape();
  line.box('#4a4470', 150, 1.3, 5, 0, 10.4, 0).box('#6a6490', 150, 0.4, 5.6, 0, 11.7, 0);
  for (const x of [-46, -13.5, 13.5, 46]) line.box('#3c3760', 1.8, 10.4, 2.4, x, 0, 0, { taper: [1.3, 1.2] });
  for (let i = -1; i <= 2; i++) {
    const x = i * 13.5 - 8;
    line.box(['#c9d2ff', '#f3f5ff'], 13, 3.4, 3, x, 12.1, 0, { taper: [0.99, 0.86] });
    for (let k = -2; k <= 2; k++) train.box('#ffe9b0', 1.7, 1.2, 3.08, x + k * 2.4, 13.4, 0);
    train.box('#ff3d8b', 12.8, 0.22, 3.1, x, 12.6, 0);
  }
  train.box('#25e0ff', 150, 0.14, 0.1, 0, 10.5, 2.56).box('#25e0ff', 150, 0.14, 0.1, 0, 10.5, -2.56);

  // Skyline far away: flat towers with a few lit windows.
  const horizon = new Shape();
  clouds(horizon, '#7a3a86', 0.45, [[-12, 15, 200, 14], [16, 14, 190, 12], [-55, 15, 260, 16], [60, 16, 260, 16]]);
  for (let a = -96; a < 96; a += 2.6 + random() * 1.6) {
    const wide = 2 + random() * 2.6;
    const tall = 74 + random() * random() * 62 + (Math.abs(a) < 16 ? 12 : 0);
    ridge(horizon, { from: a, to: a + wide, step: wide, radius: 400, haze: 52, paint: ['#3a2560', '#1f1a48'], opacity: 0.95 }, () => tall);
    if (random() < 0.55) {
      const s = Math.sin(((a + wide / 2) * Math.PI) / 180), c = Math.cos(((a + wide / 2) * Math.PI) / 180);
      for (let k = 0; k < 5; k++) {
        const y = 64 + random() * (tall - 67), dx = (random() - 0.5) * wide * 4;
        const at = (sx: number, sy: number): Point => [s * 396 + c * (dx + sx), y + sy, -c * 396 + s * (dx + sx)];
        horizon.quad(at(-0.8, 0), at(0.8, 0), at(0.8, 1.3), at(-0.8, 1.3), random() < 0.7 ? '#ffd08a' : '#8fdcff').fade(0.75, 0.75);
      }
    }
  }
  return { ground, solid, glow, walls, pools, landmark: { solid: line, glow: train, every: 560 }, horizon };
}

function patch(x: number, y: number, z: number, w: number, l: number): [Point, Point, Point, Point] {
  return [[x - w / 2, y, z + l / 2], [x + w / 2, y, z + l / 2], [x + w / 2, y, z - l / 2], [x - w / 2, y, z - l / 2]];
}
