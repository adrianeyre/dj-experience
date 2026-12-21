/**
 * How the crowd drawn from its assets dances in time (ADR-0015, ADR-0038,
 * ADR-0054): pure maths, so it's unit-tested, and `PeopleCrowd.tsx` only
 * applies it.
 *
 * - **The Dance Clock** runs at the Lead Deck's tempo and locks on to its
 *   Beat Grid, so every Dance Loop, played in beats, is sped up or slowed
 *   down from its reference tempo to the Track's BPM and its steps land on
 *   the beats. With nothing on the Lead Deck it keeps a steady 120 BPM pulse.
 * - **Half-time and double-time:** a very fast Track plays the half-time
 *   loops and a very slow one the double-time loops, so nobody dances
 *   frantically or in slow motion.
 * - **Personal style:** each person starts each loop on their own beat and
 *   picks their loop in each Energy Group from a seeded style.
 * - **Energy Groups:** Crowd Energy blends each person from idle sway to
 *   nodding and two-stepping, full dancing, then jumping with hands up, the
 *   keenest first; `stepMix` crossfades between clips so nobody snaps.
 */
import type { CrowdAnimations, CrowdClip } from '../assets/manifest.ts';
import type { CrowdPerson, MoodThresholds, PersonRole } from './crowd-pose.ts';
import type { DanceStyle } from './crowd-style.ts';

/** The tempo the crowd dances to with nothing on the Lead Deck: today's steady pulse. */
export const PULSE_BPM = 120;

/** How a Dance Loop is played: as recorded, or its half-time or double-time version. */
export type DanceTiming = 'half-time' | 'double-time' | null;

/**
 * The Track tempos below which a person dances the double-time loops and
 * above which the half-time ones. Children switch to double-time sooner, so
 * they stay livelier; older guests switch to half-time sooner, so they stay
 * gentler.
 */
export const TIMING_BPM: Record<PersonRole['age'], { doubleBelow: number; halfAbove: number }> = {
  adult: { doubleBelow: 90, halfAbove: 150 },
  child: { doubleBelow: 105, halfAbove: 165 },
  older: { doubleBelow: 75, halfAbove: 125 },
};

/** BPM either side of a threshold before the timing changes back, so a Track on the edge (or a pitch bend) doesn't flip it. */
export const TIMING_HYSTERESIS_BPM = 3;

/** Whether people of an age dance half-time, double-time or as recorded at a tempo, given how they danced the frame before. */
export function danceTiming(bpm: number, age: PersonRole['age'], previous: DanceTiming = null): DanceTiming {
  const { doubleBelow, halfAbove } = TIMING_BPM[age];
  // Past a threshold changes the timing; it changes back only once the tempo is a little way back inside.
  if (bpm < doubleBelow || (previous === 'double-time' && bpm < doubleBelow + TIMING_HYSTERESIS_BPM)) return 'double-time';
  if (bpm > halfAbove || (previous === 'half-time' && bpm > halfAbove - TIMING_HYSTERESIS_BPM)) return 'half-time';
  return null;
}

/** How fast a loop plays against its reference tempo at a Track's BPM: 1 as recorded, 0.5 half as fast. */
export function playbackRate(clip: Pick<CrowdClip, 'bpm'>, bpm: number): number {
  return bpm / clip.bpm;
}

/** Brings a number of beats to between −0.5 and 0.5: how far apart two beat positions are, whatever the bar. */
export function beatError(beats: number): number {
  return beats - Math.round(beats);
}

/** How quickly the Dance Clock pulls in a phase error, per second: a Track change or a seek settles in about a second. */
export const LOCK_RATE = 3;

/**
 * The beat the crowd dances to. It runs at the Lead Deck's tempo (or the
 * steady pulse) and eases its phase on to the Beat Grid's, so a new Track, a
 * seek or a change of Lead Deck never makes anyone snap to a new pose; only
 * the phase within the beat matters, as people start their loops on whole
 * beats of their own.
 */
export class DanceClock {
  beats = 0;
  /** True once it has locked on to a Beat Grid, so the first Track sets the phase at once. */
  private locked = false;

  /** Moves the clock on by `seconds`, towards the Lead Deck's beat position at its tempo, or at the pulse with nothing leading. */
  advance(seconds: number, lead: { beats: number; bpm: number } | null): number {
    this.beats += (seconds * (lead?.bpm ?? PULSE_BPM)) / 60;
    if (lead) {
      const error = beatError(lead.beats - this.beats);
      this.beats += this.locked ? error * Math.min(1, seconds * LOCK_RATE) : error;
      this.locked = true;
    }
    return this.beats;
  }
}

/** A seeded 32-bit hash, so a person's style is the same every time. */
function hash(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const value of values) {
    h = Math.imul(h ^ (Math.floor(value) >>> 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
}

/** A person's own seed for their style: from their place in the layout, so neighbours differ. */
export function styleSeed(person: Pick<CrowdPerson, 'turnRank' | 'keen'>): number {
  return hash(person.turnRank * 2 ** 31, person.keen * 2 ** 31);
}

/** Which of an Energy Group's `count` loops a person dances: their own pick in each group. */
export function loopIndex(person: Pick<CrowdPerson, 'turnRank' | 'keen'>, group: string, count: number): number {
  if (count <= 1) return 0;
  return groupHash(person, group) % count;
}

const groupHash = (person: Pick<CrowdPerson, 'turnRank' | 'keen'>, group: string) => hash(styleSeed(person), [...group].reduce((sum, char) => Math.imul(sum, 31) + char.charCodeAt(0), 7));

/**
 * Which of an Energy Group's loops a person dances when the loops are
 * weighted (a Venue's Crowd Behaviour, #163): their own pick, landing on each
 * loop in proportion to its weight. Loops weighted 0 are never picked, unless
 * all are.
 */
export function weightedLoopIndex(person: Pick<CrowdPerson, 'turnRank' | 'keen'>, group: string, weights: readonly number[]): number {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (!(total > 0)) return loopIndex(person, group, weights.length);
  let roll = (groupHash(person, group) / 2 ** 32) * total;
  for (let index = 0; index < weights.length; index += 1) {
    roll -= Math.max(0, weights[index]!);
    if (roll < 0) return index;
  }
  return weights.findLastIndex((weight) => weight > 0);
}

/**
 * The beat of a loop a person starts on: a whole number of beats into it, so
 * its steps land on the beat, and their own, so neighbours are out of step
 * with each other. The shader plays `(beats + offset) mod clip.beats`.
 */
export function startBeat(person: Pick<CrowdPerson, 'phase'>, clip: Pick<CrowdClip, 'beats'>): number {
  return Math.floor(person.phase * clip.beats) % clip.beats;
}

/** How far into its frames a loop is, `beats` into the Dance Clock: what the vertex shader works out. */
export function clipFrame(clip: Pick<CrowdClip, 'beats' | 'frames'>, beats: number, offset: number): number {
  const at = (beats + offset) % clip.beats;
  return ((at < 0 ? at + clip.beats : at) / clip.beats) * clip.frames;
}

/** The Energy Groups, calmest first: idle sway, nodding and two-stepping, full dancing, jumping with hands up. */
export const ENERGY_GROUPS = ['idle', 'groove', 'dance', 'jump'] as const;
export type EnergyGroup = (typeof ENERGY_GROUPS)[number];

/** Crowd Energy either side of each threshold over which people blend from one group to the next. */
export const BLEND_ENERGY = 4;
/** How much sooner (Crowd Energy) the keenest move up than the least keen, and children than adults. */
export const KEEN_SPREAD = 10;
export const CHILD_HEAD_START = 5;

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * Where a person is between the Energy Groups, 0 (idle) to 3 (jumping), at
 * a Crowd Energy: through nodding at the nodding threshold, dancing halfway
 * to the jumping threshold and jumping at it, each blended over a little
 * Crowd Energy. Keener people and children move up sooner. Older guests
 * nod until the jumping threshold and dance from there, and anyone who
 * doesn't jump (an older guest, or a Venue whose crowd doesn't) stops at
 * dancing.
 */
export function danceLevel(energy: number, thresholds: MoodThresholds, person: Pick<CrowdPerson, 'keen'>, age: PersonRole['age'], jumps: boolean): number {
  const felt = energy + (person.keen - 0.5) * KEEN_SPREAD + (age === 'child' ? CHILD_HEAD_START : 0);
  const steps = age === 'older' ? [thresholds.noddingAt, thresholds.jumpingAt] : [thresholds.noddingAt, (thresholds.noddingAt + thresholds.jumpingAt) / 2, thresholds.jumpingAt];
  const level = steps.reduce((sum, at) => sum + smoothstep(at - BLEND_ENERGY, at + BLEND_ENERGY, felt), 0);
  return jumps ? level : Math.min(level, 2);
}

/** How much of each Energy Group a person at a level plays: at most two neighbouring groups, adding up to 1. */
export function groupWeights(level: number): Record<EnergyGroup, number> {
  const clamped = Math.min(ENERGY_GROUPS.length - 1, Math.max(0, level));
  const low = Math.floor(clamped);
  const weights: Record<EnergyGroup, number> = { idle: 0, groove: 0, dance: 0, jump: 0 };
  weights[ENERGY_GROUPS[low]!] = 1 - (clamped - low);
  if (low < ENERGY_GROUPS.length - 1) weights[ENERGY_GROUPS[low + 1]!] += clamped - low;
  return weights;
}

/** The base loops in each group of each Dance Style (`club` for the general loops), recorded at their own tempo, worked out once for each set of clips. */
const groupsCache = new WeakMap<CrowdAnimations['clips'], Map<string, CrowdClip[]>>();
function loopsOf(animations: Pick<CrowdAnimations, 'clips'>, group: string, style: DanceStyle): CrowdClip[] {
  let groups = groupsCache.get(animations.clips);
  if (!groups) {
    groups = new Map();
    for (const clip of Object.values(animations.clips)) {
      if (clip.timing !== undefined) continue;
      const key = `${clip.style ?? 'club'}/${clip.group}`;
      groups.set(key, [...(groups.get(key) ?? []), clip]);
    }
    groupsCache.set(animations.clips, groups);
  }
  // A style without its own loops in a group (idle sway, or assets from before the styles) dances the general ones.
  return groups.get(`${style}/${group}`) ?? groups.get(`club/${group}`) ?? [];
}

/** True when a Dance Style has its own loops in the animations: assets from before #164 have none. */
export function hasStyle(animations: Pick<CrowdAnimations, 'clips'>, style: DanceStyle): boolean {
  return style === 'club' || Object.values(animations.clips).some((clip) => clip.style === style);
}

/**
 * The clip a person plays for an Energy Group or a reaction: their own loop
 * of the group in the Dance Style they're dancing (picked from their seeded
 * style, weighted by `weigh` when given), or the reaction's clip, in its
 * half-time or double-time version when the timing asks and the clip has
 * one. Reactions keep their own timing.
 */
export function clipFor(
  kind: string,
  person: Pick<CrowdPerson, 'turnRank' | 'keen'>,
  animations: Pick<CrowdAnimations, 'clips'>,
  timing: DanceTiming = null,
  weigh?: (clip: CrowdClip) => number,
  style: DanceStyle = 'club',
): CrowdClip | null {
  const loops = loopsOf(animations, kind, style);
  const pick = style === 'club' ? kind : `${style}/${kind}`;
  const index = weigh ? weightedLoopIndex(person, pick, loops.map(weigh)) : loopIndex(person, pick, loops.length);
  const base = loops.length > 0 ? loops[index]! : (animations.clips[kind] ?? null);
  if (!base || !timing || base.group === 'reaction') return base;
  return animations.clips[`${base.id}-${timing}`] ?? base;
}

/** One clip in a mix, as the crowd's frame loop keeps it. */
export interface MixClip {
  id: string;
}

/** What a person shows: clip `a`, crossfading to clip `b` by `w` (0 all `a`, 1 all `b`). */
export interface ClipMix<C extends MixClip = MixClip> {
  a: C | null;
  b: C | null;
  w: number;
}

/** What a person should show: one or two clips and their weights, adding up to 1, heaviest first. */
export type MixTarget<C extends MixClip = MixClip> = readonly { clip: C; weight: number }[];

/** Seconds a whole crossfade from one clip to another takes. */
export const FADE_SECONDS = 0.75;

/**
 * Moves a person's mix towards the target by at most `step` of a whole
 * crossfade. Only two clips play at once, so a new clip waits for the slot
 * of the clip it replaces to fade out first; weights always change
 * smoothly, so nobody snaps from one clip to the next. The first mix takes
 * the target at once.
 */
export function stepMix<C extends MixClip>(mix: ClipMix<C>, target: MixTarget<C>, step: number): ClipMix<C> {
  const wanted = target.filter((entry) => entry.weight > 0).toSorted((x, y) => y.weight - x.weight);
  if (wanted.length === 0) return mix;
  if (!mix.a) return { a: wanted[0]!.clip, b: wanted[1]?.clip ?? null, w: wanted[1]?.weight ?? 0 };
  const a = mix.a;
  let { b, w } = mix;
  const weightOf = (clip: C | null) => (clip ? (wanted.find((entry) => entry.clip.id === clip.id)?.weight ?? 0) : 0);
  if (!b) {
    const next = wanted.find((entry) => entry.clip.id !== a.id);
    if (!next) return { a, b: null, w: 0 };
    b = next.clip;
    w = 0;
  }
  const bId = b.id;
  const missing = wanted.some((entry) => entry.clip.id !== a.id && entry.clip.id !== bId);
  const goal = missing ? (weightOf(a) >= weightOf(b) ? 0 : 1) : weightOf(b) / (weightOf(a) + weightOf(b));
  w = Math.abs(goal - w) <= step ? goal : w + Math.sign(goal - w) * step;
  // Settled on one clip: keep it as `a`, leaving `b` free for the next.
  if (w >= 1) return { a: b, b: null, w: 0 };
  if (w <= 0) return { a, b: null, w: 0 };
  return { a, b, w };
}

/** The clip with the most weight in a mix: what `crowdView` counts a person as doing. */
export function dominant<C extends MixClip>(mix: ClipMix<C>): C | null {
  return mix.b && mix.w > 0.5 ? mix.b : mix.a;
}
