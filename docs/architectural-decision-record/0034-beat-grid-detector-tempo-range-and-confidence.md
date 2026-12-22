# Beat Grid detector: 90–180 BPM, consensus phase and segment confidence

Outcome of the Beat Grid accuracy spike (#30), refining ADR-0009. The detector (`packages/audio-engine/src/analysis/detector.ts`) works on a mono mixdown decimated to about 22 kHz:

1. An onset envelope in two bands: low (kick and bass, two one-pole low-passes at 200 Hz, energy over 20 ms) and high (hats and claps, the signal minus a 1.5 kHz low-pass). Each band is the rise in log energy, normalised.
2. Tempo by autocorrelation over **90 to 180 BPM** (180 excluded), scoring the beat, two-beat and bar lags equally. Weighting the bar as much as the beat stops drum & bass, whose kicks fall 1.5 beats apart, reading as two-thirds of its tempo. The range puts half-time and double-time readings in the octave dance music is counted in (drum & bass at 170–176, not 85–88).
3. The tempo is refined by folding the envelope at nearby periods, then each beat's attack is found as the start of the steepest low-band rise near the predicted beat.
4. The grid is the **consensus fit**: the tempo and phase that put the most attacks within ±12 ms of a beat, snapped to a whole BPM when that keeps almost all of them. Least squares let stray attacks (a bass note, an off-beat snare) drag the phase.
5. The downbeat is the beat with the strongest accent and bass change across bars, defaulting to the first strong beat.
6. **Confidence** is the share of 16-beat segments whose own densest attack cluster sits within ±12 ms of the grid (weighted by attacks), times a straightness factor for the high band (how much of it falls on straight 16ths), times coverage (enough beats found). A drifting tempo fails segment agreement; swing fails straightness. Below 0.5 the UI asks the player to check the Beat Grid.

Run it with `pnpm spike:beat-grid` (add `--tracks <dir>` for your own Tracks: 22.05 kHz mono WAVs with a `truth.json` array of `{ file, bpm, firstDownbeatSeconds? }`; add `--plots <dir>` for PNGs of each Track's first bars with the grid drawn on).

## Measurements

Synthetic fixtures (`fixtures/`):

| Fixtures | Result |
| --- | --- |
| Constant tempo (120, 124, 128, 140, 174, Drop 128) | BPM within ±0.1 on 6/6, first downbeat within ±10 ms on 6/6 (0.2 ms), confidence 1.00 |
| Drift 120 → 126 | Confidence 0.14 |
| Swing 124 | Confidence 0.20 |

34 Creative Commons dance Tracks (house, tech house, techno, EDM, drum & bass; 120 to 176 BPM). Truth is the BPM the publisher states, not a hand-checked grid:

| Measure | Result | Target |
| --- | --- | --- |
| BPM within ±0.1 | 32/34 (94%) | ≥90% |
| Half or double tempo | 0 | |
| Confidence ≥ 0.5 | 21/34 | |
| First downbeat within ±10 ms | Not hand-checked | ≥80% |

The two misses: a Track with sparse kicks read as 168 instead of 126 (with confidence 0.00, so the player is told to check it), and a Track labelled 127 that the detector reads as 126 (forcing 127 refines back to 126 with 91% of attacks on the grid, so the label is probably wrong).

Runtime for a 6-minute 48 kHz stereo Track on an M5 Max: 52 ms to mix down on the main thread, 285 ms of analysis in the Worker. Target: under 3 s.

## Considered Options

- **40 to 300 BPM**: lets every Track read in its true octave, but half and double tempo errors become the most common failure. Tap Tempo, halve and double cover Tracks outside 90–180.
- **Least-squares phase fit**: stray attacks pull the phase several milliseconds off.
- **Confidence as the share of attacks on the grid**: penalised Tracks for off-beat percussion even when their grid was right (most real Tracks scored under 0.5).

## Consequences

- Real Tracks with sparse or broken beats get low confidence, and the player fixes them with Tap Tempo, grid shift, Downbeat here, and halve or double.
- Downbeat accuracy on real Tracks hasn't been checked by a person yet. The spike script checks it as soon as `truth.json` includes `firstDownbeatSeconds`, and the plots show the grid over each Track's first bars.
- Tracks below 90 or at 180 BPM and above read at double or half tempo until the player halves or doubles them.
