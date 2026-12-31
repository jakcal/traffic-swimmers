import * as THREE from 'three';

/** One coloured piece of a model, before merging. */
export interface Part {
  g: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
}

export interface BlockShape {
  /** Top face: width factor, length factor, shift along z. */
  tw?: number;
  tl?: number;
  tz?: number;
  /** Euler angles in radians. */
  rot?: [number, number, number];
}

// Box whose top face can be narrower (tw), shorter (tl) and shifted (tz).
export function block(
  color: THREE.ColorRepresentation,
  w: number, h: number, l: number,
  x: number, y: number, z: number,
  { tw = 1, tl = 1, tz = 0, rot }: BlockShape = {},
): Part {
  const g = new THREE.BoxGeometry(w, h, l).toNonIndexed();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * tw);
      p.setZ(i, p.getZ(i) * tl + tz);
    }
  }
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  g.translate(x, y, z);
  g.computeVertexNormals();
  return { g, color };
}

// Joins parts into one vertex-coloured geometry, so they cost one draw call.
export function merge(parts: readonly Part[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  for (const { g, color } of parts) {
    c.set(color);
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    for (let i = 0; i < g.getAttribute('position').count; i++) col.push(c.r, c.g, c.b);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
