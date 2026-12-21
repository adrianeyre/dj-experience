// Renders the bundled Tracks (ADR-0022, ADR-0035) and checks them.
//
//   pnpm tracks:render [--only <id>]   compose every Track, encode it with ffmpeg (Opus and AAC),
//                                      analyse the encoded files and rewrite the manifest
//   pnpm tracks:check                  check the committed files against the manifest and the specs
//                                      (no ffmpeg needed; CI runs this)
//   pnpm tracks:moments                write each Track's authored Music Moments into the manifest, and
//                                      the detector's test fixture from the committed files (ADR-0060),
//                                      without encoding anything again
//
// Rendering needs ffmpeg with libopus on the PATH. Encoders differ between
// ffmpeg builds, so the committed files, not a fresh render, are the source of
// truth for each Track's bytes and so its TrackId (ADR-0018).
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { analysisInput, analyseTrack } from '../../packages/audio-engine/src/analysis/analyse.ts';
import { BUNDLED_FORMATS, BUNDLED_MANIFEST_SCHEMA_VERSION, type BundledFormat, type BundledManifest, type BundledTrack } from '../../apps/web/src/app/tracks/manifest.ts';
import { encodeWav } from './wav.ts';
import { authoredMoments } from './moments.ts';
import { MOMENT_BANDS_COMMENT, MOMENT_BANDS_PATH, momentBands, type MomentBandsFixture } from './moment-bands.ts';
import { renderTrack } from './render.ts';
import { checkBundledTracks, LICENCE, MANIFEST_PATH, PUBLIC_DIR, sha256, trackAttribution, trackFileName } from './files.ts';
import { ARTIST, TRACK_SPECS } from './specs.ts';
import { keyName } from './compose.ts';
import { SAMPLE_RATE } from './dsp.ts';

const run = promisify(execFile);
const { values: args } = parseArgs({ options: { only: { type: 'string' }, check: { type: 'boolean' }, moments: { type: 'boolean' } } });

/** Encoder settings: about 128 kb/s, so a two-minute Track is about 2 MB. `bitexact` keeps ffmpeg's version out of the file. */
const ENCODERS: Record<BundledFormat, string[]> = {
  opus: ['-c:a', 'libopus', '-b:a', '128k', '-vbr', 'on', '-application', 'audio', '-f', 'ogg'],
  aac: ['-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4'],
};

/**
 * Writes each Track's authored Music Moments into the manifest from its
 * spec, and the Music Moment detector's fixture (`momentBands`) from the
 * committed Opus files. Nothing is encoded again, so no TrackId changes.
 */
async function moments(): Promise<void> {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8')) as BundledManifest;
  const fixture: MomentBandsFixture = { $comment: MOMENT_BANDS_COMMENT, tracks: [] };
  for (const track of manifest.tracks) {
    const spec = TRACK_SPECS.find((candidate) => candidate.id === track.id);
    if (!spec) continue;
    track.moments = authoredMoments(spec);
    const decoded = await decode(join(PUBLIC_DIR, trackFileName(track.id, 'opus')));
    fixture.tracks.push({ id: track.id, ...momentBands(analyseTrack(analysisInput([decoded.left, decoded.right], SAMPLE_RATE))) });
    console.log(`${track.id}: ${track.moments.map((moment) => `${moment.kind} at bar ${moment.bar}`).join(', ') || 'no moments'}`);
  }
  manifest.schemaVersion = BUNDLED_MANIFEST_SCHEMA_VERSION;
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(MOMENT_BANDS_PATH, `${JSON.stringify(fixture)}\n`);
  report(await checkBundledTracks());
}

async function decode(path: string): Promise<{ left: Float32Array; right: Float32Array }> {
  const chunks: Buffer[] = [];
  const child = spawn('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', String(SAMPLE_RATE), '-']);
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  await new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg could not decode ${path}`))));
  });
  const bytes = Buffer.concat(chunks);
  const interleaved = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const frames = interleaved.length / 2;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    left[i] = interleaved[2 * i]!;
    right[i] = interleaved[2 * i + 1]!;
  }
  return { left, right };
}

async function render(): Promise<void> {
  await run('ffmpeg', ['-hide_banner', '-encoders']).catch(() => {
    throw new Error('tracks:render needs ffmpeg (with libopus) on the PATH');
  });
  const previous = await readFile(MANIFEST_PATH, 'utf8')
    .then((text) => JSON.parse(text) as BundledManifest)
    .catch(() => null);
  const scratch = join(tmpdir(), `dj-tracks-${process.pid}`);
  await mkdir(scratch, { recursive: true });
  await mkdir(PUBLIC_DIR, { recursive: true });
  const tracks: BundledTrack[] = [];
  const problems: string[] = [];

  for (const spec of TRACK_SPECS) {
    const kept = previous?.tracks.find((track) => track.id === spec.id);
    if (args.only && !spec.id.startsWith(args.only)) {
      if (kept) tracks.push(kept);
      continue;
    }
    const started = performance.now();
    const bus = renderTrack(spec);
    const wavPath = join(scratch, `${spec.id}.wav`);
    await writeFile(wavPath, encodeWav(bus.l, bus.r, SAMPLE_RATE));

    const files = {} as BundledTrack['files'];
    const analysis = {} as BundledTrack['analysis'];
    for (const format of BUNDLED_FORMATS) {
      const fileName = trackFileName(spec.id, format);
      const out = join(PUBLIC_DIR, fileName);
      // Tags, so the files carry their Genre and Key like a player's own Tracks (ADR-0021).
      const tags = { title: spec.title, artist: ARTIST, genre: spec.genre, comment: trackAttribution(spec.title), copyright: LICENCE.name };
      const metadata = Object.entries(tags).flatMap(([name, value]) => ['-metadata', `${name}=${value}`]);
      const keyTag = format === 'opus' ? ['-metadata', `KEY=${keyName(spec.key)}`] : [];
      await run('ffmpeg', ['-v', 'error', '-y', '-i', wavPath, '-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1', ...metadata, ...keyTag, ...ENCODERS[format], out]);
      const bytes = await readFile(out);
      files[format] = { path: `tracks/${fileName}`, bytes: bytes.byteLength, sha256: sha256(bytes) };

      const decoded = await decode(out);
      const grid = analyseTrack(analysisInput([decoded.left, decoded.right], SAMPLE_RATE)).beatGrid;
      if (!grid) {
        problems.push(`${spec.id} (${format}): the detector found no Beat Grid`);
        continue;
      }
      analysis[format] = { bpm: Number(grid.bpm.toFixed(3)), firstDownbeatSeconds: Number(grid.firstDownbeatSeconds.toFixed(4)), confidence: Number(grid.confidence.toFixed(3)) };
    }
    const durationSeconds = Number((bus.l.length / SAMPLE_RATE).toFixed(3));
    tracks.push({
      id: spec.id,
      title: spec.title,
      artist: ARTIST,
      genre: spec.genre,
      key: keyName(spec.key),
      bpm: spec.bpm,
      durationSeconds,
      files,
      licence: LICENCE,
      attribution: trackAttribution(spec.title),
      source: `tracks/src/specs.ts (${spec.id})`,
      analysis,
      moments: authoredMoments(spec),
    });
    const summary = BUNDLED_FORMATS.map((format) => `${format} ${(files[format].bytes / 1024 / 1024).toFixed(2)} MB, ${analysis[format]?.bpm} BPM at ${analysis[format]?.confidence}`).join('; ');
    console.log(`${spec.id}: ${summary} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  }
  await rm(scratch, { recursive: true, force: true });

  const manifest: BundledManifest = { schemaVersion: BUNDLED_MANIFEST_SCHEMA_VERSION, tracks };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(PUBLIC_DIR, 'LICENSE.txt'), await readFile(new URL('../../LICENSE', import.meta.url)));
  problems.push(...(await checkBundledTracks()));
  report(problems);
}

function report(problems: string[]): void {
  if (problems.length > 0) {
    console.error(`Bundled Tracks have problems:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Bundled Tracks OK: ${TRACK_SPECS.length} Tracks.`);
}

if (args.check) report(await checkBundledTracks());
else if (args.moments) await moments();
else await render();
