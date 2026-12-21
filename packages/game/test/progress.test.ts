/**
 * XP, unlocks and progress (#75, PRD §8.2, ADR-0020): XP is earned from the
 * Score at the end of a Set, not in Free Play; XP thresholds unlock gear,
 * Venues and cosmetics, defined as data; saved progress is read back safely.
 */
import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROGRESS,
  isUnlocked,
  nextUnlock,
  parseProgress,
  PROGRESS_KEYS,
  recordSet,
  summariseSet,
  UNLOCK_KINDS,
  UNLOCKS,
  unlocksAt,
  type Progress,
  type SetVenue,
} from '../src/index.ts';
import { Scenario } from './scenario.ts';
import { setSummary } from './set-summary.ts';

const CLUB: SetVenue = { id: 'club', name: 'the Club', priorities: { crowdEnergy: 1 } };

describe('XP from a Set', () => {
  it('is earned from the Score at the end of a Set', () => {
    const { progress, xpEarned } = recordSet(EMPTY_PROGRESS, setSummary({ score: 4321 }), CLUB);
    expect(xpEarned).toBe(432);
    expect(progress.xp).toBe(432);
    expect(progress.setsPlayed).toBe(1);
    const again = recordSet(progress, setSummary({ score: 1000 }), CLUB);
    expect(again.progress.xp).toBe(532);
    expect(again.progress.setsPlayed).toBe(2);
  });

  it('is not earned in Free Play, which changes no progress at all', () => {
    const summary = setSummary({ score: 50_000, mode: 'freePlay', seconds: 1200, averageEnergy: 100 });
    expect(summary.xpEarned).toBe(0);
    const outcome = recordSet(EMPTY_PROGRESS, summary, CLUB);
    expect(outcome.progress).toBe(EMPTY_PROGRESS);
    expect(outcome.xpEarned).toBe(0);
    expect(outcome.unlocked).toEqual([]);
    expect(outcome.summary).toMatchObject({ xpEarned: 0, unlocks: [], reputation: null });
  });

  it('is none for a Free Play Set Summary', () => {
    const scenario = new Scenario();
    scenario.run(1);
    expect(summariseSet(scenario.simulation.getSnapshot(), [], { difficulty: 'forgiving', mode: 'freePlay' })).toMatchObject({ mode: 'freePlay', xpEarned: 0 });
    expect(summariseSet(scenario.simulation.getSnapshot(), [], { difficulty: 'forgiving' }).mode).toBe('career');
  });
});

describe('Unlocks', () => {
  it('are data: unique ids, every kind, thresholds in order, and a starting Booth and Venue at 0 XP', () => {
    const ids = UNLOCKS.map((unlock) => unlock.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const kind of UNLOCK_KINDS) expect(UNLOCKS.some((unlock) => unlock.kind === kind && unlock.xp > 0)).toBe(true);
    const thresholds = UNLOCKS.map((unlock) => unlock.xp);
    expect(thresholds).toEqual(thresholds.toSorted((a, b) => a - b));
    for (const unlock of UNLOCKS) expect(Number.isInteger(unlock.xp) && unlock.xp >= 0).toBe(true);
    const starting = unlocksAt(0).map((unlock) => unlock.kind);
    expect(starting).toEqual(expect.arrayContaining(['deckModel', 'mixerModel', 'venue']));
    // The starting gear (with the five Deck Models open to everyone), and the Venues open from the start: the Club, the house party the Career starts at, the pirate radio stream to practise in, and New Year's Eve in its season (#119).
    expect(unlocksAt(0).map((unlock) => unlock.id)).toEqual([
      'compact-digital',
      'club-mixer',
      'club-digital',
      'apex-digital',
      'neon-digital',
      'studio-turntable',
      'vintage-turntable',
      'club',
      'house-party',
      'pirate-radio',
      'new-years-eve',
    ]);
  });

  it('happen when XP reaches a threshold', () => {
    const [first, second] = UNLOCKS.filter((unlock) => unlock.xp > 0);
    expect(nextUnlock(0)).toEqual(first);
    expect(nextUnlock(first!.xp - 1)).toEqual(first);
    expect(nextUnlock(first!.xp)).toEqual(second);
    expect(nextUnlock(Number.MAX_SAFE_INTEGER)).toBeNull();

    // Just short of the first threshold: nothing.
    const short = recordSet(EMPTY_PROGRESS, setSummary({ score: (first!.xp - 1) * 10 }), CLUB);
    expect(short.unlocked).toEqual([]);
    expect(short.summary.unlocks).toEqual([]);
    expect(isUnlocked(short.progress, first!.id)).toBe(false);

    // One more point of XP reaches it.
    const reached = recordSet(short.progress, setSummary({ score: 10 }), CLUB);
    expect(reached.unlocked).toEqual([first]);
    expect(reached.summary.unlocks).toEqual([first!.name]);
    expect(isUnlocked(reached.progress, first!.id)).toBe(true);
    expect(reached.progress.unlocks).toContain(first!.id);
  });

  it('can come several at once, in threshold order, and never twice', () => {
    const big = recordSet(EMPTY_PROGRESS, setSummary({ score: 30_000 }), CLUB);
    expect(big.progress.xp).toBe(3000);
    expect(big.unlocked.map((unlock) => unlock.id)).toEqual(UNLOCKS.filter((unlock) => unlock.xp > 0 && unlock.xp <= 3000).map((unlock) => unlock.id));
    const after = recordSet(big.progress, setSummary({ score: 10 }), CLUB);
    expect(after.unlocked).toEqual([]);
  });

  it('are never taken away, even if a threshold is later raised', () => {
    const progress: Progress = { ...EMPTY_PROGRESS, xp: 100, unlocks: ['warehouse'] };
    expect(isUnlocked(progress, 'warehouse')).toBe(true);
    expect(isUnlocked(progress, 'festival')).toBe(false);
    expect(recordSet(progress, setSummary({ score: 0 }), CLUB).progress.unlocks).toContain('warehouse');
  });
});

describe('Saved progress', () => {
  it('is saved under one key per part', () => {
    expect([...PROGRESS_KEYS].toSorted()).toEqual(Object.keys(EMPTY_PROGRESS).toSorted());
  });

  it('reads back what was saved', () => {
    const progress: Progress = { xp: 1234, setsPlayed: 5, unlocks: ['club', 'house-party'], reputation: { club: 42 }, achievements: { 'first-scratch': '2026-12-18T10:00:00.000Z' }, dailyBests: { '2026-12-18': 640 } };
    expect(parseProgress({ ...progress })).toEqual(progress);
    expect(parseProgress({})).toEqual(EMPTY_PROGRESS);
  });

  it('keeps what is sound in a corrupt or hand-edited record', () => {
    expect(
      parseProgress({
        xp: -5,
        setsPlayed: 3.7,
        unlocks: ['club', 7, 'club', null],
        reputation: { club: 250, warehouse: 'lots', festival: -3 },
        achievements: { 'first-scratch': '2026-12-18', 'big-night': true },
        dailyBests: { '2026-12-18': 640.6, '2026-02-30': 100, yesterday: 50, '2026-12-17': -1, '2026-12-16': 'lots' },
      }),
    ).toEqual({ xp: 0, setsPlayed: 3, unlocks: ['club'], reputation: { club: 100, festival: 0 }, achievements: { 'first-scratch': '2026-12-18' }, dailyBests: { '2026-12-18': 640 } });
    expect(parseProgress({ xp: 'a lot', unlocks: 'club', reputation: [], achievements: null })).toEqual(EMPTY_PROGRESS);
  });
});
