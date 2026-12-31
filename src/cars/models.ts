// Car shapes. A body is a cross-section swept from nose to tail ("loft").
// Positions along the car are fractions: 0 = nose, 1 = tail. Nose faces -z.
import * as THREE from 'three';
import { block, merge, type BlockShape, type Part } from '../geo';
import { POLICE } from '../police/rules';
import type { CarId, TrafficId } from './cars';

type Paint = THREE.ColorRepresentation;
type Material = 'paint' | 'glass' | 'trim' | 'light' | 'red' | 'blue';
type CarPart = Part & { mat: Material };
type Point = [x: number, y: number, z: number];
/** Value at a position along the car, sorted by position. */
type Knot = readonly [t: number, value: number];
type Section = (t: number) => Point[];

interface Wheel { x: number; y: number; z: number; side: number; steer?: boolean }
interface Rim { rim?: string; spokes?: number }
interface Shape { parts: CarPart[]; wheels: Wheel[]; r: number; rim: Rim }

/** Heights and widths in metres unless noted, see buildBody for how they are used. */
interface BodySpec {
  w: number;
  l: number;
  nose: number;
  hood: number;
  deck: number;
  tail: number;
  roof: number;
  /** Fractions: windscreen base and top, rear window top and base. */
  cab: [number, number, number, number];
  /** Fractions: where the C pillar starts, where the B pillar stands. */
  cp: number;
  bPillar?: number;
  /** Fractions: wheel positions. */
  front?: number;
  rear?: number;
  /** Wheel radius. */
  r?: number;
  /** Factors of the body width. */
  noseW?: number;
  tailW?: number;
  waist?: number;
  roofW?: number;
  baseW?: number;
  roofColor?: Paint;
  /** Ground clearance. */
  low?: number;
  /** 0 = rounded shoulders, 1 = boxy. */
  square?: number;
  flare?: number;
  /** Traffic: far fewer slices, flat arches. */
  lite?: boolean;
}

const DARK = '#141419';
const TRIM = '#24242b';
const GLASS = '#10141f';
const RED = '#ff1f30';
const LAMP = '#fff4d8';
const STEEL = '#b4b7bf';

const box = (
  mat: Material, color: Paint,
  w: number, h: number, l: number, x: number, y: number, z: number, shape?: BlockShape,
): CarPart => ({ ...block(color, w, h, l, x, y, z, shape), mat });
const both = <T>(make: (side: number) => T): T[] => [make(-1), make(1)];

function lerpKnots(knots: readonly Knot[], t: number): number {
  if (t <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [t1, v1] = knots[i];
    const [t0, v0] = knots[i - 1];
    if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  }
  return knots[knots.length - 1][1];
}

// Skin between consecutive slices. Every slice is a list of [x, y, z].
function skin(mat: Material, color: Paint, slices: Point[][], flip: boolean): CarPart {
  const pos = slices.flat(2);
  const n = slices[0].length;
  const index: number[] = [];
  for (let j = 0; j < slices.length - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      if (flip) index.push(a, b, c, b, d, c);
      else index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return { g: g.toNonIndexed(), color, mat };
}

function range(from: number, to: number, knots: readonly Knot[], step = 0.035): number[] {
  const out = new Set([from, to]);
  for (const [t] of knots) if (t > from && t < to) out.add(t);
  const n = Math.ceil((to - from) / step);
  for (let i = 1; i < n; i++) out.add(from + ((to - from) * i) / n);
  return [...out].sort((a, b) => a - b);
}

// Patch of a half cross-section, mirrored left and right.
// `i0..i1` picks points of the section, `lift` raises it off the surface.
function patch(
  mat: Material, color: Paint, section: Section, ts: number[], i0: number, i1: number, lift = 0,
): CarPart[] {
  return both((side) =>
    skin(mat, color, ts.map((t) => section(t).slice(i0, i1 + 1).map(([x, y, z]): Point => [
      side * (x + (x > 0.01 ? lift : 0)), y + lift, z,
    ])), side < 0));
}

function cap(mat: Material, color: Paint, ring: Point[], front: boolean): CarPart {
  const y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const mid: Point = [0, y, ring[0][2]];
  const pos: Point[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < ring.length - 1; i++) {
      const a: Point = [side * ring[i][0], ring[i][1], ring[i][2]];
      const b: Point = [side * ring[i + 1][0], ring[i + 1][1], ring[i + 1][2]];
      pos.push(mid, ...((side > 0) === front ? [a, b] : [b, a]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flat(), 3));
  g.computeVertexNormals();
  return { g, color, mat };
}

// Flat traffic wheel: tyre, rim and dark gaps between five spokes.
function liteWheelParts(r: number, { rim = STEEL }: Rim): CarPart[] {
  const face = 0.12;
  const tyre = new THREE.CylinderGeometry(r, r, face * 2, 14, 1, true).toNonIndexed();
  tyre.rotateZ(Math.PI / 2);
  const disk = (color: Paint, radius: number, sides: number, x: number): CarPart => {
    const g = new THREE.CircleGeometry(radius, sides).toNonIndexed();
    g.rotateY(Math.PI / 2);
    g.translate(x, 0, 0);
    return { g, color, mat: 'trim' };
  };
  const R = r * 0.74;
  const parts: CarPart[] = [
    { g: tyre, color: '#17171b', mat: 'trim' },
    disk('#17171b', r, 14, face),
    disk(rim, R, 14, face + 0.004),
  ];
  for (let i = 0; i < 5; i++) {
    const gap = disk('#1b1b20', R * 0.26, 5, face + 0.008);
    const a = (i / 5) * Math.PI * 2;
    gap.g.translate(0, Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6);
    parts.push(gap);
  }
  return parts;
}

function disc(
  mat: Material, color: Paint, r: number, x: number, y: number, z: number, depth = 0.05,
): CarPart {
  const g = new THREE.CylinderGeometry(r, r, depth, 20).toNonIndexed();
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return { g, color, mat };
}

// Wheel centred on the origin with its outer face towards +x.
function wheelParts(r: number, { rim = STEEL, spokes = 10 }: Rim): CarPart[] {
  const width = 0.24;
  const cyl = (color: Paint, radius: number, w: number, x: number): CarPart => {
    const g = new THREE.CylinderGeometry(radius, radius, w, 22).toNonIndexed();
    g.rotateZ(Math.PI / 2);
    g.translate(x, 0, 0);
    return { g, color, mat: 'trim' };
  };
  const R = r * 0.74;
  const parts = [
    cyl('#17171b', r, width, 0),
    cyl(rim, R, 0.012, width / 2),
    cyl('#1b1b20', R * 0.9, 0.014, width / 2 + 0.002),
    cyl(rim, R * 0.24, 0.03, width / 2 + 0.008),
  ];
  for (let i = 0; i < spokes; i++) {
    const s = box('trim', rim, 0.02, R * 0.92, (R * 2.1) / (spokes + 3), 0, R * 0.46, 0, { tl: 0.75 });
    s.g.rotateX((i / spokes) * Math.PI * 2);
    s.g.translate(width / 2 + 0.01, 0, 0);
    parts.push(s);
  }
  return parts;
}

// ---------- shared body ----------

function buildBody(paint: Paint, o: BodySpec) {
  const {
    w, l, nose, hood, deck, tail, roof, cab, cp,
    r = 0.34, front = 0.19, rear = 0.79, noseW = 0.8, tailW = 0.88, waist = 0.965,
    roofW = 0.7, baseW = 0.86, roofColor = paint, low = 0.2, square = 0, flare = 0.03, bPillar = 0.6, lite = false,
  } = o;
  const z = (t: number) => (t - 0.5) * l;
  const hw = w / 2 - 0.015;
  const [wsBase, wsTop, rwTop, rwBase] = cab;

  const allTops: Knot[] = [
    [0, nose - 0.12], [0.012, nose - 0.04], [0.045, nose], [wsBase, hood], [rwBase, deck], [0.975, tail], [1, tail - 0.05],
  ];
  const tops = allTops.filter(([t], i, all) => i === 0 || t > all[i - 1][0]);
  const widths: Knot[] = [[0, noseW + 0.04], [0.02, noseW + 0.07], [0.07, 0.955], [front, 1], [0.5, waist], [rear, 1], [0.965, 0.975], [1, Math.min(0.97, tailW + 0.06)]];
  const lows: Knot[] = [[0, low + 0.1], [0.05, low], [0.94, low + 0.02], [1, low + 0.14]];

  const section: Section = (t) => {
    const T = lerpKnots(tops, t);
    const W = hw * lerpKnots(widths, t);
    const L = lerpKnots(lows, t);
    const h = T - L;
    const s = square;
    return [
      [0, T + 0.015], [W * 0.55, T + 0.01], [W * (0.83 + 0.08 * s), T - 0.012],
      [W * (0.94 + 0.04 * s), T - h * (0.1 - 0.04 * s)], [W * 0.992, T - h * 0.28],
      [W, T - h * 0.48], [W * 0.985, T - h * 0.78], [W * 0.95, L], [0, L],
    ].map(([x, y]): Point => [x, y, z(t)]);
  };
  const bodyTs = (a: number, b: number) => range(a, b, [...tops, ...widths], lite ? 0.25 : 0.035);

  // Glasshouse: height follows windscreen, roof, rear window.
  const mid = (wsTop + rwTop) / 2;
  const belt = (t: number) => lerpKnots(tops, t) - 0.03;
  const line: Knot[] = [[wsBase, 0], [wsTop, 0.95], [mid, 1], [rwTop, 0.96], [rwBase, 0]];
  const cabin: Section = (t) => {
    const B = belt(t);
    const k = lerpKnots(line, t);
    const H = B + (roof - B) * k;
    const at = (y: number) => hw * (baseW + (roofW - baseW) * ((y - B) / (roof - B)));
    const drop = 0.12 * Math.min(1, k * 1.3) * (1 - 0.4 * square);
    return [
      [0, H], [at(H) * 0.6, H - 0.006 * k], [at(H) * 0.88, H - drop * 0.25],
      [at(H - drop), H - drop], [at((H + B) / 2), (H + B) / 2 - drop * 0.4], [at(B), B],
    ].map(([x, y]): Point => [x, y, z(t)]);
  };
  const cabTs = (a: number, b: number) => range(a, b, line, lite ? 0.2 : 0.03);

  const all = bodyTs(0, 1);
  const parts = [
    ...patch('paint', paint, section, all, 0, 7),
    ...(lite ? [] : patch('trim', DARK, section, all, 7, 8)), // floor
    cap('paint', paint, section(0), true),
    cap('paint', paint, section(1), false),
    ...patch('glass', GLASS, cabin, cabTs(wsBase, rwBase), 0, 5),
    ...patch('paint', roofColor, cabin, cabTs(wsTop, rwTop), 0, 3, 0.012),
    ...patch('paint', paint, cabin, cabTs(wsBase, wsTop), 2, 3, 0.012), // A pillars
    ...patch('paint', paint, cabin, cabTs(rwTop, rwBase), 2, 3, 0.012),
    ...patch('paint', paint, cabin, cabTs(cp, rwBase), 3, 5, 0.012), // C pillars
    ...patch('trim', DARK, cabin, cabTs(bPillar - 0.008, bPillar + 0.008), 3, 5, 0.008),
  ];

  // Sills, shut lines, handles, mirrors
  const side = hw * waist;
  const doorTop = belt(0.5) - 0.14;
  parts.push(
    ...both((x) => box('trim', TRIM, 0.05, 0.09, l * (rear - front) - r * 2.3, x * (side - 0.02), low + 0.06, z((front + rear) / 2))),
    ...both((x) => box('trim', TRIM, 0.008, doorTop - 0.34, 0.012, x * (side + 0.004), (doorTop + 0.34) / 2, z(bPillar + 0.02))),
    ...both((x) => box('trim', TRIM, 0.008, doorTop - 0.34, 0.012, x * (side + 0.006), (doorTop + 0.34) / 2, z(wsBase + 0.06))),
    ...both((x) => box('trim', TRIM, 0.02, 0.022, 0.17, x * (side + 0.004), doorTop - 0.02, z(bPillar - 0.015))),
    ...both((x) => box('paint', paint, 0.17, 0.12, 0.1, x * (hw * baseW + 0.09), belt(wsBase) + 0.13, z(wsBase + 0.075), { tw: 0.9, tl: 0.7 })),
  );

  // Wheel arches: black opening plus a painted lip
  for (const t of [front, rear]) {
    for (const x of [-1, 1]) {
      const hole = new THREE.CircleGeometry(r + 0.055, lite ? 10 : 22, 0, Math.PI).toNonIndexed();
      hole.rotateY((x * Math.PI) / 2);
      hole.translate(x * (hw + 0.006), r, z(t));
      const lip = new THREE.TorusGeometry(r + 0.065, flare, lite ? 3 : 6, lite ? 9 : 22, Math.PI).toNonIndexed();
      lip.rotateY(Math.PI / 2);
      lip.translate(x * (hw - 0.004), r, z(t));
      parts.push({ g: hole, color: '#08080b', mat: 'trim' }, { g: lip, color: paint, mat: 'paint' });
    }
  }

  const wheels: Wheel[] = [front, rear].flatMap((t, i) =>
    both((x) => ({ x: x * (hw - 0.095), y: r, z: z(t), side: x, steer: i === 0 })));
  // Strip that follows the body surface: bonnet bulges, liveries.
  const bodyPatch = (color: Paint, a: number, b: number, i0: number, i1: number, lift: number) =>
    patch('paint', color, section, bodyTs(a, b), i0, i1, lift);
  return { parts, wheels, z, hw, bodyPatch, N: -l / 2, T: l / 2, r };
}

// ---------- trim helpers ----------

const plate = (T: number, y: number) => box('trim', '#e9e7df', 0.5, 0.11, 0.02, 0, y, T + 0.012);
const pipes = (xs: number[], T: number, y = 0.33, r = 0.05) => xs.flatMap((x) => [
  disc('trim', STEEL, r, x, y, T + 0.01, 0.1),
  disc('trim', '#08080b', r * 0.75, x, y, T + 0.035, 0.06),
]);
const diffuser = (T: number, w: number, y = 0.36) => [
  box('trim', TRIM, w, 0.17, 0.08, 0, y, T - 0.02),
  ...[-0.3, -0.1, 0.1, 0.3].map((x) => box('trim', '#0b0b0e', 0.02, 0.15, 0.06, x, y - 0.02, T + 0.02)),
];
const lampBox = (x: number, y: number, z: number, w: number, h: number) => [
  box('trim', DARK, w + 0.05, h + 0.05, 0.05, x, y, z),
  box('light', LAMP, w, h, 0.06, x, y, z),
];
const tailBox = (x: number, y: number, z: number, w: number, h: number) => box('light', RED, w, h, 0.05, x, y, z);
const intake = (N: number, w: number, h: number, y: number) => box('trim', '#0b0b0e', w, h, 0.05, 0, y, N + 0.012);

interface WingSpec { w: number; y: number; z: number; chord: number; postY: number; postX: number }

function wing(color: Paint, { w, y, z, chord, postY, postX }: WingSpec): CarPart[] {
  return [
    box('trim', color, w, 0.035, chord, 0, y, z, { tl: 0.9 }),
    ...both((x) => box('trim', DARK, 0.035, y - postY, 0.16, x * postX, (y + postY) / 2, z - 0.04)),
    ...both((x) => box('trim', color, 0.025, 0.17, chord + 0.06, x * (w / 2), y - 0.03, z)),
  ];
}

function e46(paint: Paint, extra: Partial<BodySpec>) {
  const b = buildBody(paint, {
    l: 4.49, w: 1.78, nose: 0.72, hood: 0.92, deck: 1.0, tail: 0.98, roof: 1.37,
    cab: [0.3, 0.45, 0.68, 0.83], cp: 0.71, bPillar: 0.585, noseW: 0.84, tailW: 0.9, roofW: 0.72, ...extra,
  });
  const { N, T } = b;
  b.parts.push(
    ...both((x) => disc('trim', DARK, 0.115, x * 0.62, 0.61, N + 0.0, 0.07)),
    ...both((x) => box('trim', DARK, 0.42, 0.17, 0.05, x * 0.52, 0.61, N + 0.004)),
    ...[0.4, 0.61].flatMap((x) => both((s) => disc('light', LAMP, 0.072, s * x, 0.61, N - 0.005, 0.07))),
    ...both((x) => box('trim', STEEL, 0.235, 0.135, 0.05, x * 0.135, 0.6, N - 0.005)),
    ...both((x) => box('trim', '#0b0b0e', 0.2, 0.1, 0.06, x * 0.135, 0.6, N - 0.008)),
    intake(N, 1.05, 0.13, 0.4),
    // Tail lights: tall outer lamp stepping inwards, with the clear strip
    ...both((x) => tailBox(x * 0.63, 0.81, T, 0.3, 0.16)),
    ...both((x) => tailBox(x * 0.41, 0.835, T, 0.18, 0.11)),
    ...both((x) => box('light', '#ffd9c2', 0.42, 0.028, 0.055, x * 0.54, 0.795, T + 0.002)),
    plate(T, 0.7),
    ...diffuser(T, 1.2),
    ...pipes([-0.56, -0.43, 0.43, 0.56], T, 0.34, 0.046),
  );
  return b;
}

// Letters of 3 x 5 dots, one digit per row from the top.
const LETTERS = { P: '75744', O: '75557', L: '44447', I: '72227', C: '74447', E: '74647' };

/** Text lying on a roof or bonnet. dir 1: read from behind the car, -1: from the front. */
function flatText(word: (keyof typeof LETTERS)[], color: Paint, dir: 1 | -1, y: number, z: number, tilt = 0): CarPart[] {
  const dot = 0.052, long = 0.09;
  return word.flatMap((letter, n) => [...LETTERS[letter]].flatMap((row, r) =>
    [0, 1, 2].filter((c) => Number(row) & (4 >> c)).map((c): CarPart => {
      const g = new THREE.PlaneGeometry(dot, long).toNonIndexed();
      g.rotateX(-Math.PI / 2);
      const across = (n * 4 + c + 0.5 - (word.length * 4 - 1) / 2) * dot, down = (r - 2) * long;
      g.translate(across, 0, down);
      if (dir < 0) g.rotateY(Math.PI);
      g.rotateX(tilt);
      g.translate(0, y, z);
      return { g, color, mat: 'trim' };
    })));
}

// ---------- the cars ----------

const SHAPES: Record<CarId | TrafficId | 'police', (paint: Paint) => Shape> = {
  gti(paint) {
    const b = buildBody(paint, {
      l: 4.28, w: 1.79, nose: 0.8, hood: 0.96, deck: 1.0, tail: 0.98, roof: 1.46,
      cab: [0.26, 0.42, 0.9, 0.985], cp: 0.8, bPillar: 0.56, front: 0.2, rear: 0.81, roofW: 0.74, tailW: 0.9,
    });
    const { N, T, z } = b;
    b.parts.push(
      box('paint', paint, 1.12, 0.045, 0.3, 0, 1.455, z(0.925)),
      ...both((x) => lampBox(x * 0.53, 0.63, N, 0.32, 0.11)).flat(),
      box('trim', DARK, 0.7, 0.09, 0.05, 0, 0.63, N + 0.006),
      box('light', RED, 1.2, 0.016, 0.06, 0, 0.565, N),
      intake(N, 1.15, 0.16, 0.42),
      ...both((x) => tailBox(x * 0.6, 0.8, T, 0.34, 0.15)),
      disc('trim', STEEL, 0.06, 0, 0.8, T),
      plate(T, 0.62), ...diffuser(T, 1.2), ...pipes([-0.52, 0.52], T, 0.34, 0.06),
    );
    return { ...b, rim: { spokes: 5 } };
  },

  m3e46(paint) {
    const b = e46(paint, {});
    b.parts.push(
      ...both((x) => box('trim', DARK, 0.012, 0.07, 0.24, x * (b.hw + 0.004), 0.68, b.z(0.305))), // wing vents
      box('paint', paint, 1.25, 0.035, 0.09, 0, 0.995, b.z(0.975)),
      ...b.bodyPatch(paint, 0.07, 0.28, 0, 1, 0.022), // power dome
    );
    return { ...b, rim: { spokes: 10, rim: '#c9ccd3' } };
  },

  m3gtr(paint) {
    const BLUE = '#123a9e';
    const b = e46(paint, { w: 1.9, l: 4.52, roof: 1.33, low: 0.13, flare: 0.05, waist: 0.93, r: 0.345 });
    const { N, T, z, hw } = b;
    b.parts.push(
      // Blue on silver livery
      ...b.bodyPatch(BLUE, 0.0, 0.17, 2, 6, 0.006),
      ...b.bodyPatch(BLUE, 0.36, 0.64, 5, 7, 0.006),
      ...b.bodyPatch(BLUE, 0.7, 1, 3, 5, 0.006),
      ...b.bodyPatch(BLUE, 0.05, 0.29, 0, 1, 0.02),
      ...b.bodyPatch(BLUE, 0.84, 0.985, 0, 1, 0.006),
      ...both((x) => box('trim', DARK, 0.3, 0.02, 0.34, x * 0.36, 0.875, z(0.2), { rot: [0.13, 0, 0] })), // bonnet vents
      box('trim', DARK, 0.34, 0.09, 0.5, 0, 1.36, z(0.53), { tw: 0.8, tl: 0.5, tz: 0.1 }), // roof scoop
      box('trim', DARK, 1.72, 0.03, 0.22, 0, 0.15, N + 0.06), // splitter
      ...both((x) => box('trim', DARK, 0.06, 0.05, 2.0, x * (hw - 0.02), 0.13, z(0.49))),
      ...both((x) => disc('trim', STEEL, 0.05, x * (hw - 0.02), 0.2, z(0.66), 0.22)), // side pipes
      ...wing(DARK, { w: 1.72, y: 1.36, z: T - 0.16, chord: 0.36, postY: 0.97, postX: 0.48 }),
    );
    return { ...b, rim: { spokes: 10, rim: '#d9dce2' } };
  },

  m4(paint) {
    const b = buildBody(paint, {
      l: 4.79, w: 1.89, nose: 0.78, hood: 0.94, deck: 1.02, tail: 1.01, roof: 1.39,
      cab: [0.31, 0.47, 0.68, 0.87], cp: 0.73, bPillar: 0.61, front: 0.18, rear: 0.78, r: 0.355,
      roofColor: '#1c1c22', noseW: 0.86, tailW: 0.9, waist: 0.94, flare: 0.036,
    });
    const { N, T, z } = b;
    b.parts.push(
      ...b.bodyPatch(paint, 0.06, 0.29, 0, 1, 0.025),
      ...both((x) => box('trim', '#0b0b0e', 0.24, 0.4, 0.05, x * 0.15, 0.5, N - 0.005, { tw: 1.1 })),
      ...[0.42, 0.52, 0.62].map((y) => box('trim', STEEL, 0.5, 0.012, 0.06, 0, y, N - 0.007)),
      ...both((x) => lampBox(x * 0.57, 0.65, N, 0.36, 0.07)).flat(),
      ...both((x) => box('trim', '#0b0b0e', 0.26, 0.2, 0.05, x * 0.55, 0.42, N + 0.01)),
      ...both((x) => tailBox(x * 0.57, 0.86, T, 0.42, 0.055)),
      ...both((x) => tailBox(x * 0.75, 0.82, T, 0.07, 0.13)),
      box('trim', DARK, 1.45, 0.04, 0.14, 0, 1.03, z(0.975)),
      plate(T, 0.68), ...diffuser(T, 1.35, 0.38), ...pipes([-0.52, -0.37, 0.37, 0.52], T, 0.34, 0.058),
    );
    return { ...b, rim: { spokes: 10, rim: '#3a3a42' } };
  },

  p911(paint) {
    const b = buildBody(paint, {
      l: 4.57, w: 1.85, nose: 0.66, hood: 0.88, deck: 0.98, tail: 0.86, roof: 1.29,
      cab: [0.27, 0.43, 0.58, 0.94], cp: 0.68, bPillar: 0.57, front: 0.21, rear: 0.79, r: 0.35,
      noseW: 0.72, tailW: 0.84, waist: 0.92, roofW: 0.68, baseW: 0.82,
    });
    const { N, T, z } = b;
    b.parts.push(
      ...both((x): CarPart => { // round headlights on raised wings
        const g = new THREE.SphereGeometry(0.15, 16, 10).toNonIndexed();
        g.scale(1, 0.95, 1.3);
        g.translate(x * 0.62, 0.62, z(0.055));
        return { g, color: LAMP, mat: 'light' };
      }),
      ...both((x) => box('paint', paint, 0.42, 0.13, 1.0, x * 0.61, 0.75, z(0.17), { tw: 0.6, tl: 0.75, rot: [0.1, 0, 0] })),
      ...both((x) => box('trim', '#0b0b0e', 0.3, 0.12, 0.05, x * 0.4, 0.36, N + 0.008)),
      tailBox(0, 0.72, T, 1.42, 0.045),
      ...[0, 1, 2].map((i) => box('trim', DARK, 0.85, 0.02, 0.05, 0, 0.99 - i * 0.022, z(0.9 + i * 0.022))),
      plate(T, 0.58), ...diffuser(T, 1.3, 0.36), ...pipes([-0.09, 0.09], T, 0.37, 0.06),
      ...wing(DARK, { w: 1.7, y: 1.3, z: T - 0.14, chord: 0.34, postY: 0.84, postX: 0.42 }),
    );
    return { ...b, rim: { spokes: 10, rim: '#d5a739' } };
  },

  r34(paint) {
    const b = buildBody(paint, {
      l: 4.6, w: 1.79, nose: 0.78, hood: 0.94, deck: 1.03, tail: 1.02, roof: 1.36,
      cab: [0.31, 0.45, 0.68, 0.81], cp: 0.72, bPillar: 0.59, front: 0.19, rear: 0.78,
      noseW: 0.9, tailW: 0.93, square: 0.6, roofW: 0.74, waist: 0.95, flare: 0.04,
    });
    const { N, T, z } = b;
    b.parts.push(
      ...both((x) => lampBox(x * 0.58, 0.62, N, 0.32, 0.12)).flat(),
      box('trim', '#0b0b0e', 0.62, 0.08, 0.05, 0, 0.62, N + 0.008),
      intake(N, 1.2, 0.2, 0.4),
      ...both((x) => disc('light', RED, 0.105, x * 0.64, 0.81, T)),
      ...both((x) => disc('light', RED, 0.08, x * 0.41, 0.81, T)),
      ...both((x) => disc('light', '#7a0d18', 0.045, x * 0.64, 0.81, T + 0.005)),
      plate(T, 0.62), ...diffuser(T, 1.3), ...pipes([0.5], T, 0.34, 0.075),
      box('paint', paint, 1.5, 0.05, 0.28, 0, 1.31, z(0.95)),
      ...both((x) => box('paint', paint, 0.05, 0.32, 0.24, x * 0.72, 1.16, z(0.945))),
      box('trim', DARK, 1.2, 0.025, 0.16, 0, 1.19, z(0.95)),
    );
    return { ...b, rim: { spokes: 6, rim: '#6d7078' } };
  },

  gtr(paint) {
    const b = buildBody(paint, {
      l: 4.71, w: 1.9, nose: 0.8, hood: 0.97, deck: 1.05, tail: 1.03, roof: 1.37,
      cab: [0.31, 0.47, 0.64, 0.88], cp: 0.7, bPillar: 0.6, front: 0.19, rear: 0.78, r: 0.355,
      noseW: 0.88, tailW: 0.92, square: 0.35, waist: 0.94,
    });
    const { N, T, z } = b;
    b.parts.push(
      intake(N, 0.85, 0.36, 0.5),
      box('trim', STEEL, 0.62, 0.03, 0.06, 0, 0.61, N),
      ...both((x) => lampBox(x * 0.66, 0.65, N, 0.18, 0.13)).flat(),
      ...both((x) => box('trim', '#0b0b0e', 0.2, 0.05, 0.12, x * 0.3, 0.915, z(0.2), { rot: [0.12, 0, 0] })),
      ...both((x) => disc('light', RED, 0.105, x * 0.68, 0.82, T)),
      ...both((x) => disc('light', RED, 0.09, x * 0.43, 0.82, T)),
      ...[0.68, 0.43].flatMap((x) => both((s) => disc('trim', DARK, 0.045, s * x, 0.82, T + 0.008))),
      plate(T, 0.66), ...diffuser(T, 1.35, 0.38), ...pipes([-0.62, -0.47, 0.47, 0.62], T, 0.35, 0.062),
      box('paint', paint, 1.56, 0.045, 0.28, 0, 1.25, z(0.955)),
      ...both((x) => box('paint', paint, 0.06, 0.24, 0.2, x * 0.66, 1.13, z(0.955))),
    );
    return { ...b, rim: { spokes: 7, rim: '#50525a' } };
  },

  supra(paint) {
    const b = buildBody(paint, {
      l: 4.52, w: 1.81, nose: 0.68, hood: 0.89, deck: 0.99, tail: 0.95, roof: 1.27,
      cab: [0.33, 0.48, 0.62, 0.89], cp: 0.7, bPillar: 0.6, front: 0.2, rear: 0.77,
      noseW: 0.72, tailW: 0.82, waist: 0.94, roofW: 0.68, baseW: 0.82,
    });
    const { N, T, z } = b;
    b.parts.push(
      ...both((x) => lampBox(x * 0.46, 0.58, N, 0.27, 0.1)).flat(),
      intake(N, 0.62, 0.16, 0.38),
      box('trim', DARK, 1.36, 0.17, 0.04, 0, 0.76, T),
      ...[0.58, 0.41, 0.26].flatMap((x, i) => both((s) => disc('light', i === 2 ? '#ff8a1f' : RED, 0.068, s * x, 0.76, T + 0.01))),
      plate(T, 0.58), ...diffuser(T, 1.05), ...pipes([0.48], T, 0.34, 0.08),
      // The tall hoop wing
      box('paint', paint, 1.42, 0.05, 0.26, 0, 1.32, z(0.945)),
      ...both((x) => box('paint', paint, 0.06, 0.42, 0.24, x * 0.68, 1.12, z(0.94))),
    );
    return { ...b, rim: { spokes: 5, rim: '#d4d7dd' } };
  },

  rs6(paint) {
    const b = buildBody(paint, {
      l: 4.99, w: 1.95, nose: 0.82, hood: 0.98, deck: 1.04, tail: 1.0, roof: 1.46,
      cab: [0.27, 0.41, 0.87, 0.98], cp: 0.86, bPillar: 0.53, front: 0.18, rear: 0.78, r: 0.37,
      noseW: 0.88, tailW: 0.9, waist: 0.94, square: 0.25, roofW: 0.74, flare: 0.045,
    });
    const { N, T, z } = b;
    b.parts.push(
      intake(N, 0.85, 0.32, 0.55),
      ...[0.46, 0.53, 0.6, 0.67].map((y) => box('trim', '#2b2b33', 0.83, 0.012, 0.06, 0, y, N + 0.01)),
      ...both((x) => lampBox(x * 0.65, 0.68, N, 0.28, 0.08)).flat(),
      ...both((x) => box('trim', '#0b0b0e', 0.24, 0.2, 0.05, x * 0.63, 0.44, N + 0.008)),
      ...both((x) => box('trim', STEEL, 0.03, 0.03, 2.0, x * 0.6, 1.47, z(0.64))), // roof rails
      box('paint', paint, 1.2, 0.04, 0.26, 0, 1.45, z(0.9)),
      ...both((x) => tailBox(x * 0.62, 0.84, T, 0.42, 0.1)),
      tailBox(0, 0.86, T, 0.86, 0.02),
      plate(T, 0.7), ...diffuser(T, 1.4, 0.38),
      ...both((x): CarPart => { // oval pipes
        const g = new THREE.CylinderGeometry(0.075, 0.075, 0.1, 20).toNonIndexed();
        g.rotateX(Math.PI / 2);
        g.scale(1.6, 0.9, 1);
        g.translate(x * 0.58, 0.35, T + 0.01);
        return { g, color: '#5b5d66', mat: 'trim' };
      }),
    );
    return { ...b, rim: { spokes: 7, rim: '#2f3037' } };
  },

  f40(paint) {
    const b = buildBody(paint, {
      l: 4.36, w: 1.97, nose: 0.54, hood: 0.78, deck: 0.95, tail: 0.92, roof: 1.13,
      cab: [0.25, 0.42, 0.58, 0.78], cp: 0.6, bPillar: 0.57, front: 0.2, rear: 0.77, r: 0.335,
      noseW: 0.82, tailW: 0.95, square: 0.5, waist: 0.93, roofW: 0.66, baseW: 0.78, low: 0.15,
    });
    const { N, T, z, hw } = b;
    b.parts.push(
      ...both((x) => lampBox(x * 0.6, 0.4, N, 0.26, 0.06)).flat(),
      intake(N, 0.62, 0.09, 0.3),
      ...both((x) => box('trim', '#0b0b0e', 0.012, 0.17, 0.26, x * (hw * 0.965 + 0.008), 0.62, z(0.62))), // side ducts
      ...[0.66, 0.69, 0.72, 0.75].map((t) => box('trim', DARK, 0.8, 0.02, 0.05, 0, 1.1 - (t - 0.6) * 0.95, z(t))),
      box('trim', DARK, 1.6, 0.3, 0.04, 0, 0.68, T),
      ...[0.68, 0.46].flatMap((x) => both((s) => disc('light', RED, 0.082, s * x, 0.71, T + 0.01))),
      plate(T, 0.5), ...diffuser(T, 1.4, 0.32),
      ...pipes([-0.13, 0, 0.13], T, 0.36, 0.05),
      // Full-width wing growing out of the rear wings
      box('paint', paint, 1.84, 0.05, 0.34, 0, 1.24, z(0.945)),
      ...both((x) => box('paint', paint, 0.06, 0.36, 0.42, x * 0.89, 1.06, z(0.93), { tl: 0.8, tz: 0.03 })),
    );
    return { ...b, rim: { spokes: 5, rim: '#c4c7ce' } };
  },

  huracan(paint) {
    const b = buildBody(paint, {
      l: 4.52, w: 1.93, nose: 0.52, hood: 0.76, deck: 0.94, tail: 0.88, roof: 1.16,
      cab: [0.19, 0.42, 0.55, 0.9], cp: 0.6, bPillar: 0.55, front: 0.19, rear: 0.78, r: 0.35,
      noseW: 0.84, tailW: 0.92, square: 0.55, waist: 0.92, roofW: 0.62, baseW: 0.78, low: 0.14,
    });
    const { N, T, z, hw } = b;
    b.parts.push(
      ...both((x) => lampBox(x * 0.62, 0.41, N, 0.28, 0.05)).flat(),
      ...both((x) => box('trim', '#0b0b0e', 0.44, 0.13, 0.05, x * 0.5, 0.3, N + 0.01)),
      ...both((x) => box('trim', '#0b0b0e', 0.012, 0.2, 0.36, x * (hw * 0.955 + 0.01), 0.55, z(0.63), { tl: 0.6 })),
      ...[0.65, 0.7, 0.75, 0.8].map((t) => box('trim', DARK, 0.86, 0.03, 0.09, 0, 1.13 - (t - 0.55) * 0.55, z(t))),
      box('trim', '#0b0b0e', 1.55, 0.14, 0.04, 0, 0.7, T),
      // Y-shaped lamps
      ...both((x) => tailBox(x * 0.63, 0.7, T + 0.01, 0.24, 0.035)),
      ...both((x) => box('light', RED, 0.2, 0.03, 0.05, x * 0.44, 0.735, T + 0.01, { rot: [0, 0, -x * 0.35] })),
      ...both((x) => box('light', RED, 0.2, 0.03, 0.05, x * 0.44, 0.665, T + 0.01, { rot: [0, 0, x * 0.35] })),
      box('paint', paint, 1.5, 0.035, 0.18, 0, 0.92, z(0.97)),
      plate(T, 0.54), ...diffuser(T, 1.5, 0.33), ...pipes([-0.42, -0.3, 0.3, 0.42], T, 0.42, 0.05),
    );
    return { ...b, rim: { spokes: 5, rim: '#26262d' } };
  },

  g63(paint) {
    const b = buildBody(paint, {
      l: 4.87, w: 1.98, nose: 1.14, hood: 1.18, deck: 1.2, tail: 1.2, roof: 1.96,
      cab: [0.3, 0.355, 0.955, 0.975], cp: 0.9, bPillar: 0.56, front: 0.18, rear: 0.8, r: 0.43,
      noseW: 0.93, tailW: 0.95, square: 1, waist: 0.97, roofW: 0.82, baseW: 0.88, low: 0.36, flare: 0.06,
    });
    const { N, T, z, hw } = b;
    b.parts.push(
      box('trim', '#0b0b0e', 0.86, 0.34, 0.05, 0, 0.86, N),
      ...[-0.32, -0.16, 0, 0.16, 0.32].map((x) => box('trim', STEEL, 0.03, 0.32, 0.06, x, 0.86, N - 0.005)),
      ...both((x) => disc('light', LAMP, 0.135, x * 0.67, 0.88, N)),
      ...both((x) => box('light', '#ff9d1f', 0.2, 0.06, 0.12, x * 0.72, 1.18, z(0.05))),
      box('trim', TRIM, 1.8, 0.2, 0.1, 0, 0.54, N + 0.0),
      box('trim', TRIM, 1.8, 0.18, 0.1, 0, 0.56, T - 0.01),
      disc('trim', '#17171b', 0.36, 0, 1.13, T + 0.06, 0.16),
      disc('trim', paint, 0.29, 0, 1.13, T + 0.075, 0.16),
      ...both((x) => tailBox(x * 0.75, 0.72, T, 0.24, 0.1)),
      ...both((x) => box('trim', DARK, 0.03, 0.07, 2.9, x * (hw - 0.005), 0.86, z(0.5))), // rub strip
      ...both((x) => box('trim', STEEL, 0.07, 0.07, 1.3, x * (hw - 0.03), 0.38, z(0.49))),
    );
    return { ...b, rim: { spokes: 5, rim: '#34343c' } };
  },

  // ---------- traffic ----------

  sedan(paint) {
    const b = buildBody(paint, {
      l: 4.4, w: 1.8, nose: 0.78, hood: 0.94, deck: 1.02, tail: 1.0, roof: 1.45,
      cab: [0.27, 0.41, 0.7, 0.86], cp: 0.75, bPillar: 0.55, r: 0.33, noseW: 0.84, tailW: 0.9, lite: true,
    });
    b.parts.push(
      ...both((x) => tailBox(x * 0.58, 0.82, b.T, 0.36, 0.14)),
      box('trim', STEEL, 0.6, 0.025, 0.04, 0, 0.84, b.T),
      plate(b.T, 0.68), ...diffuser(b.T, 1.2),
    );
    return { ...b, rim: { spokes: 5 } };
  },

  van(paint) {
    const b = buildBody(paint, {
      l: 5.2, w: 1.95, nose: 0.95, hood: 1.12, deck: 1.16, tail: 1.16, roof: 2.0,
      cab: [0.13, 0.27, 0.975, 0.99], cp: 0.42, bPillar: 0.3, front: 0.17, rear: 0.8, r: 0.35,
      noseW: 0.86, tailW: 0.95, square: 0.8, roofW: 0.84, baseW: 0.93, waist: 0.99, lite: true,
    });
    b.parts.push(
      box('trim', GLASS, 1.35, 0.46, 0.03, 0, 1.55, b.T - 0.05),
      box('trim', TRIM, 0.015, 1.4, 0.02, 0, 1.15, b.T + 0.005),
      ...both((x) => tailBox(x * 0.8, 0.98, b.T - 0.01, 0.12, 0.42)),
      plate(b.T, 0.62), box('trim', TRIM, 1.75, 0.16, 0.08, 0, 0.42, b.T - 0.02),
    );
    return { ...b, rim: { spokes: 5 } };
  },

  truck(paint) {
    const parts = [
      box('trim', '#dcd8cf', 2.3, 2.5, 6.5, 0, 2.2, 1.2),
      box('trim', '#8e8a84', 2.32, 0.07, 6.52, 0, 0.98, 1.2),
      box('trim', '#8e8a84', 2.32, 0.07, 6.52, 0, 3.42, 1.2),
      box('trim', paint, 2.32, 0.34, 5.6, 0, 2.1, 1.2),
      ...both((x) => box('trim', '#bdb8af', 1.1, 2.3, 0.03, x * 0.565, 2.2, 4.455)),
      ...both((x) => box('trim', '#77736d', 0.035, 2.2, 0.04, x * 0.2, 2.2, 4.475)),
      box('trim', paint, 2.2, 1.9, 1.8, 0, 1.65, -3.4, { tw: 0.93, tl: 0.84, tz: 0.12 }),
      box('glass', GLASS, 2.0, 0.7, 0.1, 0, 2.05, -4.2),
      box('trim', TRIM, 2.1, 0.3, 8.7, 0, 0.72, 0),
      box('trim', '#d23b32', 2.1, 0.1, 0.05, 0, 0.62, 4.46),
      plate(4.46, 0.45),
      ...both((x) => tailBox(x * 0.85, 0.8, 4.46, 0.36, 0.14)),
    ];
    const wheels: Wheel[] = [-3.2, 2.3, 3.4].flatMap((z) => both((x) => ({ x: x * 1.0, y: 0.48, z, side: x })));
    return { parts, wheels, r: 0.48, rim: { spokes: 6, rim: '#9a9ca3' } };
  },

  // ---------- police ----------

  police(paint) {
    const WHITE = '#f1f2f4';
    const b = buildBody(paint, {
      ...POLICE.size, nose: 0.82, hood: 0.98, deck: 1.05, tail: 1.03, roof: 1.47,
      cab: [0.28, 0.41, 0.69, 0.84], cp: 0.74, bPillar: 0.55, r: 0.35, noseW: 0.88, tailW: 0.92, square: 0.4,
      roofColor: WHITE, flare: 0.045, lite: true,
    });
    const { N, T, z } = b;
    const name = [...'POLICE'] as (keyof typeof LETTERS)[];
    b.parts.push(
      ...b.bodyPatch(WHITE, 0.33, 0.66, 3, 6, 0.006), // doors
      ...b.bodyPatch(WHITE, 0.87, 0.97, 0, 2, 0.008), // boot lid
      ...flatText(name, '#14161d', 1, 1.5, z(0.61)),
      ...flatText(name, WHITE, -1, 0.95, z(0.15), 0.12),
      ...both((x) => lampBox(x * 0.62, 0.68, N, 0.34, 0.12)).flat(),
      intake(N, 0.8, 0.16, 0.66), intake(N, 1.2, 0.14, 0.42),
      ...both((x) => box('trim', '#3a3c44', 0.07, 0.5, 0.09, x * 0.36, 0.6, N - 0.08)), // push bar
      ...[0.5, 0.78].map((y) => box('trim', '#3a3c44', 0.95, 0.07, 0.07, 0, y, N - 0.1)),
      ...both((x) => tailBox(x * 0.6, 0.86, T, 0.44, 0.13)),
      box('trim', WHITE, 0.62, 0.12, 0.03, 0, 0.86, T + 0.004),
      plate(T, 0.64), ...diffuser(T, 1.3),
      box('trim', DARK, 1.32, 0.07, 0.34, 0, 1.52, z(0.485)),
      box('red', '#ffffff', 0.58, 0.15, 0.3, -0.34, 1.62, z(0.485), { tw: 0.94, tl: 0.8 }),
      box('blue', '#ffffff', 0.58, 0.15, 0.3, 0.34, 1.62, z(0.485), { tw: 0.94, tl: 0.8 }),
    );
    return { ...b, rim: { spokes: 5, rim: '#8b8f99' } };
  },
};

// ---------- assembly ----------

const materials = {
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.3 }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.12 }),
  trim: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.55 }),
  light: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
const trafficMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const shadowMat = new THREE.MeshBasicMaterial({ color: '#0c0a18', transparent: true, opacity: 0.38, depthWrite: false });
const blinkMat = new THREE.MeshBasicMaterial({ color: '#ffb01f' });
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const blinkGeo = new THREE.BoxGeometry(0.34, 0.26, 0.12);

interface Geometries {
  wheels: Wheel[];
  r: number;
  layers: [THREE.BufferGeometry, THREE.Material][];
  /** Shared wheel, only when wheels are separate. */
  wheel?: THREE.BufferGeometry;
}
/** Never emptied: one entry per car and per traffic colour, under 10 MB in all. */
const cache = new Map<string, Geometries>();

function placeWheel(parts: CarPart[], w: Wheel): CarPart[] {
  return parts.map((part) => {
    const copy = part.g.clone();
    if (w.side < 0) copy.rotateY(Math.PI);
    copy.translate(w.x, w.y, w.z);
    return { ...part, g: copy };
  });
}

function geometries(type: CarId | TrafficId, paint: string, detailed: boolean): Geometries {
  const key = `${type} ${paint} ${detailed}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const shape = SHAPES[type](paint);
  const out: Geometries = { wheels: shape.wheels, r: shape.r, layers: [] };
  if (detailed) {
    for (const mat of ['paint', 'glass', 'trim', 'light'] as const) {
      const parts = shape.parts.filter((p) => p.mat === mat);
      if (parts.length) out.layers.push([merge(parts), materials[mat]]);
    }
    out.wheel = merge(wheelParts(shape.r, shape.rim));
  } else {
    const wheel = liteWheelParts(shape.r, shape.rim);
    const parts = [...shape.parts, ...shape.wheels.flatMap((w) => placeWheel(wheel, w))];
    out.layers.push(
      [merge(parts.filter((p) => p.mat !== 'light')), trafficMat],
      [merge(parts.filter((p) => p.mat === 'light')), materials.light],
    );
  }
  cache.set(key, out);
  return out;
}

/** The police car in one piece per material, for instanced drawing. */
export function policeCar() {
  const shape = SHAPES.police('#171a22');
  const wheel = liteWheelParts(shape.r, shape.rim);
  const parts = [...shape.parts, ...shape.wheels.flatMap((w) => placeWheel(wheel, w))];
  const only = (...mats: Material[]) => merge(parts.filter((p) => mats.includes(p.mat)));
  return { body: only('paint', 'glass', 'trim'), lamps: only('light'), red: only('red'), blue: only('blue') };
}

export interface CarModel extends THREE.Group {
  userData: {
    /** Tilts on its own, shadow and wheels stay flat. */
    chassis: THREE.Group;
    /** Left and right, traffic only. */
    blinkers: THREE.Mesh[];
    /** Player only. */
    wheels: { hub: THREE.Group; spin: THREE.Group; steer?: boolean }[];
    wheelRadius: number;
  };
}

// detailed: glossy materials and separate wheels that spin and steer (player only).
export function makeCar(
  type: CarId | TrafficId, paint: string, size: { w: number; l: number }, { detailed = false } = {},
): CarModel {
  const geo = geometries(type, paint, detailed);
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  for (const [g, m] of geo.layers) chassis.add(new THREE.Mesh(g, m));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.scale.set(size.w + 0.35, 1, size.l + 0.4);
  shadow.position.y = 0.03;
  root.add(shadow, chassis);

  const wheels = !detailed ? [] : geo.wheels.map((w) => {
    const hub = new THREE.Group();
    const mesh = new THREE.Mesh(geo.wheel, materials.trim);
    if (w.side < 0) mesh.rotation.y = Math.PI;
    const spin = new THREE.Group();
    spin.add(mesh);
    hub.add(spin);
    hub.position.set(w.x, w.y, w.z);
    root.add(hub);
    return { hub, spin, steer: w.steer };
  });

  const blinkers = detailed ? [] : [-1, 1].map((side) => {
    const m = new THREE.Mesh(blinkGeo, blinkMat);
    m.position.set(side * (size.w / 2), 0.95, size.l / 2);
    m.visible = false;
    chassis.add(m);
    return m;
  });
  return Object.assign(root, { userData: { chassis, blinkers, wheels, wheelRadius: geo.r } });
}
