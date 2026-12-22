/**
 * Reputation per Venue (#76, PRD §8.2): each Venue's crowd weights its own
 * priorities, and a Set moves the Venue's Reputation up or down by how well it
 * suited them, scaled by how long the Set was.
 */
import { describe, expect, it } from 'vitest';
import {
  clampReputation,
  EMPTY_PROGRESS,
  priorityRatings,
  recordSet,
  REPUTATION_MAX,
  REPUTATION_PARAMS,
  REPUTATION_PRIORITIES,
  REPUTATION_START,
  reputationChange,
  setRating,
  topPriorities,
  validateVenuePriorities,
  venueReputation,
  type ReputationSet,
  type SetVenue,
} from '../src/index.ts';
import { setSummary } from './set-summary.ts';

const FULL = REPUTATION_PARAMS.fullSetSeconds;

/** A full-length Set that went perfectly on every priority. */
const great: ReputationSet = {
  seconds: FULL,
  averageEnergy: 100,
  transitions: 6,
  cleanTransitions: 6,
  bestCombo: 6,
  dropsLanded: 4,
  trainwrecks: 0,
  deadAirs: 0,
  requestsMet: 3,
  requestsMissed: 0,
  favouredGenreShare: 1,
};
/** A full-length Set that went badly on every priority. */
const awful: ReputationSet = {
  seconds: FULL,
  averageEnergy: 0,
  transitions: 6,
  cleanTransitions: 0,
  bestCombo: 0,
  dropsLanded: 0,
  trainwrecks: 3,
  deadAirs: 2,
  requestsMet: 0,
  requestsMissed: 2,
  favouredGenreShare: 0,
};

/** A party crowd that wants energy and Drops, and a picky one that wants clean mixing. */
const PARTY = { crowdEnergy: 3, drops: 2 };
const PICKY = { cleanTransitions: 3, noTrainwrecks: 2 };

describe('Reputation ratings', () => {
  it('rates each priority from 0 to 1', () => {
    expect(Object.values(priorityRatings(great))).toEqual(REPUTATION_PRIORITIES.map(() => 1));
    expect(Object.values(priorityRatings(awful))).toEqual(REPUTATION_PRIORITIES.map(() => 0));
    expect(
      priorityRatings({ ...great, averageEnergy: 50, cleanTransitions: 3, bestCombo: 3, dropsLanded: 2, trainwrecks: 1, deadAirs: 1, requestsMet: 1, requestsMissed: 1, favouredGenreShare: 0.25 }),
    ).toEqual({
      crowdEnergy: 0.5,
      cleanTransitions: 0.5,
      combo: 0.5,
      drops: 0.5,
      noTrainwrecks: expect.closeTo(2 / 3, 9),
      noDeadAir: 0.5,
      genreFit: 0.25,
      requests: 0.5,
    });
    // No Transitions is no credit for clean ones.
    expect(priorityRatings({ ...great, transitions: 0, cleanTransitions: 0 }).cleanTransitions).toBe(0);
  });

  it('leaves out Genre fit and Requests when they didn’t come up in the Set', () => {
    const ratings = priorityRatings({ ...great, requestsMet: 0, requestsMissed: 0, favouredGenreShare: null });
    expect(ratings.requests).toBeNull();
    expect(ratings.genreFit).toBeNull();
    // A Venue that cares about Genre fit judges a Set with no favoured Genre on its other priorities only.
    const set: ReputationSet = { ...awful, averageEnergy: 100, favouredGenreShare: null, requestsMet: 0, requestsMissed: 0 };
    expect(setRating(set, { crowdEnergy: 1, genreFit: 3, requests: 2 })).toBe(1);
    expect(setRating({ ...set, favouredGenreShare: 0 }, { crowdEnergy: 1, genreFit: 3 })).toBeCloseTo(1 / 4, 9);
    expect(setRating(set, { genreFit: 1 })).toBe(0.5);
  });

  it('averages the ratings by the Venue’s weights', () => {
    const energyOnly: ReputationSet = { ...awful, averageEnergy: 100, dropsLanded: 4 };
    expect(setRating(energyOnly, PARTY)).toBe(1);
    expect(setRating(energyOnly, PICKY)).toBe(0);
    expect(setRating({ ...awful, averageEnergy: 100 }, PARTY)).toBeCloseTo(3 / 5, 9);
    // A Venue with no priorities is indifferent.
    expect(setRating(great, {})).toBe(0.5);
  });
});

describe('Reputation change at the end of a Set', () => {
  it('goes up for a Set that suits the Venue and down for one that doesn’t, by up to the most a Set can move it', () => {
    expect(reputationChange(great, PARTY)).toBe(REPUTATION_PARAMS.maxChange);
    expect(reputationChange(awful, PARTY)).toBe(-REPUTATION_PARAMS.maxChange);
    expect(reputationChange({ ...awful, averageEnergy: 50, dropsLanded: 2 }, PARTY)).toBe(0);
  });

  it('depends on the Venue: the same Set is liked by one crowd and not another', () => {
    const partySet: ReputationSet = { ...awful, averageEnergy: 90, dropsLanded: 4, transitions: 4, cleanTransitions: 1 };
    expect(reputationChange(partySet, PARTY)).toBeGreaterThan(0);
    expect(reputationChange(partySet, PICKY)).toBeLessThan(0);
  });

  it('is scaled by the Set’s length, so a short Set moves it less and an empty one not at all', () => {
    expect(reputationChange({ ...great, seconds: FULL / 2 }, PARTY)).toBe(REPUTATION_PARAMS.maxChange / 2);
    expect(reputationChange({ ...great, seconds: FULL * 3 }, PARTY)).toBe(REPUTATION_PARAMS.maxChange);
    expect(reputationChange({ ...awful, seconds: 0 }, PARTY)).toBe(0);
    expect(Object.is(reputationChange({ ...awful, seconds: 1 }, PARTY), 0)).toBe(true);
  });

  it('is saved with progress for the Venue the Set was played at, and kept between 0 and 100', () => {
    const club: SetVenue = { id: 'club', name: 'the Club', priorities: PARTY };
    expect(venueReputation(EMPTY_PROGRESS, 'club')).toBe(REPUTATION_START);

    const first = recordSet(EMPTY_PROGRESS, setSummary(great), club);
    expect(first.progress.reputation).toEqual({ club: REPUTATION_START + REPUTATION_PARAMS.maxChange });
    expect(first.summary.reputation).toEqual({ venue: 'club', venueName: 'the Club', before: REPUTATION_START, after: REPUTATION_START + REPUTATION_PARAMS.maxChange });

    // It can't fall below 0.
    const bad = recordSet(EMPTY_PROGRESS, setSummary(awful), club);
    expect(bad.summary.reputation).toMatchObject({ before: 0, after: 0 });

    // Or rise above 100. Other Venues are left alone.
    const near = { ...EMPTY_PROGRESS, reputation: { club: 95, warehouse: 30 } };
    expect(recordSet(near, setSummary(great), club).progress.reputation).toEqual({ club: REPUTATION_MAX, warehouse: 30 });

    // No Venue, no change.
    expect(recordSet(EMPTY_PROGRESS, setSummary(great), null).summary.reputation).toBeNull();
    expect(clampReputation(Number.NaN)).toBe(REPUTATION_START);
  });
});

describe('Venue priorities', () => {
  it('must name known priorities with weights of 0 or more, at least one above 0', () => {
    expect(validateVenuePriorities(PARTY)).toBeNull();
    expect(validateVenuePriorities({ crowdEnergy: 1, drops: 0 })).toBeNull();
    expect(validateVenuePriorities(null)).toBe('must be an object');
    expect(validateVenuePriorities([])).toBe('must be an object');
    expect(validateVenuePriorities({})).toBe('must name at least one priority');
    expect(validateVenuePriorities({ vibes: 1 })).toMatch(/^vibes is not a priority/);
    expect(validateVenuePriorities({ drops: -1 })).toBe('drops must be a number of 0 or more');
    expect(validateVenuePriorities({ drops: '2' })).toBe('drops must be a number of 0 or more');
    expect(validateVenuePriorities({ drops: 0 })).toBe('must give at least one priority a weight above 0');
  });

  it('names what a crowd cares about most', () => {
    expect(topPriorities({ crowdEnergy: 3, drops: 2, noDeadAir: 1 })).toEqual(['crowdEnergy', 'drops']);
    expect(topPriorities({ drops: 0, combo: 1 })).toEqual(['combo']);
  });
});
