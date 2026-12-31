// Puts a world together and blends to the next one while driving. No DOM in here.
import * as THREE from 'three';
import { createCarLights } from './car-lights';
import { LOOKS, STORMS } from './looks';
import { Mood, smooth } from './mood';
import { createRoad } from './road';
import { fogAt, WORLDS } from './rules';
import type { WorldId, WorldRules } from './rules';
import { SCENERY } from './scenery';
import { CHUNK } from './scenery/parts';
import { COPIES, FRONT, Scroller } from './scroller';
import { rng } from './shapes';
import { createSky } from './sky';
import { litWindows } from './textures';
import type { World } from './types';
import { createWeather } from './weather';

/** Far end of the scenery. New chunks appear here, hidden by the fog. */
const FAR_END = FRONT - (COPIES - 1) * CHUNK;
/** The haze rises over this distance before the first new chunk appears. */
const PRELUDE = 100;
/** The new colours are complete when the border is this close. */
const SEAM_DONE = -60;

interface Place {
  rules: WorldRules;
  mood: Mood;
  storm: Mood;
  scenery: Scroller;
}

interface Crossing {
  from: Place;
  travelled: number;
  length: number;
  /** Copies that still show the old world. */
  old: number;
}

export interface StageOptions {
  /** What car paint reflects in each world. */
  reflections?: Partial<Record<WorldId, THREE.Texture>>;
  /** No lightning. */
  calm?: boolean;
}

export function createStage(scene: THREE.Scene, { reflections = {}, calm = false }: StageOptions = {}): World {
  const fog = new THREE.Fog('#ffffff', 60, 230);
  scene.fog = fog;
  const ambient = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  scene.add(ambient, sun);

  const sky = createSky(scene);
  const road = createRoad(scene);
  const weather = createWeather(scene);
  const lights = createCarLights(scene);

  const materials = {
    solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    walls: new THREE.MeshBasicMaterial({ vertexColors: true, map: litWindows(rng(29)) }),
    pools: new THREE.MeshBasicMaterial({ vertexColors: true, map: lights.spot, transparent: true, depthWrite: false }),
  };
  const places = new Map<WorldId, Place>();
  for (const rules of WORLDS) {
    const look = LOOKS[rules.id];
    places.set(rules.id, {
      rules,
      mood: new Mood(look),
      storm: new Mood({ ...look, ...STORMS[rules.id] }),
      scenery: new Scroller(scene, SCENERY[rules.id](), materials),
    });
  }

  const now = new Mood(LOOKS.coast);
  let here = places.get('coast')!;
  let crossing: Crossing | null = null;
  let offset = 0;
  let storm = 0;
  let dirty = true;
  let nextFlash = 8;
  let flash = 0;

  function applyLook() {
    const t = crossing ? smooth((crossing.travelled - 60) / (crossing.length - 60)) : 1;
    const from = crossing?.from ?? here;
    now.mix(from.mood, here.mood, t);
    const { color, value } = now;
    if (crossing) {
      // Haze first covers the taller of the two worlds.
      const a = from.mood.value.haze, b = here.mood.value.haze;
      const high = Math.max(a, b);
      value.haze = high + (a - high) * (1 - smooth(crossing.travelled / PRELUDE)) + (b - high) * t;
    }
    const clear = 1 - 0.8 * storm; // storms hide the horizon
    if (storm > 0) now.mix(now, here.storm, storm);
    // The light in reflections is missing while they are swapped; make up for it.
    let extra = 0;
    if (crossing) {
      // Sun and reflections change places while they are faded out.
      const side = (t < 0.5 ? from : here).mood.value;
      const dip = smooth(Math.abs(2 * t - 1));
      for (const k of ['discTurn', 'discUp', 'discSize'] as const) value[k] = side[k];
      value.discOpacity = side.discOpacity * dip * (1 - storm);
      value.shine = side.shine * dip;
      extra = side.shine * (1 - dip) * 0.8;
      from.scenery.setHorizon((1 - t) * clear);
    }
    here.scenery.setHorizon(t * clear);
    scene.environment = reflections[(t < 0.5 ? from : here).rules.id] ?? null;
    scene.environmentIntensity = value.shine;

    const light = flash > 0 ? Math.sin(Math.min(1, flash) * Math.PI) ** 2 : 0;
    color.skyMid.lerp(color.lightSky, light * 0.35);
    color.skyTop.lerp(color.lightSky, light * 0.25);

    const a = fogAt(from.rules, 0), b = fogAt(here.rules, storm);
    fog.near = a.near + (b.near - a.near) * t;
    fog.far = a.far + (b.far - a.far) * t;
    fog.color.copy(color.fog);
    ambient.color.copy(color.lightSky);
    ambient.groundColor.copy(color.lightGround);
    ambient.intensity = (value.ambient + extra) * (1 + light * 0.4);
    sun.color.copy(color.sun);
    sun.intensity = value.sunlight;
    sun.position.set(value.sunX, value.sunY, value.sunZ);

    const wet = value.wet > 0.02;
    here.scenery.setWet(wet);
    from.scenery.setWet(wet);
    sky.apply(now);
    road.apply(now);
    weather.apply(now);
    lights.apply(now);
    dirty = false;
  }

  function finishCrossing() {
    if (!crossing) return;
    crossing.from.scenery.show('all', 0);
    crossing.from.scenery.setHorizon(0);
    crossing.from.scenery.setLandmark(null, false);
    here.scenery.show('all');
    crossing = null;
    dirty = true;
  }

  /** The scenery has moved on by one chunk; swap the furthest one if needed. */
  function nextChunk() {
    if (!crossing || crossing.travelled < PRELUDE) return;
    if (crossing.old === COPIES) {
      crossing.from.scenery.leave(FAR_END);
      here.scenery.setLandmark(FAR_END - CHUNK);
    }
    crossing.old--;
    crossing.from.scenery.show('near', crossing.old);
    here.scenery.show('far', COPIES - crossing.old);
    if (crossing.old === 0) finishCrossing();
  }

  function updateFlash(dt: number) {
    if (calm || here.rules.id !== 'mountain') return;
    if (flash > 0) {
      flash -= dt / 1.3;
      dirty = true;
    } else if ((nextFlash -= dt) < 0) {
      flash = 1;
      nextFlash = 9 + Math.random() * 12;
    }
  }

  here.scenery.show('all');
  here.scenery.setLandmark(-240);
  applyLook();

  return {
    setWorld(id, instant = false) {
      const next = places.get(id)!;
      finishCrossing();
      if (next === here) {
        if (dirty) applyLook();
        return;
      }
      const from = here;
      here = next;
      dirty = true;
      flash = 0;
      if (instant) {
        from.scenery.show('all', 0);
        from.scenery.setHorizon(0);
        from.scenery.setLandmark(null, false);
        here.scenery.show('all');
        here.scenery.setLandmark(-240);
        storm = 0;
        applyLook();
        return;
      }
      here.scenery.setLandmark(null, false);
      const toWrap = CHUNK - offset;
      const firstSwap = toWrap < PRELUDE ? toWrap + CHUNK : toWrap;
      crossing = { from, travelled: 0, length: firstSwap + SEAM_DONE - FAR_END, old: COPIES };
    },

    update(dt, speed, playerX, frame) {
      const travel = speed * dt;
      offset += travel;
      if (crossing) {
        crossing.travelled += travel;
        dirty = true;
      }
      while (offset >= CHUNK) {
        offset -= CHUNK;
        nextChunk();
      }
      crossing?.from.scenery.move(offset, travel);
      here.scenery.move(offset, travel);

      const wantStorm = frame?.storm ?? 0;
      if (wantStorm !== storm) {
        storm = wantStorm;
        dirty = true;
      }
      updateFlash(dt);
      if (dirty) applyLook();
      road.scroll(offset);
      weather.update(dt, speed, playerX, now);
      lights.update(playerX, frame);
    },
  };
}
