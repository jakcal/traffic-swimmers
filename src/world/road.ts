// The road itself. It never moves; only the lane dashes and repairs scroll.
import * as THREE from 'three';
import { LANES, LANE_W } from '../sim';
import type { Mood } from './mood';
import { CHUNK, EDGE } from './scenery/parts';
import { rng, Shape } from './shapes';

const HALF = (LANES * LANE_W) / 2;
const FROM = 30;
const TO = -420;

export interface Road {
  apply(mood: Mood): void;
  scroll(offset: number): void;
}

export function createRoad(scene: THREE.Scene): Road {
  const strip = (s: Shape, w: number, x: number, y: number) => s.flat('#ffffff', w, FROM - TO, x, y, (FROM + TO) / 2);
  const add = (shape: Shape, order: number, seeThrough = false) => {
    const material = new THREE.MeshBasicMaterial({ transparent: seeThrough, depthWrite: !seeThrough });
    const mesh = new THREE.Mesh(shape.geometry(), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };

  // See-through when wet, so the mirrored scenery below shows as a reflection.
  const surface = add(strip(new Shape(), HALF * 2, 0, 0), -8, true);

  const wear = new Shape();
  for (let l = 0; l < LANES; l++) {
    for (const side of [-1, 1]) strip(wear, 0.62, (l - (LANES - 1) / 2) * LANE_W + side * 0.78, 0.004);
  }
  const tracks = add(wear, -7, true);

  const shoulder = new Shape();
  for (const side of [-1, 1]) strip(shoulder, EDGE - HALF + 0.3, side * ((EDGE + HALF) / 2 + 0.15), -0.03);
  const sides = add(shoulder, 0);

  const markings = new Shape();
  for (const side of [-1, 1]) strip(markings, 0.16, side * (HALF - 0.14), 0.012);
  for (let l = 1; l < LANES; l++) {
    for (let z = FROM; z > TO - CHUNK; z -= 12) markings.flat('#ffffff', 0.16, 4.6, l * LANE_W - HALF, 0.014, z);
  }
  const lines = add(markings, 0);

  const random = rng(3);
  const repairs = new Shape();
  const patches = Array.from({ length: 7 }, () => [random(), random(), random(), random()] as const);
  for (let start = FROM + CHUNK; start > TO; start -= CHUNK) {
    for (const [lane, z, w, l] of patches) {
      repairs.flat('#ffffff', 1.1 + w * 1.5, 2 + l * 9, (Math.floor(lane * LANES) - (LANES - 1) / 2) * LANE_W, 0.007, start - z * CHUNK);
    }
  }
  const mends = add(repairs, -6, true);

  return {
    apply({ color, value }) {
      surface.material.color.copy(color.road);
      surface.material.opacity = 1 - 0.62 * value.wet;
      tracks.material.color.copy(color.tracks);
      tracks.material.opacity = 0.55 - 0.25 * value.wet;
      sides.material.color.copy(color.shoulder);
      lines.material.color.copy(color.line);
      mends.material.color.copy(color.tracks);
      mends.material.opacity = 0.5 - 0.2 * value.wet;
    },
    scroll(offset) {
      // Edge lines look the same everywhere, so they can move with the dashes.
      lines.position.z = offset % 12;
      mends.position.z = offset;
    },
  };
}
