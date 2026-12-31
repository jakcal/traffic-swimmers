// Lights that belong to cars: tail light glow, headlight pools, streaks on a wet
// road, and spray. One instance per car, scaled to its size.
import * as THREE from 'three';
import { TYPES } from '../sim';
import type { Mood } from './mood';
import { Shape } from './shapes';
import { softSpot } from './textures';
import type { WorldFrame } from './types';

const MAX_CARS = 64;
const PLAYER = { w: 1.88, l: 4.6 };

export interface CarLights {
  /** Soft round light, shared with the light pools of the scenery. */
  spot: THREE.Texture;
  apply(mood: Mood): void;
  update(playerX: number, frame: WorldFrame | undefined): void;
}

/** Quad lying on the road, from z0 (near) to z1 (far). */
function pool(s: Shape, color: string, w: number, x: number, z0: number, z1: number, opacity: number, y = 0.022) {
  s.mapped([x - w / 2, y, z0], [x + w / 2, y, z0], [x + w / 2, y, z1], [x - w / 2, y, z1], color).fade(opacity, opacity);
}

/** Quad standing behind the car, facing the camera. */
function halo(s: Shape, color: string, w: number, h: number, x: number, y: number, z: number, opacity: number) {
  s.mapped([x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], color).fade(opacity, opacity);
}

export function createCarLights(scene: THREE.Scene): CarLights {
  const spot = softSpot();
  // In units of one car: 1 wide, 1 long, tail at z = 0.5.
  const glow = new Shape(), streaks = new Shape(), spray = new Shape();
  pool(glow, '#ffe0ad', 1.9, 0, -0.2, -3.4, 0.5);
  pool(glow, '#ff2a30', 1.7, 0, 1.25, 0.2, 0.36);
  for (const side of [-1, 1]) {
    halo(glow, '#ff3038', 0.95, 1.5, side * 0.36, 0.82, 0.52, 0.6);
    pool(streaks, '#ff4a48', 0.42, side * 0.34, 2.3, 0.1, 0.5, 0.026);
    halo(spray, '#dfe9ee', 1, 1.3, side * 0.42, 0.42, 0.56, 0.42);
    halo(spray, '#dfe9ee', 1.4, 1.8, side * 0.5, 0.6, 0.95, 0.26);
  }

  const material = () => new THREE.MeshBasicMaterial({ map: spot, vertexColors: true, transparent: true, depthWrite: false });
  const layers = [glow, streaks, spray].map((shape, i) => {
    const mesh = new THREE.InstancedMesh(shape.geometry(), material(), MAX_CARS);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1 + i;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  });
  const [glowMesh, streakMesh, sprayMesh] = layers as [typeof layers[0], typeof layers[0], typeof layers[0]];
  const matrices = glowMesh.instanceMatrix;
  matrices.setUsage(THREE.DynamicDrawUsage);
  streakMesh.instanceMatrix = sprayMesh.instanceMatrix = matrices;

  const cone = new Shape();
  cone.mapped([-3.4, 0.024, 1], [3.4, 0.024, 1], [6, 0.024, -36], [-6, 0.024, -36], '#ffe9c4');
  const beam = new THREE.Mesh(cone.geometry(), material());
  beam.frustumCulled = false;
  beam.renderOrder = 1;
  scene.add(beam);

  function place(i: number, x: number, z: number, w: number, l: number) {
    const m = matrices.array;
    const at = i * 16;
    m[at] = w; m[at + 5] = 1; m[at + 10] = l; m[at + 15] = 1;
    m[at + 12] = x; m[at + 14] = z;
  }
  matrices.array.fill(0);

  return {
    spot,
    apply({ value }) {
      glowMesh.material.opacity = value.lamps;
      glowMesh.visible = value.lamps > 0.01;
      streakMesh.material.opacity = value.lamps * Math.min(1, value.wet * 1.6);
      streakMesh.visible = streakMesh.material.opacity > 0.02;
      sprayMesh.material.opacity = Math.min(1, value.rain * 1.8);
      sprayMesh.visible = value.rain > 0.02;
      beam.material.opacity = value.beam;
      beam.visible = value.beam > 0.01;
    },
    update(playerX, frame) {
      beam.position.x = playerX;
      if (!glowMesh.visible && !sprayMesh.visible) return;
      place(0, playerX, 0, PLAYER.w, PLAYER.l);
      let n = 1;
      if (frame) {
        for (const car of frame.cars) {
          if (n === MAX_CARS) break;
          const size = TYPES[car.type];
          place(n++, car.x, car.z, size.w, size.l);
        }
      }
      for (const mesh of layers) mesh.count = n;
      matrices.needsUpdate = true;
    },
  };
}
