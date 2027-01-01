// Boots the real game on a minimal fake page, without drawing, and plays it through every mode.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { AudioFrame, GameAudio } from '../src/audio/types';
import type { PoliceState } from '../src/police/types';
import { laneX } from '../src/sim';
import type { Sim, SimOptions, TrafficCar } from '../src/sim';

const sound = vi.hoisted(() => ({ calls: [] as string[], modes: [] as string[], frames: 0, police: null as PoliceState | null }));
const pwa = vi.hoisted(() => ({
  awake: false,
  installOption: (_: 'prompt' | 'ios' | null) => {},
  updateReady: () => {},
  offlineReady: () => {},
}));
const games = vi.hoisted(() => [] as Sim[]);
const drawing = vi.hoisted(() => ({
  frames: 0, sizes: 0, broken: false, canvas: new EventTarget(), reflections: [] as unknown[],
}));

vi.mock('three', async (load) => {
  const three = await load<typeof import('three')>();
  class WebGLRenderer {
    domElement = drawing.canvas;
    constructor() { if (drawing.broken) throw new Error('no WebGL'); }
    setPixelRatio() {}
    setSize() { drawing.sizes++; }
    compile() {}
    render() { drawing.frames++; }
  }
  class PMREMGenerator {
    fromEquirectangular(_: unknown, target: unknown = { texture: new three.Texture() }) {
      drawing.reflections.push(target);
      return target;
    }
    dispose() {}
  }
  return { ...three, WebGLRenderer, PMREMGenerator };
});

vi.mock('../src/sim', async (load) => {
  const real = await load<typeof import('../src/sim')>();
  const createSim = (options: SimOptions) => {
    const sim = real.createSim(options);
    games.push(sim);
    return sim;
  };
  return { ...real, createSim };
});

vi.mock('../src/audio', () => ({
  createAudio: (): GameAudio => {
    const log = (name: string) => () => { sound.calls.push(name); };
    return {
      unlock: log('unlock'), steer: log('steer'), nearMiss: log('nearMiss'), level: log('level'), crash: log('crash'),
      wanted: log('wanted'), roadblock: log('roadblock'), wreck: log('wreck'), escaped: log('escaped'), busted: log('busted'), scrape: log('scrape'), nitro: log('nitro'), smash: log('smash'),
      setWorld: (id) => { sound.calls.push(`world ${id}`); },
      update(frame: AudioFrame) {
        sound.frames++;
        sound.police = frame.police;
        if (sound.modes.at(-1) !== frame.mode) sound.modes.push(frame.mode);
      },
      muted: false,
      toggleMute: log('mute'),
    };
  },
}));

vi.mock('../src/pwa', () => ({
  keepAwake: (on: boolean) => { pwa.awake = on; },
  onInstallOption: (cb: typeof pwa.installOption) => { pwa.installOption = cb; cb(null); },
  onUpdateReady: (cb: () => void) => { pwa.updateReady = cb; },
  onOfflineReady: (cb: () => void) => { pwa.offlineReady = cb; },
  applyUpdate: vi.fn(),
  promptInstall: vi.fn(),
}));

class FakeElement extends EventTarget {
  id = '';
  textContent = '';
  className = '';
  hidden = false;
  disabled = false;
  parent: FakeElement | null = null;
  children: FakeElement[] = [];
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = { toggle: () => {} };
  attributes = new Map<string, string>();
  clientWidth = 360;
  clientHeight = 640;
  offsetTop = 114;
  offsetHeight = 281;
  isButton = false;

  append(...items: FakeElement[]) {
    for (const item of items) {
      item.remove();
      item.parent = this;
      this.children.push(item);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  closest() { return this.isButton ? this : null; }
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, width: this.clientWidth }; }
  animate() {}
  blur() {}
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}

const html = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
const elements = new Map<string, FakeElement>();
const goButtons = [new FakeElement(), new FakeElement()];
const pageClasses: string[] = [];
const page = Object.assign(new EventTarget(), {
  hidden: false,
  documentElement: { classList: { add: (name: string) => { pageClasses.push(name); } } },
  getElementById: (id: string) => elements.get(id) ?? null,
  createElement: () => new FakeElement(),
  querySelectorAll: () => goButtons,
});
const windowEvents = new EventTarget();
const turned = new EventTarget();
const store = new Map<string, string>([['best', '10'], ['progress', '{"level":3}']]);
let nextFrame: (now: number) => void = () => {};
let now = 0;

const buzzes: (number | number[])[] = [];

const byId = (id: string) => elements.get(id)!;
const mode = () => byId('frame').dataset.mode;
const key = (code: string, type = 'keydown') => windowEvents.dispatchEvent(Object.assign(new Event(type), { code }));
function pointer(type: string, x: number, y: number, target = 'frame') {
  const event = Object.assign(new Event(type), { pointerId: 1, clientX: x, clientY: y });
  Object.defineProperty(event, 'target', { value: byId(target) }); // events do not bubble here
  byId('frame').dispatchEvent(event);
}
function frames(count: number) {
  for (let i = 0; i < count; i++) nextFrame(now += 1000 / 60);
}
function driveUntil(done: () => boolean) {
  for (let i = 0; i < 60 * 120 && !done(); i++) frames(1);
  expect(done()).toBe(true);
}

/** Straight on, without the nitro that would save the car. */
function driveUntilOver() {
  driveUntil(() => {
    games[0]!.state.pickup = null;
    return mode() === 'over';
  });
}

beforeAll(async () => {
  for (const [, id, rest] of html.matchAll(/ id="(\w+)"([^>]*)>/g)) {
    elements.set(id!, Object.assign(new FakeElement(), { id, hidden: rest!.includes('hidden') }));
    const pedal = /data-pedal="(\w+)"/.exec(rest!)?.[1];
    if (pedal) elements.get(id!)!.dataset.pedal = pedal;
  }
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', page);
  vi.stubGlobal('addEventListener', windowEvents.addEventListener.bind(windowEvents));
  vi.stubGlobal('matchMedia', () => Object.assign(turned, { matches: false }));
  vi.stubGlobal('devicePixelRatio', 3);
  vi.stubGlobal('navigator', { onLine: true, vibrate: (pattern: number | number[]) => { buzzes.push(pattern); } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', (cb: typeof nextFrame) => { nextFrame = cb; });
  vi.stubGlobal('ResizeObserver', class {
    constructor(private changed: () => void) {}
    observe() { this.changed(); }
  });
  now = performance.now();
  await import('../src/game');
});
beforeEach(() => { sound.calls.length = 0; });

test('the menu shows the car, the worlds and the old best score', () => {
  frames(3);
  expect(mode()).toBe('menu');
  expect(pwa.awake).toBe(false);
  expect(byId('carName').textContent).toBe('BMW M4');
  expect(byId('menuBest').textContent).toBe('Sunset Coast · Best 10');
  const chips = byId('worlds').children;
  expect(chips.map((c) => c.disabled)).toEqual([false, true, true, true, true]);
  expect(chips.map((c) => c.children[1]!.textContent)).toEqual(['', 'Level 4', 'Level 7', 'Level 10', 'Level 13']);
  byId('next').click();
  expect(byId('carName').textContent).toBe('Porsche 911 GT3');
  expect(store.get('car')).toBe('p911');
  frames(3);
});

test('install, update and offline lines appear on request', () => {
  const shown = () => ['update', 'install', 'iosHint', 'offline'].filter((id) => !byId(id).hidden);
  expect(shown()).toEqual([]);
  pwa.installOption('ios');
  expect(shown()).toEqual(['iosHint']);
  pwa.installOption('prompt');
  pwa.updateReady();
  pwa.offlineReady();
  expect(shown()).toEqual(['update', 'install', 'offline']);
  expect(byId('notices').parent?.id).toBe('menuNotices');
});

test('drive, pause, resume, crash and see the score', () => {
  goButtons[0]!.click();
  expect(mode()).toBe('play');
  expect(pwa.awake).toBe(true);
  expect(sound.calls).toEqual(['world coast', 'unlock']);
  expect(byId('popups').children[0]!.textContent).toBe('Sunset Coast');

  pointer('pointerdown', 100, 400, 'gas');
  expect(games[0]!.input).toEqual({ gas: true, brake: false });
  frames(10);
  const gasSpeed = Number(byId('speed').textContent);
  pointer('pointermove', 140, 400);
  expect(sound.calls).toContain('steer');
  frames(10);
  expect(Number(byId('speed').textContent)).toBeGreaterThan(gasSpeed);

  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  page.hidden = false;
  expect(mode()).toBe('paused');
  expect(pwa.awake).toBe(false);
  expect(sound.modes.at(-1)).toBe('paused');
  const drawn = drawing.frames;
  const score = byId('score').textContent;
  frames(20);
  expect([drawing.frames, byId('score').textContent]).toEqual([drawn, score]);
  // Letting go of the finger from before must not wake the game.
  pointer('pointerup', 140, 400);
  expect(mode()).toBe('paused');
  pointer('pointerdown', 100, 400);
  expect(mode()).toBe('play');
  expect(pwa.awake).toBe(true);
  pointer('pointerup', 100, 400);

  turned.dispatchEvent(Object.assign(new Event('change'), { matches: true }));
  expect(mode()).toBe('paused');
  key('Tab');
  expect(mode()).toBe('paused');
  key('ArrowUp');
  expect(mode()).toBe('play');

  driveUntil(() => mode() === 'crash');
  expect(sound.calls).toContain('crash');
  expect(pwa.awake).toBe(false);
  driveUntilOver();
  key('ArrowUp', 'keyup');
  expect(byId('stats').textContent).toMatch(/^Level 1 · \d\.\d km · \d+ near miss/);
  expect(byId('startedIn').textContent).toBe('Started in Sunset Coast');
  expect(byId('record').textContent).toBe('New best!');
  expect(byId('notices').parent?.id).toBe('overNotices');
  frames(3);
});

test('reaching the city names it, opens it, and lets the next run start there', async () => {
  const { TYPES } = await import('../src/sim');
  const widths = Object.values(TYPES).map((size) => ({ size, w: size.w }));
  for (const { size } of widths) size.w = -10; // too thin to be hit
  goButtons[1]!.click();
  driveUntil(() => sound.calls.includes('world city'));
  for (const { size, w } of widths) size.w = w;
  const banner = byId('popups').children.at(-1)!;
  expect([banner.textContent, banner.children[0]!.textContent]).toEqual(['Neon City', 'You can start here now']);
  expect(sound.modes.at(-1)).toBe('play');
  driveUntilOver();

  byId('toMenu').click();
  expect(mode()).toBe('menu');
  expect(byId('notices').parent?.id).toBe('menuNotices');
  const city = byId('worlds').children[1]!;
  expect(city.disabled).toBe(false);
  city.click();
  expect(city.attributes.get('aria-pressed')).toBe('true');
  expect(byId('menuBest').textContent).toBe('Neon City');
  expect(sound.calls.at(-1)).toBe('world city');
  frames(3);
  goButtons[0]!.click();
  frames(2);
  expect(byId('level').textContent).toBe('4');
  driveUntilOver();
  expect(byId('stats').textContent).toMatch(/^Level 4 · 0\.\d km/);
  expect(JSON.parse(store.get('progress')!)).toMatchObject({ level: 4, start: 'city' });
});

test('pause from the screen, then end the run and keep its score', () => {
  const sim = games[0]!;
  byId('toMenu').click();
  byId('worlds').children[0]!.click();
  const best = () => JSON.parse(store.get('progress')!).best.coast;
  const before = best();
  goButtons[0]!.click();
  sim.state.score = before + 100;
  byId('pause').click();
  expect(mode()).toBe('paused');
  expect(best()).toBe(before + 100); // safe if the phone closes the app now
  pointer('pointerdown', 100, 400);
  pointer('pointerup', 100, 400);
  expect(mode()).toBe('play');
  driveUntilOver();
  expect(byId('record').textContent).toBe('New best!');

  goButtons[1]!.click();
  sim.state.score = before + 10_000;
  key('Escape');
  byId('endRun').click();
  expect(mode()).toBe('menu');
  expect(best()).toBe(before + 10_000);
  expect(byId('menuBest').textContent).toBe(`Sunset Coast · Best ${(before + 10_000).toLocaleString('en')}`);
});

/** A run in the city, where the police is out, on an empty road. */
function driveInCity(): Sim {
  const sim = games[0]!;
  if (mode() !== 'menu') byId('toMenu').click();
  byId('worlds').children[1]!.click();
  goButtons[0]!.click();
  sim.state.cars = [];
  sim.state.pickup = null; // nitro would smash what these tests put on the road
  sim.state.frontier = -1e6;
  frames(1);
  return sim;
}
function noPolice() {
  expect(sound.police).toMatchObject({ stars: 0, heat: 0, bust: 0, chasers: [], roadblock: null, wrecks: 0, escapes: 0 });
  for (const id of ['wanted', 'lanes', 'bustBox', 'aimLeft', 'aimRight', 'mark1', 'mark2']) expect(byId(id).hidden, id).toBe(true);
}
const popups = () => byId('popups').children.map((c) => c.textContent);
const escapes = () => JSON.parse(store.get('progress')!).escapes;
const car = (lane: number, z: number): TrafficCar => ({
  id: 1e6 - z, type: 'sedan', paint: 0, lane, x: laneX(lane), z,
  swerveAt: null, signal: 0, signalLeft: 0, passed: false,
});

test('nitro: picked up, a car is smashed, and a new run starts without it', () => {
  const { state: s } = driveInCity();
  s.pickup = { lane: s.lane, x: laneX(s.lane), z: -10 };
  s.cars = [car(s.lane, -40)];
  driveUntil(() => sound.calls.includes('smash'));
  expect(sound.calls).toContain('nitro');
  expect(popups()).toEqual(['Nitro!', '+100']);
  expect(byId('nitroBox').hidden).toBe(false);
  expect(mode()).toBe('play');
  driveUntil(() => !s.unbreakable);
  frames(1);
  expect(byId('nitroBox').hidden).toBe(true);
  s.nitro = 2;
  s.unbreakable = true;
  byId('pause').click();
  byId('endRun').click();
  expect([s.nitro, s.unbreakable]).toEqual([0, false]);
});

test('a chase: wanted, a wreck, an escape, then a roadblock ends the run', () => {
  const before = escapes();
  const { state: s, steer } = driveInCity();
  noPolice();
  s.police.heat = 1.1;
  frames(2);
  expect(sound.calls).toContain('wanted');
  expect(popups()).toEqual(['Wanted']);
  expect(byId('wanted').hidden).toBe(false);

  driveUntil(() => s.police.chasers.some((c) => c.z < 8));
  expect(sound.police!.chasers).toHaveLength(1);
  s.cars = [car(s.lane, -11)];
  steer(1);
  driveUntil(() => sound.calls.includes('wreck'));
  expect(popups()).toContain('+1,000');
  driveUntil(() => sound.calls.includes('escaped'));
  expect(popups().at(-1)).toBe('Escaped');
  expect(escapes()).toBe(before + 1);
  expect(mode()).toBe('play');

  for (let stars = 1; stars <= 3; stars++) { s.police.heat = 1.1; frames(1); }
  driveUntil(() => {
    s.police.bust = 0;
    s.police.heat = 0.5;
    s.frontier = Math.max(s.frontier, -180); // the rules only look for a place near the player
    if (!s.police.roadblock) s.cars = [];
    s.pickup = null;
    return s.police.roadblock !== null;
  });
  frames(1);
  expect(sound.calls).toContain('roadblock');
  expect(popups().at(-1)).toBe('Roadblock');
  expect(byId('lanes').hidden).toBe(false);
  s.cars = [];
  s.pickup = null;
  s.frontier = -1e6;
  s.police.roadblock!.openLane = s.lane ? 0 : 3;
  driveUntil(() => { s.police.chasers = []; return mode() === 'crash'; });
  expect(sound.calls.at(-1)).toBe('crash');
  driveUntil(() => mode() === 'over');
  expect(byId('overTitle').textContent).toBe('Crashed');
  expect(byId('chases').textContent).toBe('1 police car wrecked · 1 escape');
  expect(byId('chases').hidden).toBe(false);
  expect(popups()).toEqual([]);

  goButtons[1]!.click();
  expect(popups()).toEqual(['Neon City']);
  frames(1);
  noPolice();
});

test('busted: the car rolls to a stop, and nothing of the chase is left afterwards', () => {
  const { state: s } = driveInCity();
  s.police.heat = 1.1;
  frames(1);
  s.police.heat = 1.1;
  key('ArrowDown');
  const chasers = () => s.police.chasers.length;
  driveUntil(() => chasers() > 0);

  // Pause and continue in the middle of it, then give up.
  key('Escape');
  expect(mode()).toBe('paused');
  const z = s.police.chasers[0]!.z;
  frames(20);
  expect(s.police.chasers[0]!.z).toBe(z);
  byId('endRun').click();
  expect(popups()).toEqual([]);
  frames(1);
  noPolice();

  key('ArrowDown', 'keyup');
  driveInCity();
  const best = JSON.parse(store.get('progress')!).best.city;
  s.score = best + 500;
  s.police.heat = 1.1;
  frames(1);
  key('ArrowDown');
  sound.calls.length = 0;
  driveUntil(() => mode() === 'crash');
  expect(byId('bustBox').hidden).toBe(false);
  expect(sound.calls.filter((c) => c === 'busted' || c === 'crash')).toEqual(['busted']);
  expect(pwa.awake).toBe(false);
  const x = s.x;
  driveUntil(() => mode() === 'over');
  expect(Number(byId('speed').textContent)).toBeLessThan(5);
  expect(s.x).toBe(x);
  expect(byId('overTitle').textContent).toBe('Busted');
  expect(byId('chases').hidden).toBe(true);
  expect(JSON.parse(store.get('progress')!).best.city).toBeGreaterThanOrEqual(best + 500);
  frames(60);

  key('ArrowDown', 'keyup');
  byId('toMenu').click();
  frames(1);
  noPolice();
  driveInCity();
  noPolice();
});

test('swiping into the rail scrapes and the run goes on', () => {
  const { state: s } = driveInCity();
  while (s.lane > 0) { key('ArrowLeft'); frames(30); }
  sound.calls.length = buzzes.length = 0;
  const { speed } = s;
  key('ArrowLeft');
  key('ArrowLeft');
  expect(sound.calls.filter((c) => c !== 'unlock')).toEqual(['scrape']);
  expect(buzzes).toEqual([30]);
  expect(s.speed).toBeCloseTo(speed * 0.85);
  frames(60);
  expect(mode()).toBe('play');
  expect(s.x).toBeCloseTo(laneX(0), 1);
});

test('reflections are drawn again after the graphics context was lost', () => {
  const first = [...drawing.reflections];
  const drawn = drawing.frames;
  drawing.canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(first).toHaveLength(5);
  expect(drawing.reflections.slice(5)).toEqual(first); // into the same textures
  expect(drawing.frames).toBe(drawn + 1);
});

test('a browser without 3D graphics gets a message', async () => {
  drawing.broken = true;
  vi.resetModules();
  await expect(import('../src/game')).rejects.toThrow('no WebGL');
  expect(pageClasses).toEqual(['broken']);
  expect(byId('problemText').textContent).toMatch('cannot show 3D');
});
