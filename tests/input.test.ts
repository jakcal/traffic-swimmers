import { beforeEach, expect, test, vi } from 'vitest';
import { createInput } from '../src/input';

const frame = Object.assign(new EventTarget(), { setPointerCapture() {} });
let steps: number[] = [];
let pedals = { gas: false, brake: false };

const touch = (type: string, pointerId: number, clientX = 0, clientY = 400) =>
  frame.dispatchEvent(Object.assign(new Event(`pointer${type}`), { pointerId, clientX, clientY }));
/** One finger going through these x positions. */
function drag(...xs: number[]) {
  touch('down', 1, xs[0]);
  for (const x of xs.slice(1)) touch('move', 1, x);
  touch('up', 1, xs.at(-1));
  return steps.splice(0);
}

vi.stubGlobal('Element', class {});
vi.stubGlobal('addEventListener', () => {});
const nothing = () => {};
const input = createInput(frame as unknown as HTMLElement, {
  mode: () => 'play',
  steer: (dir) => { steps.push(dir); },
  pedals: (gas, brake) => { pedals = { gas, brake }; },
  start: nothing, pause: nothing, resume: nothing, browseCars: nothing, browseWorlds: nothing,
});
beforeEach(() => {
  input.release();
  steps = [];
});

test('one flick is one lane, also when the finger drifts back at the end', () => {
  expect(drag(100, 115, 131, 130)).toEqual([1]);
  expect(drag(100, 140, 138, 130, 125)).toEqual([1]);
  expect(drag(100, 131, 130, 131, 130, 131)).toEqual([1]);
  expect(drag(200, 169, 172, 160, 175)).toEqual([-1]);
});

test('a longer drag changes more lanes, turning around goes back', () => {
  expect(drag(100, 131, 185)).toEqual([1]);
  expect(drag(100, 131, 192)).toEqual([1, 1]);
  expect(drag(100, 131, 180, 149)).toEqual([1, -1]);
  expect(drag(100, 131, 180, 149, 180)).toEqual([1, -1, 1]);
});

test('one finger holds the gas while another swipes', () => {
  touch('down', 1, 50);
  touch('down', 2, 200);
  touch('move', 2, 240);
  expect(steps).toEqual([1]);
  touch('up', 2, 240);
  expect(pedals).toEqual({ gas: true, brake: false });
  touch('up', 1, 50);
  expect(pedals).toEqual({ gas: false, brake: false });
});

test('swiping down brakes, up again lets go, and a cancelled touch frees both pedals', () => {
  touch('down', 1, 100, 300);
  touch('move', 1, 105, 350);
  expect(pedals).toEqual({ gas: true, brake: true });
  touch('move', 1, 105, 300);
  expect(pedals).toEqual({ gas: true, brake: false });
  touch('move', 1, 105, 350);
  touch('cancel', 1);
  expect(pedals).toEqual({ gas: false, brake: false });
  expect(steps).toEqual([]);
});
