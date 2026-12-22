/**
 * The Daily Challenge in the app (#90): today's date picks two of the bundled
 * Tracks and a challenge, the same for every player; a Daily Challenge Set is
 * played in the Club on Normal, with both Tracks loaded onto the Decks as it
 * starts.
 */
import type { EngineCommand, EngineSnapshot } from '@dj-experience/audio-engine';
import { dailyChallenge, dailyDate, DAILY_CHALLENGES } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { dailyChallengeFor, dailyDeckNames, dailyTracks, loadDailyTracks, todaysDailyChallenge } from '../src/app/daily/daily.ts';
import { formatDailyDate } from '../src/app/menu/DailyChallengePanel.tsx';
import { DAILY_CHALLENGE_DIFFICULTY, DAILY_CHALLENGE_VENUE, DEFAULT_SETUP, playedBooth, playedDifficulty } from '../src/app/set-setup.ts';
import { BUNDLED_TRACKS, deckTrackName } from '../src/app/tracks/bundled.ts';
import { DEFAULT_VENUE } from '../src/app/venue/venues.ts';

describe('today’s Daily Challenge', () => {
  it('is drawn from the bundled Tracks, two different ones, and is the same for the same date', () => {
    const daily = dailyChallengeFor('2026-12-18');
    expect(dailyChallengeFor('2026-12-18')).toEqual(daily);
    const [left, right] = dailyTracks(daily);
    expect(BUNDLED_TRACKS).toContain(left);
    expect(BUNDLED_TRACKS).toContain(right);
    expect(left.id).not.toBe(right.id);
    expect(DAILY_CHALLENGES.map((challenge) => challenge.name)).toContain(daily.challenge.name);
    // Exactly what the game's rules give for the bundled Tracks' ids and tempos.
    expect(daily).toEqual(
      dailyChallenge(
        '2026-12-18',
        BUNDLED_TRACKS.map((track) => ({ id: track.id, bpm: track.bpm })),
      ),
    );
  });

  it('differs from one date to the next', () => {
    const [today, tomorrow] = [dailyChallengeFor('2026-12-18'), dailyChallengeFor('2026-12-19')];
    expect({ tracks: today.tracks, challenge: today.challenge.name }).not.toEqual({ tracks: tomorrow.tracks, challenge: tomorrow.challenge.name });
  });

  it('follows the player’s calendar date', () => {
    const now = new Date(2026, 11, 18, 21, 30);
    expect(todaysDailyChallenge(now)).toEqual(dailyChallengeFor(dailyDate(now)));
  });

  it('names each Deck’s Track as the Track picker does', () => {
    const daily = dailyChallengeFor('2026-12-18');
    const [left, right] = dailyTracks(daily);
    expect(dailyDeckNames(daily)).toEqual({ left: deckTrackName(left), right: deckTrackName(right) });
  });

  it('shows the date the way the player reads it', () => {
    expect(formatDailyDate('2026-12-18')).toBe('Friday 18 December 2026');
    expect(formatDailyDate('2027-01-01')).toBe('Friday 1 January 2027');
  });
});

describe('a Daily Challenge Set', () => {
  it('is played in the Club on Normal, with the player’s own Booth, whatever they picked', () => {
    const setup = { ...DEFAULT_SETUP, mode: 'dailyChallenge' as const, venue: DEFAULT_VENUE };
    expect(playedBooth(setup)).toEqual({ booth: setup.booth, venue: DAILY_CHALLENGE_VENUE });
    expect(DAILY_CHALLENGE_VENUE).toBe('club');
    for (const chosen of ['forgiving', 'normal', 'tough'] as const) expect(playedDifficulty('dailyChallenge', chosen)).toBe(DAILY_CHALLENGE_DIFFICULTY);
    expect(DAILY_CHALLENGE_DIFFICULTY).toBe('normal');
    // Other Modes keep the player's Difficulty; the Tutorial is always Forgiving.
    expect(playedDifficulty('career', 'tough')).toBe('tough');
    expect(playedDifficulty('tutorial', 'tough')).toBe('forgiving');
  });

  it('stops anything playing, then loads the first Track on the left Deck and the second on the right', async () => {
    const daily = dailyChallengeFor('2026-12-18');
    const [left, right] = dailyTracks(daily);
    const sent: EngineCommand[] = [];
    const engine = {
      send: (command: EngineCommand) => void sent.push(command),
      getSnapshot: () => ({ decks: { left: { playing: true }, right: { playing: false } } }) as unknown as EngineSnapshot,
    };
    const fetched: string[] = [];
    const fetchFn = (async (url: string) => {
      fetched.push(url);
      return new Response(new Blob(['audio']));
    }) as typeof fetch;
    await loadDailyTracks(engine, daily, { format: 'opus', base: '/', fetch: fetchFn });
    expect(fetched.toSorted()).toEqual([`/${left.files.opus.path}`, `/${right.files.opus.path}`].toSorted());
    expect(sent[0]).toEqual({ type: 'deck.pause', deck: 'left' });
    const loads = sent.filter((command) => command.type === 'deck.load');
    expect(loads.map((command) => (command.type === 'deck.load' ? [command.deck, command.fileName] : null)).toSorted()).toEqual(
      [
        ['left', deckTrackName(left)],
        ['right', deckTrackName(right)],
      ].toSorted(),
    );
  });
});
