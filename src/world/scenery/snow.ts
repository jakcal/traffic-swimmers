// Snow Pass: deep snow banks, white pines, chalets with warm windows.
import { rng, Shape } from '../shapes';
import { along, CHUNK, CLEAR, clouds, EDGE, lamp, pine, rail, ridge, waves, wire } from './parts';
import type { Scenery } from './parts';

const WAVE = (Math.PI * 2) / CHUNK;

function chalet(solid: Shape, glow: Shape, x: number, y: number, z: number, side: number) {
  const w = 7, l = 8;
  solid.box('#8a8494', w + 0.3, 1.4, l + 0.3, x, y - 0.4, z)
    .box(['#6b4433', '#8a5a40'], w, 3.6, l, x, y + 1, z)
    .box('#7a4c38', w * 1.02, 2.6, l * 0.98, x, y + 4.6, z, { taper: [0.05, 1] })
    .box(['#dfe9f4', '#ffffff'], w + 1.8, 3.2, l + 1.8, x, y + 4.55, z, { taper: [0.06, 1] })
    .box('#5a5262', 1, 2.4, 1, x + 1.6, y + 6, z - 1.8).box('#ffffff', 1.2, 0.35, 1.2, x + 1.6, y + 8.4, z - 1.8)
    .box('#5a3828', 0.9, 0.18, l, x - side * (w / 2 + 0.4), y + 3.1, z);
  for (const dz of [-2.4, 0, 2.4]) glow.box('#ffcf7a', 0.12, 1, 1.1, x - side * (w / 2 + 0.02), y + 1.6, z + dz);
  for (const dx of [-1.7, 1.7]) glow.box('#ffcf7a', 1.1, 1, 0.12, x + dx, y + 1.6, z + l / 2 + 0.02);
  glow.box('#ffdf9a', 1.2, 0.9, 0.12, x, y + 3.5, z + l / 2 + 0.05);
}

export function buildSnow(): Scenery {
  const random = rng(71);
  const ground = new Shape(), solid = new Shape(), glow = new Shape();
  const land = (side: number) => (o: number, z: number) => {
    if (o < 9.5) return -0.04;
    const bank = 0.75 + 0.2 * Math.sin(z * WAVE * 4 + side);
    if (o < 11) return bank;
    const swell = 1.5 * Math.sin(z * WAVE + side * 2) + 0.9 * Math.sin(z * WAVE * 2 + o * 0.2);
    return bank + (o - 11) * 0.09 + Math.min(1, (o - 11) / 20) * (2.2 + swell);
  };
  for (const side of [-1, 1] as const) {
    const height = land(side);
    ground.terrain(side, [EDGE, 9.6, 10.4, 12.5, 17, 24, 34, 50, 80, 130, 260], CHUNK, 7.5, (o, z) => Math.min(height(o, z), 17),
      (o, z) => (o < 9.3 ? '#c4d2e4' : Math.sin(z * WAVE * 2 + o * 0.35) > 0.2 ? '#ffffff' : '#e6eefa'));
    rail(solid, side, 8.1, '#b9c6d8', '#8492a8');
    solid.box('#ffffff', 0.2, 0.09, CHUNK, side * 8.1, 0.81, -CHUNK / 2);
    along(12, (z) => {
      const x = side * 9.45;
      for (let k = 0; k < 4; k++) solid.box(k % 2 ? '#fff4ea' : '#ef5a28', 0.13, 0.62, 0.13, x, k * 0.62, z - 4);
    });
    along(60, (z) => lamp(solid, glow, side, z - (side < 0 ? 14 : 44), '#56627a', '#ffdf9e', 2.2));

    const green = [['#274a4c', '#4a7a72'], ['#2f5552', '#58877c'], ['#21403f', '#41706a']] as const;
    along(10, (z, i) => {
      const o = 12 + ((i * 7) % 5) * 0.8, at = z - 2 - random() * 4;
      pine(solid, side * o, height(o, at) - 0.5, at, 5.5 + random() * 4.5, green[i % 3]!, '#4a3a38', '#f4f9ff');
    });
    for (let i = 0; i < 34; i++) {
      const o = 19 + random() * 42, z = -random() * CHUNK;
      const home = side > 0 ? -34 : -88;
      if (o < 34 && Math.abs(z - home) < 10) continue;
      pine(solid, side * o, height(o, z) - 0.7, z, 7 + random() * 6, green[i % 3]!, '#4a3a38', '#f4f9ff');
    }
    chalet(solid, glow, side * 21, height(20, side > 0 ? -34 : -88) - 0.2, side > 0 ? -34 : -88, side);
    for (let i = 0; i < 10; i++) {
      const o = 11 + random() * 18, z = -random() * CHUNK;
      solid.rock(['#8296b4', '#ffffff'], random, 0.6 + random() * 0.8, 0.7 + random() * 0.6, side * o, height(o, z) - 0.25, z, 6);
    }
  }

  // Cable cars crossing high over the road.
  const lift = new Shape(), cabins = new Shape();
  for (const side of [-1, 1]) {
    const x = side * (CLEAR + 11);
    lift.cone('#56627a', 4, 1.3, 0.55, 17, x, 0, 0).box('#6d7a94', 0.7, 0.6, 7, x, 16.8, 0).box('#ffffff', 0.9, 0.2, 7.2, x, 17.4, 0);
    for (const z of [-3, 3]) wire(lift, '#3a4458', [x, 17.2, z], [side * 70, 27, z], 1.5);
  }
  for (const z of [-3, 3]) wire(lift, '#3a4458', [-CLEAR - 11, 17.2, z], [CLEAR + 11, 17.2, z], 1.4, 6);
  for (const [x, z, c] of [[-4.5, 3, '#e23d3d'], [6, -3, '#f2b33d'], [-41, -3, '#2f8fc4'], [44, 3, '#e23d3d']] as const) {
    const y = Math.abs(x) < 20 ? 12.6 : 18;
    lift.beam('#3a4458', 0.14, [x, y + 2.4, z], [x, y + 3.6, z]);
    lift.box(c, 2.6, 1.1, 2, x, y, z, { taper: 1.08 }).box(c, 2.8, 0.35, 2.2, x, y + 2.2, z, { taper: 0.8 }).box('#ffffff', 2.3, 0.16, 1.8, x, y + 2.55, z);
    cabins.box('#ffe2a8', 2.6, 1.05, 2, x, y + 1.12, z);
  }

  const horizon = new Shape();
  const peaks = (seed: number, base: number, tall: number) => (a: number) => base + tall * Math.max(0, waves(a, seed, 2.1));
  ridge(horizon, { from: -100, to: 100, step: 1.4, radius: 410, haze: 30, paint: ['#b9cce4', '#f6f2f6'], opacity: 0.95 }, peaks(3, 40, 112));
  ridge(horizon, { from: -100, to: 100, step: 1.7, radius: 395, haze: 30, paint: ['#a6bcda', '#8ba6cc'], opacity: 0.7 }, peaks(6, 24, 80));
  clouds(horizon, '#ffffff', 0.6, [[-5, 9, 230, 13], [17, 11, 180, 12], [-26, 10, 200, 14], [52, 11, 260, 16], [-68, 12, 260, 18]]);
  return { ground, solid, glow, landmark: { solid: lift, glow: cabins, every: 620 }, horizon };
}
