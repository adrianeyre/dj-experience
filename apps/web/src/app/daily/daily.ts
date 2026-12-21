/**
 * The Daily Challenge in the app (PRD §8.1, ADR-0022, ADR-0042, #90): today's
 * date, in the player's own calendar, picks two of the bundled Tracks and a
 * challenge (the rules are in `@dj-experience/game`). When a Daily Challenge
 * Set starts, both Tracks are loaded onto the Decks through the command API,
 * the first on the left and the second on the right.
 *
 * This module reads the bundled Tracks' manifest, so it's only ever imported
 * lazily (or from code that is), keeping the manifest out of the first load.
 */
import { DECK_IDS, type DeckId, type Engine } from '@dj-experience/audio-engine';
import { dailyChallenge, dailyDate, type DailyChallenge } from '@dj-experience/game';
import type { BundledTrack } from '../tracks/manifest.ts';
import { BUNDLED_TRACKS, browserFormat, deckTrackName, loadBundledTrack, type FetchOptions } from '../tracks/bundled.ts';

/** The Daily Challenge for a date (YYYY-MM-DD), from the bundled Tracks. */
export function dailyChallengeFor(date: string, tracks: readonly BundledTrack[] = BUNDLED_TRACKS): DailyChallenge {
  return dailyChallenge(
    date,
    tracks.map((track) => ({ id: track.id, bpm: track.bpm })),
  );
}

/** Today's Daily Challenge, in the player's own calendar. */
export function todaysDailyChallenge(now: Date = new Date()): DailyChallenge {
  return dailyChallengeFor(dailyDate(now));
}

/** The Daily Challenge's two bundled Tracks, left Deck first. */
export function dailyTracks(daily: DailyChallenge, tracks: readonly BundledTrack[] = BUNDLED_TRACKS): readonly [BundledTrack, BundledTrack] {
  const find = (id: string) => {
    const track = tracks.find((candidate) => candidate.id === id);
    if (!track) throw new Error(`The Daily Challenge's Track "${id}" isn't bundled`);
    return track;
  };
  return [find(daily.tracks[0]), find(daily.tracks[1])];
}

/** Each Deck's Track for the Daily Challenge, by the name it goes by on the Deck. */
export function dailyDeckNames(daily: DailyChallenge, tracks: readonly BundledTrack[] = BUNDLED_TRACKS): Record<DeckId, string> {
  const [left, right] = dailyTracks(daily, tracks);
  return { left: deckTrackName(left), right: deckTrackName(right) };
}

/**
 * Loads the Daily Challenge's Tracks onto the Decks, stopping anything that's
 * playing first, so every player starts from the same place.
 */
export async function loadDailyTracks(engine: Pick<Engine, 'send' | 'getSnapshot'>, daily: DailyChallenge, options?: Partial<FetchOptions>): Promise<void> {
  const { decks } = engine.getSnapshot();
  for (const deck of DECK_IDS) if (decks[deck].playing) engine.send({ type: 'deck.pause', deck });
  const [left, right] = dailyTracks(daily);
  const fetchOptions: FetchOptions = { format: options?.format ?? browserFormat(), base: options?.base ?? import.meta.env.BASE_URL, ...(options?.fetch ? { fetch: options.fetch } : {}) };
  await Promise.all([loadBundledTrack(engine, 'left', left, fetchOptions), loadBundledTrack(engine, 'right', right, fetchOptions)]);
}
