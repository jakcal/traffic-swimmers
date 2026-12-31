// Numbers on screen, popups and the game-over text.
import { el } from './dom';
import type { NearMiss, SimState } from './sim';
import { TUNE } from './sim';

const format = new Intl.NumberFormat('en');
export const number = (n: number): string => format.format(n);

export function createHud(frame: HTMLElement) {
  const popups = el('popups');
  const combo = el('combo');

  /** Touches the page only when the value has changed. */
  function field(id: string) {
    const target = el(id);
    let shown = -1;
    return (value: number) => {
      if (value === shown) return;
      shown = value;
      target.textContent = number(value);
    };
  }
  const score = field('score');
  const speedo = field('speed');
  const level = field('level');
  let comboShown = -1;
  let boosting = false;

  function popup(className: string, text: string, small: string, ms: number): HTMLElement {
    const box = document.createElement('div');
    box.className = className;
    box.textContent = text;
    if (small) {
      const line = document.createElement('small');
      line.textContent = small;
      box.append(line);
    }
    popups.append(box);
    setTimeout(() => box.remove(), ms);
    return box;
  }

  return {
    update(s: SimState, speed: number, boost: boolean) {
      score(Math.floor(s.score));
      level(s.level);
      speedo(Math.round(speed * 3.6));
      const left = Math.max(0, s.comboLeft / TUNE.comboSeconds);
      if (left !== comboShown) combo.style.transform = `scaleX(${left})`;
      comboShown = left;
      if (boost !== boosting) frame.classList.toggle('boost', boost);
      boosting = boost;
    },

    nearMiss({ points, combo: chain, side }: NearMiss) {
      const box = popup('popup', `+${points}`, chain > 1 ? `Near miss ×${chain}` : 'Near miss', 800);
      box.style.left = side < 0 ? '27%' : '73%';
    },

    banner(text: string, small = '') {
      popup('popup banner', text, small, 1800);
    },

    flash() {
      el('flash').animate([{ opacity: 0.8 }, { opacity: 0 }], 260);
    },

    gameOver(s: SimState, worldName: string, best: number, record: boolean) {
      el('final').textContent = number(Math.floor(s.score));
      el('record').textContent = record ? 'New best!' : `Best ${number(best)}`;
      const misses = `${s.nearMisses} near ${s.nearMisses === 1 ? 'miss' : 'misses'}`;
      el('stats').textContent = `Level ${s.level} · ${(s.driven / 1000).toFixed(1)} km · ${misses}`;
      el('startedIn').textContent = `Started in ${worldName}`;
    },
  };
}
