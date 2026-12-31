// Start menu: which car, and in which world the run starts.
import { CARS } from './cars/cars';
import type { Car } from './cars/cars';
import { el } from './dom';
import { number } from './hud';
import type { Progress } from './progress';
import { load, save } from './storage';
import { WORLDS } from './world/rules';
import type { WorldRules } from './world/rules';

export interface MenuActions {
  onCar(car: Car): void;
  onWorld(world: WorldRules): void;
}

const BARS: Record<string, (car: Car) => number> = {
  barSpeed: (c) => c.top * 68 + c.boost,
  barAccel: (c) => c.accel,
  barGrip: (c) => c.grip,
};

export function createMenu(progress: Progress, { onCar, onWorld }: MenuActions) {
  let index = Math.max(0, CARS.findIndex((c) => c.id === (load('car') ?? 'm4')));

  const bars = Object.entries(BARS).map(([id, stat]) => {
    const all = CARS.map(stat);
    const min = Math.min(...all);
    const range = Math.max(...all) - min;
    return { style: el(id).style, width: (car: Car) => `${20 + (80 * (stat(car) - min)) / range}%` };
  });

  function showCar() {
    const car = CARS[index]!;
    el('carName').textContent = car.name;
    el('carCount').textContent = `${index + 1} / ${CARS.length}`;
    for (const { style, width } of bars) style.width = width(car);
  }

  function browseCars(step: number) {
    index = (index + step + CARS.length) % CARS.length;
    save('car', CARS[index]!.id);
    showCar();
    onCar(CARS[index]!);
  }

  const chips = WORLDS.map((world) => {
    const button = document.createElement('button');
    const name = document.createElement('span');
    name.textContent = world.id;
    const lock = document.createElement('small');
    button.append(name, lock);
    button.addEventListener('click', () => choose(world));
    el('worlds').append(button);
    return { world, button, lock };
  });

  function choose(world: WorldRules) {
    if (!progress.isOpen(world)) return;
    progress.setStart(world.id);
    refresh();
    onWorld(world);
  }

  /** Shows what is open now, and the best score of the chosen world. */
  function refresh() {
    const { start } = progress;
    for (const { world, button, lock } of chips) {
      const open = progress.isOpen(world);
      button.disabled = !open;
      button.setAttribute('aria-pressed', String(world === start));
      lock.textContent = open ? '' : `Level ${world.fromLevel}`;
    }
    const best = progress.best(start.id);
    el('menuBest').textContent = best ? `${start.name} · Best ${number(best)}` : start.name;
  }

  el('prev').addEventListener('click', () => browseCars(-1));
  el('next').addEventListener('click', () => browseCars(1));
  showCar();
  refresh();

  return {
    get car() { return CARS[index]!; },
    refresh,
    browseCars,
    browseWorlds(step: number) {
      const open = WORLDS.filter((w) => progress.isOpen(w));
      const at = open.indexOf(progress.start) + step;
      const next = open[(at + open.length) % open.length]!;
      if (next !== progress.start) choose(next);
    },
  };
}
