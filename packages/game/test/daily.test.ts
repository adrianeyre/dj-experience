/**
 * The Daily Challenge (#90, ADR-0022, ADR-0042): the date seeds the choice of
 * two bundled Tracks and the challenge's goal, so everyone gets the same one
 * on the same date, and different dates give different ones. The best Score
 * per date is kept locally.
 */
import { describe, expect, it } from 'vitest';
import {
  CHALLENGES,
  DAILY_CHALLENGES,
  DAILY_TEMPO_RANGE,
  dailyBestScore,
  dailyChallenge,
  dailyDate,
  dailySeed,
  isDailyDate,
  parseDailyBests,
  PICKABLE_MODES,
  recordDailyScore,
  replay,
  type DailyTrackOption,
} from '../src/index.ts';
import { fixtureGrid, Scenario } from './scenario.ts';

/** The bundled Tracks' ids and tempos (apps/web/src/app/tracks/bundled-tracks.json). */
const BUNDLED: readonly DailyTrackOption[] = [
  { id: 'last-train-home', bpm: 124 },
  { id: 'sunday-organ', bpm: 122 },
  { id: 'warehouse-steps', bpm: 126 },
  { id: 'acid-rain-check', bpm: 130 },
  { id: 'concrete-pulse', bpm: 134 },
  { id: 'glasswing', bpm: 138 },
  { id: 'tunnel-vision', bpm: 174 },
  { id: 'broken-neon', bpm: 128 },
  { id: 'southbound-shuffle', bpm: 132 },
  { id: 'mirrorball-sunrise', bpm: 118 },
  { id: 'dusty-crates', bpm: 92 },
  { id: 'slow-tide', bpm: 100 },
];

/** Every date in a year, as YYYY-MM-DD. */
function datesIn(year: number): string[] {
  const dates: string[] = [];
  for (let day = new Date(Date.UTC(year, 0, 1)); day.getUTCFullYear() === year; day = new Date(day.getTime() + 86_400_000)) dates.push(day.toISOString().slice(0, 10));
  return dates;
}

const key = (date: string) => {
  const daily = dailyChallenge(date, BUNDLED);
  return `${daily.tracks.join('+')}|${daily.challenge.name}`;
};

describe('the Daily Challenge for a date', () => {
  it('is the same every time for the same date', () => {
    const first = dailyChallenge('2026-12-18', BUNDLED);
    expect(dailyChallenge('2026-12-18', BUNDLED)).toEqual(first);
    expect(first.date).toBe('2026-12-18');
    expect(first.seed).toBe(dailySeed('2026-12-18'));
    expect(first.challenge.id).toBe('daily-2026-12-18');
  });

  it('is the same however the bundled Tracks are listed, so every player gets the same one', () => {
    const reversed = BUNDLED.toReversed();
    const shuffled = BUNDLED.toSorted((a, b) => a.bpm - b.bpm);
    for (const date of ['2026-12-18', '2027-01-01', '2028-02-29']) {
      expect(dailyChallenge(date, reversed)).toEqual(dailyChallenge(date, BUNDLED));
      expect(dailyChallenge(date, shuffled)).toEqual(dailyChallenge(date, BUNDLED));
    }
  });

  it('has a fixed seed for a date, the same in every browser', () => {
    // FNV-1a of "daily-challenge:2026-12-18": a change here changes every past Daily Challenge.
    expect(dailySeed('2026-12-18')).toBe(2108681636);
  });

  it('differs on different dates', () => {
    expect(dailySeed('2026-12-18')).not.toBe(dailySeed('2026-12-19'));
    expect(key('2026-12-18')).not.toBe(key('2026-12-19'));
    const dates = datesIn(2027);
    const seeds = new Set(dates.map(dailySeed));
    expect(seeds.size).toBe(dates.length);
    // Over a year there's lots of variety: many pairs of Tracks, and every challenge.
    const keys = new Set(dates.map(key));
    expect(keys.size).toBeGreaterThan(60);
    const challenges = new Set(dates.map((date) => dailyChallenge(date, BUNDLED).challenge.name));
    expect(challenges).toEqual(new Set(DAILY_CHALLENGES.map((challenge) => challenge.name)));
    // Most days differ from the day before.
    const changes = dates.slice(1).filter((date, index) => key(date) !== key(dates[index]!)).length;
    expect(changes).toBeGreaterThan(dates.length * 0.9);
  });

  it('picks two different bundled Tracks, near enough in tempo to beat match where it can', () => {
    for (const date of datesIn(2027)) {
      const [left, right] = dailyChallenge(date, BUNDLED).tracks.map((id) => BUNDLED.find((track) => track.id === id)!);
      expect(left).toBeDefined();
      expect(right).toBeDefined();
      expect(left!.id).not.toBe(right!.id);
      const ratio = Math.abs(right!.bpm / left!.bpm - 1);
      const nearest = Math.min(...BUNDLED.filter((track) => track.id !== left!.id).map((track) => Math.abs(track.bpm / left!.bpm - 1)));
      if (nearest <= DAILY_TEMPO_RANGE) expect(ratio).toBeLessThanOrEqual(DAILY_TEMPO_RANGE + 1e-9);
      else expect(ratio).toBeCloseTo(nearest, 9);
    }
  });

  it('uses every bundled Track over a year', () => {
    const used = new Set(datesIn(2027).flatMap((date) => dailyChallenge(date, BUNDLED).tracks));
    expect(used).toEqual(new Set(BUNDLED.map((track) => track.id)));
  });

  it('needs a real date and at least two Tracks', () => {
    expect(() => dailyChallenge('18/12/2026', BUNDLED)).toThrow(RangeError);
    expect(() => dailyChallenge('2026-02-30', BUNDLED)).toThrow(RangeError);
    expect(() => dailyChallenge('2026-12-18', BUNDLED.slice(0, 1))).toThrow(RangeError);
    expect(() => dailyChallenge('2026-12-18', [BUNDLED[0]!, BUNDLED[0]!])).toThrow(RangeError);
  });

  it('is a challenge that fits two Tracks of about two minutes, using the same goal and failure types as Challenge Mode', () => {
    const goalTypes = new Set(CHALLENGES.map((challenge) => challenge.goal.type));
    const failureTypes = new Set(CHALLENGES.flatMap((challenge) => challenge.failures.map((failure) => failure.type)));
    for (const challenge of DAILY_CHALLENGES) {
      expect(goalTypes.has(challenge.goal.type)).toBe(true);
      for (const failure of challenge.failures) expect(failureTypes.has(failure.type)).toBe(true);
      if (challenge.goal.type === 'cleanTransitions' || challenge.goal.type === 'dropsLanded') expect(challenge.goal.count).toBeLessThanOrEqual(2);
      if (challenge.goal.type === 'sustainEnergy') expect(challenge.goal.seconds).toBeLessThanOrEqual(4 * 60);
    }
    expect(new Set(DAILY_CHALLENGES.map((challenge) => challenge.id)).size).toBe(DAILY_CHALLENGES.length);
  });

  it('is a Mode the player can pick', () => {
    expect(PICKABLE_MODES).toContain('dailyChallenge');
  });
});

describe('dates', () => {
  it('reads real calendar dates only', () => {
    expect(isDailyDate('2026-12-18')).toBe(true);
    expect(isDailyDate('2028-02-29')).toBe(true);
    expect(isDailyDate('2027-02-29')).toBe(false);
    expect(isDailyDate('2026-13-01')).toBe(false);
    expect(isDailyDate('2026-1-1')).toBe(false);
    expect(isDailyDate('today')).toBe(false);
  });

  it('is the player’s own calendar date, so the Daily Challenge changes at their midnight', () => {
    expect(dailyDate(new Date(2026, 11, 18, 0, 0, 1))).toBe('2026-12-18');
    expect(dailyDate(new Date(2026, 11, 18, 23, 59, 59))).toBe('2026-12-18');
    expect(dailyDate(new Date(2027, 0, 1, 0, 0, 0))).toBe('2027-01-01');
  });
});

describe('the Daily Challenge Set', () => {
  it('replays the same from the date’s seed and its challenge', async () => {
    const daily = dailyChallenge('2026-12-18', BUNDLED);
    const scenario = new Scenario({ seed: daily.seed, mode: 'dailyChallenge', challenge: daily.challenge });
    const grid = await fixtureGrid('constant-128');
    scenario.play('left', grid, { gain: 0.8 });
    scenario.run(10);
    scenario.play('right', grid, { positionSeconds: scenario.decks.left.positionSeconds, gain: 0.8 });
    scenario.run(8);
    scenario.set('left', { gain: 0, playing: false });
    scenario.run(2);
    const last = scenario.simulation.getSnapshot();
    expect(last.mode).toBe('dailyChallenge');
    expect(last.seed).toBe(daily.seed);
    expect(last.challenge?.id).toBe('daily-2026-12-18');
    expect(last.score.points).toBeGreaterThan(0);
    const replayed = replay(scenario.recording());
    expect(replayed.at(-1)).toEqual(last);
  });
});

describe('best Scores by date', () => {
  it('keeps the first Score for a date as its best', () => {
    const { bests, result } = recordDailyScore({}, '2026-12-18', 512.4);
    expect(bests).toEqual({ '2026-12-18': 512 });
    expect(result).toEqual({ date: '2026-12-18', score: 512, previousBest: null, best: 512, newBest: true });
  });

  it('keeps the higher Score, for each date on its own', () => {
    const start = { '2026-12-17': 900, '2026-12-18': 400 };
    const higher = recordDailyScore(start, '2026-12-18', 650);
    expect(higher.bests).toEqual({ '2026-12-17': 900, '2026-12-18': 650 });
    expect(higher.result).toMatchObject({ previousBest: 400, best: 650, newBest: true });
    const lower = recordDailyScore(higher.bests, '2026-12-18', 300);
    expect(lower.bests).toBe(higher.bests);
    expect(lower.result).toEqual({ date: '2026-12-18', score: 300, previousBest: 650, best: 650, newBest: false });
    // The Scores passed in are never changed.
    expect(start).toEqual({ '2026-12-17': 900, '2026-12-18': 400 });
    expect(dailyBestScore(lower.bests, '2026-12-17')).toBe(900);
    expect(dailyBestScore(lower.bests, '2026-12-19')).toBeNull();
  });

  it('counts a Score of 0 as played', () => {
    expect(recordDailyScore({}, '2026-12-18', 0).bests).toEqual({ '2026-12-18': 0 });
    expect(recordDailyScore({}, '2026-12-18', Number.NaN).result.score).toBe(0);
  });

  it('reads back saved best Scores, keeping only real dates and sound Scores', () => {
    expect(parseDailyBests({ '2026-12-18': 640, '2026-12-17': 12.9, nope: 3, '2026-02-30': 4, '2026-12-16': -1, '2026-12-15': '9' })).toEqual({ '2026-12-18': 640, '2026-12-17': 12 });
    expect(parseDailyBests(null)).toEqual({});
    expect(parseDailyBests([1, 2])).toEqual({});
  });
});
