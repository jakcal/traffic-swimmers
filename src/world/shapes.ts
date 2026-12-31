// Builds low-poly geometry for the scenery. Colours are baked into the vertices,
// so everything in one Shape costs one draw call.
import * as THREE from 'three';

/** One colour, or a gradient from foot to top. */
export type Paint = string | readonly [foot: string, top: string];
export type Point = readonly [x: number, y: number, z: number];
type Rgb = readonly [number, number, number];

const colors = new Map<string, Rgb>();
function rgb(hex: string): Rgb {
  let c = colors.get(hex);
  if (!c) {
    const { r, g, b } = new THREE.Color(hex);
    colors.set(hex, (c = [r, g, b]));
  }
  return c;
}

const foot = (p: Paint) => (typeof p === 'string' ? p : p[0]);
const top = (p: Paint) => (typeof p === 'string' ? p : p[1]);

export function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BoxOptions {
  /** Size of the top face relative to the bottom. */
  taper?: number | readonly [x: number, z: number];
  /** Sideways shift of the top face in metres. */
  lean?: readonly [x: number, z: number];
  /** Rotation around y. */
  turn?: number;
}

export class Shape {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly uv: number[] = [];

  get triangles(): number {
    return this.pos.length / 9;
  }

  tri(a: Point, b: Point, c: Point, ca: string, cb = ca, cc = ca): this {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx / len, ny / len, nz / len);
      this.uv.push(0, 0);
    }
    this.col.push(...rgb(ca), 1, ...rgb(cb), 1, ...rgb(cc), 1);
    return this;
  }

  /** Corners counter-clockwise seen from the front, starting bottom left. */
  quad(a: Point, b: Point, c: Point, d: Point, paint: Paint): this {
    const lo = foot(paint), hi = top(paint);
    return this.tri(a, b, c, lo, lo, hi).tri(a, c, d, lo, hi, hi);
  }

  /** Quad with texture coordinates from (u0, v0) to (u1, v1). */
  mapped(a: Point, b: Point, c: Point, d: Point, paint: Paint, [u0, v0, u1, v1]: readonly number[] = [0, 0, 1, 1]): this {
    this.quad(a, b, c, d, paint);
    this.uv.splice(-12, 12, u0!, v0!, u1!, v0!, u1!, v1!, u0!, v0!, u1!, v1!, u0!, v1!);
    return this;
  }

  /** Sets the opacity of the last quad, for its lower and upper edge. */
  fade(lower: number, upper: number): this {
    const n = this.col.length;
    [lower, lower, upper, lower, upper, upper].forEach((a, i) => (this.col[n - 24 + i * 4 + 3] = a));
    return this;
  }

  /** Soft lens-shaped cloud facing the origin, solid in the middle. */
  cloud(paint: string, opacity: number, w: number, h: number, at: Point): this {
    const len = Math.hypot(at[0], at[2]);
    const rx = -at[2] / len, rz = at[0] / len; // to the right, seen from the origin
    const rim = (i: number): Point => {
      const a = (i / 14) * Math.PI * 2, side = (Math.cos(a) * w) / 2;
      const up = Math.sin(a) * h * (Math.sin(a) > 0 ? 0.7 : 0.3);
      return [at[0] + rx * side, at[1] + up, at[2] + rz * side];
    };
    for (let i = 0; i < 14; i++) {
      this.tri(at, rim(i), rim(i + 1), paint);
      const n = this.col.length;
      this.col[n - 9] = opacity;
      this.col[n - 5] = this.col[n - 1] = 0;
    }
    return this;
  }

  /** Flat on the ground, facing up. */
  flat(paint: string, w: number, l: number, x: number, y: number, z: number, turn = 0): this {
    const at = spin(x, z, turn);
    return this.quad(at(-w / 2, y, l / 2), at(w / 2, y, l / 2), at(w / 2, y, -l / 2), at(-w / 2, y, -l / 2), paint);
  }

  /** x, y, z: middle of the bottom face. */
  box(paint: Paint, w: number, h: number, l: number, x: number, y: number, z: number, o: BoxOptions = {}): this {
    const [tx, tz] = typeof o.taper === 'number' ? [o.taper, o.taper] : (o.taper ?? [1, 1]);
    const [lx, lz] = o.lean ?? [0, 0];
    const at = spin(x, z, o.turn ?? 0);
    const lo = (sx: number, sz: number) => at((sx * w) / 2, y, (sz * l) / 2);
    const hi = (sx: number, sz: number) => at((sx * w * tx) / 2 + lx, y + h, (sz * l * tz) / 2 + lz);
    for (const [ax, az, bx, bz] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]] as const) {
      this.quad(lo(ax, az), lo(bx, bz), hi(bx, bz), hi(ax, az), paint);
    }
    this.quad(hi(-1, 1), hi(1, 1), hi(1, -1), hi(-1, -1), top(paint));
    if (y > 0.5) this.quad(lo(-1, -1), lo(1, -1), lo(1, 1), lo(-1, 1), foot(paint));
    return this;
  }

  /** Straight bar between two points. */
  beam(paint: string, thick: number, a: Point, b: Point): this {
    const from = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(from).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(dir);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    const up = dir.clone().cross(side);
    const corner = (p: Point, s: number, u: number): Point => [
      p[0] + (side.x * s + up.x * u) * (thick / 2),
      p[1] + (side.y * s + up.y * u) * (thick / 2),
      p[2] + (side.z * s + up.z * u) * (thick / 2),
    ];
    for (const [s0, u0, s1, u1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) {
      this.quad(corner(a, s1, u1), corner(a, s0, u0), corner(b, s0, u0), corner(b, s1, u1), paint);
    }
    return this;
  }

  /** Cylinder, cone or cut-off cone standing on y. */
  cone(paint: Paint, sides: number, r0: number, r1: number, h: number, x: number, y: number, z: number, lean: readonly [number, number] = [0, 0], turn = 0): this {
    const ring = (i: number, r: number, py: number, dx: number, dz: number): Point => {
      const a = turn + (i / sides) * Math.PI * 2;
      return [x + dx + Math.cos(a) * r, py, z + dz + Math.sin(a) * r];
    };
    for (let i = 0; i < sides; i++) {
      const a = ring(i + 1, r0, y, 0, 0), b = ring(i, r0, y, 0, 0);
      const c = ring(i, r1, y + h, ...lean), d = ring(i + 1, r1, y + h, ...lean);
      if (r1 === 0) this.tri(a, b, c, foot(paint), foot(paint), top(paint));
      else {
        this.quad(a, b, c, d, paint);
        this.tri([x + lean[0], y + h, z + lean[1]], d, c, top(paint));
      }
    }
    return this;
  }

  /** Lumpy stone or bush, sunk a little into the ground. */
  rock(paint: Paint, random: () => number, r: number, h: number, x: number, y: number, z: number, sides = 6): this {
    const rings = [[0, 1], [0.45, 0.92], [0.85, 0.55]].map(([up, wide]) => {
      const turn = random();
      return Array.from({ length: sides }, (_, i): Point => {
        const a = ((i + turn * 0.6) / sides) * Math.PI * 2;
        const k = r * wide! * (0.8 + random() * 0.35);
        return [x + Math.cos(a) * k, y + h * up! * (0.9 + random() * 0.2), z + Math.sin(a) * k];
      });
    });
    const mid = foot(paint), hi = top(paint);
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides;
      const [low, waist, cap] = rings as [Point[], Point[], Point[]];
      this.quad(low[n]!, low[i]!, waist[i]!, waist[n]!, mid);
      this.quad(waist[n]!, waist[i]!, cap[i]!, cap[n]!, [mid, hi]);
      this.tri([x, y + h, z], cap[n]!, cap[i]!, hi);
    }
    return this;
  }

  /** Flat rounded patch on the ground: shadows, puddles, bays. */
  patch(paint: string, rx: number, rz: number, x: number, y: number, z: number, sides = 8): this {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      this.tri([x, y, z], [x + Math.cos(b) * rx, y, z + Math.sin(b) * rz], [x + Math.cos(a) * rx, y, z + Math.sin(a) * rz], paint);
    }
    return this;
  }

  /** Strip of land along the road. `out` lists distances from the road centre.
   * `facets`: one colour per triangle, for rock. */
  terrain(
    side: -1 | 1, out: readonly number[], length: number, step: number,
    height: (out: number, z: number) => number,
    paint: (out: number, z: number, y: number) => string,
    facets = false,
  ): this {
    for (let z = 0; z < length; z += step) {
      for (let i = 0; i + 1 < out.length; i++) {
        const p = (o: number, dz: number): Point => [side * o, height(o, -z - dz), -z - dz];
        const near = [p(out[i]!, 0), p(out[i + 1]!, 0)] as const;
        const far = [p(out[i]!, step), p(out[i + 1]!, step)] as const;
        const color = (p: Point) => paint(Math.abs(p[0]), p[2], p[1]);
        const [a, b, c, d] = side > 0 ? [near[0], near[1], far[1], far[0]] : [near[1], near[0], far[0], far[1]];
        if (facets) this.tri(a, b, c, color(b)).tri(a, c, d, color(d));
        else this.tri(a, b, c, color(a), color(b), color(c)).tri(a, c, d, color(a), color(c), color(d));
      }
    }
    return this;
  }

  /** Copies another shape into this one. */
  add(other: Shape, x: number, y: number, z: number, turn = 0, size = 1): this {
    const cos = Math.cos(turn), sin = Math.sin(turn);
    for (let i = 0; i < other.pos.length; i += 3) {
      const px = other.pos[i]! * size, pz = other.pos[i + 2]! * size;
      const nx = other.nor[i]!, nz = other.nor[i + 2]!;
      this.pos.push(x + px * cos + pz * sin, y + other.pos[i + 1]! * size, z - px * sin + pz * cos);
      this.nor.push(nx * cos + nz * sin, other.nor[i + 1]!, -nx * sin + nz * cos);
    }
    for (const c of other.col) this.col.push(c);
    for (const u of other.uv) this.uv.push(u);
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

function spin(x: number, z: number, turn: number) {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return (dx: number, y: number, dz: number): Point => [x + dx * cos + dz * sin, y, z - dx * sin + dz * cos];
}
