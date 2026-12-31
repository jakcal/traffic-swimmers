import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CARS } from '../src/cars/cars';
import { TUNE, TYPES } from '../src/sim';
import type { SimState } from '../src/sim';
import { LOOKS } from '../src/world/looks';
import { fogAt, LEVEL_METRES, levelAt, LEVELS_PER_WORLD, stormAt, viewAhead, WANTED_BACK, worldForLevel, WORLDS } from '../src/world/rules';
import type { WorldId } from '../src/world/rules';
import { SCENERY } from '../src/world/scenery';
import { CHUNK, CLEAR } from '../src/world/scenery/parts';
import type { Shape } from '../src/world/shapes';
import { createStage } from '../src/world/stage';
import type { WorldFrame } from '../src/world/types';

const LAP = WORLDS.length * LEVELS_PER_WORLD;

describe('rules', () => {
  test('a new world every three levels, over and over', () => {
    const ids = Array.from({ length: LAP * 2 }, (_, i) => worldForLevel(i + 1).id);
    expect(ids.slice(0, 7)).toEqual(['coast', 'coast', 'coast', 'city', 'city', 'city', 'desert']);
    expect(ids.slice(LAP)).toEqual(ids.slice(0, LAP));
    for (const w of WORLDS) {
      expect(worldForLevel(w.fromLevel)).toBe(w);
      expect(w.trucks + w.vans).toBeLessThan(1);
    }
  });

  test('storms build up slowly and are over before the world ends', () => {
    let peak = 0;
    for (let m = 0; m < LAP * LEVEL_METRES; m += 5) {
      const now = stormAt(m);
      peak = Math.max(peak, now);
      expect(Math.abs(stormAt(m + 5) - now)).toBeLessThan(0.05);
      if (now > 0) expect(worldForLevel(levelAt(m)).storm).toBeDefined();
      if (m % (LEVELS_PER_WORLD * LEVEL_METRES) === 0) expect(now).toBe(0);
    }
    expect(peak).toBe(1);
    expect(stormAt(7000)).toBe(stormAt(7000 + LAP * LEVEL_METRES));
  });

  test('there is always enough view to brake at cruise speed', () => {
    const closing = TUNE.maxCruise * Math.max(...CARS.map((c) => c.top)) - TUNE.trafficSpeed;
    const reaction = 0.6;
    const lengths = (TYPES.truck.l + Math.max(...CARS.map((c) => c.l))) / 2;
    const needed = closing * reaction + closing ** 2 / (2 * TUNE.brakeRate) + lengths;
    for (const world of WORLDS) {
      for (const storm of [0, 0.5, 1]) expect(viewAhead(fogAt(world, storm)) - WANTED_BACK).toBeGreaterThan(needed);
    }
  });
});

function vertices(shape: Shape, visit: (x: number, y: number, z: number) => void) {
  const p = shape.geometry().getAttribute('position');
  for (let i = 0; i < p.count; i++) visit(p.getX(i), p.getY(i), p.getZ(i));
}

describe.each(WORLDS.map((w) => w.id))('scenery of %s', (id: WorldId) => {
  const { ground, solid, glow, walls, pools, landmark, horizon } = SCENERY[id]();
  const chunk = [ground, solid, glow, walls, pools].filter((s) => s !== undefined);
  const passing = [landmark.solid, landmark.glow].filter((s) => s !== undefined);

  test('is clean and light enough for phones', () => {
    for (const shape of [...chunk, ...passing, horizon]) {
      expect(shape.triangles).toBeGreaterThan(0);
      let sum = 0;
      vertices(shape, (x, y, z) => { sum += x + y + z; });
      expect(sum).not.toBeNaN();
    }
    expect(chunk.reduce((n, s) => n + s.triangles, 0)).toBeLessThan(15_000);
  });

  test('keeps clear of the road and the menu camera', () => {
    for (const shape of [...chunk, ...passing]) {
      vertices(shape, (x, y) => {
        const overhead = y > 8;
        if (y > 1 && !overhead) expect(Math.abs(x)).toBeGreaterThanOrEqual(CLEAR - 0.35);
        if (y > 0.05 && !overhead) expect(Math.abs(x)).toBeGreaterThan(7.7);
      });
    }
  });

  test('appears inside the haze, so it never pops up against the sky', () => {
    const { haze } = LOOKS[id];
    const degrees = (y: number, away: number) => (Math.atan2(y, away) * 180) / Math.PI;
    let highest = 0;
    // New chunks appear 330 m away, landmarks 440 m.
    for (const [shapes, far] of [[chunk, 330], [passing, 440]] as const) {
      for (const shape of shapes) vertices(shape, (x, y) => { highest = Math.max(highest, degrees(y, Math.hypot(x, far))); });
    }
    expect(highest).toBeLessThan(haze);
    for (const { fog } of [worldForLevel(1), ...WORLDS]) expect(fog.far).toBeLessThan(330);
  });
});

describe('stage', () => {
  const frame = (storm = 0): WorldFrame => ({ storm, cars: Array.from({ length: 20 }, (_, i) => ({ type: 'truck', x: 0, z: -i * 9 })) });
  const drawn = (scene: THREE.Scene) => {
    let n = 0;
    scene.traverseVisible((o) => {
      if (o instanceof THREE.InstancedMesh ? o.count > 0 : o instanceof THREE.Mesh || o instanceof THREE.Points) n++;
    });
    return n;
  };

  test('the sim state can be passed as it is', () => {
    const check = (s: SimState): WorldFrame => s;
    expect(check).toBeTypeOf('function');
  });

  test('crosses into every world smoothly and within the draw call budget', () => {
    const scene = new THREE.Scene();
    const world = createStage(scene, { calm: true });
    const fog = scene.fog as THREE.Fog;
    const stops = [...WORLDS.slice(1), WORLDS[0]!];
    let from = WORLDS[0]!;
    let most = 0;
    for (const next of stops) {
      world.setWorld(next.id);
      const before = new THREE.Color().copy(fog.color);
      for (let i = 0; i < 60 * 14; i++) {
        world.update(1 / 60, 60, 0, frame());
        const change = Math.max(...(['r', 'g', 'b'] as const).map((k) => Math.abs(before[k] - fog.color[k])));
        expect(change).toBeLessThan(0.02);
        before.copy(fog.color);
        most = Math.max(most, drawn(scene));
        const safest = Math.min(viewAhead(from.fog), viewAhead(next.fog));
        expect(viewAhead(fog)).toBeGreaterThanOrEqual(safest - 1e-6);
      }
      expect(fog.color.getHexString()).toBe(new THREE.Color(LOOKS[next.id].fog).getHexString());
      from = next;
    }
    expect(most).toBeLessThanOrEqual(40);
  });

  test('the road is never bare while worlds change', () => {
    const scene = new THREE.Scene();
    const world = createStage(scene, { calm: true });
    // Chunk groups hold instanced meshes that share one set of positions.
    const groups = scene.children.filter((o) => o instanceof THREE.Group && o.children[0] instanceof THREE.InstancedMesh && o.children[0].instanceMatrix.count > 1);
    expect(groups).toHaveLength(WORLDS.length);
    world.update(1 / 60, 37, 0);
    world.setWorld('city');
    const at = new THREE.Matrix4();
    for (let i = 0; i < 60 * 15; i++) {
      world.update(1 / 60, 50, 0);
      const starts: number[] = [];
      for (const g of groups.filter((o) => o.visible)) {
        const mesh = g.children[0] as THREE.InstancedMesh;
        for (let k = 0; k < mesh.count; k++) {
          mesh.getMatrixAt(k, at);
          starts.push(g.position.z + at.elements[14]!);
        }
      }
      starts.sort((a, b) => b - a);
      expect(starts[0]).toBeGreaterThanOrEqual(30);
      starts.slice(1).forEach((z, k) => expect(starts[k]! - z).toBeCloseTo(CHUNK, 5));
      expect(starts.at(-1)! - CHUNK).toBeLessThanOrEqual(-330);
    }
  });

  test('a new run jumps straight to its world, even halfway through a change', () => {
    const scene = new THREE.Scene();
    const world = createStage(scene);
    world.setWorld('snow');
    for (let i = 0; i < 200; i++) world.update(1 / 60, 50, 0, frame(0.4));
    world.setWorld('desert', true);
    world.update(1 / 60, 50, 0, frame());
    expect((scene.fog as THREE.Fog).far).toBe(worldForLevel(7).fog.far);
    const calm = drawn(scene);
    world.update(1 / 60, 50, 0, frame(1));
    expect((scene.fog as THREE.Fog).far).toBe(worldForLevel(7).storm!.fog.far);
    expect(calm).toBeLessThanOrEqual(40);
  });
});
