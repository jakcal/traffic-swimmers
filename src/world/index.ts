import * as THREE from 'three';
import { LOOKS } from './looks';
import { Mood } from './mood';
import { WORLDS } from './rules';
import type { WorldId } from './rules';
import { createStage } from './stage';
import { reflection } from './textures';
import type { World } from './types';

export type { World, WorldFrame } from './types';

const SIGNS: Partial<Record<WorldId, readonly string[]>> = {
  city: ['#ff3d8b', '#25e0ff', '', '#ffd9a0', '#a45cff'],
};

export function createWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): World {
  const targets = new Map<WorldId, THREE.WebGLCubeRenderTarget>();
  function drawReflections() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    for (const { id } of WORLDS) {
      const mood = new Mood(LOOKS[id]);
      const map = reflection((e) => mood.sky(e, new THREE.Color()), LOOKS[id].road, SIGNS[id] ?? []);
      targets.set(id, pmrem.fromEquirectangular(map, targets.get(id)));
      map.dispose();
    }
    pmrem.dispose();
  }
  drawReflections();
  // They exist only on the graphics chip, which a phone may clear in the background.
  renderer.domElement.addEventListener('webglcontextrestored', drawReflections);

  const world = createStage(scene, {
    reflections: Object.fromEntries([...targets].map(([id, target]) => [id, target.texture])),
    calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
  // Shaders of every world now, so entering one later never stutters.
  renderer.compile(scene, new THREE.PerspectiveCamera());
  return world;
}
