/**
 * Career progress (PRD §8.2, ADR-0020, #75): XP, unlocks, Reputation with each
 * Venue, Achievements and the Daily Challenge's best Score for each date
 * (#90). XP is earned from the Score at the end of a Set, one point per ten
 * of Score, but not in Free Play. Reaching an XP threshold
 * unlocks a Deck Model, Mixer Model, Venue or cosmetic; the thresholds are
 * data (`UNLOCKS`), and an unlock is never taken away, even if a threshold is
 * later raised.
 *
 * These are pure rules. The app saves `Progress` through the persistence
 * repository and shows it.
 */
import { cosmeticXpUnlocks } from './cosmetics.ts';
import { parseDailyBests } from './daily.ts';
import { earnsProgress } from './mode.ts';
import { clampReputation, reputationChange, REPUTATION_START, type VenuePriorities } from './reputation.ts';
import type { SetSummary } from './summary.ts';

export const UNLOCK_KINDS = ['deckModel', 'mixerModel', 'samplerModel', 'venue', 'cosmetic'] as const;
export type UnlockKind = (typeof UNLOCK_KINDS)[number];

export const UNLOCK_KIND_LABELS: Record<UnlockKind, string> = {
  deckModel: 'Deck Model',
  mixerModel: 'Mixer Model',
  samplerModel: 'Sampler Model',
  venue: 'Venue',
  cosmetic: 'Cosmetic',
};

/** Something the player unlocks by reaching an XP threshold. */
export interface Unlock {
  /** Unique across every kind: a Gear Manifest's id, a Venue's id or a cosmetic's id. */
  id: string;
  kind: UnlockKind;
  name: string;
  /** Total XP at which it unlocks. 0 is unlocked from the start. */
  xp: number;
}

/**
 * Everything XP unlocks, in threshold order. The gear ids match the gear
 * manifests (#94); the Cosmetics unlocked by XP come from the Cosmetics' own
 * data (#120). Seasonal Venues (#119) are open to everyone in their season.
 */
const GEAR_AND_VENUE_UNLOCKS: readonly Unlock[] = [
  { id: 'compact-digital', kind: 'deckModel', name: 'Kova Pulse RX', xp: 0 },
  { id: 'club-mixer', kind: 'mixerModel', name: 'Kova MX-4 Club', xp: 0 },
  // Five more Deck Models, open to everyone from the start.
  { id: 'club-digital', kind: 'deckModel', name: 'Kova Nexa 3', xp: 0 },
  { id: 'apex-digital', kind: 'deckModel', name: 'Kova Apex X1', xp: 0 },
  { id: 'neon-digital', kind: 'deckModel', name: 'Kova Strata 7 Neon', xp: 0 },
  { id: 'studio-turntable', kind: 'deckModel', name: 'Kova DD-15 Studio', xp: 0 },
  { id: 'vintage-turntable', kind: 'deckModel', name: 'Kova BD-7 Belt Drive', xp: 0 },
  { id: 'club', kind: 'venue', name: 'the Club', xp: 0 },
  { id: 'house-party', kind: 'venue', name: 'the House Party', xp: 0 },
  { id: 'pirate-radio', kind: 'venue', name: 'the Pirate Radio stream', xp: 0 },
  { id: 'new-years-eve', kind: 'venue', name: "the New Year's Eve party", xp: 0 },
  { id: 'vinyl-turntable', kind: 'deckModel', name: 'Kova DD-12 Direct Drive', xp: 1000 },
  { id: 'beach-bar', kind: 'venue', name: 'the Beach Bar', xp: 1500 },
  { id: 'silent-disco', kind: 'venue', name: 'the Silent Disco', xp: 2000 },
  { id: 'battle-mixer', kind: 'mixerModel', name: 'Kova SX-2 Battle', xp: 2500 },
  { id: 'battle-turntable', kind: 'deckModel', name: 'Kova BX-3 Battle', xp: 3000 },
  { id: 'wedding', kind: 'venue', name: 'the Wedding', xp: 3500 },
  { id: 'warehouse', kind: 'venue', name: 'the Warehouse', xp: 4000 },
  // Mid-Career (#177): both sampler slots open together, either side of the Decks.
  { id: 'step-sampler', kind: 'samplerModel', name: 'Kova SP-16', xp: 4500 },
  { id: 'rooftop', kind: 'venue', name: 'the Rooftop', xp: 5000 },
  { id: 'flagship-digital', kind: 'deckModel', name: 'Kova CX-9 Flagship', xp: 6000 },
  { id: 'festival', kind: 'venue', name: 'the Festival main stage', xp: 12000 },
  { id: 'space-station', kind: 'venue', name: 'the Space Station', xp: 16000 },
  { id: 'arena', kind: 'venue', name: 'the Arena', xp: 20000 },
  // Nine more Venues across the Career.
  { id: 'jazz-cellar', kind: 'venue', name: 'the Jazz Cellar', xp: 1200 },
  { id: 'roller-disco', kind: 'venue', name: 'the Roller Disco', xp: 2200 },
  { id: 'river-boat', kind: 'venue', name: 'the River Boat', xp: 2800 },
  { id: 'casino-lounge', kind: 'venue', name: 'the Casino Lounge', xp: 3800 },
  { id: 'car-park', kind: 'venue', name: 'the Multi-Storey Car Park', xp: 4200 },
  { id: 'forest-rave', kind: 'venue', name: 'the Forest Rave', xp: 5500 },
  { id: 'aquarium', kind: 'venue', name: 'the Aquarium', xp: 7000 },
  { id: 'ski-lodge', kind: 'venue', name: 'the Ski Lodge', xp: 8000 },
  { id: 'desert-rave', kind: 'venue', name: 'the Desert Rave', xp: 10000 },
];

export const UNLOCKS: readonly Unlock[] = [...GEAR_AND_VENUE_UNLOCKS, ...cosmeticXpUnlocks()].toSorted((a, b) => a.xp - b.xp);

/** The player's career-wide progress. Achievements map each unlocked Achievement's id to the date it unlocked, in the player's own calendar (YYYY-MM-DD). */
export interface Progress {
  xp: number;
  /** Sets that counted towards progress: every Set except Free Play ones. */
  setsPlayed: number;
  /** The ids of everything unlocked so far. */
  unlocks: readonly string[];
  /** Each Venue's Reputation, by Venue id. A Venue not here is at `REPUTATION_START`. */
  reputation: Readonly<Record<string, number>>;
  achievements: Readonly<Record<string, string>>;
  /** The best Daily Challenge Score for each date played (YYYY-MM-DD), kept in this browser only (ADR-0022). */
  dailyBests: Readonly<Record<string, number>>;
}

export const EMPTY_PROGRESS: Progress = { xp: 0, setsPlayed: 0, unlocks: [], reputation: {}, achievements: {}, dailyBests: {} };

/** The keys `Progress` is saved under, one record each (ADR-0037). */
export const PROGRESS_KEYS = ['xp', 'setsPlayed', 'unlocks', 'reputation', 'achievements', 'dailyBests'] as const satisfies readonly (keyof Progress)[];

/** Everything unlocked at a total XP. */
export function unlocksAt(xp: number, unlocks: readonly Unlock[] = UNLOCKS): Unlock[] {
  return unlocks.filter((unlock) => unlock.xp <= xp);
}

/** The next thing to unlock above a total XP, or null when everything is unlocked. */
export function nextUnlock(xp: number, unlocks: readonly Unlock[] = UNLOCKS): Unlock | null {
  return unlocks.filter((unlock) => unlock.xp > xp).reduce<Unlock | null>((next, unlock) => (next === null || unlock.xp < next.xp ? unlock : next), null);
}

/** Whether the player has unlocked something: saved as unlocked, or within their XP. */
export function isUnlocked(progress: Progress, id: string, unlocks: readonly Unlock[] = UNLOCKS): boolean {
  if (progress.unlocks.includes(id)) return true;
  const unlock = unlocks.find((candidate) => candidate.id === id);
  return unlock !== undefined && unlock.xp <= progress.xp;
}

/** A Venue's Reputation, or the starting Reputation if the player hasn't played there. */
export function venueReputation(progress: Progress, venue: string): number {
  return progress.reputation[venue] ?? REPUTATION_START;
}

/** The highest Reputation with any Venue. */
export function bestReputation(progress: Progress): number {
  return Math.max(REPUTATION_START, ...Object.values(progress.reputation));
}

/** The Venue a Set was played at, with what its crowd cares about. */
export interface SetVenue {
  id: string;
  name: string;
  priorities: VenuePriorities;
}

export interface SetOutcome {
  progress: Progress;
  xpEarned: number;
  /** What the Set's XP unlocked, in threshold order. */
  unlocked: Unlock[];
  /** The Set Summary with XP, unlocks and Reputation filled in. */
  summary: SetSummary;
}

/**
 * Adds a finished Set to the player's progress: XP from its Score, anything
 * that XP unlocks, and the Venue's Reputation. A Free Play Set changes
 * nothing. Pure: the progress passed in is never changed.
 */
export function recordSet(progress: Progress, summary: SetSummary, venue: SetVenue | null, unlocks: readonly Unlock[] = UNLOCKS): SetOutcome {
  if (!earnsProgress(summary.mode)) {
    return { progress, xpEarned: 0, unlocked: [], summary: { ...summary, xpEarned: 0, unlocks: [], reputation: null } };
  }
  const xpEarned = summary.xpEarned;
  const xp = progress.xp + xpEarned;
  const unlocked = unlocksAt(xp, unlocks).filter((unlock) => !isUnlocked(progress, unlock.id, unlocks));
  const known = new Set(progress.unlocks);
  const allUnlocked = [...progress.unlocks, ...unlocksAt(xp, unlocks).map((unlock) => unlock.id).filter((id) => !known.has(id))];

  let reputation = progress.reputation;
  let change: SetSummary['reputation'] = null;
  if (venue) {
    const before = venueReputation(progress, venue.id);
    const after = clampReputation(before + reputationChange(summary, venue.priorities));
    reputation = { ...progress.reputation, [venue.id]: after };
    change = { venue: venue.id, venueName: venue.name, before, after };
  }

  const next: Progress = { ...progress, xp, setsPlayed: progress.setsPlayed + 1, unlocks: allUnlocked, reputation };
  return {
    progress: next,
    xpEarned,
    unlocked,
    summary: { ...summary, unlocks: unlocked.map((unlock) => unlock.name), reputation: change },
  };
}

const wholeNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads saved progress, one value per key, keeping whatever is sound. Anything
 * of the wrong shape (a hand-edited or corrupt record) falls back to its empty
 * value, so bad data never stops the game.
 */
export function parseProgress(saved: Partial<Record<keyof Progress, unknown>>): Progress {
  const unlocks = Array.isArray(saved.unlocks) ? [...new Set(saved.unlocks.filter((id): id is string => typeof id === 'string'))] : [];
  const reputation: Record<string, number> = {};
  if (isRecord(saved.reputation)) {
    for (const [venue, value] of Object.entries(saved.reputation)) if (typeof value === 'number' && Number.isFinite(value)) reputation[venue] = clampReputation(value);
  }
  const achievements: Record<string, string> = {};
  if (isRecord(saved.achievements)) {
    for (const [id, at] of Object.entries(saved.achievements)) if (typeof at === 'string') achievements[id] = at;
  }
  return { xp: wholeNumber(saved.xp), setsPlayed: wholeNumber(saved.setsPlayed), unlocks, reputation, achievements, dailyBests: parseDailyBests(saved.dailyBests) };
}
