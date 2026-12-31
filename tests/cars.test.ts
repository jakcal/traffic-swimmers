import type { Mesh } from 'three';
import { expect, test } from 'vitest';
import { CARS, type CarId, type TrafficId } from '../src/cars/cars';
import { makeCar, type CarModel } from '../src/cars/models';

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
