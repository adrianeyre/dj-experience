# Contributing

## Where things live

- **Product requirements:** [`docs/product-requirements-document/dj-experience.md`](docs/product-requirements-document/dj-experience.md)
- **Architecture decisions:** [`docs/architectural-decision-record/`](docs/architectural-decision-record/)
- **Domain language:** [`GLOSSARY.md`](GLOSSARY.md)
- **Sound sources and licences:** [`docs/sound-sources.md`](docs/sound-sources.md)

## Local setup

See [Getting started](docs/getting-started.md) and [Development](docs/development.md). Before opening a PR, run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`. CI runs these plus Playwright, a Lighthouse run on the info page (`pnpm lighthouse`, performance at least 90), the fixture check and the licence check, and `main` requires CI to pass.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org), such as `feat: add a Venue` or `fix: keep the beat after a loop`. They decide the next version and become the Changelog, so write `feat` and `fix` subjects for players. If you squash a PR, its title is the commit message. See [Releases](docs/ci-and-deployment.md#releases).

## How work is tracked

- Each PRD phase is a **milestone**.
- Each area within a phase is an **epic** issue (label `epic`), and its work items are attached as sub-issues.
- Each work item is a vertical slice that fits in one PR, with acceptance criteria. Dependencies use GitHub's "blocked by" links.
- **Spikes** (label `spike`) are time-boxed investigations. Their acceptance criteria are exit criteria, and their outcome is recorded (in an ADR if it's a hard-to-reverse decision).
- Area labels: `area:audio-engine`, `area:game`, `area:web`, `area:lighting`, `area:venue`, `area:library`, `area:assets`, `area:infra`.

## Definition of Done

An issue is done when:

1. All its acceptance criteria are met.
2. CI is green: lint, typecheck, Vitest and Playwright (Chromium, Firefox, WebKit).
3. The change is deployed to https://dj-experience.adrianeyre.co.uk.
4. Code, UI text and tests use the terms in `GLOSSARY.md`. New domain terms are added there.
5. Any new hard-to-reverse, surprising decision that came from a real trade-off is recorded as an ADR.
