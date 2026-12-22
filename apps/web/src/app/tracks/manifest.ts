/**
 * The bundled Tracks' manifest (ADR-0022, ADR-0035): what each Track is, where
 * its compressed files are, and its licence and attribution. `pnpm
 * tracks:render` writes it next to this file, and `pnpm tracks:check` and the
 * tests hold it to the rules below. No DOM or React here: the generator
 * imports it too.
 */
// Only the Genre list: the generator imports this file too, without the rest of the game.
import { GENRES, isGenre, type Genre } from '@dj-experience/game/genre';
// Only the Music Moment types, for the same reason.
import { isAuthoredMoment, type AuthoredMoment } from '@dj-experience/audio-engine/moments';

/** 2 added each Track's authored Music Moments (ADR-0060). */
export const BUNDLED_MANIFEST_SCHEMA_VERSION = 2;

/** The two encodings of each Track: Opus where the browser can decode it, AAC elsewhere. */
export const BUNDLED_FORMATS = ['opus', 'aac'] as const;
export type BundledFormat = (typeof BUNDLED_FORMATS)[number];

export const FORMAT_MIME: Record<BundledFormat, string> = {
  opus: 'audio/ogg; codecs="opus"',
  aac: 'audio/mp4; codecs="mp4a.40.2"',
};

export interface BundledFile {
  /** Path from the site root, such as `tracks/last-train-home.opus`. */
  path: string;
  bytes: number;
  /** SHA-256 of the file's bytes, in hex: the Track's TrackId (ADR-0018). */
  sha256: string;
}

export interface BundledLicence {
  /** SPDX identifier. */
  spdx: string;
  name: string;
  /** Path from the site root to the licence text shipped with the Tracks. */
  path: string;
}

export interface BundledTrack {
  id: string;
  title: string;
  artist: string;
  genre: Genre;
  /** Such as "A minor". */
  key: string;
  bpm: number;
  durationSeconds: number;
  files: Record<BundledFormat, BundledFile>;
  licence: BundledLicence;
  /** The credit line shown in the app. */
  attribution: string;
  /** Where the Track comes from: for these, the spec that composes it. */
  source: string;
  /** What the Beat Grid detector found in each encoded file when it was rendered. */
  analysis: Record<BundledFormat, { bpm: number; firstDownbeatSeconds: number; confidence: number }>;
  /**
   * The Track's Music Moments, authored from its arrangement by bar (ADR-0060):
   * a Deck places them on its Beat Grid in place of detecting them.
   */
  moments: AuthoredMoment[];
}

export interface BundledManifest {
  schemaVersion: number;
  tracks: BundledTrack[];
}

/** Limits from the issue (#48) and ADR-0022: about 2 MB a file, about 25 MB per format. */
export const MAX_FILE_BYTES = 2.6 * 1024 * 1024;
export const MAX_FORMAT_TOTAL_BYTES = 28 * 1024 * 1024;
/** The detector must read each bundled Track's grid with at least this confidence. */
export const MIN_BUNDLED_CONFIDENCE = 0.7;

/**
 * Checks a manifest's shape and the rules every bundled Track meets. Returns
 * the problems found, or an empty list.
 */
export function manifestProblems(value: unknown): string[] {
  const problems: string[] = [];
  const manifest = value as Partial<BundledManifest> | null;
  if (!manifest || typeof manifest !== 'object') return ['The manifest is not an object'];
  if (manifest.schemaVersion !== BUNDLED_MANIFEST_SCHEMA_VERSION) problems.push(`schemaVersion must be ${BUNDLED_MANIFEST_SCHEMA_VERSION}`);
  if (!Array.isArray(manifest.tracks) || manifest.tracks.length === 0) return [...problems, 'tracks must be a non-empty array'];

  const ids = new Set<string>();
  const totals: Record<BundledFormat, number> = { opus: 0, aac: 0 };
  for (const [index, track] of manifest.tracks.entries()) {
    const where = `tracks[${index}] (${track?.id ?? 'no id'})`;
    if (typeof track?.id !== 'string' || !/^[a-z0-9-]+$/.test(track.id)) problems.push(`${where}: id must be lower-case words joined by hyphens`);
    else if (ids.has(track.id)) problems.push(`${where}: duplicate id`);
    else ids.add(track.id);
    for (const field of ['title', 'artist', 'key', 'attribution', 'source'] as const) {
      if (typeof track?.[field] !== 'string' || track[field].trim() === '') problems.push(`${where}: ${field} is missing`);
    }
    if (!isGenre(track?.genre)) problems.push(`${where}: genre must be one of ${GENRES.join(', ')}`);
    if (typeof track?.bpm !== 'number' || track.bpm < 60 || track.bpm > 200) problems.push(`${where}: bpm must be a number from 60 to 200`);
    if (typeof track?.durationSeconds !== 'number' || track.durationSeconds < 90 || track.durationSeconds > 150) problems.push(`${where}: durationSeconds must be about 2 minutes (90 to 150)`);
    const moments: unknown = track?.moments;
    if (!Array.isArray(moments) || !moments.every(isAuthoredMoment)) problems.push(`${where}: moments must list Music Moments, each a kind and a whole bar`);
    else if (moments.some((moment, k) => k > 0 && moment.bar <= moments[k - 1]!.bar)) problems.push(`${where}: moments must be sorted, one a bar`);
    const licence = track?.licence;
    if (!licence || typeof licence.spdx !== 'string' || typeof licence.name !== 'string' || typeof licence.path !== 'string') problems.push(`${where}: licence needs spdx, name and path`);
    for (const format of BUNDLED_FORMATS) {
      const file = track?.files?.[format];
      if (!file || typeof file.path !== 'string' || typeof file.bytes !== 'number' || typeof file.sha256 !== 'string') {
        problems.push(`${where}: files.${format} needs path, bytes and sha256`);
        continue;
      }
      if (!/^[0-9a-f]{64}$/.test(file.sha256)) problems.push(`${where}: files.${format}.sha256 must be 64 hex characters`);
      if (file.bytes > MAX_FILE_BYTES) problems.push(`${where}: files.${format} is ${(file.bytes / 1024 / 1024).toFixed(2)} MB, over ${(MAX_FILE_BYTES / 1024 / 1024).toFixed(1)} MB`);
      totals[format] += file.bytes;
      const analysis = track.analysis?.[format];
      if (!analysis) problems.push(`${where}: analysis.${format} is missing`);
      else {
        if (Math.abs(analysis.bpm - track.bpm) > 0.1) problems.push(`${where}: the detector read ${format} at ${analysis.bpm} BPM, not ${track.bpm}`);
        if (analysis.confidence < MIN_BUNDLED_CONFIDENCE) problems.push(`${where}: the detector's confidence in ${format} is ${analysis.confidence.toFixed(2)}, under ${MIN_BUNDLED_CONFIDENCE}`);
      }
    }
  }
  for (const format of BUNDLED_FORMATS) {
    if (totals[format] > MAX_FORMAT_TOTAL_BYTES) problems.push(`The ${format} files total ${(totals[format] / 1024 / 1024).toFixed(1)} MB, over ${MAX_FORMAT_TOTAL_BYTES / 1024 / 1024} MB`);
  }
  return problems;
}

/** Throws unless the manifest is valid; returns it typed. */
export function parseManifest(value: unknown): BundledManifest {
  const problems = manifestProblems(value);
  if (problems.length > 0) throw new Error(`The bundled Tracks manifest is invalid:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  return value as BundledManifest;
}
