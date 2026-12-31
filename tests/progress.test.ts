import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createProgress } from '../src/progress';
import { WORLDS } from '../src/world/rules';

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = () => { const p = createProgress(); return WORLDS.filter((w) => p.isOpen(w)).map((w) => w.id); };

test('a new player has only the coast, and carries the old best over', () => {
  store.set('best', '1234');
  const p = createProgress();
  expect(open()).toEqual(['coast']);
  expect(p.start.id).toBe('coast');
  expect(p.best('coast')).toBe(1234);
  expect(p.best('city')).toBe(0);
  p.setStart('snow');
  expect(p.start.id).toBe('coast');
});

test('reaching a world opens it for good', () => {
  const p = createProgress();
  expect([2, 3, 4, 5, 4].map(p.reach)).toEqual([false, false, true, false, false]);
  p.setStart('city');
  expect(open()).toEqual(['coast', 'city']);
  expect(createProgress().start.id).toBe('city');
});

test('one best score per starting world', () => {
  store.set('best', '500');
  const p = createProgress();
  p.reach(4);
  expect(p.addScore('city', 200)).toBe(true);
  expect(p.addScore('coast', 400)).toBe(false);
  expect(p.addScore('coast', 600)).toBe(true);
  const again = createProgress();
  expect([again.best('coast'), again.best('city')]).toEqual([600, 200]);
});

test('escapes add up over all runs', () => {
  store.set('progress', '{"level":4,"best":{"coast":7}}'); // from before there was police
  const p = createProgress();
  expect(p.escapes).toBe(0);
  p.addEscape();
  p.addEscape();
  p.addScore('city', 5);
  const again = createProgress();
  expect([again.escapes, again.best('coast'), again.best('city')]).toEqual([2, 7, 5]);
});

test.each(['', '{', 'null', '7', '[]', '{"level":"x","start":"moon","best":5,"escapes":"x"}', '{"level":-3,"best":{"city":"NaN","coast":-1}}', '{"level":null,"start":"snow","best":null}'])('bad data %j is ignored', (data) => {
  store.set('progress', data);
  store.set('best', 'oops');
  const p = createProgress();
  expect(open()).toEqual(['coast']);
  expect(p.start.id).toBe('coast');
  expect(p.escapes).toBe(0);
  for (const { id } of WORLDS) expect(p.best(id)).toBe(0);
});

test('works for one visit when storage is blocked', () => {
  const blocked = () => { throw new Error('SecurityError'); };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  const p = createProgress();
  expect(p.reach(7)).toBe(true);
  p.setStart('desert');
  expect(p.addScore('desert', 90)).toBe(true);
  expect([p.start.id, p.best('desert')]).toEqual(['desert', 90]);
});
