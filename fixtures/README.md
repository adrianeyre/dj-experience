# Synthetic audio fixtures

Short, script-generated audio clips with exact ground truth, for testing the Beat Grid detector, Clash detection, Drop detection and the browser suite (PRD §13).

Each fixture is a gzipped 16-bit mono WAV (`audio/<name>.wav.gz`, 22.05 kHz) with a sidecar `audio/<name>.json` holding its ground truth: BPM and tempo, first downbeat, every beat and downbeat time, offbeat sounds, sections and any Drop positions. All times are in seconds.

| Fixture | What it is |
| --- | --- |
| `constant-120`, `-124`, `-128`, `-140`, `-174` | A kick on every beat at a constant tempo, each with a different first-downbeat offset |
| `drift-120-to-126` | The tempo drifts linearly, beat by beat, from 120 to 126 BPM |
| `swing-124` | Kicks on the beat with hi-hats swung to two thirds of the beat |
| `drop-128` | 4 bars of kicks, a quiet 4-bar breakdown, then a Drop into 8 loud bars |

Every sound starts at full level on its exact sample, lasts at most 100 ms and ends in true silence, and no two sounds overlap. So a test can locate each onset to the sample.

## Using them in tests

Any package's Vitest tests can import the loader through the `#fixtures` alias:

```ts
import { loadFixture } from '#fixtures';

const { samples, sampleRate, truth, wav } = await loadFixture('constant-128');
truth.beatTimes; // [0.1, 0.56875, ...]
```

`wav` is the decompressed WAV file, ready for `decodeAudioData` in a browser test.

## One-off fixtures

To render a fixture at any tempo, first-downbeat offset and length without committing it:

```sh
pnpm fixtures:generate --bpm 132 --offset 0.4 --beats 64 --out /tmp/fixtures
pnpm fixtures:generate --bpm 120 --end-bpm 130 --swing 0.6 --out /tmp/fixtures
pnpm fixtures:generate --help
```

## Tagged fixtures

`src/tagged.ts` builds small files carrying Genre and Key tags in every format the tag reader supports: ID3v2.2, v2.3 (Latin-1, UTF-16, unsynchronised) and v2.4 (UTF-8, several values), ID3v1, Vorbis comments in Ogg Vorbis, Ogg Opus and FLAC, and ID3 in a WAV's `id3 ` chunk. They're written byte by byte from the formats' specifications, separately from the reader, and built in memory rather than committed:

```ts
import { taggedFixtures, taggedFixture } from '#fixtures';

for (const { bytes, expected } of taggedFixtures()) readTags(bytes); // expected.genre, expected.key
taggedFixture('wav-id3-tech-house').bytes; // a playable 16 s WAV tagged Tech House, A minor
```

The WAV ones are real audio, so the browser tests can load them onto a Deck.

## Changing them

Edit `src/specs.ts` (or the synthesis in `src/synth.ts`), then run `pnpm fixtures:generate` and commit the result. Generation is deterministic: regenerating unchanged specs rewrites nothing, and CI runs `pnpm fixtures:check` plus a Vitest test that compares a fresh render with the committed files. Comparisons use the decompressed audio, so a different zlib build never makes the fixtures look out of date.
