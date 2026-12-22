/**
 * Modes (PRD §8.1): the rules a Set is played under. Every Mode runs the same
 * simulation (ADR-0014); what differs is what the Set counts towards. Free
 * Play is the sandbox: Crowd Energy still runs, so the crowd and the lights
 * react, but there's no Score, the Set earns no XP and changes no Reputation,
 * and every built Deck Model, Mixer Model and Venue is unlocked (#79). The
 * Daily Challenge is a challenge that's the same for every player on a date,
 * built from bundled Tracks (`daily.ts`, #90).
 */
export const MODES = ['career', 'challenge', 'freePlay', 'dailyChallenge', 'tutorial'] as const;
export type Mode = (typeof MODES)[number];

export const DEFAULT_MODE: Mode = 'career';

export const MODE_LABELS: Record<Mode, string> = {
  career: 'Career',
  challenge: 'Challenge',
  freePlay: 'Free Play',
  dailyChallenge: 'Daily Challenge',
  tutorial: 'Tutorial',
};

export function isMode(value: unknown): value is Mode {
  return MODES.some((mode) => mode === value);
}

/** Whether a Set in this Mode earns XP and changes Reputation. Only Free Play doesn't (PRD §8.1). */
export function earnsProgress(mode: Mode): boolean {
  return mode !== 'freePlay';
}

/** The Modes the player picks from on the menu (#79), with the Daily Challenge from Phase 5 (#90). */
export const PICKABLE_MODES = ['career', 'challenge', 'dailyChallenge', 'freePlay', 'tutorial'] as const satisfies readonly Mode[];

/** Whether the simulation awards Score in this Mode. Free Play has none (PRD §8.1, ADR-0014). */
export function scoresSet(mode: Mode): boolean {
  return mode !== 'freePlay';
}

/** Whether every built Deck Model, Mixer Model and Venue can be picked, whatever the XP (PRD §3.1). */
export function unlocksEverything(mode: Mode): boolean {
  return mode === 'freePlay';
}
