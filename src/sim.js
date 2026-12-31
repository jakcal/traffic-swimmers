// Game rules only: no DOM, no rendering. Units are metres and seconds.
// The player sits at z = 0 and drives towards -z, so traffic ahead has negative z.

import { CARS } from './cars/cars';

export const LANES = 4;
export const LANE_W = 3.1;
export const laneX = (lane) => (lane - (LANES - 1) / 2) * LANE_W;

export const TUNE = {
  startSpeed: 34,
  maxCruise: 68,
  levelMetres: 1000,
  hardMetres: 3500, // bigger = difficulty climbs more slowly
  brakeSpeed: 20, // same as traffic, so braking in time always saves you
  // All traffic shares one speed so rows never drift into an unbeatable wall.
  trafficSpeed: 20,
  spawnAhead: 190,
  comboSeconds: 3.5,
  nearMissWindow: 0.7,
};

export const TYPES = {
  sedan: { w: 1.8, l: 4.4 },
  van: { w: 1.95, l: 5.2 },
  truck: { w: 2.3, l: 9 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createSim({ random = Math.random, onEvent = () => {} } = {}) {
  const s = {};
  let car = CARS[1];
  const input = { gas: false, brake: false };
  const pick = (list) => list[Math.floor(random() * list.length)];
  let nextId = 1;

  function reset() {
    Object.assign(s, {
      car,
      level: 1,
      crashed: false,
      time: 0,
      speed: 26,
      lane: 1,
      prevLane: 1,
      laneChangedAt: -9,
      x: laneX(1),
      vx: 0,
      score: 0,
      distance: 0,
      nearMisses: 0,
      combo: 0,
      comboLeft: 0,
      cars: [],
      frontier: -70, // z of the furthest spawned row
      pathLane: 1, // always left open, so there is always a way through
    });
    input.gas = input.brake = false;
    fill();
  }

  // 0 at the start, always climbing towards 1 the further you drive.
  const hardness = () => 1 - Math.exp(-s.distance / TUNE.hardMetres);
  const cruise = () =>
    (TUNE.startSpeed + (TUNE.maxCruise - TUNE.startSpeed) * hardness()) * car.top;

  function fill() {
    while (s.frontier > -TUNE.spawnAhead) {
      const closing = cruise() - TUNE.trafficSpeed;
      const hard = hardness();
      s.frontier -= 17 + closing * (0.62 - 0.2 * hard) + random() * (16 - 10 * hard);
      const from = s.pathLane;
      s.pathLane = clamp(s.pathLane + pick([-2, -1, -1, 0, 1, 1, 2]), 0, LANES - 1);
      // Crossing two lanes takes longer, so leave room for it.
      if (Math.abs(s.pathLane - from) === 2) s.frontier -= 8 + closing * 0.2;
      spawnRow(s.frontier);
    }
  }

  function spawnRow(z) {
    const free = [...Array(LANES).keys()].filter((l) => l !== s.pathLane);
    const hard = hardness();
    const r = random();
    const count = r < 0.08 + hard * 0.5 ? 3 : r < 0.5 + hard * 0.42 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const lane = free.splice(Math.floor(random() * free.length), 1)[0];
      const t = random();
      const type = t < 0.68 ? 'sedan' : t < 0.86 ? 'van' : 'truck';
      s.cars.push({
        id: nextId++,
        type,
        paint: Math.floor(random() * 1000),
        lane,
        x: laneX(lane),
        z: z + (random() - 0.5) * 5,
        // Only lone cars swerve: the rest of the row stays open.
        swerveAt: count === 1 && random() < 0.15 + hard * 0.75 ? -(60 + random() * 35) : null,
        signal: 0, // -1 left, 1 right
        signalLeft: 0,
        passed: false,
      });
    }
  }

  function steer(dir) {
    if (s.crashed) return;
    const lane = clamp(s.lane + dir, 0, LANES - 1);
    if (lane === s.lane) return;
    s.prevLane = s.lane;
    s.lane = lane;
    s.laneChangedAt = s.time;
    onEvent('steer', dir);
  }

  function updateTraffic(dt) {
    const closing = s.speed - TUNE.trafficSpeed;
    s.frontier += closing * dt;
    for (const c of s.cars) {
      c.z += closing * dt;
      if (c.swerveAt !== null && c.z > c.swerveAt) {
        c.swerveAt = null;
        c.signal = c.lane === 0 ? 1 : c.lane === LANES - 1 ? -1 : pick([-1, 1]);
        c.signalLeft = 0.75 - 0.3 * hardness(); // less warning later on
      }
      if (c.signalLeft > 0) {
        c.signalLeft -= dt;
        if (c.signalLeft <= 0) c.lane += c.signal;
      }
      const tx = laneX(c.lane);
      c.x += clamp(tx - c.x, -4.5 * dt, 4.5 * dt);
      if (c.signal && c.signalLeft <= 0 && Math.abs(tx - c.x) < 0.01) c.signal = 0;
    }
    s.cars = s.cars.filter((c) => c.z < 25);
  }

  function checkContacts() {
    for (const c of s.cars) {
      const size = TYPES[c.type];
      const touchZ = ((car.l + size.l) / 2) * 0.95;
      const touchX = ((car.w + size.w) / 2) * 0.88;
      if (Math.abs(c.z) < touchZ && Math.abs(c.x - s.x) < touchX) {
        s.crashed = true;
        onEvent('crash', c);
        return;
      }
      if (!c.passed && c.z > -touchZ) {
        c.passed = true;
        const cutClose =
          c.lane === s.prevLane &&
          c.lane !== s.lane &&
          s.time - s.laneChangedAt < TUNE.nearMissWindow;
        if (cutClose) {
          s.nearMisses++;
          s.combo++;
          s.comboLeft = TUNE.comboSeconds;
          const points = 50 * Math.min(s.combo, 10);
          s.score += points;
          onEvent('nearMiss', { points, combo: s.combo, side: Math.sign(c.x - s.x) });
        }
      }
    }
  }

  function step(dt) {
    if (s.crashed) return;
    s.time += dt;
    const target = input.brake ? TUNE.brakeSpeed : cruise() + (input.gas ? car.boost : 0);
    const rate = input.brake ? 38 : target > s.speed ? car.accel : 12;
    s.speed += clamp(target - s.speed, -rate * dt, rate * dt);

    s.vx = clamp((laneX(s.lane) - s.x) * 15, -car.grip, car.grip);
    s.x += s.vx * dt;

    s.distance += s.speed * dt;
    const level = 1 + Math.floor(s.distance / TUNE.levelMetres);
    if (level > s.level) {
      s.level = level;
      onEvent('level', level);
    }
    // No points while braking, or hiding behind a car would be free score.
    if (!input.brake) s.score += s.speed * dt * (input.gas ? 0.4 : 0.2);
    if (s.comboLeft > 0 && (s.comboLeft -= dt) <= 0) s.combo = 0;

    updateTraffic(dt);
    checkContacts();
    fill();
  }

  function setCar(next) {
    car = next;
    reset();
  }

  reset();
  return { state: s, input, reset, setCar, steer, step };
}
