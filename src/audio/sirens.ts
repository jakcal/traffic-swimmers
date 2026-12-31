// One siren per chaser, and the hit when a ram ends on the player.
import type { Chaser, PoliceState } from '../police/types';
import { loopSource, sfxClip, type Bank } from './bank';
import { panOf } from './traffic';
import type { AudioFrame } from './types';

const HEARD = 60; // metres
const TIRED = 0.5; // share of the volume that is left in a long chase
const TIRE_SECONDS = 5;
/** Two sirens never run in step: other pitch, other tempo, other start. */
const TUNING = [{ rate: 1, start: 0 }, { rate: 0.91, start: 0.45 }] as const;

/** Volume by distance, and pitch by how fast it comes closer (m/s). */
export function sirenMix(x: number, z: number, approach: number): { volume: number; rate: number; cutoff: number } {
  const near = Math.max(0, 1 - Math.hypot(x, z) / HEARD);
  return {
    volume: 1.05 * near ** 1.5,
    // More than physics gives, so it can be heard at these speeds.
    rate: 1 + Math.max(-0.12, Math.min(0.12, approach / 120)),
    cutoff: 700 + 2600 * near,
  };
}

/** A ram that ends while the two cars touch has hit. */
export function ramLanded(before: Chaser['state'] | undefined, chaser: Chaser, playerX: number): boolean {
  return before === 'ram' && chaser.state === 'chase' && Math.abs(chaser.x - playerX) < 2.3 && Math.abs(chaser.z) < 5;
}

interface Voice {
  slot: number;
  state: Chaser['state'];
  distance: number;
  approach: number;
  out: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  wail: { source: AudioBufferSourceNode; gain: GainNode };
  yelp: { source: AudioBufferSourceNode; gain: GainNode };
}

export interface Sirens {
  update(frame: AudioFrame, dt: number): void;
  silence(): void;
}

export function createSirens(ctx: AudioContext, bank: Bank, out: AudioNode, onRam: (pan: number) => void): Sirens {
  const voices = new Map<number, Voice>();
  let fresh = 1; // drops to 0 while nothing new happens
  let stars = 0;

  function start(buffer: AudioBuffer, chaser: Chaser, distance: number): Voice {
    const slot = [...voices.values()].some((v) => v.slot === 0) ? 1 : 0;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const pan = ctx.createStereoPanner();
    filter.connect(gain).connect(pan).connect(out);
    const make = (name: 'siren' | 'yelp') => {
      const clip = sfxClip(name);
      const source = loopSource(ctx, buffer, clip);
      const level = ctx.createGain();
      level.gain.value = 0;
      source.connect(level).connect(filter);
      source.start(0, clip[0] + clip[1] * TUNING[slot]!.start);
      return { source, gain: level };
    };
    return { slot, state: chaser.state, distance, approach: 0, out: gain, pan, filter, wail: make('siren'), yelp: make('yelp') };
  }

  function stop(id: number, voice: Voice) {
    const t = ctx.currentTime;
    voice.out.gain.setTargetAtTime(0, t, 0.08);
    voice.wail.source.stop(t + 0.5);
    voice.yelp.source.stop(t + 0.5);
    voice.wail.source.addEventListener('ended', () => voice.pan.disconnect());
    voices.delete(id);
  }

  function move(voice: Voice, chaser: Chaser, x: number, dt: number) {
    const t = ctx.currentTime;
    const distance = Math.hypot(x, chaser.z);
    if (dt > 0) voice.approach += ((voice.distance - distance) / dt - voice.approach) * (1 - Math.exp(-dt / 0.2));
    voice.distance = distance;
    voice.state = chaser.state;
    const mix = sirenMix(x, chaser.z, voice.approach);
    const wrecked = chaser.state === 'wrecked';
    const attack = chaser.state === 'aim' || chaser.state === 'ram';
    const volume = wrecked ? 0 : mix.volume * (attack ? 1 : TIRED + (1 - TIRED) * fresh);
    voice.out.gain.setTargetAtTime(volume, t, wrecked ? 0.35 : 0.1);
    voice.filter.frequency.setTargetAtTime(mix.cutoff, t, 0.1);
    voice.pan.pan.setTargetAtTime(panOf(x), t, 0.06);
    voice.wail.gain.gain.setTargetAtTime(attack ? 0 : 1, t, 0.03);
    voice.yelp.gain.gain.setTargetAtTime(attack ? 0.7 : 0, t, 0.03);
    // A wrecked siren runs down.
    const rate = (wrecked ? 0.35 : mix.rate) * TUNING[voice.slot]!.rate;
    for (const { source } of [voice.wail, voice.yelp]) source.playbackRate.setTargetAtTime(rate, t, wrecked ? 0.4 : 0.08);
  }

  function silence() {
    for (const [id, voice] of voices) stop(id, voice);
    fresh = 1;
    stars = 0;
  }

  function renew(police: PoliceState, dt: number) {
    if (police.stars > stars) fresh = 1;
    stars = police.stars;
    fresh = Math.max(police.bust, fresh * Math.exp(-dt / TIRE_SECONDS));
  }

  return {
    silence,
    update({ police, playerX }, dt) {
      renew(police, dt);
      const buffer = bank.get('sfx');
      if (!buffer) return;
      for (const [id, voice] of voices) if (!police.chasers.some((c) => c.id === id)) stop(id, voice);
      for (const chaser of police.chasers) {
        const x = chaser.x - playerX;
        let voice = voices.get(chaser.id);
        if (!voice) voices.set(chaser.id, (voice = start(buffer, chaser, Math.hypot(x, chaser.z))));
        if (ramLanded(voice.state, chaser, playerX)) onRam(panOf(x));
        move(voice, chaser, x, dt);
      }
    },
  };
}
