# Bundled Tracks are original compositions rendered in the repo

The bundled Tracks (ADR-0022) are twelve original two-minute compositions, one or two for each Genre, written as code in `tracks/src` and rendered by `pnpm tracks:render`. They're released under the repo's MIT Licence, and the app credits them in the Track picker. We don't source third-party royalty-free music.

The renderer encodes each Track twice, as Opus (Ogg) and as AAC (MP4), both at about 128 kb/s. Each file is about 2 MB, about 24 MB per format. The files live in `apps/web/public/tracks/`, alongside a copy of the licence (`LICENSE.txt`). A generated manifest (`apps/web/src/app/tracks/bundled-tracks.json`) records, for each Track:

- title, artist, Genre, Key, BPM and length;
- for each file: its size and SHA-256;
- its licence and attribution;
- the Beat Grid the detector finds in each encoded file.

The app downloads a Track only when the player chooses it. It picks Opus where the browser reports `probably` for it, and AAC otherwise. `pnpm tracks:check` runs in CI and fails if the files, the manifest, the specs or the licence disagree.

The committed files are the source of truth for each Track's bytes, and so for its TrackId (ADR-0018). A different ffmpeg build would encode slightly different bytes, so a Track's files are re-rendered only when its composition changes.

## Writing Tracks the Beat Grid detector reads confidently

The detector (ADR-0034) needs clean low-band attacks on the beat and straight 16ths in the high band. The renderer applies these rules to every Track:

- **Kick:** the body is low-passed, its pitch sweep starts at 150 Hz or below, and it is choked before the next beat.
- **Bass:**
  - no note starts on, or sustains into, the 16th before a beat;
  - notes have a 12 ms attack;
  - the bass is sidechained to the kick and low-passed at 550 Hz.
- **Chords, arps and leads:** high-passed at 200 Hz, so they stay out of the low band.
- **Reverb return:** low-passed at 3.5 kHz.
- **Stem balance:** stems are set by loudness relative to the kick, and the mix is normalised to −10 LUFS with a −1.5 dBFS limiter.

All twelve Tracks analyse at their exact BPM, with the downbeat on the first beat and confidence 0.81 to 1.00 in both formats. A test renders one Track in full and checks this.

## Considered Options

- **Creative Commons or royalty-free music from third parties:**
  - It sounds more like the music players bring.
  - Each licence needs a careful review for web redistribution and modification. Most CC music is BY or BY-SA, which needs per-Track attribution and checks on the source and the artist's rights.
  - Its BPM, Key and Genre are only as good as the uploader's labels. Many Tracks swing, drift or use sparse kicks, which the detector reads with low confidence.
- **Generating Tracks in the browser at load time:** no downloads, but it slows the first load and every browser would need to render identical audio. A fixed file also gives each Track a stable TrackId.
- **CC0 or CC BY instead of MIT for the audio:** these are more conventional licences for media. MIT keeps a single licence for the whole repo, and it allows web redistribution with attribution. The owner can relicense, because the works are original.

## Consequences

- No third-party licence review is needed. The manual review checks that the Tracks are original and that the MIT notice ships with them.
- The music is clearly synthetic. It's built to make the game's systems legible, not to compete with commercial releases.
- The repo grows by about 51 MB of binary audio. It's served from GitHub Pages, well inside its limits.
- Re-rendering needs ffmpeg with libopus. CI only checks the committed files, so it doesn't need ffmpeg.
