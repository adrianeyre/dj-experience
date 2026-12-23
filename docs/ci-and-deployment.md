# CI and deployment

GitHub Actions checks every pull request, and deploys the site every time `main` changes. Both split their work into jobs that run at the same time ([ADR-0055](architectural-decision-record/0055-ci-runs-as-parallel-jobs-and-sharded-playwright.md)).

## On a pull request

[`ci.yml`](../.github/workflows/ci.yml) runs these jobs:

| Job | What it checks | Starts |
| --- | --- | --- |
| Lint, typecheck, fixtures, Tracks and licences | The code's style and types, that the generated audio is up to date, and that every dependency has a permissive licence | At once |
| Vitest | Every unit test | At once |
| Build | That the site builds, and that the info page ships no 3D or audio code. The other jobs use this build | At once |
| Lighthouse | That the info page scores at least 90 | After the build |
| Playwright, for each browser and shard | Every browser test, on Chromium, Firefox and WebKit | After the build |
| CI | That every job above passed. This is the one check to require in branch protection | Last |

A new push to the pull request cancels the run in progress.

## After a merge to `main`

Two workflows start together:

- [`deploy.yml`](../.github/workflows/deploy.yml) makes a [release](#releases) if there's something to release, builds the site, puts it on GitHub Pages at https://dj-experience.adrianeyre.co.uk, then runs the browser tests against the live site, split the same way.
- `ci.yml` runs again. It leaves out the browser tests that the live site gets, and keeps the ones that need the dev tools.

You can also start a deployment by hand: open **Actions → Deploy → Run workflow** on GitHub.

## Releases

[semantic-release](https://semantic-release.gitbook.io) makes the releases, in the Deploy workflow's Release job ([ADR-0062](architectural-decision-record/0062-semantic-release-makes-releases-in-the-deploy-workflow.md)). It reads the commit messages since the last release's tag, which follow [Conventional Commits](https://www.conventionalcommits.org):

| Commit | Release |
| --- | --- |
| `fix: …`, `perf: …` or a revert | Patch, such as 0.1.0 to 0.1.1 |
| `feat: …` | Minor, such as 0.1.0 to 0.2.0 |
| `feat!: …`, or a `BREAKING CHANGE:` footer | Major, such as 0.1.0 to 1.0.0 |
| `docs: …`, `ci: …`, `chore: …`, `test: …`, `refactor: …` and others | None. The site still deploys |

For a release, it adds the changes to [`CHANGELOG.md`](../CHANGELOG.md), writes the version to `apps/web/package.json` (the site's footer shows both), commits them to `main` as `chore(release): <version> [skip ci]`, tags the commit `v<version>` and makes a GitHub release. The rest of the run deploys that commit. Don't change the version or add Changelog entries by hand.

The Release job pushes to `main` with the workflow's own `GITHUB_TOKEN`. If you ever require pull requests or status checks on `main`, let that push through, or the job fails and nothing deploys.

The settings are in [`release.config.js`](../release.config.js).

## When a job fails

1. Open the failed job from the pull request's checks. The failing test and its error are marked on the changed files too.
2. For a browser test, download `playwright-report-<browser>-<shard>` from the run's page, then open it with `pnpm --filter @dj-experience/web exec playwright show-report <folder>`. It includes a trace of the retry.
3. Run that test on your computer: see [Browser tests](development.md#browser-tests).

A browser test that fails gets one retry. If it then passes, the job passes and the report calls it flaky.

If a test fails only against the live site, look for something Cloudflare changed: the domain goes through it, and it can add scripts to the pages. The pages refuse scripts from other sites ([ADR-0063](architectural-decision-record/0063-pages-allow-only-the-sites-own-scripts.md)).

## Why the browser tests draw less

GitHub's runners have no graphics card, so they draw the 3D view on the CPU. At full size and speed that takes nearly all of the machine and starves the page. The tests therefore set two switches in the browser's local storage, which players never see:

| Switch | In tests | What it does |
| --- | --- | --- |
| `dj-experience:render-scale` | `0.25` | Draws a quarter of the pixels each way, and never suggests a lower Graphics Preset, which would cover the gear |
| `dj-experience:draw-every` | `1000` | Draws one picture a second. The Booth's logic still runs every frame |

Firefox needs two more things that runners don't have. It has no WebGL without a display, so its tests run under `xvfb-run`. It never starts an `AudioContext` without a sound card, so [`.github/actions/playwright`](../.github/actions/playwright/action.yml) gives it a virtual one with PulseAudio.

## Versions

- **Node** comes from [`.nvmrc`](../.nvmrc), and **pnpm** from `packageManager` in [`package.json`](../package.json). CI and your computer use the same ones.
- Both workflows share their setup steps in [`.github/actions`](../.github/actions): one installs Node, pnpm and the packages, the other installs a browser. Downloads are cached.
