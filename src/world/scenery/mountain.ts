// Mountain Rain: a rock wall on one side, a drop into a misty valley on the other.
import { rng, Shape } from '../shapes';
import { along, CHUNK, clouds, EDGE, lamp, pine, rail, ridge, waves } from './parts';
import type { Scenery } from './parts';

const WAVE = (Math.PI * 2) / CHUNK;

export function buildMountain(): Scenery {
  const random = rng(53);
  const ground = new Shape(), solid = new Shape(), glow = new Shape();

  // Cliff on the right, stepping up from the shoulder.
  const jag = Array.from({ length: 24 * 8 }, () => random());
  const bump = (o: number, z: number) => jag[(((Math.round(-z / 5) % 24) + 24) % 24) + 24 * (Math.round(o) % 8)]!;
  const cliff = (o: number, z: number) => {
    if (o < 11) return -0.06;
    const top = 11 + 4 * Math.sin(z * WAVE) + 2.5 * Math.sin(z * WAVE * 3 + 2);
    const up = o < 12 ? 0.22 : o < 13.6 ? 0.5 : o < 16 ? 0.82 : 1;
    return top * up * (0.75 + 0.45 * bump(o, z)) + Math.max(0, o - 18) * 0.13;
  };
  ground.terrain(1, [EDGE, 11, 11.8, 13, 15.5, 18, 26, 45, 90, 260], CHUNK, 5, cliff, (o, z, y) => {
    if (o < 11.2) return '#4e5a4a';
    if (o < 17) return bump(o + 3, z) > 0.62 ? '#4f6b52' : y > 6 ? '#8a969b' : '#5f6a72';
    return bump(o, z) > 0.5 ? '#3f5f4c' : '#4c6d55';
  }, true);
  // Meadow edge on the left, falling into the valley and rising again far away.
  const valley = (o: number, z: number) => {
    if (o < 12) return -0.06;
    if (o < 16) return -0.06 - (o - 12) * 1.1;
    const floor = -16 + 2 * Math.sin(z * WAVE + o * 0.1);
    return o < 120 ? Math.max(floor, -4.5 - (o - 16) * 0.6) : floor + (o - 120) * 0.2;
  };
  ground.terrain(-1, [EDGE, 12, 16, 22, 32, 46, 70, 120, 170, 260], CHUNK, 10, valley,
    (o, z, y) => (o < 13 ? '#55684e' : y < -14 ? '#6d8a92' : bump(o, z) > 0.5 ? '#3d5a4a' : '#486a53'));

  rail(solid, -1, 8.1, '#c3ccd0', '#7d8589');
  rail(solid, 1, 8.1, '#c3ccd0', '#7d8589');
  along(12, (z) => {
    for (const side of [-1, 1]) glow.box('#ffb52e', 0.05, 0.12, 0.2, side * 7.98, 0.62, z - 5);
  });
  along(60, (z) => lamp(solid, glow, -1, z - 22, '#5b666c', '#ffe6bd'));
  // Curve markers on the rock side.
  along(20, (z) => {
    solid.box('#22282d', 0.12, 1.5, 0.12, 9.7, 0, z - 9).box('#f2f4f0', 0.95, 0.7, 0.08, 9.7, 1.2, z - 9);
    solid.box('#d23b32', 0.26, 0.7, 0.1, 9.5, 1.2, z - 9).box('#d23b32', 0.26, 0.7, 0.1, 10, 1.2, z - 9);
  });

  const needles = [['#1f3d36', '#3f6a52'], ['#24463a', '#4a7558'], ['#1b3632', '#365e4c']] as const;
  for (let i = 0; i < 44; i++) {
    const o = 17.5 + random() * random() * 34, z = -random() * CHUNK;
    pine(solid, o, cliff(o, Math.round(z / 5) * 5) - 0.8, z, 6 + random() * 5, needles[i % 3]!);
  }
  along(12, (z, i) => {
    const o = 11.4 + (i % 3) * 0.8;
    pine(ground, -o, valley(o, z) - 0.3, z - 3 - random() * 5, 6.5 + random() * 4, needles[i % 3]!);
  });
  for (let i = 0; i < 46; i++) {
    const o = 15 + random() * 45, z = -random() * CHUNK;
    pine(ground, -o, valley(o, z) - 0.6, z, 8 + random() * 7, needles[i % 3]!);
  }
  for (let i = 0; i < 18; i++) {
    const right = random() < 0.6;
    const o = right ? 10 + random() * 0.8 : 9.8 + random() * 2;
    solid.rock(['#4a545a', '#8a969b'], random, 0.35 + random() * 0.4, 0.4 + random() * 0.45, right ? o : -o, -0.1, -random() * CHUNK, 5);
  }
  // Stone viaduct crossing the valley and the road.
  const bridge = new Shape();
  const stone = ['#67727a', '#98a3a8'] as const;
  bridge.box('#8b969c', 190, 1.6, 6, -20, 17.4, 0).box('#a7b1b5', 190, 0.8, 0.5, -20, 19, 2.8).box('#a7b1b5', 190, 0.8, 0.5, -20, 19, -2.8);
  const piers = [-102, -77, -52, -30, -13.2, 13.2, 32];
  piers.forEach((x) => bridge.box(stone, 3.6, 33, 5, x, -16, 0, { taper: [0.8, 0.94] }));
  for (let i = 0; i + 1 < piers.length; i++) {
    const a = piers[i]! + 1.4, b = piers[i + 1]! - 1.4, mid = (a + b) / 2, r = (b - a) / 2;
    const rise = Math.min(r, 8);
    for (let k = 0; k < 8; k++) {
      const p = (n: number) => {
        const t = Math.PI * (1 - n / 8);
        return [mid + Math.cos(t) * r, 17.4 - rise + Math.sin(t) * rise * 0.94] as const;
      };
      const [x0, y0] = p(k), [x1, y1] = p(k + 1);
      bridge.quad([x0, y0, 2.4], [x1, y1, 2.4], [x1, 17.4, 2.4], [x0, 17.4, 2.4], stone);
      bridge.quad([x1, y1, -2.4], [x0, y0, -2.4], [x0, 17.4, -2.4], [x1, 17.4, -2.4], stone);
      bridge.quad([x1, y1, 2.4], [x0, y0, 2.4], [x0, y0, -2.4], [x1, y1, -2.4], '#59636a');
    }
  }

  const horizon = new Shape();
  const chain = (seed: number, base: number, tall: number) => (a: number) => base + tall * waves(a, seed, 1.5);
  ridge(horizon, { from: -100, to: 100, step: 1.6, radius: 410, haze: 34, paint: ['#8a9ca4', '#6b808c'], opacity: 0.8 }, chain(2, 40, 110));
  ridge(horizon, { from: -100, to: 100, step: 1.8, radius: 395, haze: 34, paint: ['#7b8f97', '#51686f'], opacity: 0.85 }, chain(8, 26, 86));
  ridge(horizon, { from: 6, to: 100, step: 1.5, radius: 380, haze: 34, paint: ['#6a8083', '#3b5552'], opacity: 0.9 },
    (a) => 22 + 84 * waves(a, 5, 0.9) * Math.min(1, (a - 4) / 14));
  // Low clouds hanging in front of the peaks.
  clouds(horizon, '#b4c4c9', 0.6, [[-14, 10, 200, 16], [9, 12, 170, 14], [2, 7.5, 260, 18], [-48, 12, 260, 24], [40, 13, 260, 22], [-80, 11, 240, 20], [78, 12, 240, 22]]);
  return { ground, solid, glow, landmark: { solid: bridge, every: 700 }, horizon };
}
