// What the player has reached so far, kept on this device.
import { load, save } from './storage';
import { WORLDS } from './world/rules';
import type { WorldId, WorldRules } from './world/rules';

const KEY = 'progress';
const OLD_BEST = 'best'; // from when every run started at the coast

export interface Progress {
  isOpen(world: WorldRules): boolean;
  /** Returns true if this level opens a new starting world. */
  reach(level: number): boolean;
  readonly start: WorldRules;
  setStart(id: WorldId): void;
  /** Best score of runs that started in this world. */
  best(id: WorldId): number;
  /** Returns true if this is a new best. */
  addScore(id: WorldId, score: number): boolean;
  /** Police chases escaped from, over all runs. */
  readonly escapes: number;
  addEscape(): void;
}

const count = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

function read(): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(load(KEY) ?? '');
    return typeof data === 'object' && data ? { ...data } : {};
  } catch {
    return {};
  }
}

export function createProgress(): Progress {
  const stored = read();
  let level = Math.max(1, count(stored.level));
  const isOpen = (world: WorldRules) => world.fromLevel <= level;
  let start = WORLDS.find((w) => w.id === stored.start && isOpen(w)) ?? WORLDS[0]!;

  const bests: Record<string, unknown> = { ...(stored.best ?? {}) };
  const best = Object.fromEntries(WORLDS.map(({ id }) => [id, count(bests[id])])) as Record<WorldId, number>;
  best.coast = Math.max(best.coast, count(load(OLD_BEST)));

  let escapes = count(stored.escapes);

  const store = () => save(KEY, JSON.stringify({ level, start: start.id, best, escapes }));

  return {
    isOpen,
    reach(reached) {
      if (reached <= level) return false;
      const opened = WORLDS.some((w) => !isOpen(w) && w.fromLevel <= reached);
      level = reached;
      store();
      return opened;
    },
    get start() { return start; },
    setStart(id) {
      const world = WORLDS.find((w) => w.id === id);
      if (!world || !isOpen(world)) return;
      start = world;
      store();
    },
    best: (id) => best[id],
    addScore(id, score) {
      if (score <= best[id]) return false;
      best[id] = score;
      store();
      return true;
    },
    get escapes() { return escapes; },
    addEscape() {
      escapes++;
      store();
    },
  };
}
