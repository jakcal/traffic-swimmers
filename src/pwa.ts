// Install, updates, offline and keeping the screen on. Importing this file registers the service worker.
import { registerSW } from 'virtual:pwa-register';

// ---------- updates ----------
let updateReady = false;
let replaced = false; // another tab already switched to the new version
let applying = false;
let updateListener: (() => void) | undefined;
let stored = false;
let storedListener: (() => void) | undefined;
let lastCheck = Date.now();

const activateUpdate = registerSW({
  onNeedRefresh() {
    updateReady = true;
    updateListener?.();
  },
  onOfflineReady() {
    stored = true;
    storedListener?.();
  },
  // Never reload on our own: this tab may be in the middle of a run.
  onNeedReload() {
    replaced = true;
    if (applying) location.reload();
  },
  onRegisteredSW(_url, registration) {
    // An installed app can stay open for days, so look again when it comes back.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - lastCheck < 3_600_000) return;
      lastCheck = Date.now();
      registration?.update().catch(() => {}); // offline
    });
  },
});

/** Calls back once a new version is stored and waiting, at once if it already is. */
export function onUpdateReady(cb: () => void): void {
  updateListener = cb;
  if (updateReady) cb();
}

/** Calls back once the whole game is stored on this device, on the first visit only. */
export function onOfflineReady(cb: () => void): void {
  storedListener = cb;
  if (stored) cb();
}

/** Switches to the new version and reloads the page. Call from the menu or game-over screen only. */
export function applyUpdate(): void {
  if (!updateReady) return;
  applying = true;
  if (replaced) location.reload();
  else void activateUpdate();
}

// ---------- install ----------
/** 'prompt': call promptInstall(). 'ios': tell the player to use Share > Add to Home Screen. */
export type InstallOption = 'prompt' | 'ios' | null;

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installEvent: BeforeInstallPromptEvent | null = null;
let installListener: ((option: InstallOption) => void) | undefined;

/** Running from the home screen instead of a browser tab. */
export const isInstalled: boolean =
  matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const ua = navigator.userAgent;
// iPads pretend to be Macs. Browsers inside other apps lack "Safari/" and cannot install.
const isIos =
  (/iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)) &&
  ua.includes('Safari/');

function installOption(): InstallOption {
  if (isInstalled) return null;
  if (installEvent) return 'prompt';
  return isIos ? 'ios' : null;
}

/** Calls back now and whenever the way to install changes. null = show nothing. */
export function onInstallOption(cb: (option: InstallOption) => void): void {
  installListener = cb;
  cb(installOption());
}

/** Opens the browser's install dialog. Must run inside a tap. Resolves to true if accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = installEvent;
  if (!event) return false;
  setInstallEvent(null); // works only once
  await event.prompt();
  return (await event.userChoice).outcome === 'accepted';
}

function setInstallEvent(event: BeforeInstallPromptEvent | null): void {
  installEvent = event;
  installListener?.(installOption());
}

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // no browser banner over the game
  setInstallEvent(e as BeforeInstallPromptEvent);
});
addEventListener('appinstalled', () => setInstallEvent(null));

// ---------- screen ----------
let wantAwake = false;
let requesting = false;
let wakeLock: WakeLockSentinel | null = null;

/** Keeps the screen on while true, also after the app was in the background. */
export function keepAwake(on: boolean): void {
  wantAwake = on;
  void syncWakeLock();
}

async function syncWakeLock(): Promise<void> {
  if (!wantAwake) {
    const lock = wakeLock;
    wakeLock = null;
    await lock?.release();
    return;
  }
  if (requesting || document.hidden || (wakeLock && !wakeLock.released) || !navigator.wakeLock) return;
  requesting = true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    return; // refused, for example on low battery
  } finally {
    requesting = false;
  }
  if (!wantAwake) await syncWakeLock();
}
// The browser drops the lock whenever the page is hidden.
document.addEventListener('visibilitychange', () => void syncWakeLock());
