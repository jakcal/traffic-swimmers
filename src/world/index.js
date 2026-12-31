import * as THREE from 'three';
import { LANES, LANE_W } from '../sim';
import { makeWorld, PERIOD } from './road';

/** @returns {import('./types').World} */
export function createWorld(scene, renderer) {
  scene.background = skyTexture();
  scene.environment = reflections(renderer);
  scene.environmentIntensity = 0.6;
  scene.fog = new THREE.Fog('#f0a07c', 70, 230);
  scene.add(new THREE.HemisphereLight('#ffd9c4', '#7a5f7d', 2.1));
  const sunLight = new THREE.DirectionalLight('#ffe3b8', 2.2);
  sunLight.position.set(-6, 10, 5);
  scene.add(sunLight);
  const scroll = makeWorld(scene, LANES, LANE_W);
  let offset = 0;
  return {
    setWorld() {},
    update(dt, speed) {
      offset = (offset + speed * dt) % PERIOD;
      scroll.position.z = offset;
    },
  };
}

// What glossy paint and glass reflect: evening sky above, dark road below.
function reflections(renderer) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  for (const [at, color] of [[0, '#4a4a92'], [0.3, '#c77aa0'], [0.48, '#ffd9a8'], [0.5, '#5b4a58'], [1, '#2a2833']]) {
    grad.addColorStop(at, color);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(t).texture;
  pmrem.dispose();
  t.dispose();
  return env;
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#3a3a78');
  grad.addColorStop(0.2, '#a4568a');
  grad.addColorStop(0.36, '#f0a07c');
  grad.addColorStop(1, '#f0a07c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
