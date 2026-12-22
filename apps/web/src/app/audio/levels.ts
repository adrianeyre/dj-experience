/**
 * How loud each layer of the crowd and the Venue's ambience is (PRD §4.6,
 * §6.3). Pure, so it's unit-tested; the audio graph only applies the numbers.
 */
import type { GameParams } from '@dj-experience/game';

export interface CrowdLayerInput {
  /** Crowd Energy, 0 to 100. */
  energy: number;
  /** 0 to 1: murmuring after a Clash. */
  uneasy: number;
  /** 0 to 1: booing after a Trainwreck. */
  boo: number;
  /** 0 to 1: how much this Venue's crowd sings along once it's going (its crowd behaviour). 0 when absent. */
  singAlong?: number;
}

/** Each continuous crowd layer's level, 0 to 1, before the Venue's crowd level and the crowd volume setting. */
export interface CrowdLayerLevels {
  /** People talking: always there, a little louder when nobody's dancing. */
  chatter: number;
  /** Cheering and whooping, which grows as the crowd gets going. */
  cheer: number;
  /** Whistles, only once the crowd is jumping. */
  whistles: number;
  /** A low, uneasy murmur after a Clash. */
  murmur: number;
  /** The crowd singing along, in Venues whose crowd does, once it's jumping. */
  sing: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smoothstep = (from: number, to: number, value: number) => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/**
 * The crowd's continuous layers follow Crowd Energy: chatter at any energy,
 * cheering from where the crowd starts nodding along, whistles from where it
 * jumps. Murmurs come with a Clash, and a boo drowns out the cheering.
 */
export function crowdLayerLevels({ energy, uneasy, boo, singAlong = 0 }: CrowdLayerInput, thresholds: Pick<GameParams['crowd'], 'noddingAt' | 'jumpingAt'>): CrowdLayerLevels {
  const e = clamp01(energy / 100);
  const happy = 1 - clamp01(boo);
  return {
    chatter: 0.3 + 0.25 * (1 - e),
    cheer: smoothstep(thresholds.noddingAt, 100, energy) * happy * (1 - 0.6 * clamp01(uneasy)),
    whistles: smoothstep(thresholds.jumpingAt, 100, energy) * happy,
    murmur: clamp01(uneasy),
    sing: clamp01(singAlong) * smoothstep(thresholds.jumpingAt - 10, thresholds.jumpingAt + 10, energy) * happy * (1 - clamp01(uneasy)),
  };
}

/** The crowd's overall level: the Venue's crowd level times the player's crowd volume setting. */
export function crowdLevel(venueLevel: number, crowdVolume: number): number {
  return clamp01(venueLevel) * clamp01(crowdVolume);
}

/** The ambience's overall level: the Venue's ambience level times the player's crowd volume setting. */
export function ambienceLevel(venueLevel: number, crowdVolume: number): number {
  return clamp01(venueLevel) * clamp01(crowdVolume);
}

/** Moves `current` towards `target` at `rate` per second, for `seconds`, exponentially. */
export function ease(current: number, target: number, rate: number, seconds: number): number {
  return target + (current - target) * Math.exp(-rate * Math.max(0, seconds));
}
