/**
 * What the player can pick in the Booth builder (PRD §3.1, §8.1, #81): each
 * Deck Model, Mixer Model and Venue is unlocked, locked until an amount of XP
 * (`UNLOCKS`, ADR-0040), or not built yet and coming soon. In Free Play
 * everything that's built is unlocked. A Seasonal Venue is open only in its
 * season (#119), whatever the Mode. And the Career's Venue ladder, from a
 * house party to the festival headline slot.
 */
import { unlocksEverything, type Mode } from './mode.ts';
import { isUnlocked, UNLOCKS, type Progress, type Unlock } from './progress.ts';
import { describeSeason, inSeason, SEASONAL_VENUES, seasonalVenue, type SeasonalVenue } from './seasonal.ts';

/** Whether a piece of gear or a Venue can be picked, and if not, why. */
export type Availability =
  | { status: 'unlocked' }
  | { status: 'locked'; xp: number; /** How to unlock it, in words. */ how: string }
  /** Not built yet. Says what will unlock it, if anything. */
  | { status: 'coming-soon'; xp: number; how: string }
  /** A Seasonal Venue out of its season. Says when it's open. */
  | { status: 'out-of-season'; how: string };

const formatXp = (xp: number) => new Intl.NumberFormat('en-GB').format(xp);

export function unlockRequirement(xp: number): string {
  return xp > 0 ? `Reach ${formatXp(xp)} XP to unlock` : 'Unlocked from the start';
}

/**
 * Whether a Deck Model, Mixer Model or Venue can be picked in a Mode with the
 * player's progress. `built` is false for gear or a Venue the app doesn't have
 * yet. Anything not in the unlock table is unlocked from the start. A
 * Seasonal Venue is out of season on any `date` outside its season; without a
 * date, seasons aren't checked.
 */
export function availability(
  id: string,
  { mode, progress, built = true, date }: { mode: Mode; progress: Progress; built?: boolean; date?: Date },
  unlocks: readonly Unlock[] = UNLOCKS,
  seasonal: readonly SeasonalVenue[] = SEASONAL_VENUES,
): Availability {
  const needed = unlocks.find((unlock) => unlock.id === id)?.xp ?? 0;
  if (!built) return { status: 'coming-soon', xp: needed, how: needed > 0 ? `Coming soon: reach ${formatXp(needed)} XP to unlock` : 'Coming soon' };
  const season = seasonalVenue(id, seasonal)?.season;
  if (season && date && !inSeason(season, date)) return { status: 'out-of-season', how: describeSeason(season) };
  if (unlocksEverything(mode) || needed === 0 || isUnlocked(progress, id, unlocks)) return { status: 'unlocked' };
  return { status: 'locked', xp: needed, how: unlockRequirement(needed) };
}

/** One rung of the Career's Venue ladder. */
export interface VenueRung {
  /** The Venue's id, as in `UNLOCKS`. */
  id: string;
  /** Its name on the ladder. */
  name: string;
  /** One line about the room. */
  blurb: string;
}

/**
 * The Career's Venue ladder (PRD §8.1, §7.1), smallest room first. Its XP
 * thresholds are the Venues' unlocks. The Career starts at the house party;
 * the Club is open from the start too, as it's where the Tutorial and the
 * Daily Challenge are played.
 */
export const VENUE_LADDER: readonly VenueRung[] = [
  { id: 'house-party', name: 'House party', blurb: 'A student flat, fairy lights and a neighbour banging on the wall.' },
  { id: 'club', name: 'The Club', blurb: 'A classic dance club: moving heads, lasers and a crowd that wants to dance.' },
  { id: 'warehouse', name: 'Underground warehouse', blurb: 'Dark, strobes, smoke, and a packed, sweaty crowd.' },
  { id: 'festival', name: 'Festival headline', blurb: 'The headline slot on the festival’s main stage.' },
];
