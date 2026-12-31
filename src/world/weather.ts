// Rain, snow, blown sand. Everything repeats in a box around the camera, so moving
// the whole box by one wrapped offset is enough.
import * as THREE from 'three';
import type { Mood } from './mood';
import { rng, Shape } from './shapes';
import { softSpot } from './textures';

const RAIN = { x: 26, y: 15, z: 20 };
const AIR = { x: 22, y: 13, z: 20 };
const DRIFT = { x: 44, z: 40 };

export interface Weather {
  apply(mood: Mood): void;
  update(dt: number, speed: number, playerX: number, mood: Mood): void;
}

/** Copies of a repeating box next to each other. */
function tiled(geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Vector3[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  at.forEach((p, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

export function createWeather(scene: THREE.Scene): Weather {
  const random = rng(17);
  const spot = softSpot();

  // Drops lean towards the camera, the way they look from a moving car.
  const drops = new Shape();
  for (let i = 0; i < 95; i++) {
    const x = (random() - 0.5) * RAIN.x, y = random() * RAIN.y, z = -random() * RAIN.z;
    const long = 0.7 + random() * 0.8, w = 0.018;
    drops.quad([x - w, y, z + long], [x + w, y, z + long], [x + w, y + long * 0.62, z], [x - w, y + long * 0.62, z], '#ffffff').fade(0.95, 0.15);
  }
  const rainMaterial = new THREE.MeshBasicMaterial({ color: '#dbe9f0', vertexColors: true, transparent: true, depthWrite: false, fog: false });
  const rain = tiled(drops.geometry(), rainMaterial,
    [0, 1].flatMap((y) => [0, 1, 2, 3].map((z) => new THREE.Vector3(0, y * RAIN.y, (1 - z) * RAIN.z))));

  const flakes: number[] = [];
  for (let i = 0; i < 95; i++) {
    const p = [random() * AIR.x, random() * AIR.y, -random() * AIR.z] as const;
    for (const x of [-2, -1, 0]) for (const y of [0, 1]) for (const z of [1, 0, -1]) {
      flakes.push(p[0] + x * AIR.x, p[1] + y * AIR.y, p[2] + z * AIR.z);
    }
  }
  const airMaterial = new THREE.PointsMaterial({ map: spot, transparent: true, depthWrite: false, fog: false });
  const air = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(flakes, 3)), airMaterial);
  air.frustumCulled = false;
  air.renderOrder = 6;

  // Snow or sand creeping over the road.
  const wisps = new Shape();
  for (let i = 0; i < 22; i++) {
    const x = random() * DRIFT.x, z = -random() * DRIFT.z, l = 5 + random() * 9, w = 0.5 + random() * 1.3, slant = 0.35 * l;
    wisps.mapped([x - l / 2, 0.05, z + w + slant / 2], [x + l / 2, 0.05, z + w - slant / 2], [x + l / 2, 0.05, z - w - slant / 2], [x - l / 2, 0.05, z - w + slant / 2], '#ffffff');
  }
  const driftMaterial = new THREE.MeshBasicMaterial({ map: spot, transparent: true, depthWrite: false });
  const drift = tiled(wisps.geometry(), driftMaterial,
    [-1, 0].flatMap((x) => [1, 0, -1, -2, -3].map((z) => new THREE.Vector3(x * DRIFT.x, 0, z * DRIFT.z))));
  scene.add(rain, air, drift);

  return {
    apply({ color, value }) {
      rainMaterial.opacity = value.rain;
      rain.visible = value.rain > 0.01;
      airMaterial.color.copy(color.flake);
      airMaterial.opacity = value.flakes;
      airMaterial.size = value.flakeSize;
      air.visible = value.flakes > 0.01;
      driftMaterial.color.copy(color.flake);
      driftMaterial.opacity = value.drift;
      drift.visible = value.drift > 0.01;
    },
    update(dt, speed, playerX, { value }) {
      if (rain.visible) {
        rain.position.set(playerX * 0.8, (rain.position.y - 24 * dt) % RAIN.y, (rain.position.z + (speed + 10) * dt) % RAIN.z);
      }
      if (air.visible) {
        air.position.x = (air.position.x + value.wind * dt) % AIR.x;
        air.position.y = (air.position.y - value.fall * dt) % AIR.y;
        air.position.z = (air.position.z + speed * dt) % AIR.z;
      }
      if (drift.visible) {
        drift.position.x = (drift.position.x + (value.wind + 3) * dt) % DRIFT.x;
        drift.position.z = (drift.position.z + speed * dt) % DRIFT.z;
      }
    },
  };
}
