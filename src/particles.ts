// A fixed number of small sprites in one draw call. The oldest one makes room for a new one.
import * as THREE from 'three';

export interface ParticleOptions {
  count: number;
  color: string;
  map: THREE.Texture;
  /** Adds light instead of covering what is behind. */
  bright?: boolean;
  /** m/s² downwards; negative rises. */
  gravity: number;
  /** Metres per second that each one gets wider. */
  growth?: number;
  /** Length along the flight path, as a multiple of the width. */
  stretch?: number;
}

export interface Particles {
  /** Position in metres, velocity in m/s, width in metres, life in seconds. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void;
  update(dt: number): void;
  clear(): void;
}

export function createParticles(
  scene: THREE.Scene,
  { count, color, map, bright = false, gravity, growth = 0, stretch = 1 }: ParticleOptions,
): Particles {
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const life = new Float32Array(count);
  const left = new Float32Array(count);
  let next = 0;

  const geometry = new THREE.PlaneGeometry(1, 1);
  const { r, g, b } = new THREE.Color(color);
  const colors = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  for (let i = 0; i < count; i++) colors.setXYZW(i, r, g, b, 0);
  geometry.setAttribute('color', colors); // one per sprite: carries its fading
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({
    map, vertexColors: true, transparent: true, depthWrite: false, fog: false,
    blending: bright ? THREE.AdditiveBlending : THREE.NormalBlending,
  }), count);
  const matrices = mesh.instanceMatrix.array;
  matrices.fill(0);
  for (let i = 0; i < count; i++) matrices[i * 16 + 10] = matrices[i * 16 + 15] = 1;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  scene.add(mesh);

  function place(i: number) {
    const k = i * 3, m = i * 16;
    const w = size[i]!, h = w * stretch;
    // Turned to where it flies on the screen; flying towards the camera is down.
    const sx = vel[k]!, sy = stretch === 1 ? 1 : vel[k + 1]! - vel[k + 2]! * 0.4;
    const len = stretch === 1 ? 1 : Math.hypot(sx, sy) || 1;
    const sin = stretch === 1 ? 0 : sx / len, cos = sy / len;
    matrices[m] = cos * w;
    matrices[m + 1] = -sin * w;
    matrices[m + 4] = sin * h;
    matrices[m + 5] = cos * h;
    matrices[m + 12] = pos[k]!;
    matrices[m + 13] = pos[k + 1]!;
    matrices[m + 14] = pos[k + 2]!;
  }

  return {
    emit(x, y, z, vx, vy, vz, width, seconds) {
      const i = next, k = i * 3;
      next = (next + 1) % count;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz;
      size[i] = width;
      life[i] = left[i] = seconds;
    },
    update(dt) {
      let alive = false;
      for (let i = 0; i < count; i++) {
        if (left[i]! <= 0) continue;
        alive = true;
        left[i] = Math.max(0, left[i]! - dt);
        const k = i * 3;
        vel[k + 1]! -= gravity * dt;
        for (let a = 0; a < 3; a++) pos[k + a]! += vel[k + a]! * dt;
        size[i]! += growth * dt;
        colors.array[i * 4 + 3] = left[i]! / life[i]!;
        place(i);
      }
      mesh.visible = alive;
      if (!alive) return;
      colors.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
    },
    clear() {
      left.fill(0);
      for (let i = 0; i < count; i++) colors.array[i * 4 + 3] = 0;
    },
  };
}
