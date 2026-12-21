/**
 * The bundled Tracks (ADR-0022, ADR-0035): royalty-free Tracks a player can
 * load onto a Deck without files of their own. This module and the manifest
 * load only when the Track picker first opens, and a Track's audio is fetched
 * only when it's chosen, so none of it is in the initial bundle.
 */
import type { DeckId, Engine } from '@dj-experience/audio-engine';
import manifestJson from './bundled-tracks.json';
import { FORMAT_MIME, parseManifest, type BundledFormat, type BundledTrack } from './manifest.ts';
import { loadOntoDeck } from '../library/connect.ts';
import { setTracks, type SetTrackList } from '../set-tracks.ts';

export const BUNDLED_TRACKS: readonly BundledTrack[] = parseManifest(manifestJson).tracks;

/** Where the licence text shipped with the bundled Tracks is, from the site root. */
export const BUNDLED_LICENCE = BUNDLED_TRACKS[0]!.licence;

/**
 * Opus where the browser says it can certainly decode it (smaller, and the
 * Chromium and Firefox default), AAC elsewhere (Safari).
 */
export function preferredFormat(canPlayType: (mime: string) => string): BundledFormat {
  if (canPlayType(FORMAT_MIME.opus) === 'probably') return 'opus';
  if (canPlayType(FORMAT_MIME.aac) !== '') return 'aac';
  return 'opus';
}

export function browserFormat(): BundledFormat {
  const audio = document.createElement('audio');
  return preferredFormat((mime) => audio.canPlayType(mime));
}

/** The name a bundled Track goes by on a Deck, such as "DJ Experience – Last Train Home". */
export function deckTrackName(track: BundledTrack): string {
  return `${track.artist} – ${track.title}`;
}

/** A bundled Track's TrackId in this browser: the hash of the format it downloads (ADR-0018). */
export function bundledTrackId(track: BundledTrack, format: BundledFormat): string {
  return track.files[format].sha256;
}

/** Formats a length in seconds as m:ss. */
export function formatLength(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export interface FetchOptions {
  format: BundledFormat;
  /** The site's base URL (Vite's `BASE_URL`). */
  base: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

/** Downloads one bundled Track's audio. */
export async function fetchBundledTrack(track: BundledTrack, { format, base, fetch: fetchFn = fetch, signal }: FetchOptions): Promise<Blob> {
  const file = track.files[format];
  const response = await fetchFn(`${base}${file.path}`, signal ? { signal } : {});
  if (!response.ok) throw new Error(`“${track.title}” couldn't be downloaded (HTTP ${response.status}). Check your connection and try again.`);
  // Servers label Opus and AAC files inconsistently; the manifest knows what they are.
  return new Blob([await response.blob()], { type: FORMAT_MIME[format] });
}

/**
 * Downloads a bundled Track and loads it onto a Deck through the command API.
 * Its Genre, Key and Music Moments come from the manifest, since the AAC files carry no tags
 * the tag reader knows (ADR-0021).
 */
export async function loadBundledTrack(engine: Pick<Engine, 'send'>, deck: DeckId, track: BundledTrack, options: FetchOptions, list: SetTrackList = setTracks): Promise<void> {
  const file = await fetchBundledTrack(track, options);
  const fileName = deckTrackName(track);
  list.hint(fileName, { genre: track.genre, key: track.key });
  loadOntoDeck(engine, deck, file, {
    fileName,
    bundled: { id: track.id, title: track.title, artist: track.artist, genre: track.genre, key: track.key, bpm: track.bpm },
    // Authored from its arrangement, so it's never analysed for them (ADR-0060).
    moments: track.moments,
  });
}
