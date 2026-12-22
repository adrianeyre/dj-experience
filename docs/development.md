# Development

Set up your computer first: see [Getting started](getting-started.md).

## How the code is organised

A pnpm workspace ([ADR-0004](architectural-decision-record/0004-pnpm-workspace-engine-and-game-free-of-react.md)). Dependencies only point one way: `web` → `game` → `audio-engine`.

| Package | Path | What it is |
| --- | --- | --- |
| `@dj-experience/audio-engine` | `packages/audio-engine` | Plain TypeScript and AudioWorklets. No React. |
| `@dj-experience/game` | `packages/game` | The deterministic game simulation. No React. |
| `@dj-experience/web` | `apps/web` | The info page (`/`) and the app SPA (`/app/`), built with Vite and React. |

Synthetic audio fixtures for tests live in [`fixtures/`](../fixtures/README.md). The bundled Tracks are composed and rendered by [`tracks/`](../tracks/README.md). The 3D assets are built in [their own repo](https://github.com/adrianeyre/dj-experience-assets), and the app pins one version of them.

## Commands

Run these from the project folder.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Serves the site at http://localhost:5173, with the app at `/app/` |
| `pnpm lint` | oxlint, including the package boundary rule (ADR-0004) |
| `pnpm typecheck` | TypeScript across the workspace |
| `pnpm test` | Vitest for every package |
| `pnpm build` | Builds the site and asserts the info page ships no 3D or audio code, and the app no dev tools |
| `pnpm test:e2e` | Playwright on Chromium, Firefox and WebKit against the built site, plus the dev-tools specs against a dev build |
| `pnpm lighthouse` | Runs Lighthouse on the built info page and fails if performance, accessibility, best practices or SEO is below 90. Run `pnpm build` first |
| `pnpm check:licences` | Fails on GPL, AGPL, LGPL or other non-permissive production dependencies (ADR-0001) |
| `pnpm fixtures:generate` | Regenerates the synthetic audio fixtures |
| `pnpm fixtures:check` | Fails if the committed fixtures differ from a fresh render |
| `pnpm tracks:render` | Renders the bundled Tracks from `tracks/src`, encodes them (needs `ffmpeg`), analyses them and rewrites the manifest (ADR-0035). `--only <id>` renders one |
| `pnpm tracks:check` | Fails if the committed bundled Tracks, their manifest or their licence differ from what the specs say |
| `pnpm spike:scratch` | Renders scratches through the playhead against reference clips and prints how closely they follow (ADR-0028) |
| `pnpm spike:beat-grid` | Runs the Beat Grid detector over the fixtures (and, with `--tracks <dir>`, your own Tracks) and prints BPM, downbeat and confidence against ground truth (ADR-0034) |

## Browser tests

Install the browsers once, then build and test:

```sh
pnpm --filter @dj-experience/web exec playwright install
pnpm build
pnpm test:e2e
```

To run one file on one browser:

```sh
pnpm --filter @dj-experience/web exec playwright test booth.spec --project=chromium
```

The tests draw a small 3D view once a second, because CI draws it on the CPU. The game's own logic still runs every frame ([ADR-0055](architectural-decision-record/0055-ci-runs-as-parallel-jobs-and-sharded-playwright.md)).

## Dev tools

Dev builds (`pnpm dev`, or `pnpm --filter @dj-experience/web build:dev-tools`) have tools that production builds leave out ([ADR-0032](architectural-decision-record/0032-dev-tools-only-in-dev-builds.md)):

- <kbd>`</kbd> toggles the **Engine Debug Panel**: the build and audio details (sample rate, latencies, Deck rates), the Phase 1 2D controls plus Beat Grid, Drops, Lead Deck, Crowd Energy and the game's Transition, Clash, Trainwreck and Dead Air tracking, with buttons that trigger each crowd reaction. The 3D Booth pauses while it's open.
- <kbd>F8</kbd> toggles the **FPS overlay**: current, average and 5th-percentile frame rate over the last 5 seconds. **Capture 60 s** records a run on the Booth and reports it against the PRD §12.6 target (also logged to the console and downloadable as JSON).
- <kbd>~</kbd> on the "Start the night" screen unlocks every Deck Model, Mixer Model, Venue and Cosmetic; press it again to lock what was locked before. It's never saved, so a reload locks them again too.

## Updating the docs

[3D models](3d-models.md) and [Keyboard shortcuts](keyboard-shortcuts.md) are written from the game's data, and a test fails when they're out of date.

| Command | When to run it |
| --- | --- |
| `pnpm --filter @dj-experience/web docs:pages` | After changing gear, Venues, Club Lights, Cosmetics, Achievements or shortcuts |
| `pnpm --filter @dj-experience/web docs:images` | After changing how something looks. It takes the pictures in `docs/images/` from the running app. Add `gear`, `venues`, `cosmetics`, `props` or `screenshots` to take only those, or `hero` for the picture at the top of the README, which is in `apps/web/public/images/`. After `hero`, run `brand:render` to put it on the share card |

See [Contributing](../CONTRIBUTING.md) for how work is tracked, and [CI and deployment](ci-and-deployment.md) for what runs on a pull request.
