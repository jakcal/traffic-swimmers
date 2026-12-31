// Hold = gas, swipe sideways = change lane, swipe down and hold = brake.
// Pointers are tracked separately so one thumb can hold while the other swipes.
import type { AudioFrame } from './audio/types';

export type Mode = AudioFrame['mode'];

export interface InputActions {
  mode(): Mode;
  steer(dir: number): void;
  pedals(gas: boolean, brake: boolean): void;
  start(): void;
  pause(): void;
  resume(): void;
  browseCars(step: number): void;
  browseWorlds(step: number): void;
}

interface Pointer {
  /** Where the current swipe began. */
  x: number;
  y: number;
  /** Direction of the last lane change of this finger, 0 if none. */
  dir: number;
  /** The furthest it went that way. */
  far: number;
  brake: boolean;
}

const SWIPE = 30; // pixels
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
    let brake = BRAKE.some((k) => keys.has(k));
    for (const p of pointers.values()) brake ||= p.brake;
    actions.pedals(pointers.size > 0 || GAS.some((k) => keys.has(k)), brake);
  }

  frame.addEventListener('pointerdown', (e) => {
    if (onButton(e)) return;
    if (actions.mode() === 'paused') actions.resume();
    if (actions.mode() !== 'play') return;
    frame.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, dir: 0, far: e.clientX, brake: false });
    refreshPedals();
  });
  frame.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || actions.mode() !== 'play') return;
    if ((e.clientX - p.far) * p.dir > 0) p.far = e.clientX;
    // One flick = one lane: the next lane the same way takes twice the travel,
    // and the way back counts from the furthest point, so a little drift does nothing.
    const back = e.clientX - p.far;
    const dx = back * p.dir < 0 ? back : (e.clientX - p.x) / (p.dir ? 2 : 1);
    const dy = e.clientY - p.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) {
      p.dir = Math.sign(dx);
      p.x = p.far = e.clientX;
      p.y = e.clientY;
      actions.steer(p.dir);
    } else if (Math.abs(dy) > SWIPE * 1.4 && Math.abs(dy) > Math.abs(dx)) {
      p.brake = dy > 0;
      p.dir = 0;
      p.x = p.far = e.clientX;
      p.y = e.clientY;
      refreshPedals();
    }
  });
  const lift = (e: PointerEvent) => {
    if (pointers.delete(e.pointerId)) refreshPedals();
  };
  frame.addEventListener('pointerup', lift);
  frame.addEventListener('pointercancel', lift);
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
      if (LEFT.includes(e.code)) actions.steer(-1);
      if (RIGHT.includes(e.code)) actions.steer(1);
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
