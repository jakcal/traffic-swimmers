// Sky dome, sun or moon, and stars.
import * as THREE from 'three';
import type { Mood } from './mood';
import { rng } from './shapes';
import { discWithHalo } from './textures';

const RADIUS = 460;
const SIDES = 32;
const DEG = Math.PI / 180;
// Mirrored below the horizon: that is what a wet road reflects.
const UP = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 21, 24, 28, 34, 45, 65, 90];
const RINGS = [...UP.slice(1).reverse().map((e) => -e), ...UP];

export interface Sky {
  apply(mood: Mood): void;
}

export function createSky(scene: THREE.Scene): Sky {
  const position: number[] = [], index: number[] = [];
  RINGS.forEach((e, ring) => {
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      position.push(Math.sin(a) * Math.cos(e * DEG) * RADIUS, Math.sin(e * DEG) * RADIUS, -Math.cos(a) * Math.cos(e * DEG) * RADIUS);
      if (ring === 0 || i === SIDES) continue;
      const p = ring * (SIDES + 1) + i, below = p - SIDES - 1;
      index.push(below, below + 1, p + 1, below, p + 1, p);
    }
  });
  const geometry = new THREE.BufferGeometry();
  const colors = new THREE.Float32BufferAttribute(new Float32Array(position.length), 3);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', colors);
  geometry.setIndex(index);
  const dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;

  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: discWithHalo(), transparent: true, fog: false, depthWrite: false }),
  );
  disc.renderOrder = -9;

  const random = rng(5);
  const stars: number[] = [];
  for (let i = 0; i < 260; i++) {
    const a = (random() * 2 - 1) * 1.7, e = (11 + 60 * random() ** 1.6) * DEG;
    stars.push(Math.sin(a) * Math.cos(e) * 450, Math.sin(e) * 450, -Math.cos(a) * Math.cos(e) * 450);
  }
  const starDots = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(stars, 3)),
    new THREE.PointsMaterial({ color: '#dfe4ff', size: 2.4, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }),
  );
  starDots.frustumCulled = false;
  starDots.renderOrder = -9;
  scene.add(dome, disc, starDots);

  const c = new THREE.Color();
  return {
    apply(mood) {
      const { value } = mood;
      RINGS.forEach((e, ring) => {
        mood.sky(Math.abs(e), c);
        for (let i = 0; i <= SIDES; i++) c.toArray(colors.array, (ring * (SIDES + 1) + i) * 3);
      });
      colors.needsUpdate = true;

      const turn = value.discTurn * DEG, up = value.discUp * DEG;
      disc.position.set(Math.sin(turn) * Math.cos(up) * 440, Math.sin(up) * 440, -Math.cos(turn) * Math.cos(up) * 440);
      disc.lookAt(0, 0, 0);
      disc.scale.setScalar(value.discSize * 3.4);
      disc.material.color.copy(mood.color.disc);
      disc.material.opacity = value.discOpacity;
      disc.visible = value.discOpacity > 0.01;
      starDots.material.opacity = value.stars;
      starDots.visible = value.stars > 0.01;
    },
  };
}
