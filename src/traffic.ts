// Draws the traffic of the sim. Models are reused for the whole visit.
import type * as THREE from 'three';
import { makeCar } from './cars/models';
import type { CarModel } from './cars/models';
import { TYPES } from './sim';
import type { SimState, TrafficCar, TrafficType } from './sim';

const PAINTS = ['#e9e4dc', '#8f97a8', '#31406b', '#7c2f45', '#33313c', '#c4b39a', '#4d7a78'];

export function createTrafficModels(scene: THREE.Scene) {
  const live = new Map<number, { model: CarModel; pool: CarModel[]; seen: number }>();
  let pass = 0;

  const build = (type: TrafficType, paint: string) => makeCar(type, paint, TYPES[type]);

  // Every shape and colour once now, so none has to be built while driving.
  const pools: Record<TrafficType, CarModel[][]> = {
    sedan: PAINTS.map((paint) => [build('sedan', paint)]),
    van: PAINTS.map((paint) => [build('van', paint)]),
    truck: PAINTS.map((paint) => [build('truck', paint)]),
  };

  function take(car: TrafficCar) {
    const paint = car.paint % PAINTS.length;
    const pool = pools[car.type][paint]!;
    const model = pool.pop() ?? build(car.type, PAINTS[paint]!);
    model.rotation.set(0, 0, 0);
    scene.add(model);
    const entry = { model, pool, seen: pass };
    live.set(car.id, entry);
    return entry;
  }

  return {
    update(s: SimState, time: number) {
      pass++;
      const blink = time % 0.3 < 0.17;
      for (const car of s.cars) {
        const entry = live.get(car.id) ?? take(car);
        entry.seen = pass;
        const { thrown } = car;
        entry.model.position.set(car.x, thrown ? Math.max(0, 7 * thrown.t - 7 * thrown.t ** 2) : 0, car.z);
        if (thrown) entry.model.rotation.set(0, -thrown.side * thrown.t * 5, -thrown.side * thrown.t * 4);
        const [left, right] = entry.model.userData.blinkers;
        left!.visible = blink && car.signal < 0;
        right!.visible = blink && car.signal > 0;
      }
      for (const [id, entry] of live) {
        if (entry.seen === pass) continue;
        scene.remove(entry.model);
        entry.pool.push(entry.model);
        live.delete(id);
      }
    },
    /** Turns a car that was hit. */
    spin(car: TrafficCar, angle: number) {
      const entry = live.get(car.id);
      if (entry) entry.model.rotation.y = angle;
    },
  };
}
