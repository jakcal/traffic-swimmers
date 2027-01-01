// Puts everything together: modes, the main loop, and what happens on each event.
import { createAudio } from './audio';
import type { AudioFrame } from './audio/types';
import { el } from './dom';
import { createHud } from './hud';
import { createInput } from './input';
import type { Mode } from './input';
import { createMenu } from './menu';
import { createNotices } from './notices';
import { createProgress } from './progress';
import { keepAwake } from './pwa';
import { createSim, laneX, LANES, TUNE } from './sim';
import type { SimEvent, TrafficCar } from './sim';
import { createView } from './view';
import type { Crash } from './view';
import { worldForLevel } from './world/rules';
import type { WorldId, WorldRules } from './world/rules';

const MENU_SPEED = 24; // m/s
const ROLL_OUT_SECONDS = 1.1;

const frame = el('frame');
const audio = createAudio();
const progress = createProgress();
const hud = createHud(frame);
const notices = createNotices();
const sim = createSim({ onEvent });
const s = sim.state;

let mode: Mode = 'menu';
let ending: { t: number; speed: number } | null = null; // the car rolls to a stop
let crash: Crash | null = null; // the same, if the run ended in a crash
let record = false; // this run has beaten the best score

const menu = createMenu(progress, {
  onCar(car) {
    sim.setCar(car, { level: progress.start.fromLevel });
    view.setCar(car);
  },
  onWorld: enterStart,
});
sim.setCar(menu.car, { level: progress.start.fromLevel });
const view = openView();

const input = createInput(frame, {
  mode: () => mode,
  steer(dir, fresh) {
    // Only a deliberate swipe scrapes the rail, not the tail of a long one.
    if (!fresh && (s.lane + dir < 0 || s.lane + dir >= LANES)) return;
    sim.steer(dir);
  },
  pedals(gas, brake) {
    el('gas').classList.toggle('on', gas);
    el('brake').classList.toggle('on', brake);
    sim.input.gas = gas;
    sim.input.brake = brake;
  },
  start,
  pause,
  resume,
  browseCars: menu.browseCars,
  browseWorlds: menu.browseWorlds,
});

function openView() {
  try {
    return createView(el('view'), frame, sim, menu.car);
  } catch (error) {
    el('problemText').textContent = 'This browser cannot show 3D graphics.';
    document.documentElement.classList.add('broken');
    throw error;
  }
}

// ---------- modes ----------
function setMode(next: Mode) {
  mode = next;
  frame.dataset.mode = next;
  keepAwake(next === 'play');
  if (next === 'menu' || next === 'over') notices.showIn(next);
  if (next === 'menu') fitCar();
  else view.setMenuBand(null);
}

function setWorld(id: WorldId, instant: boolean) {
  view.world.setWorld(id, instant);
  audio.setWorld(id);
}

/** A fresh road at the start of a world, for the menu and for a new run. */
function enterStart(world: WorldRules) {
  ending = crash = null;
  hud.clear();
  view.reset();
  sim.reset({ level: world.fromLevel });
  setWorld(world.id, true);
}

function openMenu() {
  menu.refresh();
  enterStart(progress.start);
  setMode('menu');
}

function start() {
  enterStart(progress.start);
  record = false;
  input.release();
  setMode('play');
  updateAudio(s.speed, 0); // now, while the browser still counts this as a tap
  audio.unlock();
  hud.banner(progress.start.name);
}

function pause() {
  input.release();
  if (mode !== 'play') return;
  saveScore(); // the phone may close the app from here
  setMode('paused');
  updateAudio(0, 0);
}

function resume() {
  setMode('play');
  updateAudio(s.speed, 0);
  audio.unlock();
}

function endRun() {
  openMenu();
  updateAudio(MENU_SPEED, 0);
  audio.unlock();
}

function saveScore() {
  if (progress.addScore(progress.start.id, Math.floor(s.score))) record = true;
}

function gameOver() {
  const { start: world } = progress;
  hud.gameOver(s, world.name, progress.best(world.id), record);
  setMode('over');
}

// ---------- events of the run ----------
function onEvent(...event: SimEvent) {
  const [name, data] = event;
  switch (name) {
    case 'steer':
      audio.steer();
      navigator.vibrate?.(8);
      break;
    case 'nearMiss':
      audio.nearMiss(data.combo, data.side);
      hud.nearMiss(data);
      view.shake(0.12);
      navigator.vibrate?.(15);
      break;
    case 'level':
      nextLevel(data);
      break;
    case 'crash':
      startCrash(data);
      break;
    case 'nitro':
      audio.nitro();
      hud.banner('Nitro!', 'Smash through');
      navigator.vibrate?.(40);
      break;
    case 'smash':
      audio.smash(data.x);
      view.smash(data.x);
      hud.smash(data);
      navigator.vibrate?.(30);
      break;
    case 'wanted':
      audio.wanted(data);
      hud.police(name, data);
      break;
    case 'roadblock':
      audio.roadblock(Math.sign(Math.round(laneX(data) - s.x)));
      hud.police(name, data);
      break;
    case 'wreck':
      audio.wreck(data.x - s.x, data.z);
      hud.police(name, data);
      break;
    case 'escaped':
      progress.addEscape();
      audio.escaped();
      hud.police(name, data);
      break;
    case 'busted':
      startBusted();
      break;
    case 'scrape':
      audio.scrape(data);
      view.scrape(data);
      navigator.vibrate?.(30);
  }
}

function nextLevel(level: number) {
  audio.level(level);
  const opened = progress.reach(level);
  const world = worldForLevel(level);
  if (world === worldForLevel(level - 1)) {
    hud.banner(`Level ${level}`);
    return;
  }
  setWorld(world.id, false);
  hud.banner(world.name, opened ? 'You can start here now' : `Level ${level}`);
}

function startCrash(hit: TrafficCar) {
  crash = { t: 0, side: Math.sign(s.x - hit.x) || 1, speed: s.speed, hit };
  ending = crash;
  saveScore();
  audio.crash();
  view.shake(1);
  hud.flash();
  navigator.vibrate?.([60, 40, 120]);
  setMode('crash');
}

function startBusted() {
  ending = { t: 0, speed: s.speed };
  saveScore();
  audio.busted();
  navigator.vibrate?.([40, 60, 40]);
  setMode('crash');
}

/** Everything rolls to a stop. Returns the player's speed. */
function rollOut(end: { t: number; speed: number }, dt: number): number {
  end.t += dt;
  const speed = end.speed * Math.exp(-end.t * 3.2);
  const closing = (speed - TUNE.trafficSpeed * Math.exp(-end.t * 2)) * dt;
  const { chasers, roadblock } = s.police;
  for (const car of s.cars) car.z += closing;
  if (roadblock) roadblock.z += closing;
  if (s.pickup) s.pickup.z += closing;
  for (const c of chasers) {
    if (c.state === 'wrecked') c.z += speed * dt;
    else {
      c.state = 'leaving'; // no more rams
      if (crash) c.z += Math.max(0, 8 - c.z) * dt * 3; // stops behind the crash
    }
  }
  if (crash) {
    const shove = end.speed * 0.35 * Math.exp(-end.t * 2.5) * dt;
    crash.hit.z -= shove;
    if (roadblock && !s.cars.includes(crash.hit)) roadblock.z -= shove;
  }
  return speed;
}

// ---------- page ----------
for (const button of document.querySelectorAll('.go')) button.addEventListener('click', start);
el('toMenu').addEventListener('click', openMenu);
el('pause').addEventListener('click', pause);
el('endRun').addEventListener('click', endRun);

const mute = el('mute');
const showMute = () => { mute.textContent = audio.muted ? 'Sound off' : 'Sound on'; };
mute.addEventListener('click', () => {
  audio.toggleMute();
  showMute();
  mute.blur(); // so Space stays the gas pedal
});
showMute();

// Phones allow sound only at the end of a touch, so not on pointerdown.
const unlock = () => audio.unlock();
addEventListener('pointerup', unlock);
addEventListener('keydown', unlock);

document.addEventListener('visibilitychange', () => document.hidden && pause());
addEventListener('blur', pause);
// Same phones as the "turn your phone" message in index.html, which covers the road.
matchMedia('(orientation: landscape) and (max-height: 500px) and (hover: none) and (pointer: coarse)')
  .addEventListener('change', (e) => e.matches && pause());

/** The gap in the menu where the car is shown. */
const gap = el('carView');
function fitCar() {
  if (mode !== 'menu' || !gap.offsetHeight) return;
  view.setMenuBand({ top: gap.offsetTop, bottom: gap.offsetTop + gap.offsetHeight });
}
new ResizeObserver(fitCar).observe(gap);

// ---------- main loop ----------
const sound: AudioFrame = {
  mode, speed: 0, carId: menu.car.id, gas: false, brake: false, combo: 0, playerX: 0, traffic: s.cars, police: s.police,
};
function updateAudio(speed: number, dt: number) {
  sound.mode = mode;
  sound.speed = speed;
  sound.carId = menu.car.id;
  sound.gas = sim.input.gas;
  sound.brake = sim.input.brake;
  sound.combo = s.combo;
  sound.playerX = s.x;
  sound.traffic = s.cars;
  sound.police = s.police;
  audio.update(sound, dt);
}

/** Moves the game on by dt seconds. Returns the speed to show. */
function advance(dt: number): number {
  if (mode === 'menu') return MENU_SPEED;
  if (mode === 'play') {
    sim.step(dt / 2);
    sim.step(dt / 2);
    return s.speed;
  }
  if (!ending) return 0;
  const speed = rollOut(ending, dt);
  if (mode === 'crash' && ending.t > ROLL_OUT_SECONDS) gameOver();
  return speed;
}

let last = performance.now();
function tick(now: number) {
  requestAnimationFrame(tick);
  const ms = now - last;
  last = now;
  if (mode === 'paused') return;
  const dt = Math.min(0.05, Math.max(0, ms / 1000));
  if (mode === 'play') view.watchSpeed(ms);
  const speed = advance(dt);
  hud.update(s, speed, mode === 'play' && sim.input.gas && !sim.input.brake, view.marks);
  updateAudio(speed, dt);
  if (view.update(dt, speed, crash)) navigator.vibrate?.(40);
}

openMenu();
requestAnimationFrame(tick);
