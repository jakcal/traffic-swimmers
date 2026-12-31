import * as THREE from 'three';

// Box whose top face can be narrower (tw), shorter (tl) and shifted (tz).
export function block(color, w, h, l, x, y, z, { tw = 1, tl = 1, tz = 0, rot = null } = {}) {
  const g = new THREE.BoxGeometry(w, h, l).toNonIndexed();
  const p = g.attributes.position;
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
export function merge(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color();
  for (const { g, color } of parts) {
    c.set(color);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
