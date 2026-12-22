/**
 * Random Events (PRD §8.3, #118): a power cut, a drink spilled on the Mixer, a
 * stage invader. Each is data: what it's called, what the player sees, how it
 * hits the crowd and what the player does to recover. The simulation picks
 * when one happens and which, from the Set's seed, so a replay has the same
 * surprises at the same moments (ADR-0014, ADR-0050). The app draws each
 * one's effect and gives the player the way to recover.
 *
 * Random Events never happen in the Tutorial.
 */
import type { DeckId } from '@dj-experience/audio-engine';
import type { Mode } from './mode.ts';

export const RANDOM_EVENT_IDS = ['powerCut', 'drinkSpill', 'stageInvader'] as const;
export type RandomEventId = (typeof RANDOM_EVENT_IDS)[number];

export interface RandomEventDefinition {
  id: RandomEventId;
  /** What the player sees it called. */
  name: string;
  /** What has happened, for the HUD. */
  description: string;
  /** The button that recovers from it. */
  recoverLabel: string;
  /** What the HUD says once the player has recovered. */
  recoveredText: string;
  /** How likely it is, against the others' weights. */
  weight: number;
  /** Whether it hits one Deck's Channel (a spilled drink lands on one side of the Mixer). */
  hitsChannel: boolean;
  /** Fall in Crowd Energy when it happens. */
  startEnergy: number;
  /** Fall per second until the player recovers. */
  energyPerSecond: number;
  /** Rise when the player recovers, as the crowd cheers them back. */
  recoveredEnergy: number;
}

export const RANDOM_EVENTS: readonly RandomEventDefinition[] = [
  {
    id: 'powerCut',
    name: 'Power cut',
    description: 'The power has gone: the speakers and the lights are off. The Decks keep playing, so reset the breaker and you come back in time.',
    recoverLabel: 'Reset the breaker',
    recoveredText: 'Power back on.',
    weight: 1,
    hitsChannel: false,
    startEnergy: 6,
    energyPerSecond: 3,
    recoveredEnergy: 4,
  },
  {
    id: 'drinkSpill',
    name: 'Drink spilled on the Mixer',
    description: 'Someone has spilled a drink on the Mixer, and that Channel is crackling. Wipe it dry before the crowd notices.',
    recoverLabel: 'Wipe the Mixer',
    recoveredText: 'Mixer wiped dry.',
    weight: 1,
    hitsChannel: true,
    startEnergy: 3,
    energyPerSecond: 1,
    recoveredEnergy: 2,
  },
  {
    id: 'stageInvader',
    name: 'Stage invader',
    description: 'Someone from the crowd has climbed into the Booth and is dancing beside you. Call security to walk them off.',
    recoverLabel: 'Call security',
    recoveredText: 'Security walked them off, and the crowd cheered.',
    weight: 1,
    hitsChannel: false,
    startEnergy: 2,
    energyPerSecond: 0.5,
    recoveredEnergy: 3,
  },
];

export function findRandomEvent(id: string, definitions: readonly RandomEventDefinition[] = RANDOM_EVENTS): RandomEventDefinition | null {
  return definitions.find((definition) => definition.id === id) ?? null;
}

export function isRandomEventId(value: unknown): value is RandomEventId {
  return RANDOM_EVENT_IDS.some((id) => id === value);
}

/** Whether Random Events happen in a Mode. The Tutorial is for learning, so never there (#118). */
export function hasRandomEvents(mode: Mode): boolean {
  return mode !== 'tutorial';
}

/** The Random Event going on now. */
export interface RandomEventSnapshot {
  id: RandomEventId;
  /** How long it has been going on. */
  seconds: number;
  /** The Channel it hit, for one that hits a Channel. */
  deck: DeckId | null;
  /** Varies how the app draws it, the same way on every replay. */
  seed: number;
}

/** Picks a definition by weight from a draw from 0 up to 1. */
export function pickRandomEvent(definitions: readonly RandomEventDefinition[], draw: number): RandomEventDefinition | null {
  const total = definitions.reduce((sum, definition) => sum + Math.max(0, definition.weight), 0);
  if (!(total > 0)) return null;
  let left = draw * total;
  for (const definition of definitions) {
    const weight = Math.max(0, definition.weight);
    if (left < weight) return definition;
    left -= weight;
  }
  return definitions.findLast((definition) => definition.weight > 0) ?? null;
}

/**
 * The Random Events' own stream of draws, from the Set's seed. It's separate
 * from the stream that draws Requests and the crowd's voices, so turning
 * Random Events on or off doesn't move any other draw (ADR-0050).
 */
export function randomEventSeed(seed: number): number {
  return (seed ^ 0x5eed_e7e5) >>> 0;
}
