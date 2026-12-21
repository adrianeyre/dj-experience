# CI runs as parallel jobs, with Playwright sharded by browser

CI ran every check one after another in a single job: install, lint, typecheck, Vitest, the fixture, Track and licence checks, the build, Lighthouse, then Playwright on Chromium, Firefox and WebKit. The smoke test after each deploy ran the whole suite against the live site in one job too. The repo is private, so its GitHub runners have 2 vCPUs: Playwright gets one worker, and Chromium draws the 3D Booth with SwiftShader on the CPU. We want a PR's CI, and the runs after a merge to `main`, to take about 5 minutes, or as little as parallel jobs allow.

**Decision:** CI is a graph of parallel jobs, and Playwright is split into shards per browser.

- **Static checks** (lint, typecheck, fixtures, Tracks, licences), **Vitest** and the **build** start at once.
- The **build** job builds `dist` and the dev-tools `dist-dev` once and uploads both as a one-day artifact. **Lighthouse** and every **Playwright shard** download it when the build finishes, so no other job builds. `E2E_PREBUILT` tells `playwright.config.ts` to serve the downloaded `dist-dev` instead of building it again (ADR-0032 made Playwright build the site twice).
- **Playwright on a PR** is a matrix: 3 browsers × 6 shards, 18 jobs. A browser's normal and dev-tools projects share its shards. Each job reads the shard total from the matrix's size, so the shard list is the only number to change.
- **On `main`**, the specs that use the production build already run after the deploy, against the live site. CI on `main` runs only the dev-tools specs (3 browsers × 2 shards), which can't run against the live site. The **smoke test** runs the rest in 3 browsers × 6 shards. The two runs would otherwise run the same tests twice and fight over the same runners.
- Each Playwright job installs only its own browser. The browser download is cached by Playwright version. The system packages it needs are installed every time, because the cache can't hold them. Each smoke job installs before it waits for the live site, so its setup overlaps the Pages rollout.
- A last job called **CI** passes only when every other job passed, and branch protection requires that one check. Adding, renaming or splitting jobs doesn't change the required check.
- The jobs share two composite actions: `.github/actions/setup` (pnpm, Node from `.nvmrc`, `pnpm install` from the pnpm store cache) and `.github/actions/playwright` (one browser, cached).

## Timings

GitHub Actions hasn't run on this repo yet (an Actions budget blocks it), so none of these are runner figures. Measured on the dev machine (M5 Max, 18 cores, hardware GPU):

| Step | Time |
| --- | ---: |
| Lint | 0.6 s |
| Typecheck | 2.1 s |
| Vitest (36 s of CPU) | 23 s |
| Fixtures, Tracks, licences | 2.7 s |
| Build | 4.4 s |
| Playwright, Chromium only, one worker | 22.5 min |

The suite has 513 tests: 171 for each browser (137, plus 34 on the dev-tools build). In the Chromium run the production-build specs took 1,103 s and the dev-tools specs 244 s. The longest test took 37 s, and the heaviest files were `booth.spec.ts` (113 s) and `venues.spec.ts` (101 s). The run used about 1.5 s of CPU for every second, so a 2-vCPU runner drawing with SwiftShader will be several times slower again. A 2-CPU Docker container was so slow that tests hit their timeouts.

So everything but Playwright fits in about 2 minutes on a runner, mostly setup. Playwright doesn't. Each browser is probably more than an hour of runner time, 3 to 5 runner-hours a run. 6 shards per browser cuts a PR's wall-clock time by about 6 compared with one job per browser, and by about 18 compared with the old single job. 5 minutes would take roughly 25 shards per browser, about 75 jobs. GitHub runs 20 jobs at once on the Free plan, so the extra jobs would queue and save nothing. The CI and smoke shards of a merge to `main` start minutes apart, so most of each run's shards fit inside the cap.

## Consequences

- A run is as long as its slowest path: the build, then the slowest Playwright shard. To make it faster, add shards (the matrix's shard list), not reorder checks. Adding shards only helps while the jobs fit in the concurrency cap. On a plan with a higher cap (Pro: 40), or with larger runners, more shards would bring a PR close to 5 minutes.
- Re-measure on the runner once Actions runs, and set the shard lists from the real times.
- A run bills more runner minutes than before. Each shard repeats checkout, install and its browser's system packages, about 2 minutes, so a PR adds about 40 runner-minutes of setup. Wall-clock time drops, but billed minutes go up. That matters while the repo is private and Actions has a budget.
- A production-build regression that gets past a PR is first caught by the smoke test, after the deploy. That was already so: Deploy never waited for CI.
- A failed shard uploads its own report (`playwright-report-<browser>-<shard>`). There's no merged report.
- A PR shows each job as its own check. Only **CI** is required.
