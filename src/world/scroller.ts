// The scenery of one world: a few copies of one chunk, plus a landmark now and then.
import * as THREE from 'three';
import { CHUNK } from './scenery/parts';
import type { Scenery } from './scenery/parts';

export const COPIES = 4;
/** Where the copies start when the offset is 0: behind the camera. */
export const FRONT = 30;
const LANDMARK_FAR = -440;
const LANDMARK_GONE = 50;

export interface SceneryMaterials {
  solid: THREE.Material;
  glow: THREE.Material;
  walls: THREE.Material;
  pools: THREE.Material;
}

export class Scroller {
  private readonly group = new THREE.Group();
  private readonly chunks: THREE.InstancedMesh[] = [];
  private readonly mirrored: THREE.InstancedMesh[] = [];
  private readonly landmark = new THREE.Group();
  private readonly horizon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly every: number;
  private readonly matrices = new THREE.InstancedBufferAttribute(new Float32Array(COPIES * 16), 16);
  private landmarkZ = LANDMARK_FAR;
  private repeating = false;

  constructor(scene: THREE.Scene, parts: Scenery, use: SceneryMaterials) {
    const layer = (g: THREE.BufferGeometry, m: THREE.Material, order = 0) => {
      const mesh = new THREE.InstancedMesh(g, m, 0);
      mesh.instanceMatrix = this.matrices;
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.chunks.push(mesh);
      return mesh;
    };
    layer(parts.ground.geometry(), use.solid);
    for (const [shape, material] of [[parts.solid, use.solid], [parts.glow, use.glow], [parts.walls, use.walls]] as const) {
      if (!shape) continue;
      const geometry = shape.geometry();
      layer(geometry, material);
      const mirror = layer(geometry, material);
      mirror.scale.y = -1;
      this.mirrored.push(mirror);
    }
    if (parts.pools) layer(parts.pools.geometry(), use.pools, 1);

    // Instanced too, although there is one: the materials then need only one shader.
    const single = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(g, m, 1);
      mesh.setMatrixAt(0, new THREE.Matrix4());
      mesh.frustumCulled = false;
      this.landmark.add(mesh);
    };
    single(parts.landmark.solid.geometry(), use.solid);
    if (parts.landmark.glow) single(parts.landmark.glow.geometry(), use.glow);
    this.every = parts.landmark.every;

    this.horizon = new THREE.Mesh(
      parts.horizon.geometry(),
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, fog: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.horizon.renderOrder = -8.5;
    this.horizon.frustumCulled = false;
    this.show('all', 0);
    this.setHorizon(0);
    this.setLandmark(null, false);
    scene.add(this.group, this.landmark, this.horizon);
  }

  /** Shows `count` copies: the nearest, the furthest, or all of them. */
  show(which: 'all' | 'near' | 'far', count = COPIES) {
    for (let i = 0; i < COPIES; i++) {
      const slot = which === 'far' ? COPIES - 1 - i : i;
      const m = this.matrices.array;
      m[i * 16] = m[i * 16 + 5] = m[i * 16 + 10] = m[i * 16 + 15] = 1;
      m[i * 16 + 14] = FRONT - slot * CHUNK;
    }
    this.matrices.needsUpdate = true;
    this.group.visible = count > 0;
    for (const mesh of this.chunks) mesh.count = count;
  }

  /** Where the landmark stands; it comes back later unless `repeat` is false. */
  setLandmark(z: number | null, repeat = true) {
    this.landmarkZ = z ?? LANDMARK_FAR;
    this.landmark.visible = z !== null;
    this.repeating = repeat;
  }

  /** Leaving: keep the landmark only if it stands on this side of `seam`. */
  leave(seam: number) {
    this.repeating = false;
    if (this.landmarkZ < seam) this.landmark.visible = false;
  }

  setHorizon(opacity: number) {
    this.horizon.material.opacity = opacity;
    this.horizon.visible = opacity > 0.01;
  }

  setWet(wet: boolean) {
    for (const mesh of this.mirrored) mesh.visible = wet;
  }

  move(offset: number, travel: number) {
    this.group.position.z = offset;
    if (this.landmark.visible || this.repeating) {
      this.landmarkZ += travel;
      if (this.landmarkZ > LANDMARK_GONE) this.landmark.visible = false;
      if (this.repeating && this.landmarkZ > LANDMARK_FAR + this.every) this.setLandmark(this.landmarkZ - this.every);
      this.landmark.position.z = this.landmarkZ;
    }
  }
}
