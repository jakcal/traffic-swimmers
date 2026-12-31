// The road and everything beside it.
import * as THREE from 'three';
import { block, merge } from '../geo';

// Everything that scrolls repeats every PERIOD metres, so scrolling is one offset.
export const PERIOD = 60;
const BACK = 30;
const FAR = 300;

function instanced(geo, mat, matrices) {
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
  m.frustumCulled = false;
  return m;
}

const at = (x, y, z, ry = 0, s = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
    new THREE.Vector3(s, s, s),
  );

function repeat(spacing, make) {
  const out = [];
  const perPeriod = PERIOD / spacing;
  const first = Math.ceil((BACK + PERIOD) / spacing / perPeriod) * perPeriod;
  for (let i = -first; i * spacing < FAR; i++) {
    out.push(make(-i * spacing, ((i % perPeriod) + perPeriod) % perPeriod));
  }
  return out;
}

function palm() {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    parts.push(block('#6b4a45', 0.4 - i * 0.05, 1.7, 0.4 - i * 0.05, i * i * 0.09, 0.85 + i * 1.6, 0, {
      rot: [0, 0, -i * 0.07],
    }));
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = block(i % 2 ? '#2f6a55' : '#3d7d5c', 2.7, 0.07, 0.62, 1.3, 0, 0, { tl: 0.4 });
    leaf.g.rotateZ(-0.42);
    leaf.g.rotateY(a);
    leaf.g.translate(0.8, 6.6, 0);
    leaf.g.computeVertexNormals();
    parts.push(leaf);
  }
  return merge(parts);
}

function lamp() {
  return merge([
    block('#4a4759', 0.16, 7.2, 0.16, 0, 3.6, 0),
    block('#4a4759', 2.6, 0.12, 0.14, -1.2, 7.2, 0),
    block('#ffe9b8', 0.9, 0.1, 0.26, -2.1, 7.1, 0),
  ]);
}

export function makeWorld(scene, lanes, laneW) {
  const half = (lanes * laneW) / 2;
  const flat = (color, w, x, y) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 420).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color }),
    );
    m.position.set(x, y, -170);
    scene.add(m);
  };
  flat('#3d6f8e', 260, -half - 133, -0.3); // sea
  flat('#d99a72', 260, half + 131, -0.06); // sand
  flat('#6b6170', 3.4, -half - 1.7, -0.02);
  flat('#6b6170', 3.4, half + 1.7, -0.02);
  flat('#43414f', half * 2, 0, 0);
  flat('#f3e9dc', 0.16, -half + 0.1, 0.012);
  flat('#f3e9dc', 0.16, half - 0.1, 0.012);

  const scroll = new THREE.Group();
  const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
  const dashes = [];
  for (let l = 1; l < lanes; l++) {
    dashes.push(...repeat(12, (z) => at(-half + l * laneW, 0.014, z)));
  }
  const railX = half + 1.9;
  const post = merge([block('#8d8793', 0.14, 0.8, 0.14, 0, 0.4, 0)]);
  scroll.add(
    instanced(
      new THREE.PlaneGeometry(0.16, 4.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f3e9dc' }),
      dashes,
    ),
    instanced(post, lambert, [
      ...repeat(4, (z) => at(-railX, 0, z)),
      ...repeat(4, (z) => at(railX, 0, z)),
    ]),
    instanced(lamp(), lambert, repeat(30, (z) => at(railX + 0.7, 0, z))),
    instanced(palm(), lambert, [
      ...repeat(20, (z, i) => at(half + 6 + i * 2.4, -0.1, z - 7, i * 2.1, 0.9 + i * 0.14)),
      ...repeat(60, (z) => at(half + 17, -0.1, z - 33, 4, 1.25)),
      ...repeat(30, (z, i) => at(-half - 3.4, -0.1, z - 12, 2.6 + i, 0.85 + i * 0.15)),
    ]),
  );
  scene.add(scroll);

  const rail = merge([
    block('#c9c2c6', 0.08, 0.3, 420, -railX + 0.1, 0.68, -170),
    block('#c9c2c6', 0.08, 0.3, 420, railX - 0.1, 0.68, -170),
  ]);
  scene.add(new THREE.Mesh(rail, lambert));

  // Distant hills sit past the fog, so they carry their own haze colour.
  const hills = [];
  const shape = [[60, 34, 80], [115, 52, 110], [30, 18, 60], [175, 40, 120], [-150, 20, 120]];
  shape.forEach(([x, h, w], i) => {
    hills.push(block(i % 2 ? '#a65f7c' : '#b86a7c', w, h, 20, x, h / 2 - 1, -330 - i * 4, { tw: 0.25 }));
  });
  scene.add(new THREE.Mesh(merge(hills), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })));

  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(24, 48),
    new THREE.MeshBasicMaterial({ color: '#fff0c4', fog: false }),
  );
  sun.position.set(-22, 34, -360);
  scene.add(sun);
  return scroll;
}
