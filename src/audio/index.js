// Synthesised sound: no audio files. Call unlock() from a user gesture.
/** @returns {import('./types').GameAudio} */
export function createAudio() {
  let ctx, master, engine, noise;
  let muted = localStorage.getItem('muted') === '1';

  function unlock() {
    if (ctx) return ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.connect(gain).connect(master);
    const oscs = [['sawtooth', 1], ['square', 0.5]].map(([type, ratio]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.connect(filter);
      o.start();
      return { o, ratio };
    });
    engine = { gain, filter, oscs };
  }

  function update({ mode, speed, gas }) {
    if (!engine) return;
    const on = mode === 'play';
    const t = ctx.currentTime;
    const gear = (speed % 16) / 16; // pitch climbs, then drops at each "shift"
    const hz = 62 + gear * 55 + speed * 0.9;
    for (const { o, ratio } of engine.oscs) o.frequency.setTargetAtTime(hz * ratio, t, 0.05);
    engine.filter.frequency.setTargetAtTime(gas ? 1100 : 480, t, 0.1);
    engine.gain.gain.setTargetAtTime(on ? (gas ? 0.17 : 0.1) : 0, t, 0.08);
  }

  function burst({ from, to, time, level, type = 'bandpass' }) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + time);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + time);
  }

  function blip(hz) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.2);
  }

  return {
    unlock,
    update,
    setWorld() {},
    steer: () => burst({ from: 1800, to: 900, time: 0.12, level: 0.12 }),
    nearMiss(combo) {
      burst({ from: 2600, to: 350, time: 0.35, level: 0.7 });
      blip(440 * 2 ** (Math.min(combo, 10) / 6));
    },
    level() {
      blip(660);
      setTimeout(() => blip(990), 110);
    },
    crash() {
      burst({ from: 3500, to: 90, time: 0.9, level: 1.6, type: 'lowpass' });
    },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('muted', muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 0.5;
    },
  };
}
