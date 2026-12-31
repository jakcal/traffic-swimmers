import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { comboPitch, createAudio } from '../src/audio';
import clips from '../src/audio/clips.json';
import type { Bank } from '../src/audio/bank';
import { createEngine, VOICES } from '../src/audio/engine';
import { createGearbox, cruisingGear, GEAR_TOPS, loopWeights, type Shift } from '../src/audio/gearbox';
import { createMusic, musicMix, tensionRate } from '../src/audio/music';
import { createSirens, ramLanded, sirenMix } from '../src/audio/sirens';
import { panOf, planPass } from '../src/audio/traffic';
import type { AudioFrame } from '../src/audio/types';
import { CARS } from '../src/cars/cars';
import type { Chaser, PoliceState } from '../src/police/types';
import { WORLDS } from '../src/world/rules';

const DT = 1 / 60;
const calm: PoliceState = { stars: 0, heat: 0, bust: 0, chasers: [], roadblock: null, wrecks: 0, escapes: 0 };
const chaser = (extra: Partial<Chaser> = {}): Chaser => ({ id: 1, x: 0, z: 8, lane: 1, state: 'chase', side: 0, ...extra });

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

  test('a siren is louder when near and higher when it comes closer', () => {
    expect(sirenMix(0, 6, 0).volume).toBeGreaterThan(3 * sirenMix(0, 35, 0).volume);
    expect(sirenMix(0, 80, 0).volume).toBe(0);
    expect(sirenMix(0, 6, 10).rate).toBeGreaterThan(1);
    expect(sirenMix(0, 6, -10).rate).toBeLessThan(1);
    expect(sirenMix(0, 6, 500).rate).toBeLessThan(1.2);
  });

  test('only a ram that ends in contact counts as a hit', () => {
    expect(ramLanded('ram', chaser({ x: 1.9, z: 2 }), 0)).toBe(true);
    expect(ramLanded('ram', chaser({ x: 1.9, z: 2, state: 'ram' }), 0)).toBe(false);
    expect(ramLanded('ram', chaser({ x: 3.1, z: 2 }), 0)).toBe(false);
    expect(ramLanded('ram', chaser({ x: 1.9, z: 2, state: 'wrecked' }), 0)).toBe(false);
    expect(ramLanded('aim', chaser({ x: 1.9, z: 2 }), 0)).toBe(false);
  });

  test('being wanted lifts the music, and its beat fits every world', () => {
    expect(musicMix('play', 0, 3).volume).toBeGreaterThan(musicMix('play', 0, 0).volume);
    expect(musicMix('play', 8, 1)).toEqual(musicMix('play', 8, 0));
    for (const { id } of WORLDS) {
      const bars = (clips.music[id][1]! * tensionRate(id)) / clips.sfx.tension[1]!;
      expect(bars, id).toBeCloseTo(clips.bars[id], 6);
    }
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
    buffer: { name: string } | null = null;
    live = false;
    stopAt = Infinity;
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
    start() {
      started++;
      this.live = true;
      sources.push(this);
    }
    stop(at: number) { this.stopAt = at; }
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
    decodeAudioData(data: ArrayBuffer) { return Promise.resolve({ duration: 60, name: new TextDecoder().decode(data) }); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  let contexts: FakeContext[] = [];
  let started = 0;
  let sources: Node[] = [];
  const newPage = () => Object.assign(new EventTarget(), { hidden: false });
  let page = newPage();
  const frame = (mode: AudioFrame['mode'], extra: Partial<AudioFrame> = {}): AudioFrame => ({
    mode, carId: 'huracan', speed: 60, gas: true, brake: false, combo: 2, playerX: 0,
    traffic: [{ id: 1, type: 'truck', x: 3, z: -12 }], police: calm, ...extra,
  });

  beforeEach(() => {
    contexts = [];
    started = 0;
    sources = [];
    page = newPage();
    const store = new Map<string, string>();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    vi.stubGlobal('document', page);
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(new Response(url.match(/([\w-]+)\.m4a/)![1]!))));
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

  describe('music of the city', () => {
    /** Runs the game for a while, and the audio clock with it when it is on. */
    async function run(audio: ReturnType<typeof createAudio>, seconds: number, mode: AudioFrame['mode'] = 'play') {
      for (let t = 0; t < seconds; t += 0.05) {
        audio.update(frame(mode), 0.05);
        await vi.advanceTimersByTimeAsync(50);
        const ctx = contexts[0];
        if (ctx?.state !== 'running') continue;
        ctx.currentTime += 0.05;
        for (const s of sources) if (s.live && s.stopAt <= ctx.currentTime) {
          s.live = false;
          s.dispatchEvent(new Event('ended'));
        }
      }
    }
    const heard = () => sources.filter((s) => s.live && s.stopAt === Infinity && s.buffer!.name.startsWith('music-')).map((s) => s.buffer!.name);

    test('plays when a run starts there', async () => {
      const audio = createAudio();
      audio.setWorld('city');
      audio.unlock();
      await run(audio, 1);
      expect(heard()).toEqual(['music-city']);
    });

    test('takes over from the coast, and stays after pause and mute', async () => {
      const audio = createAudio();
      audio.setWorld('coast');
      audio.unlock();
      await run(audio, 1);
      audio.setWorld('city');
      await run(audio, 1);
      await run(audio, 1, 'paused');
      expect(contexts[0]!.state).toBe('suspended');
      audio.unlock();
      await run(audio, 6);
      expect(heard()).toEqual(['music-city']);
      expect(sources.filter((s) => s.live && s.buffer!.name === 'music-coast')).toHaveLength(0);

      audio.toggleMute();
      await run(audio, 1);
      audio.toggleMute();
      await run(audio, 1);
      expect(heard()).toEqual(['music-city']);
    });

    test('plays when the sound was off on the way in', async () => {
      const audio = createAudio();
      audio.toggleMute();
      audio.setWorld('coast');
      audio.unlock();
      await run(audio, 1);
      audio.setWorld('city');
      await run(audio, 1);
      audio.toggleMute();
      await run(audio, 1);
      expect(heard()).toEqual(['music-city']);
    });

    test.each([0, 0.05, 0.5, 2, 5])('plays after worlds that change every %s s', async (gap) => {
      const audio = createAudio();
      audio.setWorld('coast');
      audio.unlock();
      await run(audio, 1);
      for (const id of ['city', 'coast', 'city', 'desert', 'city'] as const) {
        audio.setWorld(id);
        await run(audio, gap);
      }
      await run(audio, 10);
      expect(heard()).toEqual(['music-city']);
    });

    test('plays once the connection is back', async () => {
      const online = vi.mocked(fetch).getMockImplementation()!;
      const audio = createAudio();
      audio.setWorld('coast');
      audio.unlock();
      await run(audio, 1);
      vi.mocked(fetch).mockImplementation(() => Promise.reject(new Error('offline')));
      audio.setWorld('city');
      await run(audio, 3);
      expect(heard()).toEqual(['music-coast']);
      vi.mocked(fetch).mockImplementation(online);
      await run(audio, 10);
      expect(heard()).toEqual(['music-city']);
    });
  });

  test('every chaser has its own siren, which stops with it', () => {
    const ctx = new FakeContext();
    const out = new Node() as unknown as AudioNode;
    const bank: Bank = { get: () => ({ duration: 60 }) as AudioBuffer, release() {} };
    const onRam = vi.fn();
    const sirens = createSirens(ctx as unknown as AudioContext, bank, out, onRam);
    const step = (...chasers: Chaser[]) => sirens.update(frame('play', { police: { ...calm, stars: 2, chasers } }), DT);
    const live = () => sources.filter((s) => s.stopAt === Infinity);

    step(chaser(), chaser({ id: 2, z: 20 }));
    step(chaser(), chaser({ id: 2, z: 20 }));
    expect(live()).toHaveLength(4); // wail and yelp for each
    expect(live()[0]!.playbackRate.value).not.toBeCloseTo(live()[2]!.playbackRate.value, 2);

    step(chaser({ state: 'ram', x: 2.4, z: 2 }));
    expect(live()).toHaveLength(2);
    expect(onRam).not.toHaveBeenCalled();
    step(chaser({ x: 1.9, z: 2 }));
    step(chaser({ x: 1.9, z: 2 }));
    expect(onRam).toHaveBeenCalledTimes(1);

    sirens.silence();
    expect(live()).toHaveLength(0);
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
      audio.wanted(1);
      audio.roadblock(-1);
      audio.wreck(3, 5);
      audio.escaped();
      audio.busted();
      audio.scrape(1);
      await vi.advanceTimersByTimeAsync(16);
    }
    audio.crash();
    audio.update(frame('crash'), DT);
    // One attempt per file, not one per frame.
    expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(3);
  });
});
