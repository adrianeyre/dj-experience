/**
 * The Tracklist for a Set recording (PRD §11, ADR-0026): the Tracks played,
 * in order, each with when it took over the master. A Track counts as played
 * once it's the Lead Deck's Track (ADR-0013, ADR-0030): blended in under the
 * other one, it isn't in the list until it takes over. Plain data and
 * functions, so it's unit-tested without an engine.
 */
import type { DeckId, MixerChannelSnapshot } from '@dj-experience/audio-engine';
import { leadDeck } from '@dj-experience/game';

export interface TracklistEntry {
  /** Seconds into the recording when the Track took over. */
  at: number;
  /** The Track's name on the Deck. */
  track: string;
}

/** What the Tracklist reads from an engine snapshot. */
export interface TracklistInput {
  decks: Record<DeckId, { track: { fileName: string } | null; playing: boolean }>;
  mixer: { channels: Record<DeckId, Pick<MixerChannelSnapshot, 'audibleGain'>> };
}

export interface Tracklist {
  readonly entries: readonly TracklistEntry[];
  /** Notes what's leading the master `seconds` into the recording. */
  note(seconds: number, snapshot: TracklistInput): void;
}

export function createTracklist(): Tracklist {
  const entries: TracklistEntry[] = [];
  return {
    entries,
    note(seconds, snapshot) {
      const lead = leadDeck(snapshot.mixer, snapshot.decks);
      const track = lead ? snapshot.decks[lead].track?.fileName : undefined;
      if (!track || entries.at(-1)?.track === track) return;
      entries.push({ at: Math.max(0, seconds), track });
    },
  };
}

/** A time into the recording as m:ss, or h:mm:ss past an hour. */
export function formatTimestamp(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export interface TracklistHeading {
  /** The Venue the Set was played at, if known. */
  venue: string | null;
  /** When the recording started. */
  date: Date;
  /** How long the recording is, in seconds. */
  seconds: number;
}

const dateText = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The Tracklist as plain text, to download next to the recording. */
export function formatTracklist(entries: readonly TracklistEntry[], { venue, date, seconds }: TracklistHeading): string {
  const lines = [`DJ Experience Set${venue ? ` at ${venue}` : ''}`, `Recorded ${dateText.format(date)}, ${formatTimestamp(seconds)} long`, '', 'Tracklist'];
  if (entries.length === 0) lines.push('(No Tracks played while recording)');
  entries.forEach((entry, index) => lines.push(`${String(index + 1).padStart(2, '0')}. [${formatTimestamp(entry.at)}] ${entry.track}`));
  return `${lines.join('\n')}\n`;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** A file name for a Set's files, such as `dj-experience-set-2026-12-18-2130`, with the Venue when there is one. */
export function recordingBaseName(date: Date, venue: string | null): string {
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  const place = venue
    ? `-${venue
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`
    : '';
  return `dj-experience-set${place}-${stamp}`;
}
