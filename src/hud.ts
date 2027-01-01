// Numbers on screen, popups and the game-over text.
import { el } from './dom';
import type { PoliceEvent } from './police/types';
import type { NearMiss, SimState, Smash } from './sim';
import { LANES, TUNE } from './sim';
import type { ChaserMark } from './view';

const LANE_NAMES = ['Far left', 'Second from left', 'Second from right', 'Far right'];
const NO_MARKS: readonly ChaserMark[] = [];

const format = new Intl.NumberFormat('en');
export const number = (n: number): string => format.format(n);

const amount = (n: number, one: string, more: string) => `${number(n)} ${n === 1 ? one : more}`;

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
  /** The same for anything else: calls `show` when the value has changed. */
  function on<T>(first: T, show: (value: T) => void) {
    let shown = first;
    return (value: T) => {
      if (value === shown) return;
      shown = value;
      show(value);
    };
  }
  const visible = (id: string) => {
    const target = el(id);
    return on<boolean>(false, (value: boolean) => { target.hidden = !value; });
  };
  const bar = (id: string) => {
    const target = el(id);
    const set = on<number>(0, (percent: number) => { target.style.transform = `scaleX(${percent / 100})`; });
    return (part: number) => set(Math.round(Math.min(1, Math.max(0, part)) * 100));
  };
  const wanted = visible('wanted');
  const starBars = ['star1', 'star2', 'star3'].map(bar);
  const bustBox = visible('bustBox');
  const bust = bar('bust');
  const nitroBox = visible('nitroBox');
  const nitro = bar('nitro');
  const laneBox = visible('lanes');
  const openLane = on<number>(-1, (open: number) => {
    for (let l = 0; l < LANES; l++) el(`lane${l}`).className = l === open ? 'open' : '';
  });
  const aimLeft = visible('aimLeft');
  const aimRight = visible('aimRight');
  const markers = ['mark1', 'mark2'].map((id) => {
    const target = el(id);
    return {
      shown: visible(id),
      move: on<number>(-1, (at: number) => { target.style.transform = `translateX(${at / 10}%)`; }),
    };
  });
  let stars = 0;
  let banner: HTMLElement | null = null;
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

  function clear() {
    for (const box of [...popups.children]) box.remove();
  }

  function showBanner(text: string, small = '') {
    banner?.remove(); // they share one place
    banner = popup('popup banner', text, small, 1800);
  }

  function updatePolice({ police }: SimState, marks: readonly ChaserMark[]) {
    stars = police.stars;
    wanted(stars > 0 || police.heat > 0.05);
    for (let i = 0; i < starBars.length; i++) {
      starBars[i]!(i < stars ? 1 : i === stars ? police.heat : 0);
    }
    bustBox(police.bust > 0.04);
    bust(police.bust);
    const block = police.roadblock;
    laneBox(block !== null && block.z < 0);
    if (block) openLane(block.openLane);

    let left = false, right = false;
    for (const c of police.chasers) {
      if (c.state !== 'aim') continue;
      if (c.side < 0) left = true;
      else right = true;
    }
    aimLeft(left);
    aimRight(right);
    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i]!, mark = marks[i];
      marker.shown(mark?.shown ?? false);
      if (mark?.shown) marker.move(Math.round((mark.x - 0.5) * 1000));
    }
  }

  return {
    /** `marks`: from the view, chasers outside the picture. */
    update(s: SimState, speed: number, boost: boolean, marks = NO_MARKS) {
      updatePolice(s, marks);
      score(Math.floor(s.score));
      nitroBox(s.unbreakable && !s.crashed);
      nitro(s.nitro / TUNE.nitroSeconds);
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

    smash({ points, x }: Smash) {
      const box = popup('popup', `+${points}`, 'Smashed', 800);
      box.style.left = x < 0 ? '30%' : '70%';
    },

    banner: showBanner,
    /** Removes banners and popups. */
    clear,

    /** Call it for every PoliceEvent. */
    police(...[name, data]: PoliceEvent) {
      if (name === 'wanted' && data > stars) showBanner('Wanted', data > 1 ? `${data} stars` : 'Shake them off');
      else if (name === 'escaped') showBanner('Escaped', `+${number(data.points)}`);
      else if (name === 'roadblock') showBanner('Roadblock', `${LANE_NAMES[data]} lane is open`);
      else if (name === 'wreck') popup('popup wreck', `+${number(data.points)}`, 'Police wrecked', 1100);
    },

    flash() {
      el('flash').animate([{ opacity: 0.8 }, { opacity: 0 }], 260);
    },

    gameOver(s: SimState, worldName: string, best: number, record: boolean) {
      clear();
      el('overTitle').textContent = s.police.bust >= 1 ? 'Busted' : 'Crashed';
      el('final').textContent = number(Math.floor(s.score));
      el('record').textContent = record ? 'New best!' : `Best ${number(best)}`;
      const misses = amount(s.nearMisses, 'near miss', 'near misses');
      el('stats').textContent = `Level ${s.level} · ${(s.driven / 1000).toFixed(1)} km · ${misses}`;
      const { wrecks, escapes } = s.police;
      const chases = [];
      if (wrecks) chases.push(amount(wrecks, 'police car wrecked', 'police cars wrecked'));
      if (escapes) chases.push(amount(escapes, 'escape', 'escapes'));
      el('chases').textContent = chases.join(' · ');
      el('chases').hidden = !chases.length;
      el('startedIn').textContent = `Started in ${worldName}`;
    },
  };
}
