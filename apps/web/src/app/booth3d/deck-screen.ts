/**
 * What a Deck screen shows (PRD §3.2, §4.7): the Track, BPM, elapsed and
 * remaining time, Key, tempo, and the state of the beat tools. Worked out as
 * plain data first, so it is unit-tested; `DeckScreen` draws it.
 */
import { normaliseKey, type DeckSnapshot, type MusicMoment, type MusicMomentKind } from '@dj-experience/audio-engine';
import { formatRate } from '../format.ts';

export interface DeckScreenModel {
  title: string;
  bpm: string;
  elapsed: string;
  remaining: string;
  key: string;
  tempo: string;
  range: string;
  status: string[];
}

/** Elapsed and remaining time as players show them: m:ss.t, remaining with a minus. */
export function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

/**
 * `key` is the Track's Key for this Set (`set-tracks.ts`), which the player
 * may have changed; it defaults to the file's Key tag.
 */
export function deckScreenModel(deck: DeckSnapshot, beatJumpSize: number, key: string | null = normaliseKey(deck.track?.tags?.key)): DeckScreenModel {
  const duration = deck.track?.durationSeconds ?? 0;
  const status: string[] = [];
  if (deck.keyLock.enabled) status.push('KEY LOCK');
  status.push(deck.vinylMode ? 'VINYL' : 'CDJ');
  if (deck.jog) status.push(deck.jog === 'scratch' ? 'SCRATCH' : 'NUDGE');
  if (deck.quantize) status.push('Q');
  if (deck.loop?.active) status.push('LOOP');
  status.push(`JUMP ${beatJumpSize}`);
  if (deck.analysis === 'analysing') status.push('ANALYSING');
  return {
    title: deck.loading ? `Loading ${deck.loading}…` : (deck.track?.fileName ?? 'No Track'),
    bpm: deck.bpm === null ? '—' : deck.bpm.toFixed(1),
    elapsed: formatClock(deck.track ? deck.positionSeconds : 0),
    remaining: `-${formatClock(deck.track ? duration - deck.positionSeconds : 0)}`,
    // The Key comes only from the Track's tag or the player (ADR-0021): there's no key detection.
    key: deck.track && key ? key : '—',
    tempo: formatRate(deck.tempo.rate),
    range: deck.tempo.range === 'wide' ? 'WIDE' : `±${deck.tempo.range}%`,
    status,
  };
}

/** The Music Moments the overview marks with their own shape: a Drop already has its Drop marker, which its moment agrees with (ADR-0060). */
export type MarkedMomentKind = Exclude<MusicMomentKind, 'drop'>;

/**
 * How the overview marks each kind of Music Moment (#214). Like the other
 * markers they differ by shape, not only colour (PRD §10): a Breakdown is a
 * ramp falling to the right, a Build one rising to it, a Lead In a diamond
 * and Bass Back a dot.
 */
export const MOMENT_MARKS: Readonly<Record<MarkedMomentKind, { shape: 'falling' | 'rising' | 'diamond' | 'dot'; colour: string }>> = {
  breakdown: { shape: 'falling', colour: '#4ea8ff' },
  build: { shape: 'rising', colour: '#ffd166' },
  'lead-in': { shape: 'diamond', colour: '#7bd389' },
  'bass-back': { shape: 'dot', colour: '#c58bff' },
};

/** The Music Moments the overview marks: every one in the Track's timeline but its Drops, which are drawn as Drop markers. */
export function markedMoments(moments: readonly MusicMoment[]): (MusicMoment & { kind: MarkedMomentKind })[] {
  return moments.filter((moment): moment is MusicMoment & { kind: MarkedMomentKind } => moment.kind !== 'drop');
}

/** The Deck screen's canvas, in pixels, and where its scrolling waveform and overview are drawn on it. */
export const SCREEN_PIXELS = { width: 768, height: 384 };
export const WAVE_AREA = { top: 112, height: 150 };
export const OVERVIEW_AREA = { top: 282, height: 50 };
/** Seconds of Track either side of the playhead in the scrolling waveform. */
export const WAVEFORM_WINDOW_SECONDS = 4;
/** Pixels above and below each area that still count as on it, so a press needn't be exact. */
const AREA_MARGIN = 10;

/** Which part of the screen a point on it (canvas pixels) is on: the scrolling waveform, the overview, or neither. */
export function screenAreaAt(x: number, y: number): 'waveform' | 'overview' | null {
  if (x < 0 || x > SCREEN_PIXELS.width) return null;
  const within = (area: { top: number; height: number }) => y >= area.top - AREA_MARGIN && y <= area.top + area.height + AREA_MARGIN;
  if (within(OVERVIEW_AREA)) return 'overview';
  if (within(WAVE_AREA)) return 'waveform';
  return null;
}

const clampTo = (seconds: number, duration: number) => Math.min(Math.max(0, duration), Math.max(0, seconds));

/** The overview shows the whole Track: a point across it is that far through the Track. */
export function overviewSeconds(x: number, durationSeconds: number): number {
  return clampTo((x / SCREEN_PIXELS.width) * durationSeconds, durationSeconds);
}

/**
 * Dragging the scrolling waveform moves the Track with the pointer, as a
 * finger drags a CDJ's waveform: grabbed at `fromX` with the playhead at
 * `fromSeconds`, dragging left moves on through the Track and right moves back.
 */
export function scrubSeconds(fromSeconds: number, fromX: number, x: number, durationSeconds: number): number {
  const secondsPerPixel = (2 * WAVEFORM_WINDOW_SECONDS) / SCREEN_PIXELS.width;
  return clampTo(fromSeconds - (x - fromX) * secondsPerPixel, durationSeconds);
}
