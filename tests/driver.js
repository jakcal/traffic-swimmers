import { createSim, laneX, LANES, TYPES } from '../src/sim';
import { CARS } from '../src/cars/cars';
import { fogAt, viewAhead, WANTED_BACK, worldForLevel } from '../src/world/rules';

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

/**
 * A player in a police chase, with human reactions.
 * style 'fight': always cuts out late. 'hide': late until wanted, then stays clear of trouble.
 * watch(sim, events) runs after every step.
 * @returns {{ s: import('../src/sim').SimState, events: any[] }}
 */
export function chase(seed, { car = CARS[1], level = 4, seconds = 180, style = 'fight', gas = false, watch = (_sim, _events) => {} } = {}) {
  const events = [];
  const sim = createSim({
    random: rng(seed),
    onEvent: (name, data) => events.push({ name, data, time: sim.state.time }),
  });
  sim.setCar(car, { level });
  const s = sim.state;
  const human = rng(seed + 5000);
  let wait = 0;
  let lead = 0.3;
  let aimed = null; // the chaser that aims, and whether this player will dodge it
  while (!s.crashed && s.time < seconds) {
    const aim = s.police.chasers.find((c) => c.state === 'aim');
    if (!aim) aimed = null;
    else aimed ??= { side: aim.side, lane: s.lane, at: s.time + 0.35 + human() * 0.4, dodge: human() < 0.6 };
    if ((wait -= 1 / 60) <= 0) {
      const late = style === 'fight' || !s.police.stars;
      let { dir, far, view } = plan(s, late ? lead : 0);
      if (!dir && aimed?.dodge && s.time > aimed.at && s.lane === aimed.lane) {
        const to = s.lane - aimed.side;
        if (to >= 0 && to < LANES && plan({ ...s, lane: to }, 0).far >= far) dir = -aimed.side;
        aimed.dodge = false;
      }
      sim.input.brake = far < Math.min(view, 45);
      sim.input.gas = gas && !sim.input.brake;
      if (dir) {
        sim.steer(dir);
        lead = 0.12 + human() * 0.4;
      }
      wait = dir ? 0.22 : 0.05;
    }
    sim.step(1 / 60);
    watch(sim, events);
  }
  return { s, events };
}

const CELL = 2;
export const VIEW = 75; // cells
const ROW = VIEW + 1;
// For every lane, the next blocked cell at or after a cell.
const nextBlock = Array.from({ length: LANES }, () => new Uint8Array(ROW + 1));
const far = new Uint8Array(LANES * ROW);
const cost = new Uint8Array(LANES * ROW);
const turn = new Int8Array(LANES * ROW);

// With `lead` the driver changes lane as late as it dares: that many seconds before it has to.
function plan(s, lead = 0) {
  const world = worldForLevel(s.level);
  // Fog and storms hide what is further away.
  const view = Math.min(VIEW, Math.floor((viewAhead(fogAt(world, s.storm)) - (s.police.stars ? WANTED_BACK : 0)) / CELL));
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
  const block = s.police.roadblock;
  if (block) {
    const reach = (4.7 + s.car.l) / 2 + 0.5;
    const from = Math.max(0, Math.floor((-block.z - reach) / CELL));
    const to = Math.min(view, Math.floor((-block.z + reach) / CELL));
    for (let l = 0; l < LANES; l++) if (l !== block.openLane && from <= to) nextBlock[l].fill(1, from, to + 1);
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
  if (lead) {
    // Same route, but wait while the lane stays usable and turning later still gets as far.
    const later = Math.min(view, Math.max(1, Math.ceil(((s.speed - 20) * lead) / CELL)));
    if (clear(s.lane, 0, later) && far[at + later] >= far[at]) return { dir: 0, far: far[at], view };
  }
  return { dir: turn[at], far: far[at], view };
}

export const RUNS = Array.from({ length: 60 }, (_, i) => i + 1);
