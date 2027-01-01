import { expect, test } from 'vitest';
import { CARS } from '../src/cars/cars';
import { createSim, laneX, TUNE } from '../src/sim';
import type { SimEvent, TrafficCar } from '../src/sim';
import { rng } from './driver';

const STEP = 1 / 120;
const car = (lane: number, z: number): TrafficCar => ({
  id: 9000, type: 'sedan', paint: 0, lane, x: laneX(lane), z, swerveAt: null, signal: 0, signalLeft: 0, passed: false,
});

function emptyRoad(seed = 1) {
  const events: SimEvent[] = [];
  const sim = createSim({ random: rng(seed), onEvent: (...e) => events.push(e) });
  sim.state.cars = [];
  sim.state.pickup = null;
  sim.state.frontier = -1e6;
  return { sim, s: sim.state, events, count: (name: string) => events.filter((e) => e[0] === name).length };
}

/** Swerves out from behind a car when its rear is `ms` away. True if that was too late. */
function overtake(ms: number): boolean {
  const { sim, s } = emptyRoad();
  s.speed = 50;
  s.distance = 6000;
  s.level = 1;
  const gap = (s.car.l + 4.4) / 2;
  s.cars = [car(1, -gap - (30 * ms) / 1000)];
  sim.steer(1);
  for (let i = 0; i < 120 && !s.crashed; i++) sim.step(STEP);
  return s.crashed;
}

test('a late but clean overtake survives, driving into a car does not', () => {
  let latest = 200;
  while (latest > 0 && !overtake(latest - 5)) latest -= 5;
  console.log(`latest clean swerve: ${latest} ms before the bumpers meet`);
  expect(latest).toBeLessThanOrEqual(60);
  expect(overtake(0)).toBe(true);
});

test('changing into a car that is alongside still crashes', () => {
  const { sim, s } = emptyRoad();
  s.speed = 20;
  sim.input.brake = true;
  s.cars = [car(2, 0)];
  sim.steer(1);
  for (let i = 0; i < 60 && !s.crashed; i++) sim.step(STEP);
  expect(s.crashed).toBe(true);
});

test('a canister gives speed and knocks cars away, then it ends', () => {
  const { sim, s, count } = emptyRoad();
  for (let i = 0; i < 240; i++) sim.step(STEP);
  const before = s.speed;
  s.pickup = { lane: 1, x: laneX(1), z: -10 };
  s.cars = [car(1, -70)];
  while (!s.nitro) sim.step(STEP);
  for (let i = 0; i < 240; i++) sim.step(STEP);
  expect(count('nitro')).toBe(1);
  expect(count('smash')).toBe(1);
  expect(s.crashed).toBe(false);
  expect(s.speed).toBeGreaterThan(before + 20);
  for (let i = 0; i < 480; i++) sim.step(STEP);
  expect([s.nitro, s.unbreakable]).toEqual([0, false]);
  expect(s.speed).toBeLessThan(before + 6);
});

test('a roadblock is smashed once', () => {
  const { sim, s, count } = emptyRoad();
  s.nitro = 3;
  s.unbreakable = true;
  s.police.roadblock = { id: 5, z: -40, openLane: 3 };
  for (let i = 0; i < 300; i++) sim.step(STEP);
  expect([s.crashed, count('smash')]).toEqual([false, 1]);
});

test('the protection never ends right behind a car', () => {
  let ends = 0;
  for (const player of CARS) for (let seed = 1; seed <= 12; seed++) {
    const sim = createSim({ random: rng(seed) });
    sim.setCar(player, { level: 1 + (seed % 5) * 3 });
    const s = sim.state;
    s.nitro = 2;
    s.unbreakable = true;
    while (s.unbreakable && s.time < 30) sim.step(STEP);
    expect(s.unbreakable).toBe(false);
    ends++;
    for (let t = 0; t < 0.6; t += STEP) sim.step(STEP); // reaction
    sim.input.brake = true;
    // A car may still cut in; the general braking tests cover that.
    const cutIn = () => s.cars.some((c) => c.signal !== 0 && Math.abs(c.z) < 60);
    for (let t = 0; t < 3 && !cutIn(); t += STEP) sim.step(STEP);
    if (!cutIn()) expect(s.crashed, `${player.id} ${seed}`).toBe(false);
  }
  expect(ends).toBe(CARS.length * 12);
});

test('canisters keep coming, in every lane, not too often', () => {
  const lanes = new Set<number>();
  let found = 0, seconds = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const sim = createSim({ random: rng(seed) });
    const s = sim.state;
    let last = s.pickup;
    while (s.time < 120) {
      sim.step(1 / 60);
      s.crashed = false;
      s.nitro = 0;
      if (s.pickup && s.pickup !== last) { found++; lanes.add(s.pickup.lane); }
      last = s.pickup;
    }
    seconds += 120;
  }
  console.log(`one canister every ${(seconds / found).toFixed(0)} s`);
  expect(lanes.size).toBe(4);
  expect(seconds / found).toBeGreaterThan(12);
  expect(seconds / found).toBeLessThan(45);
});
