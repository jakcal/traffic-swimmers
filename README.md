# Traffic Swimmers

Vertical, one-thumb traffic racer for the browser. Three.js and TypeScript, no game engine.
It installs to the home screen and works offline after the first visit.

Swipe to change lanes, hold to accelerate, swipe down and hold to brake.
On a keyboard: arrow keys or WASD, space for gas, escape to pause.

Every three levels lead into a new world. Once reached, a run can start there.

```
bun install
bun run dev        # also reachable from a phone on the same network
bun run test
bun run build      # typecheck, then a static site in dist/
bun run preview
```

`dist/` works from any static host, also in a subfolder. Offline play and installing need HTTPS (or localhost).

- `src/game.ts`: modes, main loop and wiring
- `src/menu.ts`, `src/hud.ts`, `src/notices.ts`, `src/input.ts`: screens and controls
- `src/view.ts`, `src/traffic.ts`, `src/cameras.ts`, `src/quality.ts`: rendering
- `src/progress.ts`: reached worlds and best scores, kept on the device
- `src/sim.ts`: game rules, no DOM or rendering
- `src/cars`: car stats and models
- `src/world`: worlds, road and scenery
- `src/audio`: sound
- `src/pwa.ts`, `src/sw.ts`: install, updates and offline
- `public/icons/icon.svg`: source of the PNG icons next to it
- `public/licenses.txt`: licences of the libraries in the build

Fan project. Car names belong to their owners, who are not affiliated with it.
