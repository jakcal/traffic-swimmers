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
import { createSim } from './sim';
import type { SimEvent, TrafficCar } from './sim';
import { createView } from './view';
import type { Crash } from './view';
import { worldForLevel } from './world/rules';
import type { WorldId, WorldRules } from './world/rules';

const MENU_SPEED = 24; // m/s
const CRASH_SECONDS = 1.1;

const frame = el('frame');
const audio = createAudio();
const progress = createProgress();
const hud = createHud(frame);
const notices = createNotices();
const sim = createSim({ onEvent });
const s = sim.state;

let mode: Mode = 'menu';
let crash: Crash | null = null;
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
  steer: sim.steer,
  pedals(gas, brake) {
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
  crash = null;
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
  if (name === 'steer') audio.steer();
  else if (name === 'nearMiss') {
    audio.nearMiss(data.combo, data.side);
    hud.nearMiss(data);
    view.shake(0.12);
    navigator.vibrate?.(15);
  } else if (name === 'level') nextLevel(data);
  else startCrash(data);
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
  saveScore();
  audio.crash();
  view.shake(1);
  hud.flash();
  navigator.vibrate?.([60, 40, 120]);
  setMode('crash');
}

/** Everything rolls to a stop. Returns the player's speed. */
function rollOut(c: Crash, dt: number): number {
  c.t += dt;
  const speed = c.speed * Math.exp(-c.t * 3.2);
  for (const car of s.cars) car.z += (speed - 20 * Math.exp(-c.t * 2)) * dt;
  c.hit.z -= c.speed * 0.35 * Math.exp(-c.t * 2.5) * dt;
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
  mode, speed: 0, carId: menu.car.id, gas: false, brake: false, combo: 0, playerX: 0, traffic: s.cars,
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
  if (!crash) return 0;
  const speed = rollOut(crash, dt);
  if (mode === 'crash' && crash.t > CRASH_SECONDS) gameOver();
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
  hud.update(s, speed, mode === 'play' && sim.input.gas && !sim.input.brake);
  updateAudio(speed, dt);
  view.update(dt, speed, crash);
}

openMenu();
requestAnimationFrame(tick);
