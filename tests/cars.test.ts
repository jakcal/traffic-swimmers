import { InstancedMesh, Scene, type Mesh } from 'three';
import { expect, test } from 'vitest';
import { CARS, type CarId, type TrafficId } from '../src/cars/cars';
import { makeCar, policeCar, type CarModel } from '../src/cars/models';
import { POLICE } from '../src/police/rules';
import { createPoliceView, redLight } from '../src/police/view';
import { createSim, laneX } from '../src/sim';

const TRAFFIC: Record<TrafficId, { w: number; l: number }> = {
  sedan: { w: 1.8, l: 4.4 },
  van: { w: 1.95, l: 5.2 },
  truck: { w: 2.3, l: 9 },
};

function triangles(model: CarModel): number {
  let count = 0;
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) count += (mesh.geometry.index ?? mesh.geometry.getAttribute('position')).count / 3;
  });
  return count;
}

test('car ids are unique and stats are sane', () => {
  expect(new Set(CARS.map((c) => c.id)).size).toBe(CARS.length);
  for (const c of CARS) {
    for (const stat of [c.w, c.l, c.top, c.boost, c.accel, c.grip]) expect(stat).toBeGreaterThan(0);
  }
});

test.each(CARS.map((c) => c.id))('%s has separate wheels, two of them steer', (id: CarId) => {
  const car = CARS.find((c) => c.id === id)!;
  const { wheels, blinkers, wheelRadius } = makeCar(id, car.paint, car, { detailed: true }).userData;
  expect(wheels).toHaveLength(4);
  expect(wheels.filter((w) => w.steer)).toHaveLength(2);
  expect(blinkers).toHaveLength(0);
  expect(wheelRadius).toBeGreaterThan(0.3);
});

test.each(['sedan', 'van', 'truck'] as const)('%s stays cheap to draw', (type) => {
  const model = makeCar(type, '#31406b', TRAFFIC[type]);
  expect(triangles(model)).toBeLessThan(1530); // includes shadow and blinkers
  expect(model.userData.blinkers).toHaveLength(2);
  // Body, lights, shadow and two hidden blinkers.
  expect(model.children.length + model.userData.chassis.children.length).toBe(6);
});

test('asking for a plain and a detailed car of one colour gives different builds', () => {
  const car = CARS[0];
  makeCar(car.id, car.paint, car, { detailed: true });
  const plain = makeCar(car.id, car.paint, car);
  expect(plain.userData.wheels).toHaveLength(0);
  const body = plain.userData.chassis.children[0] as Mesh;
  body.geometry.computeBoundingBox();
  expect(body.geometry.boundingBox!.min.y).toBeCloseTo(0, 1); // wheels are part of the body
});

test('the police car is cheap to draw, has the size of the rules and stands on the road', () => {
  const car = policeCar();
  const parts = Object.values(car);
  expect(parts.reduce((sum, g) => sum + g.getAttribute('position').count / 3, 0)).toBeLessThan(2400);
  car.body.computeBoundingBox();
  const { min, max } = car.body.boundingBox!;
  expect(min.y).toBeCloseTo(0, 1);
  expect(max.z - min.z).toBeLessThan(POLICE.size.l + 0.35); // push bar
  expect(max.z - min.z).toBeGreaterThan(POLICE.size.l - 0.1);
});

test.each([false, true])('the light bar changes colour at most twice a second (calm: %s)', (calm) => {
  let changes = 0, step = 0;
  for (let i = 1; i <= 6000; i++) {
    const now = redLight(i / 600, calm), before = redLight((i - 1) / 600, calm);
    if (now > 0.5 !== before > 0.5) changes++;
    step = Math.max(step, Math.abs(now - before) * 10); // per 60 Hz frame
  }
  expect(changes / 10).toBeLessThanOrEqual(2);
  expect(step).toBeLessThan(0.06);
});

test('police and roadblock take few draw calls and leave the open lane free', () => {
  const scene = new Scene();
  const view = createPoliceView(scene);
  const s = createSim().state;
  const drawn = () => scene.children.filter((o) => o.visible && !(o instanceof InstancedMesh && o.count === 0)) as Mesh[];
  view.update(s, 1 / 60, 0, 40);
  expect(drawn()).toHaveLength(0);

  s.police.chasers = [
    { id: 1, x: laneX(0), z: 6, lane: 0, state: 'aim', side: 1 },
    { id: 2, x: laneX(2), z: 1, lane: 2, state: 'wrecked', side: 0 },
  ];
  for (let openLane = 0; openLane < 4; openLane++) {
    s.police.roadblock = { id: openLane, z: -80, openLane };
    for (let i = 0; i < 20; i++) view.update(s, 1 / 60, i / 60, 40);
    expect(drawn().length).toBeLessThanOrEqual(12);
    const block = drawn().find((o) => !(o instanceof InstancedMesh) && o.renderOrder === 0)!;
    const p = block.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < 3.5) expect(Math.abs(p.getX(i) - laneX(openLane))).toBeGreaterThan(1.5);
    }
  }
  s.police.chasers = [];
  s.police.roadblock = null;
  for (let i = 0; i < 180; i++) view.update(s, 1 / 60, i / 60, 40);
  expect(drawn()).toHaveLength(0);
});
