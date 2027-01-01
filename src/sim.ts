// Game rules only: no DOM, no rendering. Units are metres and seconds.
// The player sits at z = 0 and drives towards -z, so traffic ahead has negative z.

import { CARS } from './cars/cars';
import { createPolice } from './police/rules';
import type { PoliceEvent, PoliceState } from './police/types';
import { LEVEL_METRES, levelAt, stormAt, worldForLevel } from './world/rules';
import type { WorldRules } from './world/rules';

export const LANES = 4;
export const LANE_W = 3.1;
export const laneX = (lane: number): number => (lane - (LANES - 1) / 2) * LANE_W;

export const TUNE = {
  startSpeed: 34,
  maxCruise: 68,
  levelMetres: LEVEL_METRES,
  // Difficulty climbs quickly at first, then slowly but without end.
  hardMetres: 3000,
  longMetres: 20000,
  brakeSpeed: 20, // same as traffic, so braking in time always saves you
  brakeRate: 38,
  // All traffic shares one speed so rows never drift into an unbeatable wall.
  trafficSpeed: 20,
  /** Below this the car barely gains on the traffic, and driving earns no points or levels. */
  earnSpeed: 25,
  spawnAhead: 190,
  comboSeconds: 3.5,
  nearMissWindow: 0.7,
  /** Metres from the road centre to the rails. */
  railX: 8.05,
  scrapeSpeed: 0.85,
  scrapeCooldown: 0.6,

  /** Hitbox as a part of the car's size. The narrow one counts while the player is already pulling away. */
  hitLength: 0.88,
  hitWidth: 0.8,
  hitWidthLeaving: 0.58,

  nitroSeconds: 4,
  nitroBoost: 24,
  /** After the nitro: time to slow down again, still unbreakable. */
  nitroGrace: 1,
  nitroSlowdown: 30,
  /** Metres of road between two canisters, measured along the traffic. */
  nitroFirst: 250,
  nitroEvery: 700,
  nitroSpread: 500,
  smashPoints: 100,
  blockPoints: 500,
};

export type TrafficType = 'sedan' | 'van' | 'truck';
export interface Size {
  w: number;
  l: number;
}

export const TYPES: Record<TrafficType, Size> = {
  sedan: { w: 1.8, l: 4.4 },
  van: { w: 1.95, l: 5.2 },
  truck: { w: 2.3, l: 9 },
};

/** The driving stats of a player car, see cars.ts. */
export interface PlayerCar extends Size {
  id: string;
  top: number;
  boost: number;
  accel: number;
  grip: number;
}

export interface TrafficCar {
  id: number;
  type: TrafficType;
  paint: number;
  lane: number;
  x: number;
  z: number;
  swerveAt: number | null;
  /** -1 left, 1 right */
  signal: number;
  signalLeft: number;
  passed: boolean;
  /** Knocked away by a player on nitro: to which side, and for how long now. */
  thrown?: { side: number; t: number };
}

/** A nitro canister. It moves along with the traffic. */
export interface Pickup {
  lane: number;
  x: number;
  z: number;
}

export interface Smash {
  points: number;
  /** Metres to the right of the player. */
  x: number;
}

export interface NearMiss {
  points: number;
  combo: number;
  side: number;
}

export type SimEvent =
  | [name: 'steer', dir: number]
  | [name: 'nearMiss', data: NearMiss]
  | [name: 'level', level: number]
  | [name: 'crash', hit: TrafficCar]
  | [name: 'nitro', seconds: number]
  | [name: 'smash', data: Smash]
  | PoliceEvent;

export interface SimState {
  car: PlayerCar;
  level: number;
  /** The run is over: crashed, or busted if police.bust is 1. */
  crashed: boolean;
  time: number;
  speed: number;
  lane: number;
  prevLane: number;
  laneChangedAt: number;
  x: number;
  vx: number;
  score: number;
  /** Position on the level scale: a run that starts at level 4 starts at 3000 m. Stands still while braking or below earnSpeed. */
  distance: number;
  /** Metres driven in this run. */
  driven: number;
  /** Storm strength from 0 to 1. */
  storm: number;
  nearMisses: number;
  combo: number;
  comboLeft: number;
  cars: TrafficCar[];
  /** z of the furthest spawned row */
  frontier: number;
  /** Always left open, so there is always a way through. */
  pathLane: number;
  police: PoliceState;
  pickup: Pickup | null;
  /** Seconds of nitro left. */
  nitro: number;
  /** Cars are knocked away instead of ending the run. Lasts a little longer than the nitro. */
  unbreakable: boolean;
}

export interface StartOptions {
  level?: number;
}

export interface SimOptions {
  random?: () => number;
  onEvent?: (...event: SimEvent) => void;
}

export interface Sim {
  readonly state: SimState;
  readonly input: { gas: boolean; brake: boolean };
  reset(start?: StartOptions): void;
  setCar(car: PlayerCar, start?: StartOptions): void;
  steer(dir: number): void;
  step(dt: number): void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function freshState(car: PlayerCar, level: number): SimState {
  const distance = (level - 1) * LEVEL_METRES;
  return {
    car,
    level,
    crashed: false,
    time: 0,
    speed: 26,
    lane: 1,
    prevLane: 1,
    laneChangedAt: -9,
    x: laneX(1),
    vx: 0,
    score: 0,
    distance,
    driven: 0,
    storm: stormAt(distance),
    nearMisses: 0,
    combo: 0,
    comboLeft: 0,
    cars: [],
    frontier: -70,
    pathLane: 1,
    police: { stars: 0, heat: 0, bust: 0, chasers: [], roadblock: null, wrecks: 0, escapes: 0 },
    pickup: null,
    nitro: 0,
    unbreakable: false,
  };
}

export function createSim({ random = Math.random, onEvent = () => {} }: SimOptions = {}): Sim {
  let car: PlayerCar = CARS[1]!;
  const s = freshState(car, 1);
  const input = { gas: false, brake: false };
  const pick = (list: readonly number[]) => list[Math.floor(random() * list.length)]!;
  let nextId = 1;
  let rows = 0;
  let bump = 0; // side of the rail that the car is bouncing against
  let scrapedAt = -9;
  let pushedAt = -9;
  let pushDir = 0;
  let nitroIn = 0; // metres of traffic until the next canister
  let grace = 0;
  let smashedBlock = -1;

  function reset({ level = 1 }: StartOptions = {}) {
    Object.assign(s, freshState(car, Math.max(1, Math.floor(level))));
    input.gas = input.brake = false;
    rows = bump = 0;
    scrapedAt = pushedAt = -9;
    nitroIn = TUNE.nitroFirst;
    grace = 0;
    smashedBlock = -1;
    police.reset();
    fill();
  }

  // 0 at the start, always climbing towards 1 the further you drive.
  const hardness = () =>
    1 - 0.8 * Math.exp(-s.distance / TUNE.hardMetres) - 0.2 * Math.exp(-s.distance / TUNE.longMetres);
  const cruise = () =>
    (TUNE.startSpeed + (TUNE.maxCruise - TUNE.startSpeed) * hardness()) * car.top;

  // The world in which the player will meet a row that is at z now.
  function worldAtRow(z: number): WorldRules {
    const v = cruise();
    return worldForLevel(levelAt(s.distance - (z * v) / (v - TUNE.trafficSpeed)));
  }

  function fill() {
    while (s.frontier > -TUNE.spawnAhead) {
      const closing = cruise() - TUNE.trafficSpeed;
      const hard = hardness();
      const world = worldAtRow(s.frontier);
      const grip = Math.min(world.grip, worldForLevel(s.level).grip);
      // On a slippery road a lane change takes more metres.
      const slide = 1 / grip - 1;
      if (police.roadblockDue()) {
        // Time to react and to cross the whole road, even on full gas.
        const slippery = Math.min(grip, worldAtRow(s.frontier - 200).grip);
        s.frontier -= 20 + (closing + car.boost) * (1.3 + 1.1 / slippery);
        s.pathLane = Math.floor(random() * LANES);
        police.placeRoadblock(s.frontier, s.pathLane);
        continue;
      }
      const before = s.frontier;
      // Now and then a chase gets some open road, but not for those who never lift off the gas.
      if (s.police.stars && !input.gas && ++rows % 3 === 0) s.frontier -= closing * 2.1;
      s.frontier -= 17 + closing * (0.62 - 0.2 * hard + 0.35 * slide) +
        (random() * (16 - 10 * hard)) / world.density;
      const from = s.pathLane;
      s.pathLane = clamp(s.pathLane + pick([-2, -1, -1, 0, 1, 1, 2]), 0, LANES - 1);
      // Crossing two lanes takes longer, so leave room for it.
      if (Math.abs(s.pathLane - from) === 2) s.frontier -= 8 + closing * (0.2 + 0.3 * slide);
      spawnRow(s.frontier, world);
      placeNitro(before);
    }
  }

  function spawnRow(z: number, world: WorldRules) {
    const free = [...Array(LANES).keys()].filter((l) => l !== s.pathLane);
    const hard = hardness();
    const r = random() / world.density;
    const count = r < 0.08 + hard * 0.5 ? 3 : r < 0.5 + hard * 0.42 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const lane = free.splice(Math.floor(random() * free.length), 1)[0]!;
      const t = random();
      const type = t < world.trucks ? 'truck' : t < world.trucks + world.vans ? 'van' : 'sedan';
      s.cars.push({
        id: nextId++,
        type,
        paint: Math.floor(random() * 1000),
        lane,
        x: laneX(lane),
        z: z + (random() - 0.5) * 5,
        // Only lone cars swerve: the rest of the row stays open.
        swerveAt: count === 1 && random() < 0.15 + hard * 0.75 ? -(60 + random() * 35) : null,
        signal: 0,
        signalLeft: 0,
        passed: false,
      });
    }
  }

  /** Halfway between two rows, so that every lane can hold one. */
  function placeNitro(before: number) {
    nitroIn -= before - s.frontier;
    if (nitroIn > 0 || s.pickup) return;
    nitroIn = TUNE.nitroEvery + random() * TUNE.nitroSpread;
    const lane = Math.floor(random() * LANES);
    s.pickup = { lane, x: laneX(lane), z: (before + s.frontier) / 2 };
  }

  function updateNitro(dt: number) {
    const { pickup } = s;
    if (pickup) {
      pickup.z += (s.speed - TUNE.trafficSpeed) * dt;
      if (Math.abs(pickup.z) < car.l / 2 + 0.8 && Math.abs(pickup.x - s.x) < 1.6) {
        s.pickup = null;
        s.nitro = TUNE.nitroSeconds;
        grace = TUNE.nitroGrace;
        s.unbreakable = true;
        onEvent('nitro', s.nitro);
      } else if (pickup.z > 25) s.pickup = null;
    }
    if (s.nitro > 0) s.nitro = Math.max(0, s.nitro - dt);
    else if (s.unbreakable && (grace -= dt) <= 0) s.unbreakable = !roadIsClear();
  }

  /** Room to react and brake in the player's own lane, so that the protection never ends right behind a car. */
  function roadIsClear(): boolean {
    const closing = s.speed - TUNE.trafficSpeed;
    const need = closing * 0.6 + closing ** 2 / (2 * TUNE.brakeRate) + car.l;
    for (const c of s.cars) {
      if (c.thrown || c.z > car.l || c.z < -need - TYPES[c.type].l / 2) continue;
      if (c.lane === s.lane || Math.abs(c.x - s.x) < 2.4 || (c.signalLeft > 0 && c.lane + c.signal === s.lane)) return false;
    }
    const block = s.police.roadblock;
    return !block || block.openLane === s.lane || block.z > car.l || block.z < -need - 3;
  }

  function smash(x: number, points: number) {
    s.score += points;
    onEvent('smash', { points, x: x - s.x });
  }

  function steer(dir: number) {
    if (s.crashed) return;
    // A dodge that comes just after the push it was meant for.
    if (dir === pushDir && s.time - pushedAt < 0.3) return;
    const lane = clamp(s.lane + dir, 0, LANES - 1);
    if (lane === s.lane) {
      if (Math.abs(laneX(lane) - s.x) < 1) scrape(dir);
      return;
    }
    bump = 0;
    s.prevLane = s.lane;
    s.lane = lane;
    s.laneChangedAt = s.time;
    onEvent('steer', dir);
  }

  function scrape(side: number) {
    if (s.time - scrapedAt < TUNE.scrapeCooldown) return;
    scrapedAt = s.time;
    bump = side;
    s.speed = Math.max(TUNE.brakeSpeed, s.speed * TUNE.scrapeSpeed);
    s.combo = s.comboLeft = 0;
    onEvent('scrape', side);
  }

  /** Rammed into the next lane. Not a lane change of the player, so no near miss. */
  function push(dir: number) {
    s.lane += dir;
    s.prevLane = s.lane;
    pushDir = dir;
    pushedAt = s.time;
  }

  function crash(hit: TrafficCar) {
    if (s.unbreakable) {
      const block = s.police.roadblock;
      if (block && block.id !== smashedBlock) {
        smashedBlock = block.id;
        smash(hit.x, TUNE.blockPoints);
      }
      return;
    }
    s.crashed = true;
    onEvent('crash', hit);
  }

  function updateTraffic(dt: number) {
    const closing = s.speed - TUNE.trafficSpeed;
    s.frontier += closing * dt;
    for (const c of s.cars) {
      c.z += closing * dt;
      if (c.thrown) {
        c.thrown.t += dt;
        c.z -= closing * 0.7 * dt;
        c.x += c.thrown.side * 13 * dt;
        continue;
      }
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
    let kept = 0;
    for (const c of s.cars) if (c.z < 25 && !(c.thrown && c.thrown.t > 1.2)) s.cars[kept++] = c;
    s.cars.length = kept;
  }

  function checkContacts() {
    for (const c of s.cars) {
      if (c.thrown) continue;
      const size = TYPES[c.type];
      const touchZ = ((car.l + size.l) / 2) * TUNE.hitLength;
      const leaving = (s.x - c.x) * s.vx > 0;
      const touchX = ((car.w + size.w) / 2) * (leaving ? TUNE.hitWidthLeaving : TUNE.hitWidth);
      if (Math.abs(c.z) < touchZ && Math.abs(c.x - s.x) < touchX) {
        if (!s.unbreakable) {
          crash(c);
          return;
        }
        c.passed = true;
        c.thrown = { side: Math.sign(c.x - s.x) || (c.x < 0 ? -1 : 1), t: 0 };
        smash(c.x, TUNE.smashPoints);
        continue;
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
          police.nearMiss();
          onEvent('nearMiss', { points, combo: s.combo, side: Math.sign(c.x - s.x) });
        }
      }
    }
  }

  function step(dt: number) {
    if (s.crashed) return;
    s.time += dt;
    const target = input.brake ? TUNE.brakeSpeed : cruise() + (input.gas ? car.boost : 0) + (s.nitro > 0 ? TUNE.nitroBoost : 0);
    const scraping = s.time - scrapedAt < TUNE.scrapeCooldown;
    const rate = input.brake ? TUNE.brakeRate
      : target < s.speed ? (s.unbreakable ? TUNE.nitroSlowdown : 12)
      : scraping ? 0 : car.accel + (s.nitro > 0 ? 25 : 0);
    s.speed += clamp(target - s.speed, -rate * dt, rate * dt);

    const grip = worldForLevel(s.level).grip;
    s.vx = clamp((laneX(s.lane) - s.x) * 15 * grip, -car.grip * grip, car.grip * grip);
    if (bump) {
      s.vx = bump * 24;
      const reach = TUNE.railX - car.w / 2;
      if (Math.abs(s.x + s.vx * dt) >= reach) {
        s.vx = (bump * reach - s.x) / dt;
        bump = 0;
      }
    }
    s.x += s.vx * dt;

    s.driven += s.speed * dt;
    // Keeping level with the traffic is safe, so it must not earn points or levels.
    if (!input.brake && s.speed > TUNE.earnSpeed) {
      s.distance += s.speed * dt;
      s.score += s.speed * dt * (input.gas ? 0.4 : 0.2);
    }
    s.storm = stormAt(s.distance);
    const level = levelAt(s.distance);
    if (level > s.level) {
      s.level = level;
      onEvent('level', level);
    }
    if (s.comboLeft > 0 && (s.comboLeft -= dt) <= 0) s.combo = 0;

    updateTraffic(dt);
    updateNitro(dt);
    checkContacts();
    if (!s.crashed) police.step(dt, input.gas && !input.brake);
    fill();
  }

  function setCar(next: PlayerCar, start?: StartOptions) {
    car = next;
    reset(start);
  }

  const police = createPolice(s, { emit: onEvent, cruise, crash, push, scrape });
  reset();
  return { state: s, input, reset, setCar, steer, step };
}
