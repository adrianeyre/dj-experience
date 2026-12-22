# Bundled Tracks

The twelve Tracks that ship with DJ Experience, written as code and rendered to audio (ADR-0022, ADR-0035). They're original compositions, released under the repo's [MIT Licence](../LICENSE), and credited to "DJ Experience".

| Path                               | What it is                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `src/specs.ts`                     | Each Track: title, Genre, BPM, Key, seed, sections and arrangement            |
| `src/arrange.ts`, `src/compose.ts` | Patterns, chord progressions and melodies to notes                            |
| `src/instruments.ts`, `src/dsp.ts` | Drum and synth voices, filters and effects                                    |
| `src/mixdown.ts`                   | Stem balance by loudness, sidechain, sends, −10 LUFS normalising and limiting |
| `src/files.ts`                     | Output paths, licence, attribution and `checkBundledTracks()`                 |
| `src/cli.ts`                       | `pnpm tracks:render` and `pnpm tracks:check`                                  |

## Output

- `apps/web/public/tracks/<id>.opus` and `<id>.m4a`: about 2 MB each, 128 kb/s, tagged with title, artist, Genre, Key and copyright. There's also `LICENSE.txt`, a copy of the repo licence.
- `apps/web/src/app/tracks/bundled-tracks.json`: the manifest that the Track picker reads. It includes each file's size and SHA-256, the licence, the attribution, and the Beat Grid that analysis finds in each format.

## Rendering

You need `ffmpeg` with `libopus` on the PATH.

```sh
pnpm tracks:render              # every Track
pnpm tracks:render --only glasswing
pnpm tracks:check               # what CI runs: files, manifest, specs and licence agree
```

`tracks:render` and `tracks:check` fail if any encoded file's Beat Grid confidence is below 0.7, or its BPM isn't the spec's. ADR-0035 lists the rules that keep the detector confident.

Different ffmpeg builds encode slightly different bytes, and a Track's bytes are its TrackId (ADR-0018). So re-render a Track only when its composition changes.
