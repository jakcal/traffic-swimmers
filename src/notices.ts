// Small lines on the menu and game-over screens: update, install, offline.
import { el } from './dom';
import { applyUpdate, onInstallOption, onOfflineReady, onUpdateReady, promptInstall } from './pwa';

export function createNotices() {
  const box = el('notices');
  const update = el('update');
  const install = el('install');
  const iosHint = el('iosHint');
  const offline = el('offline');

  onUpdateReady(() => { update.hidden = false; });
  update.addEventListener('click', () => {
    update.textContent = 'Updating…';
    applyUpdate();
  });

  onInstallOption((option) => {
    install.hidden = option !== 'prompt';
    iosHint.hidden = option !== 'ios';
  });
  install.addEventListener('click', () => void promptInstall());

  let stored = false; // just now, on this visit
  function showOffline() {
    offline.hidden = navigator.onLine && !stored;
    offline.textContent = navigator.onLine ? 'Saved for offline play' : 'Offline';
  }
  onOfflineReady(() => {
    stored = true;
    showOffline();
  });
  addEventListener('online', showOffline);
  addEventListener('offline', showOffline);
  showOffline();

  return {
    showIn(mode: 'menu' | 'over') {
      el(mode === 'menu' ? 'menuNotices' : 'overNotices').append(box);
    },
  };
}
