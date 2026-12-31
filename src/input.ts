// Pedals for gas and brake. Swipe anywhere to steer, also with the thumb that holds a pedal,
// or tap the road left or right of the middle.
import type { AudioFrame } from './audio/types';

export type Mode = AudioFrame['mode'];

export interface InputActions {
  mode(): Mode;
  /** `fresh`: a new swipe or key press, not the same swipe going on. */
  steer(dir: number, fresh: boolean): void;
  pedals(gas: boolean, brake: boolean): void;
  start(): void;
  pause(): void;
  resume(): void;
  browseCars(step: number): void;
  browseWorlds(step: number): void;
}

interface Pointer {
  pedal: string | undefined;
  downX: number;
  downAt: number;
  /** Last position and when it was seen. */
  x: number;
  at: number;
  /** Follows the finger with a delay: only quick movement gets away from it. */
  anchor: number;
  /** Direction and place of the last lane change of this finger, 0 if none. */
  dir: number;
  from: number;
  /** The finger has slowed down since, so moving on the same way is a new swipe. */
  ready: boolean;
  /** Can still become a tap. */
  tap: boolean;
}

// Pixels and milliseconds.
const SWIPE = 16;
const NEXT_LANE = 110;
const REARM = 8;
const SETTLE = 200;
const TAP_TIME = 220;
const TAP_MOVE = 9;
const GAS = ['ArrowUp', 'KeyW', 'Space'];
const BRAKE = ['ArrowDown', 'KeyS'];
const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const GO = ['Space', 'Enter'];
const DRIVING = new Set([...GAS, ...BRAKE, ...LEFT, ...RIGHT, ...GO]);

const onButton = (e: Event) => e.target instanceof Element && e.target.closest('button') !== null;

export function createInput(frame: HTMLElement, actions: InputActions) {
  const pointers = new Map<number, Pointer>();
  const keys = new Set<string>();

  function refreshPedals() {
    let gas = GAS.some((k) => keys.has(k));
    let brake = BRAKE.some((k) => keys.has(k));
    for (const p of pointers.values()) {
      gas ||= p.pedal === 'gas';
      brake ||= p.pedal === 'brake';
    }
    actions.pedals(gas, brake);
  }

  function steer(p: Pointer, dir: number, fresh: boolean) {
    p.dir = dir;
    p.from = p.x;
    p.anchor = p.x - dir * SWIPE; // catches up once the finger slows down
    p.ready = p.tap = false;
    actions.steer(dir, fresh);
  }

  frame.addEventListener('pointerdown', (e) => {
    if (onButton(e)) return;
    const resumed = actions.mode() === 'paused';
    if (resumed) actions.resume();
    if (actions.mode() !== 'play') return;
    frame.setPointerCapture(e.pointerId);
    const x = e.clientX, at = e.timeStamp;
    const { pedal } = (e.target as HTMLElement).dataset;
    pointers.set(e.pointerId, {
      pedal, downX: x, downAt: at, x, at, anchor: x, dir: 0, from: x, ready: true, tap: !pedal && !resumed,
    });
    refreshPedals();
  });
  // Only sideways movement counts, so a slanted swipe works too.
  frame.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || actions.mode() !== 'play') return;
    p.anchor += (p.x - p.anchor) * (1 - Math.exp(-Math.max(0, e.timeStamp - p.at) / SETTLE));
    if (Math.abs(p.x - p.anchor) < REARM) p.ready = true;
    p.x = e.clientX;
    p.at = e.timeStamp;
    if (Math.abs(p.x - p.downX) > TAP_MOVE) p.tap = false;

    const moved = p.x - p.anchor;
    const dir = Math.sign(moved);
    if (Math.abs(moved) >= SWIPE) {
      if (p.ready || dir !== p.dir) steer(p, dir, true);
      else p.anchor = p.x - dir * SWIPE; // turning around takes the same short way at any moment
    }
    // One flick is one lane, however long; a drag across the screen takes more.
    if (p.dir && (p.x - p.from) * p.dir >= NEXT_LANE) steer(p, p.dir, false);
  });
  const lift = (e: PointerEvent, tapped: boolean) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    refreshPedals();
    if (!tapped || !p.tap || actions.mode() !== 'play' || e.timeStamp - p.downAt > TAP_TIME) return;
    const { left, width } = frame.getBoundingClientRect();
    actions.steer(p.downX < left + width / 2 ? -1 : 1, false);
  };
  frame.addEventListener('pointerup', (e) => lift(e, true));
  frame.addEventListener('pointercancel', (e) => lift(e, false));
  frame.addEventListener('contextmenu', (e) => e.preventDefault());

  function menuKey(e: KeyboardEvent) {
    if (actions.mode() === 'menu') {
      if (LEFT.includes(e.code)) actions.browseCars(-1);
      if (RIGHT.includes(e.code)) actions.browseCars(1);
      if (e.code === 'ArrowUp') actions.browseWorlds(1);
      if (e.code === 'ArrowDown') actions.browseWorlds(-1);
    }
    if (onButton(e) || !GO.includes(e.code)) return; // a focused button handles its own keys
    e.preventDefault();
    actions.start();
  }

  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    const mode = actions.mode();
    if (mode === 'menu' || mode === 'over') return menuKey(e);
    if (mode === 'crash' || onButton(e)) return;
    if (e.code === 'Space') e.preventDefault();
    if (mode === 'paused') {
      if (!DRIVING.has(e.code) && e.code !== 'Escape') return;
      actions.resume();
    } else if (e.code === 'Escape') {
      actions.pause();
      return;
    } else {
      if (LEFT.includes(e.code)) actions.steer(-1, true);
      if (RIGHT.includes(e.code)) actions.steer(1, true);
    }
    keys.add(e.code);
    refreshPedals();
  });
  addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) refreshPedals();
  });

  return {
    /** Forgets everything held, for a new run or a pause. */
    release() {
      pointers.clear();
      keys.clear();
      refreshPedals();
    },
  };
}
