import type { AudioFrame } from './types';
import { loopSource, sfxClip, type Bank, type SfxName } from './bank';

const TRAFFIC_SPEED = 20; // m/s
const HEARD = 45; // metres, for the truck rumble

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** -1 left, 1 right. Never fully on one side, that is unpleasant on headphones. */
export const panOf = (dx: number): number => clamp(dx / 4.5, -0.85, 0.85);

const PASSES: Record<'car' | 'truck', { names: SfxName[]; peak: number; volume: number }> = {
  car: { names: ['carPass0', 'carPass1'], peak: 0.7, volume: 0.75 },
  truck: { names: ['truckPass0', 'truckPass1'], peak: 1, volume: 0.95 },
};

/** When and how loud to play a passing sound, or null if it is not time yet. */
export function planPass(z: number, dx: number, closing: number, peak: number) {
  if (closing < 4 || z >= 0) return null;
  const pace = clamp(closing / 70, 0, 1);
  const rate = 0.75 + 0.65 * pace;
  const lead = peak - (-z / closing) * rate; // seconds of the clip to skip so its peak falls at z = 0
  if (lead < 0) return null;
  return { rate, skip: lead, volume: (0.15 + 0.85 * pace) / (1 + (dx / 4) ** 2) };
}

export interface TrafficSound {
  update(frame: AudioFrame): void;
  silence(): void;
}

export function createTraffic(ctx: AudioContext, bank: Bank, out: AudioNode): TrafficSound {
  const heard = new Set<number>();
  const live = new Map<number, { pan: StereoPannerNode; gain: GainNode }>();
  let rumble: { pan: StereoPannerNode; gain: GainNode } | null = null;

  function pass(id: number, buffer: AudioBuffer, type: 'car' | 'truck', plan: NonNullable<ReturnType<typeof planPass>>, dx: number) {
    const { names, volume } = PASSES[type];
    const [start, length] = sfxClip(names[id % names.length]!);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = plan.rate * (0.94 + Math.random() * 0.12);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(plan.volume * volume, ctx.currentTime, 0.02);
    const pan = ctx.createStereoPanner();
    pan.pan.value = panOf(dx);
    source.connect(gain).connect(pan).connect(out);
    source.start(0, start + plan.skip, length - plan.skip);
    live.set(id, { pan, gain });
    source.addEventListener('ended', () => {
      pan.disconnect();
      live.delete(id);
    });
  }

  function startRumble(buffer: AudioBuffer) {
    const source = loopSource(ctx, buffer, sfxClip('truckIdle'));
    source.playbackRate.value = 1.25;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    source.connect(gain).connect(pan).connect(out);
    source.start(0, source.loopStart);
    return { pan, gain };
  }

  function silence() {
    const t = ctx.currentTime;
    for (const { gain } of live.values()) gain.gain.setTargetAtTime(0, t, 0.08);
    rumble?.gain.gain.setTargetAtTime(0, t, 0.1);
    heard.clear();
  }

  return {
    silence,
    update(frame) {
      const buffer = bank.get('sfx');
      if (!buffer) return;
      const t = ctx.currentTime;
      const closing = frame.speed - TRAFFIC_SPEED;
      let near = HEARD;
      let nearDx = 0;
      for (const car of frame.traffic) {
        const dx = car.x - frame.playerX;
        const type = car.type === 'truck' ? 'truck' : 'car';
        const distance = Math.hypot(dx, car.z);
        if (type === 'truck' && distance < near) {
          near = distance;
          nearDx = dx;
        }
        live.get(car.id)?.pan.pan.setTargetAtTime(panOf(dx), t, 0.05);
        if (car.z >= 0) {
          heard.delete(car.id); // behind the player, it cannot pass again
          continue;
        }
        if (heard.has(car.id)) continue;
        const plan = planPass(car.z, dx, closing, PASSES[type].peak);
        if (!plan) continue;
        heard.add(car.id);
        pass(car.id, buffer, type, plan, dx);
      }

      rumble ??= startRumble(buffer);
      rumble.gain.gain.setTargetAtTime(0.5 * (1 - near / HEARD) ** 2, t, 0.1);
      rumble.pan.pan.setTargetAtTime(panOf(nearDx), t, 0.1);
    },
  };
}
