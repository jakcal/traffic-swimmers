import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createChase, frameMenu, placeMenu } from '../src/cameras';
import { CARS } from '../src/cars/cars';
import { makeCar } from '../src/cars/models';
import { laneX } from '../src/sim';

// Widest and longest, lowest, tallest.
const cars = CARS.filter((c) => ['rs6', 'f40', 'g63'].includes(c.id));

test.each([
  // screen, and the edges of the menu texts on it
  [360, 640, 114, 395],
  [360, 560, 114, 340],
  [320, 568, 137, 340],
  [390, 844, 190, 560],
  [430, 932, 200, 640],
])('the menu shows the whole car between its texts on %i x %i', (width, height, top, bottom) => {
  const camera = new THREE.PerspectiveCamera(64, 1, 1, 500);
  const distance = frameMenu(camera, width, height, { top, bottom });
  const v = new THREE.Vector3();
  for (const car of cars) {
    const model = makeCar(car.id, car.paint, car, { detailed: true });
    model.position.x = laneX(1);
    model.updateMatrixWorld(true);
    for (let time = 0; time < 13; time += 0.25) {
      placeMenu(camera, laneX(1), time, distance);
      camera.updateMatrixWorld();
      expect(Math.abs(camera.position.x)).toBeLessThan(8.2); // scenery starts further out
      let left = width, right = 0, high = height, low = 0;
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o === model.children[0]) return; // the shadow may be covered
        const p = (o.geometry as THREE.BufferGeometry).getAttribute('position');
        for (let i = 0; i < p.count; i += 7) {
          v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).project(camera);
          const x = (v.x + 1) / 2 * width, y = (1 - v.y) / 2 * height;
          left = Math.min(left, x); right = Math.max(right, x);
          high = Math.min(high, y); low = Math.max(low, y);
        }
      });
      expect(left).toBeGreaterThan(0);
      expect(right).toBeLessThan(width);
      expect(high).toBeGreaterThan(top);
      expect(low).toBeLessThan(bottom);
      expect(right - left).toBeGreaterThan(width * 0.25); // and not tiny
    }
  }
});

test.each([20, 45, 90])('while wanted, more of the road behind the car is in the picture at %i m/s', (speed) => {
  const camera = new THREE.PerspectiveCamera(64, 360 / 640, 1, 500);
  const chase = createChase(camera);
  const behind = (wanted: boolean) => {
    for (let i = 0; i < 300; i++) chase.update(1 / 60, speed, laneX(1), wanted);
    camera.updateMatrixWorld();
    let z = 0;
    while (new THREE.Vector3(laneX(1), 0, z).project(camera).y > -1) z += 0.1;
    return z;
  };
  const before = behind(false);
  expect(behind(true)).toBeGreaterThan(before + 1.5);
  expect(behind(false)).toBeCloseTo(before, 0);
});
