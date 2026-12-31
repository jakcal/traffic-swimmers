import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { comboPitch, createAudio } from '../src/audio';
import clips from '../src/audio/clips.json';
import type { Bank } from '../src/audio/bank';
import { createEngine, VOICES } from '../src/audio/engine';
import { createGearbox, cruisingGear, GEAR_TOPS, loopWeights, type Shift } from '../src/audio/gearbox';
import { createMusic, musicMix } from '../src/audio/music';
import { panOf, planPass } from '../src/audio/traffic';
import type { AudioFrame } from '../src/audio/types';
import { CARS } from '../src/cars/cars';
import { WORLDS } from '../src/world/rules';

const DT = 1 / 60;

function drive(from: number, to: number, accel: number, gas: boolean, seconds: number) {
  const box = createGearbox(from);
  const shifts: Shift[] = [];
  const revs: number[] = [];
  let speed = from;
  for (let t = 0; t < seconds; t += DT) {
    const left = to - speed;
    speed += Math.sign(left) * Math.min(Math.abs(left), accel * DT);
    const shift = box.step(speed, gas, DT);
    if (shift) shifts.push(shift);
    revs.push(box.revs);
  }
  return { box, shifts, revs };
}

describe('gearbox', () => {
  test('gas shifts up through the gears and drops the revs each time', () => {
    const { shifts, revs, box } = drive(26, 92, 16, true, 5);
    expect(shifts.filter((s) => s === 'up').length).toBeGreaterThanOrEqual(3);
    expect(box.gear).toBe(GEAR_TOPS.length - 1);
    const drops = revs.filter((r, i) => i > 6 && revs[i - 6]! - r > 0.1);
    expect(drops.length).toBeGreaterThan(3);
  });

  test('pressing the gas while cruising kicks down', () => {
    const box = createGearbox(60);
    for (let i = 0; i < 60; i++) box.step(60, false, DT);
    const gear = box.gear;
    let speed = 60;
    for (let i = 0; i < 20; i++) box.step((speed += 16 * DT), true, DT);
    expect(box.gear).toBeLessThan(gear);
  });

  test('no hunting and no screaming at a steady speed', () => {
    for (let speed = 20; speed <= 100; speed += 1) for (const gas of [true, false]) {
      const { shifts, box } = drive(speed - 8, speed, 16, gas, 8);
      expect(shifts.length, `${speed} m/s gas ${gas}`).toBeLessThanOrEqual(5);
      if (speed < 80) expect(box.revs).toBeLessThan(0.85);
      let late = 0;
      for (let i = 0; i < 600; i++) if (box.step(speed, gas, DT)) late++;
      expect(late).toBe(0);
    }
  });

  test('braking shifts down, revs stay in range', () => {
    const { shifts, revs } = drive(95, 20, 38, false, 4);
    expect(shifts).toContain('down');
    expect(Math.min(...revs)).toBeGreaterThan(0.2);
    expect(Math.max(...revs)).toBeLessThanOrEqual(1.02);
    expect(cruisingGear(0)).toBe(0);
  });

  test('loops crossfade with equal power', () => {
    for (let r = 0.2; r < 1.05; r += 0.01) {
      const power = loopWeights(r).reduce((sum, w) => sum + w * w, 0);
      expect(power).toBeCloseTo(1, 6);
    }
  });
});

describe('mix', () => {
  test('a passing car is loudest exactly beside you, on its own side', () => {
    const peak = 0.7;
    const closing = 50;
    expect(planPass(-90, 3, closing, peak)).toBeNull();
    const plan = planPass(-20, 3, closing, peak)!;
    expect(plan.skip + (20 / closing) * plan.rate).toBeCloseTo(peak, 6);
    expect(planPass(-5, 3, 70, peak)!.volume).toBeGreaterThan(planPass(-5, 3, 20, peak)!.volume);
    expect(planPass(-5, 3, 0, peak)).toBeNull();
    expect(panOf(-3)).toBeLessThan(0);
    expect(panOf(3)).toBeGreaterThan(0);
  });

  test('music opens with the combo, is muffled by a crash and quieter in the menu', () => {
    expect(musicMix('play', 8).cutoff).toBeGreaterThan(musicMix('play', 0).cutoff);
    expect(musicMix('play', 50)).toEqual(musicMix('play', 8));
    expect(musicMix('crash', 8).cutoff).toBeLessThan(500);
    expect(musicMix('menu', 0).volume).toBeLessThan(musicMix('play', 0).volume);
  });

  test('the near miss note climbs with the combo', () => {
    for (let c = 1; c < 11; c++) expect(comboPitch(c + 1)).toBeGreaterThan(comboPitch(c));
    expect(comboPitch(99)).toBe(comboPitch(11));
  });
});

describe('files', () => {
  const dir = join(import.meta.dirname, '../src/audio/files');
  const has = (name: string) => existsSync(join(dir, `${name}.m4a`));

  test('every car and every world has its sound', () => {
    for (const { id } of CARS) {
      expect(id in VOICES && id in clips.engines, id).toBe(true);
      expect(has(`engine-${id}`), id).toBe(true);
    }
    for (const { id } of WORLDS) {
      expect(id in clips.music, id).toBe(true);
      expect(has(`music-${id}`), id).toBe(true);
    }
    expect(has('sfx')).toBe(true);
  });

  test('at most 5 MB', () => {
    const total = readdirSync(dir).reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
    expect(total).toBeLessThan(5_000_000);
  });
});

describe('createAudio', () => {
  class Param {
    value = 0;
    setTargetAtTime(v: number) { this.value = v; }
    setValueAtTime(v: number) { this.value = v; }
    linearRampToValueAtTime(v: number) { this.value = v; }
    cancelScheduledValues() {}
  }
  class Node extends EventTarget {
    gain = new Param();
    pan = new Param();
    frequency = new Param();
    Q = new Param();
    playbackRate = new Param();
    threshold = new Param();
    knee = new Param();
    ratio = new Param();
    attack = new Param();
    release = new Param();
    connect(next: unknown) { return next; }
    disconnect() {}
    start() { started++; }
    stop() {}
  }
  class FakeContext {
    state = 'suspended';
    currentTime = 0;
    destination = new Node();
    constructor() { contexts.push(this); }
    createGain() { return new Node(); }
    createStereoPanner() { return new Node(); }
    createBiquadFilter() { return new Node(); }
    createBufferSource() { return new Node(); }
    createDynamicsCompressor() { return new Node(); }
    decodeAudioData() { return Promise.resolve({ duration: 60 }); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  let contexts: FakeContext[] = [];
  let started = 0;
  const page = Object.assign(new EventTarget(), { hidden: false });
  const frame = (mode: AudioFrame['mode'], extra: Partial<AudioFrame> = {}): AudioFrame => ({
    mode, carId: 'huracan', speed: 60, gas: true, brake: false, combo: 2, playerX: 0,
    traffic: [{ id: 1, type: 'truck', x: 3, z: -12 }], ...extra,
  });

  beforeEach(() => {
    contexts = [];
    started = 0;
    page.hidden = false;
    const store = new Map<string, string>();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    vi.stubGlobal('document', page);
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(new ArrayBuffer(8)))));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const settle = () => vi.advanceTimersByTimeAsync(200);

  test('nothing is created or loaded before the first gesture', () => {
    const audio = createAudio();
    audio.setWorld('coast');
    audio.update(frame('menu'), DT);
    audio.crash();
    expect(contexts).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('plays, and stops the clock on pause, mute and a hidden page', async () => {
    const audio = createAudio();
    audio.setWorld('coast');
    audio.unlock();
    audio.update(frame('play'), DT);
    await settle();
    audio.update(frame('play'), DT);
    expect(started).toBeGreaterThan(10); // engine loops, music, air, truck
    const ctx = contexts[0]!;
    expect(ctx.state).toBe('running');

    audio.update(frame('paused'), 0);
    await settle();
    expect(ctx.state).toBe('suspended');
    audio.unlock();
    audio.update(frame('play'), DT);
    await settle();
    expect(ctx.state).toBe('running');

    audio.toggleMute();
    await settle();
    expect(ctx.state).toBe('suspended');
    audio.toggleMute();
    expect(ctx.state).toBe('running');

    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(ctx.state).toBe('suspended');
    expect(contexts).toHaveLength(1);
  });

  test('sound of cars and worlds that were only browsed is let go', () => {
    let loaded = false;
    const held = new Set<string>();
    const bank: Bank = {
      get(name) {
        held.add(name);
        return loaded ? { duration: 60 } as AudioBuffer : undefined;
      },
      release(name) { held.delete(name); },
    };
    const ctx = new FakeContext() as unknown as AudioContext;
    const out = new Node() as unknown as AudioNode;
    const engine = createEngine(ctx, bank, out, () => {});
    const music = createMusic(ctx, bank, out);
    for (const { id } of CARS) engine.update(frame('menu', { carId: id }), DT);
    for (const { id } of WORLDS) {
      music.setWorld(id);
      music.update('menu', 0);
    }
    expect([...held]).toEqual([`engine-${CARS.at(-1)!.id}`, `music-${WORLDS.at(-1)!.id}`]);

    // The playing track stays while another world is only looked at.
    loaded = true;
    music.update('menu', 0);
    music.setWorld('coast');
    loaded = false;
    music.update('menu', 0);
    music.setWorld('snow');
    expect(held.has('music-snow')).toBe(true);
    expect(held.has('music-coast')).toBe(false);
  });

  test('recovers when the phone interrupts the sound', async () => {
    const audio = createAudio();
    audio.unlock();
    audio.update(frame('play'), DT);
    await vi.advanceTimersByTimeAsync(1500);
    contexts[0]!.state = 'interrupted';
    audio.update(frame('play'), DT);
    expect(contexts[0]!.state).toBe('running');
  });

  test('keeps working when every file fails', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    const audio = createAudio();
    audio.setWorld('snow');
    audio.unlock();
    for (let i = 0; i < 30; i++) {
      audio.update(frame('play', { gas: i % 2 === 0 }), DT);
      audio.steer();
      audio.nearMiss(3, 1);
      audio.level(2);
      await vi.advanceTimersByTimeAsync(16);
    }
    audio.crash();
    audio.update(frame('crash'), DT);
    // One attempt per file, not one per frame.
    expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(3);
  });
});
