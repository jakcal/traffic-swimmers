// The nitro canister on the road and the flames behind the car.
import * as THREE from 'three';
import { block, merge } from './geo';
import { createParticles } from './particles';
import type { SimState } from './sim';
import { softSpot } from './world/textures';

const BLUE = '#2fd0ff';

function canister(): THREE.BufferGeometry {
  const tube = (color: string, r: number, h: number, y: number) => {
    const g = new THREE.CylinderGeometry(r, r, h, 16).toNonIndexed();
    g.translate(0, y, 0);
    return { g, color };
  };
  return merge([
    tube(BLUE, 0.42, 1.1, 0), tube('#ffffff', 0.43, 0.2, 0.05), tube('#0f6fae', 0.3, 0.14, 0.62),
    tube('#dfe6ee', 0.12, 0.26, 0.78), block('#dfe6ee', 0.46, 0.09, 0.12, 0, 0.92, 0),
  ]);
}

export function createNitroView(scene: THREE.Scene) {
  const item = new THREE.Group();
  const bottle = new THREE.Mesh(canister(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  bottle.rotation.z = 0.35;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: softSpot(), color: BLUE, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  }));
  glow.scale.setScalar(4.2);
  item.add(glow, bottle);
  item.visible = false;
  scene.add(item);
  const flames = createParticles(scene, { count: 60, color: '#58c8ff', map: softSpot(), bright: true, gravity: 0, stretch: 2.5 });

  return {
    update(s: SimState, dt: number, time: number) {
      const { pickup } = s;
      item.visible = pickup !== null;
      if (pickup) {
        item.position.set(pickup.x, 1.25 + Math.sin(time * 4) * 0.15, pickup.z);
        bottle.rotation.y = time * 3;
      }
      if (s.nitro > 0 && !s.crashed) {
        for (const side of [-1, 1]) {
          flames.emit(
            s.x + side * 0.45, 0.4, s.car.l / 2 + 0.1, (Math.random() - 0.5) * 1.5, Math.random() * 0.8, 9 + Math.random() * 8,
            0.3 + Math.random() * 0.25, 0.12 + Math.random() * 0.14,
          );
        }
      }
      flames.update(dt);
    },
    clear: flames.clear,
  };
}
