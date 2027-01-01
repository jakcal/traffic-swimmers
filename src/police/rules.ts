// How the police behaves. Part of the sim: pure rules, the same for the same random numbers.
// Speeds of chasers are relative to the player, like every z.
import { LANES, laneX, TUNE, TYPES } from '../sim';
import type { SimEvent, SimState, TrafficCar } from '../sim';
import { worldForLevel } from '../world/rules';
import type { Chaser } from './types';

export const POLICE = {
  fromLevel: 3,
  size: { w: 1.9, l: 4.7 },
  maxChasers: 2,

  heatPerMiss: 0.2,
  heatPerGasSecond: 0.025,
  heatPerWreck: -0.45,
  /** Seconds without a near miss before the heat drops. */
  calmAfter: 2.5,
  /** Every star starts with half its heat; this is how long that takes to drop. */
  secondsPerStar: 8,

  /** Seconds before a chaser notices a lane change, by stars. */
  notice: [0.55, 0.55, 0.45, 0.38],
  /** Seconds between a clear warning and the ram, by stars. */
  aim: [1, 1, 0.9, 0.8],
  ramSeconds: 0.35,
  secondsBetweenRams: [4, 4, 3, 2.2],
  /** Reaction time that a pushed player always gets. */
  react: 0.6,

  /** Braking for longer than this counts as crawling: it fills bust and keeps the stars. */
  crawlAfter: 2.2,
  bustCrawling: 3,
  bustBoxed: 4,
  bustDrain: 3,

  firstRoadblock: 3,
  secondsBetweenRoadblocks: 18,

  wreckPoints: 1000,
  escapePoints: 500,
};

const { size } = POLICE;
const BESIDE = 2;
const SWIPE_SECONDS = 0.35; // for one lane, on a dry road

interface Cop extends Chaser {
  /** Change of z per second. */
  vz: number;
  /** Seconds in this state. */
  t: number;
  /** The player's lane as far as this chaser knows. */
  seen: number;
  /** Seconds until it notices that the player has left that lane. */
  noticeIn: number;
}

interface Hooks {
  emit: (...event: SimEvent) => void;
  cruise: () => number;
  crash: (hit: TrafficCar) => void;
  push: (dir: number) => void;
  /** Thrown against the rail. */
  scrape: (side: number) => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const onRoad = (lane: number) => lane >= 0 && lane < LANES;
const active = (c: Chaser) => c.state !== 'wrecked' && c.state !== 'leaving';

export function createPolice(s: SimState, { emit, cruise, crash, push, scrape }: Hooks) {
  let calm = 0; // seconds since the last near miss
  let peak = 0; // most stars in this chase
  let crawl = 0;
  let nextCopIn = 0;
  let ramIn = 0;
  let roadblockIn = 0;
  let nextId = 1;

  const cops = () => s.police.chasers as Cop[];
  const tailGap = () => (s.car.l + size.l) / 2 + 1.4;
  const grip = () => worldForLevel(s.level).grip;

  function reset() {
    calm = peak = crawl = nextCopIn = ramIn = roadblockIn = 0;
  }

  // ---------- looking ahead ----------
  /** Free metres in a lane ahead of a car at z. Counts blinkers and swerves that are still to come. */
  function gap(lane: number, z: number, length: number): number {
    const nose = z - length / 2;
    let free = 999;
    for (const c of s.cars) {
      const half = TYPES[c.type].l / 2;
      if (c.z - half > z + length / 2 + 1 || nose - c.z - half > free) continue; // behind, or not the nearest
      const uses = c.lane === lane || Math.abs(c.x - laneX(lane)) < 2.2 ||
        (c.signalLeft > 0 && c.lane + c.signal === lane) ||
        (c.swerveAt !== null && Math.abs(c.lane - lane) === 1);
      if (uses) free = Math.max(0, nose - c.z - half);
    }
    const block = s.police.roadblock;
    if (block && lane !== block.openLane && block.z - size.l / 2 < z + length / 2) {
      free = Math.min(free, Math.max(0, nose - block.z - size.l / 2));
    }
    return free;
  }

  /** True if a player who gets into this lane after `delay` seconds has time to react, and then to brake or leave. */
  function hasWayOut(lane: number, delay: number): boolean {
    const closing = Math.max(s.speed, cruise()) - TUNE.trafficSpeed;
    const braking = closing ** 2 / (2 * TUNE.brakeRate) + 3;
    const reacted = closing * (delay + POLICE.react);
    const free = gap(lane, 0, s.car.l);
    if (free > reacted + braking) return true;
    const moved = reacted + (closing * SWIPE_SECONDS) / grip();
    if (free < moved + 3) return false;
    return [lane - 1, lane + 1].some((l) => onRoad(l) && gap(l, 0, s.car.l) > moved + braking);
  }

  /** A ram is only fair if the player has somewhere to go, whether it hits or not. */
  function canRam(cop: Cop, delay: number): boolean {
    if (s.police.roadblock) return false;
    const closing = s.speed - TUNE.trafficSpeed;
    if (gap(s.lane + cop.side, cop.z, size.l) < closing * delay + 4) return false;
    const to = s.lane - cop.side;
    if (!onRoad(to)) return hasWayOut(s.lane, delay);
    return hasWayOut(to, delay) && !cops().some((c) => c !== cop && c.lane === to && c.z < tailGap() - 1);
  }

  // ---------- stars ----------
  function raise() {
    const p = s.police;
    p.stars++;
    p.heat = 0.5;
    calm = 0;
    if (p.stars === 1) {
      peak = crawl = 0;
      nextCopIn = 0.5;
      ramIn = 2;
    }
    if (p.stars === 3) roadblockIn = POLICE.firstRoadblock;
    peak = Math.max(peak, p.stars);
    emit('wanted', p.stars);
  }

  function lower() {
    const p = s.police;
    p.stars--;
    p.heat = p.stars ? 0.5 : 0;
    if (p.stars) return;
    const points = POLICE.escapePoints * peak;
    p.escapes++;
    s.score += points;
    emit('escaped', { points });
  }

  function nearMiss() {
    calm = 0;
    if (s.level >= POLICE.fromLevel) s.police.heat += POLICE.heatPerMiss;
  }

  function updateHeat(dt: number, gas: boolean) {
    const p = s.police;
    calm += dt;
    if (!p.stars) {
      if (gas && s.level >= POLICE.fromLevel) p.heat += POLICE.heatPerGasSecond * dt;
      else if (calm > POLICE.calmAfter) p.heat = Math.max(0, p.heat - 0.01 * dt);
    } else if (calm > POLICE.calmAfter && crawl < POLICE.crawlAfter) {
      p.heat -= ((gas ? 0.25 : 0.5) / POLICE.secondsPerStar) * dt;
      if (p.heat <= 0) lower();
    }
    if (p.heat < 1) return;
    if (p.stars < 3) raise();
    else p.heat = 1;
  }

  function updateBust(dt: number) {
    const p = s.police;
    const slow = s.speed < Math.max(28, cruise() * 0.6);
    crawl = clamp(crawl + (slow ? dt : -dt), 0, POLICE.crawlAfter);
    let near = 0, beside = 0;
    for (const c of cops()) {
      if (!active(c) || c.z > tailGap() + 3 || Math.abs(c.lane - s.lane) > 1) continue;
      near++;
      if (c.z < tailGap() - 1) beside++;
    }
    let rate = -1 / POLICE.bustDrain;
    if (slow && near && crawl === POLICE.crawlAfter) rate = 1 / POLICE.bustCrawling;
    // Before a roadblock the player has to stay in the open lane, so there it does not count.
    else if (near > 1 && beside && !p.roadblock) rate = 1 / POLICE.bustBoxed;
    p.bust = clamp(p.bust + rate * dt, 0, 1);
    if (p.bust < 1) return;
    s.crashed = true;
    emit('busted', null);
  }

  // ---------- chasers ----------
  function callCops(dt: number) {
    const all = cops();
    const wanted = Math.min(POLICE.maxChasers, s.police.stars);
    let count = 0;
    for (const c of all) if (active(c)) count++;
    if (count > wanted) {
      const last = all.reduce((a, c) => (active(c) && (!active(a) || c.z > a.z) ? c : a));
      enter(last, 'leaving');
    }
    if (count >= wanted || all.length >= POLICE.maxChasers || (nextCopIn -= dt) > 0) return;
    nextCopIn = 1.5;
    all.push({
      id: nextId++, x: laneX(s.lane), z: 40, lane: s.lane, state: 'chase', side: 0,
      vz: -10, t: 0, seen: s.lane, noticeIn: 0,
    });
  }

  function enter(cop: Cop, state: Chaser['state']) {
    cop.state = state;
    cop.t = 0;
    if (state !== 'aim' && state !== 'ram') cop.side = 0;
  }

  function wreck(cop: Cop) {
    enter(cop, 'wrecked');
    nextCopIn = 3.5;
    s.police.wrecks++;
    s.score += POLICE.wreckPoints;
    emit('wreck', { points: POLICE.wreckPoints, x: cop.x, z: cop.z });
    if (!s.police.stars) return;
    s.police.heat += POLICE.heatPerWreck;
    if (s.police.heat <= 0) lower();
  }

  function hitsTraffic(cop: Cop): boolean {
    for (const c of s.cars) {
      const other = TYPES[c.type];
      if (Math.abs(c.z - cop.z) < ((other.l + size.l) / 2) * 0.95 &&
        Math.abs(c.x - cop.x) < ((other.w + size.w) / 2) * 0.88) return true;
    }
    const block = s.police.roadblock;
    return !!block && Math.abs(block.z - cop.z) < size.l * 0.95 && Math.abs(cop.x - laneX(block.openLane)) > 1.6;
  }

  /** How good a lane is for a chaser that wants to be in lane `wish`. */
  function rate(cop: Cop, lane: number, wish: number): number {
    if (!onRoad(lane)) return -1;
    if (lane !== cop.lane) {
      if (lane === s.lane && cop.z < tailGap() - 0.6) return -1;
      if (cops().some((c) => c !== cop && c.lane === lane && Math.abs(c.z - cop.z) < size.l + 0.5)) return -1;
    }
    const closing = s.speed - TUNE.trafficSpeed;
    const far = 14 + closing * 1.1;
    return Math.min(far, gap(lane, cop.z, size.l)) - 5 * Math.abs(lane - wish) + (lane === cop.lane ? 1 : 0);
  }

  /** The lane next to the player to attack from, or the player's own lane. */
  function wishLane(cop: Cop, flank: boolean): number {
    if (!flank) return cop.seen;
    const near = (s.speed - TUNE.trafficSpeed) * 1.1 + 8;
    let wish = cop.seen, best = near;
    for (const side of [-1, 1]) {
      const lane = cop.seen + side;
      if (!onRoad(lane)) continue;
      const free = Math.min(100, gap(lane, BESIDE, size.l)) + (lane === cop.lane ? 20 : 0) + (onRoad(cop.seen - side) ? 20 : 0);
      if (free > best) { best = free; wish = lane; }
    }
    return wish;
  }

  function drive(cop: Cop, dt: number, flank: boolean) {
    const closing = s.speed - TUNE.trafficSpeed;
    if (cop.seen === s.lane) cop.noticeIn = POLICE.notice[s.police.stars]!;
    else if ((cop.noticeIn -= dt) <= 0) cop.seen = s.lane;
    // Right behind the player a chaser cannot see what comes, and that is how to wreck it.
    const blind = cop.lane === cop.seen && cop.z < tailGap() + 6;

    const settled = Math.abs(cop.x - laneX(cop.lane)) < 0.4;
    const free = blind ? flank && s.lane === cop.seen : settled;
    if (cop.state === 'chase' && free) pickLane(cop, wishLane(cop, flank));

    const beside = cop.lane !== s.lane && Math.abs(cop.lane - s.lane) === 1 && Math.abs(cop.x - s.x) > 2.1;
    let goal = beside && (flank || cop.state !== 'chase') ? BESIDE : tailGap();
    if (s.speed > cruise() + 6) goal += 4.5 - 1.5 * s.police.stars; // gas opens a gap
    if (cop.state === 'ram') goal = cop.z;
    for (const c of cops()) {
      if (c !== cop && active(c) && c.lane === cop.lane && c.z < cop.z) goal = Math.max(goal, c.z + size.l + 1.5);
    }
    let vz = clamp((goal - cop.z) * 3, -14, 16);
    if (!blind) vz = Math.max(vz, closing - Math.sqrt(90 * Math.max(0, gap(cop.lane, cop.z, size.l) - 2)));
    cop.vz += clamp(vz - cop.vz, -40 * dt, 50 * dt);
  }

  function pickLane(cop: Cop, wish: number) {
    let best = cop.lane;
    for (const lane of [cop.lane - 1, cop.lane + 1]) if (rate(cop, lane, wish) > rate(cop, best, wish)) best = lane;
    cop.lane = best;
  }

  function attack(cop: Cop) {
    const ready = POLICE.aim[s.police.stars]!;
    if (cop.state === 'chase') {
      const settled = Math.abs(cop.x - laneX(cop.lane)) < 0.4 && Math.abs(s.x - laneX(s.lane)) < 0.4;
      if (ramIn > 0 || !settled || cop.seen !== s.lane || Math.abs(cop.lane - s.lane) !== 1 || cop.z > 4) return;
      cop.side = cop.lane - s.lane;
      if (!onRoad(s.lane - cop.side) && ramIn > -5) return; // rather a push than a scrape
      // Hopeful: checked again before the ram, which may then turn out to be a bluff.
      if (canRam(cop, ready - 0.4)) enter(cop, 'aim');
      else cop.side = 0;
    } else if (cop.state === 'aim') {
      const target = cop.lane - cop.side;
      if (cop.seen !== target || cop.z > 4.5) stopRam(cop, 1);
      else if (cop.t >= ready) {
        // A player who has just left is missed; one who is still there must have a way out.
        if (s.lane === target && !canRam(cop, 0.1)) stopRam(cop, 0.5);
        else {
          enter(cop, 'ram');
          cop.lane = target;
        }
      }
    } else if (cop.t > POLICE.ramSeconds) stopRam(cop, POLICE.secondsBetweenRams[s.police.stars]!);
    else if (s.lane === cop.lane && Math.abs(cop.x - s.x) < (size.w + s.car.w) / 2) hit(cop);
  }

  function stopRam(cop: Cop, wait: number) {
    enter(cop, 'chase');
    ramIn = wait;
  }

  function hit(cop: Cop) {
    const { side } = cop;
    const to = s.lane - side;
    cop.lane += side;
    stopRam(cop, POLICE.secondsBetweenRams[s.police.stars]!);
    if (!onRoad(to)) scrape(-side);
    else if (hasWayOut(to, 0)) {
      push(-side);
      cop.seen = s.lane;
    } else s.speed = Math.max(TUNE.brakeSpeed, s.speed * 0.85);
  }

  function updateCops(dt: number) {
    const all = cops();
    if (all.some((c) => active(c) && c.z < tailGap() + 3)) ramIn -= dt;
    let kept = 0;
    let first = true;
    for (const cop of all) {
      cop.t += dt;
      if (cop.state === 'wrecked') cop.vz += clamp(s.speed - cop.vz, -30 * dt, 30 * dt);
      else if (cop.state === 'leaving') cop.vz += clamp(12 - cop.vz, -20 * dt, 20 * dt);
      else {
        const alone = s.police.stars < 2;
        drive(cop, dt, alone ? ramIn < 0.8 : !first);
        first = false;
        attack(cop);
        // The player steers into it: it has to give way.
        if (cop.state !== 'ram' && cop.lane === s.lane && cop.z < tailGap() - 1) {
          if (cop.state === 'aim') stopRam(cop, 1.5);
          cop.vz = 18;
        }
        const reach = cop.state === 'ram' ? 14 : 11 * grip();
        cop.x += clamp((laneX(cop.lane) - cop.x) * 10, -reach, reach) * dt;
        if (hitsTraffic(cop)) wreck(cop);
      }
      cop.z += cop.vz * dt;
      if (active(cop) || cop.z < 50) all[kept++] = cop;
    }
    all.length = kept;
  }

  // ---------- roadblock ----------
  // It drives as slowly as the traffic, so it never runs into it and braking always helps.
  function updateRoadblock(dt: number) {
    const p = s.police;
    const block = p.roadblock;
    if (!block) {
      if (p.stars === 3) roadblockIn -= dt;
      return;
    }
    block.z += (s.speed - TUNE.trafficSpeed) * dt;
    if (block.z > 25) {
      p.roadblock = null;
      roadblockIn = POLICE.secondsBetweenRoadblocks;
      return;
    }
    if (Math.abs(block.z) > ((s.car.l + size.l) / 2) * TUNE.hitLength) return;
    for (let lane = 0; lane < LANES; lane++) {
      if (lane === block.openLane || Math.abs(laneX(lane) - s.x) > ((s.car.w + size.w) / 2) * TUNE.hitWidth) continue;
      crash({
        id: 0, type: 'sedan', paint: 0, lane, x: laneX(lane), z: block.z,
        swerveAt: null, signal: 0, signalLeft: 0, passed: true,
      });
      return;
    }
  }

  const roadblockDue = () => s.police.stars === 3 && !s.police.roadblock && roadblockIn <= 0;

  function placeRoadblock(z: number, openLane: number) {
    s.police.roadblock = { id: nextId++, z, openLane };
    emit('roadblock', openLane);
  }

  function step(dt: number, gas: boolean) {
    updateRoadblock(dt);
    if (s.crashed) return;
    updateHeat(dt, gas);
    callCops(dt);
    updateCops(dt);
    updateBust(dt);
  }

  return { reset, step, nearMiss, roadblockDue, placeRoadblock };
}
