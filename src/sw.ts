// Service worker: the whole game, sound included, is stored on the first visit.
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches, createHandlerBoundToURL, matchPrecache, precacheAndRoute, type PrecacheEntry,
} from 'workbox-precaching';
import { createPartialResponse } from 'workbox-range-requests';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: Window & {
  __WB_MANIFEST: (PrecacheEntry | string)[];
  skipWaiting(): Promise<void>;
};

// iOS Safari plays media only from 206 answers, which the precache route does not give.
// Must be registered before it, the first match wins.
registerRoute(
  ({ request, sameOrigin }) => sameOrigin && request.headers.has('range'),
  async ({ request }) => {
    const stored = await matchPrecache(request);
    return stored ? createPartialResponse(request, stored) : fetch(request);
  },
);
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

// Serve the first visit right away. Updates still wait for the message below.
clientsClaim();
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
