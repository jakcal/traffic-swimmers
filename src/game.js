import * as THREE from 'three';
import { createSim, TYPES } from './sim';
import { CARS } from './cars/cars';
import { makeCar } from './cars/models';
import { createWorld } from './world';
import { worldForLevel } from './world/rules';
import { createAudio } from './audio';

const $ = (id) => document.getElementById(id);
const frame = $('frame');
const audio = createAudio();
const PAINTS = ['#e9e4dc', '#8f97a8', '#31406b', '#7c2f45', '#33313c', '#c4b39a', '#4d7a78'];

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, 9 / 16, 1, 500);
const world = createWorld(scene, renderer);
let player; // set by chooseCar

new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = frame;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe(frame);

// ---------- game state ----------
let mode = 'menu'; // menu | play | crash | over | paused
let crash = null;
let shake = 0;
let best = Number(localStorage.getItem('best')) || 0;
const sim = createSim({ onEvent });
const s = sim.state;

function onEvent(name, data) {
  if (name === 'steer') audio.steer();
  if (name === 'nearMiss') {
    audio.nearMiss(data.combo, data.side);
    popup(data);
    shake = Math.max(shake, 0.12);
    navigator.vibrate?.(15);
  }
  if (name === 'level') {
    audio.level(data);
    const next = worldForLevel(data);
    const entered = next !== worldForLevel(data - 1);
    if (entered) enterWorld(next.id);
    banner(entered ? next.name : `Level ${data}`);
  }
  if (name === 'crash') {
    audio.crash();
    navigator.vibrate?.([60, 40, 120]);
    shake = 1;
    mode = 'crash';
    const side = Math.sign(s.x - data.x) || 1;
    crash = { t: 0, side, speed: s.speed, car: data };
    $('flash').animate([{ opacity: 0.8 }, { opacity: 0 }], 260);
  }
}

function enterWorld(id, instant = false) {
  world.setWorld(id, instant);
  audio.setWorld(id);
}

function banner(text) {
  const el = document.createElement('div');
  el.className = 'popup banner';
  el.textContent = text;
  $('popups').append(el);
  setTimeout(() => el.remove(), 1300);
}

// ---------- garage ----------
let carIndex = Math.max(0, CARS.findIndex((c) => c.id === (localStorage.getItem('car') || 'm4')));
const pace = (c) => c.top * 68 + c.boost;
function bar(stat) {
  const all = CARS.map(stat);
  const min = Math.min(...all);
  return `${20 + (80 * (stat(CARS[carIndex]) - min)) / (Math.max(...all) - min)}%`;
}

function chooseCar(index) {
  carIndex = (index + CARS.length) % CARS.length;
  const car = CARS[carIndex];
  localStorage.setItem('car', car.id);
  sim.setCar(car);
  if (player) scene.remove(player);
  player = makeCar(car.id, car.paint, car, { detailed: true });
  scene.add(player);
  $('carName').textContent = car.name;
  $('carCount').textContent = `${carIndex + 1} / ${CARS.length}`;
  $('barSpeed').style.width = bar(pace);
  $('barAccel').style.width = bar((c) => c.accel);
  $('barGrip').style.width = bar((c) => c.grip);
}
chooseCar(carIndex);
$('prev').addEventListener('click', () => chooseCar(carIndex - 1));
$('next').addEventListener('click', () => chooseCar(carIndex + 1));
$('garage').addEventListener('click', () => {
  crash = null;
  sim.reset();
  enterWorld(worldForLevel(s.level).id, true);
  $('menuBest').textContent = `Best ${best.toLocaleString('en')}`;
  frame.dataset.mode = mode = 'menu';
});

function start() {
  audio.unlock();
  sim.reset();
  enterWorld(worldForLevel(s.level).id, true);
  crash = null;
  mode = 'play';
  frame.dataset.mode = mode;
}

function gameOver() {
  mode = 'over';
  const score = Math.floor(s.score);
  const record = score > best;
  if (record) localStorage.setItem('best', (best = score));
  $('final').textContent = score.toLocaleString('en');
  $('record').textContent = record ? 'New best!' : `Best ${best.toLocaleString('en')}`;
  $('stats').textContent =
    `Level ${s.level} · ${(s.distance / 1000).toFixed(1)} km · ${s.nearMisses} near ${s.nearMisses === 1 ? 'miss' : 'misses'}`;
  frame.dataset.mode = mode;
}

function popup({ points, combo, side }) {
  const el = document.createElement('div');
  el.className = 'popup';
  el.style.left = side < 0 ? '27%' : '73%';
  el.textContent = `+${points}`;
  const small = document.createElement('small');
  small.textContent = combo > 1 ? `Near miss ×${combo}` : 'Near miss';
  el.append(small);
  $('popups').append(el);
  setTimeout(() => el.remove(), 800);
}

// ---------- input ----------
// Hold = gas, swipe sideways = change lane, swipe down and hold = brake.
// Pointers are tracked separately so one thumb can hold while the other swipes.
const SWIPE = 30;
const pointers = new Map();
const keys = new Set();

function refreshPedals() {
  const held = [...pointers.values()];
  sim.input.brake = held.some((p) => p.brake) || keys.has('ArrowDown') || keys.has('KeyS');
  sim.input.gas =
    held.length > 0 || keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space');
}

frame.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  if (mode === 'paused') return resume();
  if (mode !== 'play') return;
  audio.unlock();
  frame.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, brake: false });
  refreshPedals();
});
frame.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p || mode !== 'play') return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) {
    sim.steer(Math.sign(dx));
    // A longer drag needs more travel for the next lane, so one flick = one lane.
    p.x = e.clientX + Math.sign(dx) * SWIPE;
    p.y = e.clientY;
  } else if (Math.abs(dy) > SWIPE * 1.4 && Math.abs(dy) > Math.abs(dx)) {
    p.brake = dy > 0;
    p.x = e.clientX;
    p.y = e.clientY;
    refreshPedals();
  }
});
for (const type of ['pointerup', 'pointercancel']) {
  frame.addEventListener(type, (e) => {
    pointers.delete(e.pointerId);
    refreshPedals();
  });
}
frame.addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (['ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (mode === 'paused') return resume();
  if (mode !== 'play') {
    if (mode === 'menu' && e.code === 'ArrowLeft') chooseCar(carIndex - 1);
    if (mode === 'menu' && e.code === 'ArrowRight') chooseCar(carIndex + 1);
    if (e.target.closest?.('button')) return; // the focused button handles its own keys
    if ((e.code === 'Space' || e.code === 'Enter') && mode !== 'crash') {
      e.preventDefault();
      start();
    }
    return;
  }
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') sim.steer(-1);
  if (e.code === 'ArrowRight' || e.code === 'KeyD') sim.steer(1);
  keys.add(e.code);
  refreshPedals();
});
addEventListener('keyup', (e) => {
  keys.delete(e.code);
  refreshPedals();
});

for (const b of document.querySelectorAll('.go')) b.addEventListener('click', start);
$('mute').addEventListener('click', () => {
  audio.toggleMute();
  showMute();
  $('mute').blur(); // so Space stays the gas pedal
});
function showMute() {
  $('mute').textContent = audio.muted ? 'Sound off' : 'Sound on';
}
showMute();

function pause() {
  pointers.clear();
  keys.clear();
  refreshPedals();
  if (mode === 'play') frame.dataset.mode = mode = 'paused';
  updateAudio(0, 0);
}
function resume() {
  audio.unlock();
  frame.dataset.mode = mode = 'play';
}
document.addEventListener('visibilitychange', () => document.hidden && pause());
addEventListener('blur', pause);

// ---------- drawing ----------
const live = new Map(); // car id -> mesh
const spare = new Map(); // type+paint -> unused meshes

function syncTraffic() {
  const seen = new Set();
  for (const c of s.cars) {
    seen.add(c.id);
    let m = live.get(c.id);
    if (!m) {
      const paint = PAINTS[c.paint % PAINTS.length];
      const key = c.type + paint;
      m = spare.get(key)?.pop() ?? makeCar(c.type, paint, TYPES[c.type]);
      m.userData.key = key;
      m.rotation.y = 0;
      m.visible = true;
      scene.add(m);
      live.set(c.id, m);
    }
    m.position.set(c.x, 0, c.z);
    const on = c.signal !== 0 && performance.now() % 300 < 170;
    m.userData.blinkers[0].visible = on && c.signal < 0;
    m.userData.blinkers[1].visible = on && c.signal > 0;
  }
  for (const [id, m] of live) {
    if (seen.has(id)) continue;
    m.visible = false;
    live.delete(id);
    const key = m.userData.key;
    if (!spare.has(key)) spare.set(key, []);
    spare.get(key).push(m);
  }
}

function drawPlayer(dt, speed) {
  const { chassis, wheels, wheelRadius } = player.userData;
  for (const w of wheels) {
    w.spin.rotation.x = (w.spin.rotation.x - (speed * dt) / wheelRadius) % (Math.PI * 2);
    if (w.steer) w.hub.rotation.y = crash ? 0.4 : -s.vx * 0.012;
  }
  if (crash) {
    const k = 1 - Math.exp(-crash.t * 3);
    player.position.set(s.x + crash.side * k * 1.4, Math.sin(Math.min(1, crash.t * 2) * Math.PI) * 0.9, 0);
    player.rotation.y = crash.side * k * 2.4;
    chassis.rotation.set(0, 0, crash.side * k * 0.12);
    return;
  }
  player.position.set(s.x, 0, 0);
  player.rotation.y = -s.vx * 0.013;
  const pitch = sim.input.brake ? -0.035 : sim.input.gas ? 0.022 : 0;
  chassis.rotation.x += (pitch - chassis.rotation.x) * Math.min(1, dt * 8);
  chassis.rotation.z += (s.vx * 0.006 - chassis.rotation.z) * Math.min(1, dt * 14);
}

let camX = 0;
let fov = 64;
function drawCamera(dt, speed) {
  camX += (s.x * 0.8 - camX) * Math.min(1, dt * 7);
  const wantFov = 58 + speed * 0.22;
  fov += (wantFov - fov) * Math.min(1, dt * 3);
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  shake *= Math.exp(-dt * 4);
  const j = () => (Math.random() - 0.5) * (shake * 0.9 + Math.max(0, speed - 60) * 0.0016);
  camera.position.set(camX + j(), 6.2 + j(), 11);
  camera.lookAt(camX * 0.9, 0.6, -11);
}

function updateAudio(speed, dt) {
  audio.update({
    mode, speed, carId: CARS[carIndex].id, gas: sim.input.gas, brake: sim.input.brake,
    combo: s.combo, playerX: s.x, traffic: s.cars,
  }, dt);
}

let idle = 0;
let last = performance.now();
const hud = { score: $('score'), speed: $('speed'), level: $('level'), combo: $('combo') };

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (mode === 'paused') return;

  let speed = s.speed;
  if (mode === 'play') {
    sim.step(dt / 2);
    sim.step(dt / 2);
    speed = s.speed;
  } else if (mode === 'menu') {
    speed = 24;
    idle += dt;
  } else if (crash) {
    crash.t += dt;
    speed = crash.speed * Math.exp(-crash.t * 3.2);
    for (const c of s.cars) c.z += (speed - 20 * Math.exp(-crash.t * 2)) * dt;
    crash.car.z -= crash.speed * 0.35 * Math.exp(-crash.t * 2.5) * dt;
    if (mode === 'crash' && crash.t > 1.1) gameOver();
  }

  world.update(dt, speed, s.x);
  syncTraffic();
  if (crash) {
    const hit = live.get(crash.car.id);
    if (hit) hit.rotation.y = -crash.side * (1 - Math.exp(-crash.t * 3)) * 0.7;
  }
  drawPlayer(dt, speed);
  drawCamera(dt, speed);
  if (mode === 'menu') {
    const a = Math.sin(idle * 0.5) * 1.05;
    camera.position.set(s.x + Math.sin(a) * 6.4, 2.5, Math.cos(a) * 6.4 + 0.6);
    camera.lookAt(s.x, 0.9, 0);
  }

  hud.score.textContent = Math.floor(s.score).toLocaleString('en');
  hud.level.textContent = s.level;
  hud.speed.textContent = Math.round(speed * 3.6);
  hud.combo.style.transform = `scaleX(${Math.max(0, s.comboLeft / 3.5)})`;
  frame.classList.toggle('boost', mode === 'play' && sim.input.gas && !sim.input.brake);
  updateAudio(speed, dt);
  renderer.render(scene, camera);
}
$('menuBest').textContent = best ? `Best ${best.toLocaleString('en')}` : '';
requestAnimationFrame(tick);
