// What every world is made of, and pieces that several worlds share.
import { Shape } from '../shapes';
import type { Paint, Point } from '../shapes';

/** Scenery repeats every CHUNK metres, from z = 0 to z = -CHUNK. */
export const CHUNK = 120;
/** Scenery starts here on both sides. Closer is road and shoulder. */
export const EDGE = 9;
/** Nothing higher than 1 m may stand closer to the road centre, except rails. */
export const CLEAR = 9.1;

export interface Scenery {
  /** Land and water, and whatever stands below road level: this is never mirrored. */
  ground: Shape;
  /** Everything lit by the sun. */
  solid: Shape;
  /** Shines by itself: lamps, signs, windows. */
  glow?: Shape;
  /** Walls that use the lit window texture. */
  walls?: Shape;
  /** Soft patches of light on the ground. */
  pools?: Shape;
  /** One big thing that passes now and then. Centred on z = 0. */
  landmark: { solid: Shape; glow?: Shape; every: number };
  /** Far silhouettes, transparent at the foot so they melt into the haze. */
  horizon: Shape;
}

/** Calls `make` for every `step` metres of a chunk. */
export function along(step: number, make: (z: number, i: number) => void, start = 0) {
  for (let i = 0; i * step < CHUNK - 0.01; i++) make(-start - i * step, i);
}

export function rail(out: Shape, side: -1 | 1, x: number, metal: string, post: string, step = 4) {
  const at = side * x;
  out.box(metal, 0.08, 0.13, CHUNK, at, 0.68, -CHUNK / 2).box(metal, 0.05, 0.12, CHUNK, at + side * 0.03, 0.5, -CHUNK / 2);
  along(step, (z) => out.box(post, 0.12, 0.74, 0.12, at + side * 0.1, 0, z), 1);
}

export function lamp(solid: Shape, glow: Shape, side: -1 | 1, z: number, metal: string, light: string, reach = 2.8) {
  const x = side * (CLEAR + 0.2);
  solid.cone(metal, 5, 0.13, 0.08, 8.4, x, 0, z).beam(metal, 0.11, [x, 8.4, z], [x - side * reach, 8.75, z]);
  glow.box(light, 0.95, 0.1, 0.3, x - side * (reach + 0.1), 8.62, z);
}

export function pine(solid: Shape, x: number, y: number, z: number, h: number, needles: Paint, trunk = '#3b2f2c', snow?: string) {
  const turn = x * 3 + z;
  solid.cone(trunk, 4, h * 0.035, h * 0.025, h * 0.2, x, y, z);
  for (let i = 0; i < 3; i++) {
    const r = h * (0.23 - i * 0.055), foot = y + h * (0.14 + i * 0.24), tall = h * 0.38;
    solid.cone(needles, 6, r, 0, tall, x, foot, z, [0, 0], turn + i);
    if (snow) solid.cone(snow, 6, r * 0.62, 0, tall * 0.62, x, foot + tall * 0.4, z, [0, 0], turn + i);
  }
}

/** Wire that sags between two points. */
export function wire(solid: Shape, paint: string, a: Point, b: Point, sag: number, parts = 4) {
  const at = (k: number): Point => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k - sag * 4 * k * (1 - k),
    a[2] + (b[2] - a[2]) * k,
  ];
  for (let i = 0; i < parts; i++) solid.beam(paint, 0.05, at(i / parts), at((i + 1) / parts));
}

/**
 * Chain of mountains on the horizon. Angles in degrees, 0 is straight ahead.
 * The lowest `haze` metres are invisible and it fades in above that.
 */
export function ridge(
  out: Shape, o: { from: number; to: number; step: number; radius: number; haze: number; paint: Paint; opacity?: number },
  height: (angle: number) => number,
) {
  const at = (angle: number, y: number): Point => {
    const a = (angle * Math.PI) / 180;
    return [Math.sin(a) * o.radius, y, -Math.cos(a) * o.radius];
  };
  const solid = o.opacity ?? 1;
  const [low, high] = typeof o.paint === 'string' ? [o.paint, o.paint] : o.paint;
  for (let a = o.from; a < o.to - 1e-6; a += o.step) {
    const b = a + o.step;
    const ha = Math.max(o.haze, height(a)), hb = Math.max(o.haze, height(b));
    const ma = Math.min(ha, o.haze * 2.2), mb = Math.min(hb, o.haze * 2.2);
    const fade = (h: number) => (solid * (h - o.haze)) / (o.haze * 1.2);
    const f = Math.min(1, Math.max(fade(ma), fade(mb)));
    out.quad(at(a, o.haze), at(b, o.haze), at(b, mb), at(a, ma), low).fade(0, f);
    if (ha > ma || hb > mb) out.quad(at(a, ma), at(b, mb), at(b, hb), at(a, ha), [low, high]).fade(f, solid);
  }
}

/** Clouds at [degrees from straight ahead, degrees up, width, height in metres]. */
export function clouds(out: Shape, paint: string, opacity: number, list: readonly (readonly [number, number, number, number])[]) {
  for (const [turn, up, w, h] of list) {
    const a = (turn * Math.PI) / 180;
    out.cloud(paint, opacity, w, h, [Math.sin(a) * 420, Math.tan((up * Math.PI) / 180) * 420, -Math.cos(a) * 420]);
  }
}

/** Jagged but repeatable height: a sum of waves. */
export function waves(angle: number, seed: number, rough = 1): number {
  const w = (f: number, p: number) => Math.sin(angle * f + seed * p);
  const saw = (f: number, p: number) => Math.abs((((angle * f + seed * p) % 1) + 1) % 1 - 0.5) * 2;
  return 0.5 + 0.2 * w(0.09, 1.7) + 0.12 * w(0.21, 2.9) + rough * (0.28 * (saw(0.11, 0.37) - 0.5) + 0.14 * (saw(0.31, 0.73) - 0.5));
}
