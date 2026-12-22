# Dev tools only in dev builds, removed at build time

The Engine Debug Panel (the Phase 1 2D UI, PRD §13) and the FPS overlay (PRD §12.6) are dev-only. A build-time constant, `DJ_DEV_TOOLS`, is true for `vite` and `vite build --mode development` and false for the production build. The app imports the tools lazily behind it, so the production bundle never contains them. `scripts/check-dev-tools-bundle.ts` runs after every production build and fails if any module from `apps/web/src/app/dev/` or any of their text is in the output. In dev builds, the backquote key toggles the Engine Debug Panel and F8 the FPS overlay. The 3D Booth stops rendering while the panel is open, so tuning and 3D-free tests don't pay for the scene.

Playwright builds both versions. Most specs run against the production build, as before. `*.devtools.spec.ts` specs, which drive the Engine Debug Panel, run against a dev build (`dist-dev`, served on port 4174) in their own projects, and are skipped when testing the deployed site.

## Consequences

- Playwright builds the site twice, which makes CI slower.
- The Phase 1 browser tests that drive the 2D UI keep working, now against the dev build.
- A production check proves the tools are gone. It catches a stray static import, but it relies on their folder and a few strings, so new dev tools belong in that folder.

## Considered Options

- **Dev tools behind a URL flag in production**: rejected. The issues require them to be excluded from production builds, and shipping them would add weight and a confusing UI for players.
- **Playwright against the Vite dev server**: rejected because it serves unbundled modules and the worklet differently from the deployed site, so tests could pass on code that doesn't ship.
