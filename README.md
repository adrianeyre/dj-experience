# DJ Experience

A first-person 3D DJ game in the browser: mix your own music on realistic gear in front of a crowd that reacts to how well you play.

**Live:** https://dj-experience.adrianeyre.co.uk

- Product requirements: [`docs/product-requirements-document/dj-experience.md`](docs/product-requirements-document/dj-experience.md)
- Architecture decisions: [`docs/architectural-decision-record/`](docs/architectural-decision-record/)
- Domain language: [`GLOSSARY.md`](GLOSSARY.md)
- How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md)

## Workspace

A pnpm workspace (ADR-0004). Dependencies only point one way: `web` → `game` → `audio-engine`.

| Package | Path | What it is |
| --- | --- | --- |
| `@dj-experience/audio-engine` | `packages/audio-engine` | Plain TypeScript and AudioWorklets. No React. |
| `@dj-experience/game` | `packages/game` | The deterministic game simulation. No React. |
| `@dj-experience/web` | `apps/web` | The info page (`/`) and the app SPA (`/app/`), built with Vite and React. |

Synthetic audio fixtures for tests live in [`fixtures/`](fixtures/README.md). The bundled Tracks are composed and rendered by [`tracks/`](tracks/README.md).

## Getting started

You need the Node version in [`.nvmrc`](.nvmrc) and the pnpm version in `package.json` (`packageManager`).

```sh
nvm use
pnpm install
pnpm dev          # the site at http://localhost:5173 (app at /app/)
```

## Scripts

| Command | What it does |
| --- | --- |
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

Run `pnpm --filter @dj-experience/web exec playwright install` once before `pnpm test:e2e`.

### Dev tools

Dev builds (`pnpm dev`, or `pnpm --filter @dj-experience/web build:dev-tools`) have tools that production builds leave out (ADR-0032):

- <kbd>`</kbd> toggles the **Engine Debug Panel**: the build and audio details (sample rate, latencies, Deck rates), the Phase 1 2D controls plus Beat Grid, Drops, Lead Deck, Crowd Energy and the game's Transition, Clash, Trainwreck and Dead Air tracking, with buttons that trigger each crowd reaction. The 3D Booth pauses while it's open.
- <kbd>F8</kbd> toggles the **FPS overlay**: current, average and 5th-percentile frame rate over the last 5 seconds. **Capture 60 s** records a run on the Booth and reports it against the PRD §12.6 target (also logged to the console and downloadable as JSON).
- <kbd>~</kbd> on the "Start the night" screen unlocks every Deck Model, Mixer Model, Venue and Cosmetic; press it again to lock what was locked before. It's never saved, so a reload locks them again too.

## Deployment

CI (`.github/workflows/ci.yml`) runs on every PR and push to `main` as parallel jobs, with Playwright split into shards per browser (ADR-0055), and `main` requires its `CI` check to pass. Every merge to `main` deploys to GitHub Pages (`.github/workflows/deploy.yml`) and then smoke-tests the live site.

## Licence

[MIT](LICENSE). Only permissively licensed dependencies may ship in the bundle (ADR-0001).
