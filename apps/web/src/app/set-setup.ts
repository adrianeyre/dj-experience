/**
 * What the player picks before a Set (PRD §3.1, §8.1): the Mode, the
 * challenge in Challenge Mode, and the Booth: a Deck Model for each Deck, a
 * Mixer Model and a Venue. The Booth on screen follows these picks, and the
 * next Set starts with them.
 *
 * Gear and Venues unlock with XP (saved progress, ADR-0040), except in Free Play, where everything that's
 * built is unlocked. A pick that's locked in the Mode chosen (say, after
 * switching from Free Play to Career) goes back to the starting gear or Venue.
 * The Tutorial always uses the starting Booth in the Club. The Daily Challenge
 * is played in the Club too, so its crowd is the same for everyone, with the
 * player's own Deck Models and Mixer Model. A Seasonal Venue can be picked
 * only in its season, by the player's own calendar (#119).
 */
import { DECK_IDS, SAMPLER_IDS, type DeckId, type SamplerId } from '@dj-experience/audio-engine';
import {
  availability,
  DEFAULT_CHALLENGE_ID,
  DEFAULT_MODE,
  findChallenge,
  seasonalVenue,
  UNLOCKS,
  VENUE_LADDER,
  type Availability,
  type ChallengeDefinition,
  type Difficulty,
  type Mode,
  type Progress,
} from '@dj-experience/game';
import { useSyncExternalStore } from 'react';
import { DEFAULT_BOOTH, type BoothChoice } from './gear/booth.ts';
import { getProgress } from './progress/progress.ts';
import { DEFAULT_VENUE, VENUE_BLURBS, VENUE_NAMES, VENUES, type VenueId } from './venue/venues.ts';

export interface SetSetup {
  mode: Mode;
  /** The challenge picked for Challenge Mode. */
  challengeId: string;
  booth: BoothChoice;
  venue: VenueId;
}

export const DEFAULT_SETUP: SetSetup = { mode: DEFAULT_MODE, challengeId: DEFAULT_CHALLENGE_ID, booth: DEFAULT_BOOTH, venue: DEFAULT_VENUE };

export function isVenueId(id: string): id is VenueId {
  return Object.hasOwn(VENUES, id);
}

/** Whether gear (a Deck Model or Mixer Model) can be picked: it's built if the app has its manifest. */
export const gearAvailability = (id: string, mode: Mode, progress: Progress): Availability => availability(id, { mode, progress });
export const venueAvailability = (id: string, mode: Mode, progress: Progress, date: Date = new Date()): Availability =>
  availability(id, { mode, progress, built: isVenueId(id), date });

/** The XP a Venue unlocks at. */
const unlockXp = (id: string) => UNLOCKS.find((unlock) => unlock.id === id)?.xp ?? 0;

export interface VenueChoice {
  id: string;
  name: string;
  blurb: string | null;
  /** Its rung on the Career's ladder, from 1; null for a Venue off the ladder. */
  rung: number | null;
  /** The season's name, for a Seasonal Venue (#119). */
  season: string | null;
}

/** Where a Venue off the ladder comes on the menu: by its unlock, with the Seasonal Venues last. */
const menuOrder = (id: string) => (seasonalVenue(id) ? Number.POSITIVE_INFINITY : unlockXp(id));

/** Every Venue the player can see: the Career's ladder, then the built Venues not on it, in the order they unlock, then the Seasonal Venues. */
export function venueChoices(): readonly VenueChoice[] {
  const onLadder = VENUE_LADDER.map((rung, index) => ({ id: rung.id, name: rung.name, blurb: rung.blurb, rung: index + 1, season: null }));
  const others = (Object.keys(VENUES) as VenueId[])
    .filter((id) => !VENUE_LADDER.some((rung) => rung.id === id))
    .toSorted((a, b) => menuOrder(a) - menuOrder(b))
    .map((id) => ({ id, name: VENUE_NAMES[id], blurb: VENUE_BLURBS[id] ?? null, rung: null, season: seasonalVenue(id)?.name ?? null }));
  return [...onLadder, ...others];
}

const unlocked = (status: Availability) => status.status === 'unlocked';

/** Puts back the starting gear or Venue for any pick that's locked in the setup's Mode, or out of season on `date`, and a known challenge. */
export function resolveSetup(setup: SetSetup, progress: Progress, date: Date = new Date()): SetSetup {
  const decks = Object.fromEntries(
    DECK_IDS.map((deck) => [deck, unlocked(gearAvailability(setup.booth.decks[deck], setup.mode, progress)) ? setup.booth.decks[deck] : DEFAULT_BOOTH.decks[deck]]),
  ) as Record<DeckId, string>;
  const mixer = unlocked(gearAvailability(setup.booth.mixer, setup.mode, progress)) ? setup.booth.mixer : DEFAULT_BOOTH.mixer;
  // A sampler slot is empty by default, and goes back to empty when its Sampler Model is locked (ADR-0056).
  const samplers: Partial<Record<SamplerId, string>> = {};
  for (const side of SAMPLER_IDS) {
    const id = setup.booth.samplers?.[side];
    if (id && unlocked(gearAvailability(id, setup.mode, progress))) samplers[side] = id;
  }
  const venue = unlocked(venueAvailability(setup.venue, setup.mode, progress, date)) ? setup.venue : DEFAULT_VENUE;
  const challengeId = findChallenge(setup.challengeId) ? setup.challengeId : DEFAULT_CHALLENGE_ID;
  const same =
    DECK_IDS.every((deck) => decks[deck] === setup.booth.decks[deck]) &&
    mixer === setup.booth.mixer &&
    SAMPLER_IDS.every((side) => samplers[side] === setup.booth.samplers?.[side]) &&
    venue === setup.venue &&
    challengeId === setup.challengeId;
  if (same) return setup;
  return { ...setup, challengeId, booth: Object.keys(samplers).length > 0 ? { decks, mixer, samplers } : { decks, mixer }, venue };
}

/** The Venue every Daily Challenge is played at, so its crowd is the same for everyone (#90). */
export const DAILY_CHALLENGE_VENUE: VenueId = DEFAULT_VENUE;

/** The Booth and Venue a Set is played with: the Tutorial always uses the starting Booth in the Club, and the Daily Challenge is always in the Club. */
export function playedBooth(setup: SetSetup): { booth: BoothChoice; venue: VenueId } {
  if (setup.mode === 'tutorial') return { booth: DEFAULT_BOOTH, venue: DEFAULT_VENUE };
  if (setup.mode === 'dailyChallenge') return { booth: setup.booth, venue: DAILY_CHALLENGE_VENUE };
  return { booth: setup.booth, venue: setup.venue };
}

/** The Daily Challenge is the same for everyone, so its Score is always on this Difficulty (#90). */
export const DAILY_CHALLENGE_DIFFICULTY: Difficulty = 'normal';

/** The Difficulty a Set in a Mode is played on: the player's choice, except in the Tutorial and the Daily Challenge. */
export function playedDifficulty(mode: Mode, chosen: Difficulty): Difficulty {
  // The Tutorial is practice: always the most forgiving crowd.
  if (mode === 'tutorial') return 'forgiving';
  if (mode === 'dailyChallenge') return DAILY_CHALLENGE_DIFFICULTY;
  return chosen;
}

/** The challenge a Set is played for, in Challenge Mode. */
export function setupChallenge(setup: SetSetup): ChallengeDefinition | null {
  return setup.mode === 'challenge' ? findChallenge(setup.challengeId) : null;
}

export interface SetupStore {
  get(): SetSetup;
  /** Changes some picks. Locked picks are put back to the starting ones. A sampler slot set to null is emptied. */
  update(change: Partial<Omit<SetSetup, 'booth'>> & { decks?: Partial<Record<DeckId, string>>; mixer?: string; samplers?: Partial<Record<SamplerId, string | null>> }): void;
  subscribe(listener: () => void): () => void;
}

export function createSetupStore(progress: () => Progress, initial: SetSetup = DEFAULT_SETUP, now: () => Date = () => new Date()): SetupStore {
  let setup = resolveSetup(initial, progress(), now());
  const listeners = new Set<() => void>();
  return {
    get: () => setup,
    update({ decks, mixer, samplers, ...rest }) {
      const chosen: Partial<Record<SamplerId, string>> = {};
      for (const side of SAMPLER_IDS) {
        const id = samplers && Object.hasOwn(samplers, side) ? samplers[side] : setup.booth.samplers?.[side];
        if (id) chosen[side] = id;
      }
      const next = resolveSetup(
        {
          ...setup,
          ...rest,
          booth: { decks: { ...setup.booth.decks, ...decks }, mixer: mixer ?? setup.booth.mixer, ...(Object.keys(chosen).length > 0 ? { samplers: chosen } : {}) },
        },
        progress(),
        now(),
      );
      if (JSON.stringify(next) === JSON.stringify(setup)) return;
      setup = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's picks for the next Set. */
export const setSetup = createSetupStore(getProgress);

declare global {
  interface Window {
    /** The Mode and Booth picked for the next Set, for the browser tests. */
    djSetup?: SetupStore;
  }
}
if (typeof window !== 'undefined') window.djSetup = setSetup;

export function useSetSetup(): SetSetup {
  return useSyncExternalStore(setSetup.subscribe, setSetup.get, setSetup.get);
}
