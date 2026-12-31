import { createSim, laneX, LANES, TYPES } from '../src/sim';
import { CARS } from '../src/cars/cars';
import { fogAt, viewAhead, worldForLevel } from '../src/world/rules';

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Driver that plans a route through the traffic it can see, using only
// information a player has (positions and blinkers, not planned swerves).
export function drive(seed, gas, seconds, car = CARS[1], level = 1) {
  const sim = createSim({ random: rng(seed) });
  sim.setCar(car, { level });
  const s = sim.state;
  sim.input.gas = gas;
  let wait = 0;
  while (!s.crashed && s.time < seconds) {
    if ((wait -= 1 / 60) <= 0) {
      const { dir, far, view } = plan(s);
      sim.input.brake = !gas && far < view; // no route in sight: slow down
      if (dir) sim.steer(dir);
      wait = dir ? 0.2 : 0.05;
    }
    sim.step(1 / 60);
  }
  return s;
}

const CELL = 2;
export const VIEW = 75; // cells
const ROW = VIEW + 1;
// For every lane, the next blocked cell at or after a cell.
const nextBlock = Array.from({ length: LANES }, () => new Uint8Array(ROW + 1));
const far = new Uint8Array(LANES * ROW);
const cost = new Uint8Array(LANES * ROW);
const turn = new Int8Array(LANES * ROW);

function plan(s) {
  const world = worldForLevel(s.level);
  // Fog and storms hide what is further away.
  const view = Math.min(VIEW, Math.floor(viewAhead(fogAt(world, s.storm)) / CELL));
  for (const lane of nextBlock) lane.fill(0);
  for (const c of s.cars) {
    const reach = (TYPES[c.type].l + s.car.l) / 2 + 0.5;
    const from = Math.max(0, Math.floor((-c.z - reach) / CELL));
    const to = Math.min(view, Math.floor((-c.z + reach) / CELL));
    if (from > to) continue;
    for (let l = 0; l < LANES; l++) {
      const target = c.signalLeft > 0 ? c.lane + c.signal : c.lane;
      if (Math.abs(c.x - laneX(l)) > 2 && target !== l) continue;
      nextBlock[l].fill(1, from, to + 1);
    }
  }
  for (const lane of nextBlock) {
    lane[view + 1] = view + 1;
    for (let i = view; i >= 0; i--) lane[i] = lane[i] ? i : lane[i + 1];
  }
  // Cells used by one lane change.
  const shift = Math.max(1, Math.ceil(((s.speed - 20) * 0.22) / world.grip / CELL));
  const clear = (l, from, to) => nextBlock[l][Math.min(from, view + 1)] > Math.min(to, view);

  // Fewest lane changes to reach the end of view (or get as far as possible).
  for (let l = 0; l < LANES; l++) {
    far[l * ROW + view] = view;
    cost[l * ROW + view] = turn[l * ROW + view] = 0;
  }
  for (let i = view - 1; i >= 0; i--) {
    for (let l = 0; l < LANES; l++) {
      let topFar = i, topCost = 0, topTurn = 0;
      for (let d = -1; d <= 1; d += 2) {
        const n = l + d;
        if (n < 0 || n >= LANES || !clear(l, i + 1, i + shift) || !clear(n, i, i + shift)) continue;
        const at = n * ROW + Math.min(i + shift, view);
        if (far[at] > topFar || (far[at] === topFar && cost[at] + 1 < topCost)) {
          topFar = far[at]; topCost = cost[at] + 1; topTurn = d;
        }
      }
      // Considered last, so on a tie the driver moves early instead of waiting.
      const ahead = l * ROW + i + 1;
      if (clear(l, i + 1, i + 1) &&
        (far[ahead] > topFar || (far[ahead] === topFar && cost[ahead] < topCost))) {
        topFar = far[ahead]; topCost = cost[ahead]; topTurn = 0;
      }
      const at = l * ROW + i;
      far[at] = topFar; cost[at] = topCost; turn[at] = topTurn;
    }
  }
  const at = s.lane * ROW;
  return { dir: turn[at], far: far[at], view };
}

export const RUNS = Array.from({ length: 60 }, (_, i) => i + 1);
