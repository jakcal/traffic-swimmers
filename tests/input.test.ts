import { beforeEach, expect, test, vi } from 'vitest';
import { createInput } from '../src/input';

const frame = Object.assign(new EventTarget(), {
  setPointerCapture() {},
  getBoundingClientRect: () => ({ left: 0, width: 360 }),
});
let steps: number[] = [];
let fresh: boolean[] = [];
let pedals = { gas: false, brake: false };
let mode: 'play' | 'paused' = 'play';
let time = 0;

function touch(type: string, pointerId: number, clientX: number, { pedal = '', y = 400, after = 16 } = {}) {
  const event = Object.assign(new Event(`pointer${type}`), { pointerId, clientX, clientY: y });
  Object.defineProperties(event, {
    timeStamp: { value: time += after },
    target: { value: { dataset: pedal ? { pedal } : {} } },
  });
  frame.dispatchEvent(event);
}
/** Moves finger 1 to x in even steps, one every 16 ms. */
function glide(from: number, to: number, ms: number) {
  const n = Math.max(1, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) touch('move', 1, from + ((to - from) * i) / n);
}
function flick(from: number, to: number, ms: number) {
  touch('down', 1, from);
  glide(from, to, ms);
  touch('up', 1, to);
  return steps.splice(0);
}

vi.stubGlobal('Element', class {});
vi.stubGlobal('addEventListener', () => {});
const nothing = () => {};
const input = createInput(frame as unknown as HTMLElement, {
  mode: () => mode,
  steer: (dir, isFresh) => { steps.push(dir); fresh.push(isFresh); },
  pedals: (gas, brake) => { pedals = { gas, brake }; },
  start: nothing, pause: nothing, resume: () => { mode = 'play'; }, browseCars: nothing, browseWorlds: nothing,
});
beforeEach(() => {
  input.release();
  steps = [];
  fresh = [];
  mode = 'play';
});

test('a flick is one lane, short or long, quick or calm', () => {
  for (const ms of [48, 80, 120, 200, 300]) {
    for (const length of [35, 60, 100, 120]) {
      expect(flick(100, 100 + length, ms), `${length} px in ${ms} ms`).toEqual([1]);
      expect(flick(250, 250 - length, ms), `-${length} px in ${ms} ms`).toEqual([-1]);
    }
  }
});

test('a slanted swipe steers', () => {
  touch('down', 1, 100, { y: 300 });
  for (let i = 1; i <= 6; i++) touch('move', 1, 100 + i * 7, { y: 300 + i * 14 });
  expect(steps).toEqual([1]);
  expect(pedals).toEqual({ gas: false, brake: false });
});

test('drifting back after a flick does nothing', () => {
  touch('down', 1, 100);
  glide(100, 170, 80);
  glide(170, 160, 48);
  glide(160, 110, 700); // the thumb slowly returns
  expect(steps).toEqual([1]);
});

test('without lifting: again the same way, or quickly back', () => {
  touch('down', 1, 100);
  glide(100, 150, 64);
  touch('move', 1, 150, { after: 300 });
  glide(150, 200, 64);
  expect(steps).toEqual([1, 1]);
  glide(200, 150, 64);
  expect(steps).toEqual([1, 1, -1]);
});

test('a drag across the screen takes more lanes, but is not a fresh swipe', () => {
  expect(flick(20, 340, 200)).toEqual([1, 1, 1]);
  expect(fresh).toEqual([true, false, false]);
});

test('a tap steers to its side, a long press or a tap that resumes does not', () => {
  const press = (x: number, ms: number, pedal = '') => {
    touch('down', 1, x, { pedal });
    touch('up', 1, x + 3, { pedal, after: ms });
    return steps.splice(0);
  };
  expect(press(60, 90)).toEqual([-1]);
  expect(press(300, 90)).toEqual([1]);
  expect(press(300, 400)).toEqual([]);
  expect(press(300, 90, 'gas')).toEqual([]);
  mode = 'paused';
  expect(press(300, 90)).toEqual([]);
});

test('pedals work together with steering, by the same thumb or another finger', () => {
  touch('down', 1, 300, { pedal: 'gas' });
  expect(pedals).toEqual({ gas: true, brake: false });
  glide(300, 260, 64);
  expect(steps).toEqual([-1]);
  expect(pedals.gas).toBe(true);
  touch('down', 2, 60, { pedal: 'brake' });
  expect(pedals).toEqual({ gas: true, brake: true });
  touch('up', 2, 60);
  touch('down', 3, 100);
  touch('move', 3, 130);
  expect(steps).toEqual([-1, 1]);
  touch('up', 3, 130);
  expect(pedals).toEqual({ gas: true, brake: false });
  touch('cancel', 1, 260);
  expect(pedals).toEqual({ gas: false, brake: false });
});

test('touching the road is not gas', () => {
  touch('down', 1, 100);
  expect(pedals).toEqual({ gas: false, brake: false });
});
