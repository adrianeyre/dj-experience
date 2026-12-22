# pnpm workspace with engine and game packages free of React

The code is a pnpm workspace with three packages: `packages/audio-engine` (plain TypeScript and AudioWorklets), `packages/game` (the simulation for Crowd Energy, Clash/Trainwreck tracking, Score, Requests and random events) and `apps/web` (React, React Three Fiber, the info page). Neither the engine nor the game may depend on React or the render loop. Putting them in separate packages makes that separation physical rather than relying on a lint rule. It also lets the engine run headless for the Phase 1 2D prototype and in tests.

## Considered Options

- Single Vite app with `src/engine`, `src/game` and `src/ui`, plus a lint rule banning React imports: rejected because lint rules are easy to wear down over time, and package boundaries also make the dependency direction (web → game → engine) explicit.
