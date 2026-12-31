// Draws the police: chasers, their lights, the aim warning, wrecks and the roadblock.
// Every kind of thing is one instanced mesh, so the number of cars does not matter.
import * as THREE from 'three';
import { policeCar } from '../cars/models';
import { createParticles } from '../particles';
import { LANES, LANE_W, laneX } from '../sim';
import type { SimState } from '../sim';
import { Shape } from '../world/shapes';
import type { Point } from '../world/shapes';
import { softSpot } from '../world/textures';
import { POLICE } from './rules';
import type { Chaser } from './types';

const MAX_CARS = POLICE.maxChasers + LANES - 1;
const OPEN = '#2bff88';
const CLOSED = '#ff3b3b';
const WARN = '#ff5a1f';
const SMOKE_SECONDS = 1.6;

/** Brightness of the red half, 0 to 1; the blue half gets the rest.
 * Slow and without hard edges, because flicker can trigger seizures. */
export function redLight(time: number, calm: boolean): number {
  return 0.5 + (calm ? 0.2 : 0.5) * Math.sin(time * Math.PI * 2 * (calm ? 0.3 : 0.9));
}

// ---------- shapes ----------

/** Arrow head lying on the road, pointing to -z. */
function roadChevron(s: Shape, color: string, x: number, z: number, w: number, opacity: number) {
  const y = 0.035, long = 1.1, slope = w * 0.45;
  for (const side of [-1, 1]) {
    s.quad([x + side * w / 2, y, z + slope], [x, y, z], [x, y, z - long], [x + side * w / 2, y, z + slope - long], color).fade(opacity, opacity);
  }
}

/** Signs and barriers across the road with one lane left open. They ride on trailers behind the
 * police cars, because a roadblock is as slow as the traffic but never stands still. */
function roadblockShapes(openLane: number) {
  const solid = new Shape(), signs = new Shape();
  solid.box('#4a4e5a', LANES * LANE_W - 0.8, 0.26, 0.26, 0, 5.45, 0);
  for (let lane = 0; lane < LANES; lane++) {
    const x = laneX(lane);
    const at = (dx: number, dy: number): Point => [x + dx, 4.9 + dy, 0.18];
    solid.box('#14161d', 2.1, 1.9, 0.12, x, 3.95, 0.06);
    if (lane === openLane) {
      signs.quad(at(-0.17, -0.1), at(0.17, -0.1), at(0.17, 0.75), at(-0.17, 0.75), OPEN);
      signs.tri(at(-0.62, 0.02), at(0, -0.75), at(0.62, 0.02), OPEN);
      for (let i = 0; i < 8; i++) roadChevron(signs, OPEN, x, 8 + i * 9, 1.9, 0.75);
      for (const side of [-1, 1]) signs.flat(OPEN, 0.14, 74, x + side * 1.35, 0.03, 40).fade(0.5, 0.5);
      continue;
    }
    for (const turn of [-1, 1]) {
      signs.quad(at(-0.62 * turn - 0.14, -0.62), at(-0.62 * turn + 0.14, -0.62), at(0.62 * turn + 0.14, 0.62), at(0.62 * turn - 0.14, 0.62), CLOSED);
    }
    solid.box('#4a4e5a', 0.24, 4.9, 0.24, x, 0.55, -0.1);
    solid.box('#2a2d36', 2.3, 0.2, 0.7, x, 0.38, -0.05);
    for (const side of [-1, 1]) solid.box('#17171b', 0.24, 0.6, 0.6, x + side * 1.1, 0, -0.05);
    for (let i = 0; i < 6; i++) solid.box(i % 2 ? '#f4f4f0' : '#e2362c', 0.45, 0.5, 0.09, x + (i - 2.5) * 0.45, 0.6, 0.4);
  }
  return { solid: solid.geometry(), signs: signs.geometry() };
}

/** One light of the bar: a halo around it and a pool on the road. In metres, for a car at the origin. */
function glowShape(side: number) {
  const s = new Shape();
  const x = side * 1.3, w = 5.2, l = 9, y = 0.04;
  s.mapped([x - w / 2, y, l / 2], [x + w / 2, y, l / 2], [x + w / 2, y, -l / 2], [x - w / 2, y, -l / 2], '#ffffff').fade(0.6, 0.6);
  const h = side * 0.36;
  s.mapped([h - 1.1, 0.9, 0.3], [h + 1.1, 0.9, 0.3], [h + 1.1, 2.6, 0.3], [h - 1.1, 2.6, 0.3], '#ffffff').fade(0.75, 0.75);
  return s.geometry();
}

// ---------- drawing ----------

/** What has to be remembered about a chaser between two frames. */
interface Track {
  id: number;
  seen: boolean;
  x: number;
  z: number;
  state: Chaser['state'];
  yaw: number;
  /** Seconds since it was wrecked, or -1. */
  wreck: number;
  dir: number;
}

export function createPoliceView(scene: THREE.Scene, calm = false) {
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, order = 0) => {
    const m = new THREE.InstancedMesh(geometry, material, count);
    m.frustumCulled = false;
    m.renderOrder = order;
    m.count = 0;
    scene.add(m);
    return m;
  };
  const spot = softSpot();
  const light = () => new THREE.MeshBasicMaterial();
  const glow = (color: string) => new THREE.MeshBasicMaterial({
    color, map: spot, vertexColors: true, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  });
  const decal = () => new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });

  const RED = new THREE.Color('#ff1c2e'), BLUE = new THREE.Color('#2a62ff');
  const bars = { red: light(), blue: light() };
  const glows = { red: glow('#ff2436'), blue: glow('#2f66ff') };
  const shape = policeCar();
  const cars = [
    mesh(shape.body, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_CARS),
    mesh(shape.lamps, new THREE.MeshBasicMaterial({ vertexColors: true }), MAX_CARS),
    mesh(shape.red, bars.red, MAX_CARS),
    mesh(shape.blue, bars.blue, MAX_CARS),
  ];
  const ground = [
    mesh(new THREE.PlaneGeometry(2.2, 5.1).rotateX(-Math.PI / 2).translate(0, 0.03, 0),
      new THREE.MeshBasicMaterial({ color: '#0c0a18', transparent: true, opacity: 0.38, depthWrite: false }), MAX_CARS, 1),
    mesh(glowShape(-1), glows.red, MAX_CARS, 3),
    mesh(glowShape(1), glows.blue, MAX_CARS, 3),
  ];
  for (const m of cars) m.instanceMatrix = cars[0]!.instanceMatrix;
  for (const m of ground) m.instanceMatrix = ground[0]!.instanceMatrix;

  // Three arrow heads side by side, pointing at the player.
  const warning = new Shape();
  for (let i = 0; i < 3; i++) roadChevron(warning, WARN, 0, 1.3 - i * 1.5, 3.4, 0.95 - i * 0.12);
  const warnings = mesh(warning.geometry(), decal(), POLICE.maxChasers, 2);

  const blocks = Array.from({ length: LANES }, (_, lane) => roadblockShapes(lane));
  const block = new THREE.Mesh(blocks[0]!.solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const signs = new THREE.Mesh(blocks[0]!.signs, decal());
  signs.renderOrder = 2;
  for (const m of [block, signs]) {
    m.frustumCulled = false;
    m.visible = false;
    scene.add(m);
  }
  let blockId = -1;

  const smoke = createParticles(scene, { count: 48, color: '#a3a0aa', map: spot, gravity: -1.2, growth: 3 });
  const sparks = createParticles(scene, { count: 40, color: '#ffc46b', map: spot, bright: true, gravity: 12, stretch: 5 });

  const tracks: Track[] = Array.from({ length: POLICE.maxChasers }, () => ({ id: -1, seen: false, x: 0, z: 0, state: 'chase', yaw: 0, wreck: -1, dir: 1 }));
  function trackOf(c: Chaser): Track | null {
    let free: Track | null = null;
    for (const t of tracks) {
      if (t.id === c.id) return t;
      if (t.id < 0) free = t;
    }
    if (free) Object.assign(free, { id: c.id, x: c.x, z: c.z, state: c.state, yaw: 0, wreck: -1 });
    return free;
  }

  const body = new THREE.Object3D();
  const flat = new THREE.Object3D();
  let count = 0;
  let aims = 0;
  let rammed = false;
  function place(x: number, y: number, z: number, yaw: number, pitch: number, roll: number) {
    body.position.set(x, y, z);
    body.rotation.set(pitch, yaw, roll);
    body.updateMatrix();
    cars[0]!.setMatrixAt(count, body.matrix);
    flat.position.set(x, 0, z);
    flat.rotation.y = yaw;
    flat.updateMatrix();
    ground[0]!.setMatrixAt(count++, flat.matrix);
  }

  function drawWreck(c: Chaser, t: Track, dt: number, speed: number) {
    if (t.wreck < 0) {
      t.wreck = 0;
      t.dir = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < 16; i++) {
        sparks.emit(c.x, 0.7, c.z - 1.8, (Math.random() - 0.5) * 12, 2 + Math.random() * 5, speed * 0.3 + (Math.random() - 0.5) * 8, 0.15, 0.4 + Math.random() * 0.3);
      }
    }
    const before = t.wreck;
    t.wreck += dt;
    if (t.wreck < SMOKE_SECONDS && Math.floor(t.wreck * 20) > Math.floor(before * 20)) {
      const drift = dt > 0 ? (c.z - t.z) / dt : 0; // goes with the car
      smoke.emit(c.x + (Math.random() - 0.5), 1.1, c.z - 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.6, drift, 1.8, 1.2);
    }
    t.z = c.z;
    const slow = 1 - Math.exp(-t.wreck * 2.4);
    const hop = Math.sin(Math.min(1, t.wreck * 2.2) * Math.PI);
    place(c.x, hop * 0.7, c.z, t.dir * slow * 5.2, hop * -0.12, t.dir * hop * 0.35);
  }

  /** Arrows over the lane that is about to be rammed, from the side of the chaser. */
  function warn(c: Chaser, time: number) {
    flat.position.set(laneX(c.lane - c.side) + c.side * (2.3 - (time * 1.6) % 0.5), 0, -4.4);
    flat.rotation.y = c.side * Math.PI / 2;
    flat.updateMatrix();
    warnings.setMatrixAt(aims++, flat.matrix);
  }

  function ramHit(c: Chaser, playerX: number, speed: number) {
    rammed = true;
    for (let i = 0; i < 12; i++) {
      sparks.emit((c.x + playerX) / 2, 0.6, c.z * Math.random(), (Math.random() - 0.5) * 6, 2 + Math.random() * 4, speed * 0.35, 0.14, 0.3 + Math.random() * 0.2);
    }
  }

  function drawChasers(s: SimState, dt: number, time: number, speed: number) {
    for (const t of tracks) t.seen = false;
    for (const c of s.police.chasers) {
      const t = trackOf(c);
      if (!t) continue;
      t.seen = true;
      if (c.state === 'wrecked') {
        drawWreck(c, t, dt, speed);
        continue;
      }
      t.wreck = -1;
      // A ram that ends next to the player's car has hit it.
      if (t.state === 'ram' && c.state === 'chase' && Math.abs(c.x - s.x) < 2.2) ramHit(c, s.x, speed);
      t.state = c.state;
      const vx = dt > 0 ? THREE.MathUtils.clamp((c.x - t.x) / dt, -25, 25) : 0;
      t.x = c.x;
      t.z = c.z;
      t.yaw += (vx * -0.016 - t.yaw) * Math.min(1, dt * 12);
      place(c.x, 0, c.z, t.yaw, c.state === 'ram' ? 0.03 : 0, t.yaw * -0.4);
      if (c.state === 'aim') warn(c, time);
    }
    for (const t of tracks) if (!t.seen) t.id = -1;
  }

  function drawRoadblock(s: SimState, dt: number) {
    const now = s.police.roadblock;
    block.visible = signs.visible = now !== null;
    if (!now) {
      blockId = -1;
      return;
    }
    if (now.id !== blockId) {
      blockId = now.id;
      block.geometry = blocks[now.openLane]!.solid;
      signs.geometry = blocks[now.openLane]!.signs;
      signs.material.opacity = 0;
    }
    // The signs shine through fog and storms, so they fade in instead of popping up.
    signs.material.opacity = Math.min(1, signs.material.opacity + dt * 1.5);
    block.position.z = signs.position.z = now.z + 1.9;
    for (let lane = 0; lane < LANES; lane++) {
      if (lane !== now.openLane) place(laneX(lane), 0, now.z - 0.8, 0, 0, 0);
    }
  }

  return {
    /** Returns true in the frame in which the player is rammed. */
    update(s: SimState, dt: number, time: number, speed: number): boolean {
      count = aims = 0;
      rammed = false;
      const red = redLight(time, calm);
      bars.red.color.copy(RED).multiplyScalar(0.25 + 0.75 * red);
      bars.blue.color.copy(BLUE).multiplyScalar(0.25 + 0.75 * (1 - red));
      glows.red.opacity = 0.75 * red;
      glows.blue.opacity = 0.9 * (1 - red);
      drawChasers(s, dt, time, speed);
      drawRoadblock(s, dt);
      for (const m of cars) m.count = count;
      for (const m of ground) m.count = count;
      warnings.count = aims;
      cars[0]!.instanceMatrix.needsUpdate = ground[0]!.instanceMatrix.needsUpdate = count > 0;
      warnings.instanceMatrix.needsUpdate = aims > 0;
      smoke.update(dt);
      sparks.update(dt);
      return rammed;
    },
    /** Smoke and sparks do not follow into the next run. */
    clear() {
      smoke.clear();
      sparks.clear();
    },
  };
}
