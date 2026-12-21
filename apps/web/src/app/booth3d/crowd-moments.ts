/**
 * How the crowd reacts to Music Moments (ADR-0060): pure maths, so it's
 * unit-tested, and both crowds only apply it. Visual only: nothing here
 * reaches Crowd Energy, the Score or the game simulation, so a recorded Set
 * replays exactly (ADR-0014).
 *
 * - **The gate** (`MomentGate`) follows the Lead Deck's timeline and lets the
 *   Mixer make and break moments: killing the Lead Deck's bass (its low EQ,
 *   or a strong high-pass filter) makes a Breakdown, whatever the Track is
 *   doing; bringing the bass back on a bar line is Bass Back, and on a marked
 *   Drop the full Drop; a Track's Drop with the bass still killed doesn't
 *   land. Only the Lead Deck counts.
 * - **Who reacts** (`personMoment`): a share of the crowd scaled by Crowd
 *   Energy and the Venue's Crowd Behaviour, the keenest first, with some a
 *   little behind the beat so the crowd never moves as one machine. Older
 *   guests react less.
 * - **When:** each person moves ahead of a moment, so hands are at the top on
 *   its downbeat, and blends in and out over about a beat.
 * - **Priority:** the game's reactions (boo, turn away, murmur, cheer, roar)
 *   come first, then a Music Moment, then the Energy Group dance. The crowds
 *   apply that when they layer these weights.
 */
import { BEATS_PER_BAR, eqBandGain, filterSettings, momentAt, type DeckId, type MixerSnapshot, type MusicMoment, type MusicMomentKind, type BeatGrid } from '@dj-experience/audio-engine';
import type { CrowdBehaviour } from '../venue/config.ts';
import type { CrowdPerson, PersonRole } from './crowd-pose.ts';

// ---------------------------------------------------------------------------
// The Mixer gates the timeline (#210).
// ---------------------------------------------------------------------------

/** The Lead Deck's low EQ at or below this gain (−20 dB) kills its bass. */
export const BASS_KILL_GAIN = 0.1;
/** A high-pass filter on the Lead Deck at or above this cutoff takes out its kick and bass… */
export const BASS_FILTER_HZ = 250;
/** …once the filter is this far in (its wet share). */
export const BASS_FILTER_WET = 0.9;
/** A bass cut shorter than this many beats is a twitch of the knob, not a Breakdown. */
export const MIN_CUT_BEATS = 2;
/** Bass brought back within this many beats of a downbeat is on the bar line: Bass Back. */
export const BAR_LINE_BEATS = 0.5;
/** Bass brought back within this many beats of a marked Drop gives the full Drop. */
export const DROP_CATCH_BEATS = 1;

/** The sample rate the filter's cutoff is worked out at: the high-pass sweep doesn't depend on it. */
const FILTER_SAMPLE_RATE = 48_000;

/** True when the Mixer has taken the bass out of a Deck: its low EQ killed, or a strong high-pass on it. */
export function bassCut(mixer: Pick<MixerSnapshot, 'eqBands' | 'channels'>, deck: DeckId): boolean {
  const channel = mixer.channels[deck];
  const low = mixer.eqBands.indexOf('low');
  if (low >= 0 && eqBandGain(channel.eq[low] ?? 0) <= BASS_KILL_GAIN) return true;
  if (channel.filter > 0) {
    const filter = filterSettings(channel.filter, FILTER_SAMPLE_RATE);
    return filter.highpassHz >= BASS_FILTER_HZ && filter.wet >= BASS_FILTER_WET;
  }
  return false;
}

// ---------------------------------------------------------------------------
// The gated moment.
// ---------------------------------------------------------------------------

/**
 * How long, in beats, the crowd keeps reacting to each moment before it goes
 * back to its Energy Group dance, unless the next moment comes first. A
 * Breakdown and a Build last until the music moves on.
 */
export const HOLD_BEATS: Record<MusicMomentKind, number> = {
  'lead-in': 32,
  drop: 16,
  'bass-back': 8,
  breakdown: 256,
  build: 256,
};

/** Where a moment came from: the Lead Deck's timeline, the Mixer, or the debug panel. */
export type MomentSource = 'track' | 'mixer' | 'forced';

export interface GatedMoment {
  /** The Lead Deck, whose timeline counts. */
  deck: DeckId | null;
  /** The moment the crowd reacts to now, and the beats since its downbeat. */
  current: { kind: MusicMomentKind; source: MomentSource; beatsSince: number } | null;
  /** The next moment the crowd can see coming, and the beats until its downbeat. */
  next: { kind: MusicMomentKind; beatsUntil: number } | null;
  /** True while the Mixer has the Lead Deck's bass out. */
  bassCut: boolean;
  /** The Lead Deck's own timeline here, before the Mixer gates it, for the debug panel. */
  track: { current: MusicMomentKind | null; next: MusicMomentKind | null };
  /**
   * A change nobody could see coming (the Mixer cutting the bass or bringing
   * it back, a new Lead Deck, a Drop that didn't land): what the crowd was
   * doing before, and how many beats ago it changed, so people blend across
   * rather than snap. Null once the blend is over.
   */
  switched: { from: MusicMomentKind | null; beatsAgo: number } | null;
}

export const NO_MOMENT: GatedMoment = { deck: null, current: null, next: null, bassCut: false, track: { current: null, next: null }, switched: null };

/** What the gate reads each frame: the Lead Deck, where it's playing, its timeline and whether its bass is cut. */
export interface GateInput {
  deck: DeckId | null;
  /** The Lead Deck's Beat Grid and Playhead, or null when it isn't playing to a grid. */
  grid: BeatGrid | null;
  positionSeconds: number;
  moments: readonly MusicMoment[];
  bassCut: boolean;
  /** A clock in seconds that keeps running whatever the Decks do, to time blends across a change. */
  now: number;
}

/** How long, in beats, the gate reports a change it couldn't see coming: the blend plus the most anyone is behind the beat. */
const SWITCH_BEATS = 2;
/** The beat length blends are timed in when the Lead Deck has no Beat Grid. */
const FALLBACK_BEAT_SECONDS = 0.5;

/** A moment forced from the debug panel: it starts on the next downbeat and holds for its usual length. */
interface Forced {
  kind: MusicMomentKind;
  /** The Lead Deck beat it starts on, or null until the gate has seen a beat to put it on. */
  startBeat: number | null;
}

/**
 * Follows the Lead Deck's Music Moments and lets the Mixer make and break
 * them. One per crowd, stepped once a frame.
 */
export class MomentGate {
  private deck: DeckId | null = null;
  private beats: number | null = null;
  /** The beat the bass was cut on, while it's cut. */
  private cutFrom: number | null = null;
  /** A moment the Mixer made: Bass Back or the full Drop, from the beat the bass came back. */
  private mixer: { kind: MusicMomentKind; startBeat: number } | null = null;
  /** A Track Drop that passed with the bass cut, which doesn't land. */
  private missedDrop: number | null = null;
  private forced: Forced | null = null;
  /** What the crowd was last shown, and the change in progress. */
  private shown: MusicMomentKind | null = null;
  private switch: { from: MusicMomentKind | null; at: number } | null = null;

  /** Starts a moment on the next downbeat, as if the music had one: for testing from the debug panel. */
  force(kind: MusicMomentKind | null): void {
    this.forced = kind ? { kind, startBeat: null } : null;
  }

  update(input: GateInput): GatedMoment {
    const gated = this.gate(input);
    const kind = gated.current?.kind ?? null;
    if (kind !== this.shown) {
      // A Track moment arriving on time was seen coming, and people have already moved into it.
      const foreseen = gated.current?.source === 'track' && gated.current.beatsSince < BLEND_BEATS;
      this.switch = foreseen ? null : { from: this.shown, at: input.now };
      this.shown = kind;
    }
    const beatSeconds = input.grid ? 60 / input.grid.bpm : FALLBACK_BEAT_SECONDS;
    const beatsAgo = this.switch ? (input.now - this.switch.at) / beatSeconds : Infinity;
    if (beatsAgo > SWITCH_BEATS) this.switch = null;
    return { ...gated, switched: this.switch ? { from: this.switch.from, beatsAgo: Math.max(0, beatsAgo) } : null };
  }

  private gate(input: GateInput): Omit<GatedMoment, 'switched'> {
    // A new Lead Deck starts afresh on its own timeline; the crowds blend, so nobody snaps.
    if (input.deck !== this.deck) {
      this.deck = input.deck;
      this.reset();
    }
    if (!input.deck || !input.grid) {
      this.beats = null;
      return { deck: input.deck, current: this.forcedCurrent(null), next: null, bassCut: input.bassCut, track: { current: null, next: null } };
    }
    const grid = input.grid;
    const beats = (input.positionSeconds - grid.firstDownbeatSeconds) / (60 / grid.bpm);
    // A seek (or a loop jumping back) leaves what the Mixer made behind.
    if (this.beats !== null && (beats < this.beats - 0.5 || beats > this.beats + 2 * BEATS_PER_BAR)) this.reset();
    this.beats = beats;
    const position = momentAt(input.moments, grid, input.positionSeconds);
    const track = { current: position.current?.kind ?? null, next: position.next?.kind ?? null };
    const out: Omit<GatedMoment, 'switched'> = { deck: input.deck, current: null, next: null, bassCut: input.bassCut, track };

    const forced = this.forcedCurrent(beats);
    if (forced) return { ...out, current: forced };

    if (input.bassCut) {
      this.cutFrom ??= beats;
      this.mixer = null;
      // A Drop that comes while the bass is out doesn't land.
      const current = position.current;
      if (current?.kind === 'drop' && this.cutFrom <= beats - current.beatsSince + DROP_CATCH_BEATS) this.missedDrop = current.seconds;
      const beatsSince = beats - this.cutFrom;
      // A quick twitch of the knob doesn't count, but a longer cut is the player's own Breakdown.
      if (beatsSince >= MIN_CUT_BEATS) return { ...out, current: { kind: 'breakdown', source: 'mixer', beatsSince } };
      return { ...out, current: this.trackCurrent(position) };
    }

    if (this.cutFrom !== null) {
      const cutBeats = beats - this.cutFrom;
      this.cutFrom = null;
      if (cutBeats >= MIN_CUT_BEATS) this.mixer = this.bassBack(beats, position);
    }

    if (this.mixer) {
      const beatsSince = beats - this.mixer.startBeat;
      // It lasts its usual length, unless the Track's next moment comes first.
      const overtaken = position.current !== null && position.current.beatsSince < beatsSince - 0.01;
      if (beatsSince < HOLD_BEATS[this.mixer.kind] && !overtaken) {
        return { ...out, current: { kind: this.mixer.kind, source: 'mixer', beatsSince }, next: this.nextOf(position) };
      }
      this.mixer = null;
    }
    return { ...out, current: this.trackCurrent(position), next: this.nextOf(position) };
  }

  private reset(): void {
    this.beats = null;
    this.cutFrom = null;
    this.mixer = null;
    this.missedDrop = null;
  }

  private forcedCurrent(beats: number | null): GatedMoment['current'] {
    const forced = this.forced;
    if (!forced) return null;
    if (beats === null) return { kind: forced.kind, source: 'forced', beatsSince: 0 };
    forced.startBeat ??= Math.ceil(beats / BEATS_PER_BAR - 1e-6) * BEATS_PER_BAR;
    const beatsSince = beats - forced.startBeat;
    if (beatsSince >= HOLD_BEATS[forced.kind] || beatsSince < -BEATS_PER_BAR) {
      this.forced = null;
      return null;
    }
    return { kind: forced.kind, source: 'forced', beatsSince };
  }

  /** What bringing the bass back now makes: the full Drop on a marked Drop, Bass Back on a bar line, or nothing. */
  private bassBack(beats: number, position: ReturnType<typeof momentAt>): { kind: MusicMomentKind; startBeat: number } | null {
    const { current, next } = position;
    if (current?.kind === 'drop' && current.beatsSince <= DROP_CATCH_BEATS) return { kind: 'drop', startBeat: beats - current.beatsSince };
    if (next?.kind === 'drop' && next.beatsUntil <= DROP_CATCH_BEATS) return { kind: 'drop', startBeat: beats + next.beatsUntil };
    const bar = Math.round(beats / BEATS_PER_BAR) * BEATS_PER_BAR;
    return Math.abs(beats - bar) <= BAR_LINE_BEATS ? { kind: 'bass-back', startBeat: bar } : null;
  }

  private trackCurrent(position: ReturnType<typeof momentAt>): GatedMoment['current'] {
    const current = position.current;
    if (!current) return null;
    if (current.kind === 'drop' && current.seconds === this.missedDrop) return null;
    return { kind: current.kind, source: 'track', beatsSince: current.beatsSince };
  }

  private nextOf(position: ReturnType<typeof momentAt>): GatedMoment['next'] {
    return position.next ? { kind: position.next.kind, beatsUntil: position.next.beatsUntil } : null;
  }
}

// ---------------------------------------------------------------------------
// Each person's reaction (#208, #212).
// ---------------------------------------------------------------------------

/**
 * What a person does for a moment: hands up and waving for a Lead In; a
 * loose sway in a Breakdown, holding up a phone or a lighter if they have
 * one; overhead claps through a Build, faster as the Drop nears, and a crouch
 * for some in its last bar; jumping on the Drop (or hands up, for those who
 * don't jump). Bass Back has none of its own: the crowd goes back to its
 * Energy Group dance as the groove comes back.
 */
export type MomentReaction = 'hands-up' | 'sway' | 'sway-phone' | 'sway-lighter' | 'clap' | 'clap-fast' | 'crouch' | 'jump';

export const MOMENT_REACTIONS: readonly MomentReaction[] = ['hands-up', 'sway', 'sway-phone', 'sway-lighter', 'clap', 'clap-fast', 'crouch', 'jump'];

/** Beats each person moves ahead of a moment, so their pose peaks on its downbeat, and the beats a change blends over. */
export const ANTICIPATE_BEATS = 1;
export const BLEND_BEATS = 1;
/** Claps double up this many beats before the Drop: the roll. */
export const ROLL_BEATS = 8;
/** Those who crouch go down this many beats (a bar) before the Drop, and spring up on it. */
export const CROUCH_BEATS = 4;
/** The beats the spring out of a crouch takes before they jump with everyone. */
export const SPRING_BEATS = 1;
/** The share of the jumpers who crouch before a Drop. */
export const CROUCH_SHARE = 0.5;
/** The share of the crowd a little behind the beat, and how far behind they are at most, in beats. */
export const OUT_OF_STEP_SHARE = 0.3;
export const OUT_OF_STEP_BEATS = 0.75;
/** At Crowd Energy 0 this small share still reacts; it grows to everyone as the room fills with energy. */
export const DEAD_ROOM_SHARE = 0.04;
/** How much less older guests react, and the people who don't jump. */
export const OLDER_RESPONSE = 0.5;
export const NON_JUMPER_RESPONSE = 0.6;

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A seeded number from 0 to 1 for a person and a purpose, the same every time. */
function roll(person: Pick<CrowdPerson, 'turnRank' | 'keen' | 'phase'>, salt: number): number {
  let h = 0x811c9dc5 ^ salt;
  for (const value of [person.turnRank, person.keen, person.phase]) {
    h = Math.imul(h ^ (Math.floor(value * 2 ** 24) >>> 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return (h >>> 0) / 2 ** 32;
}

/** How a Venue's crowd answers each kind of moment, from its Crowd Behaviour. */
function venueResponse(kind: MusicMomentKind, behaviour: CrowdBehaviour): number {
  switch (kind) {
    case 'lead-in':
      return behaviour.handsUp;
    case 'drop':
      return Math.max(behaviour.jump, behaviour.handsUp);
    case 'breakdown':
      return 0.6 + behaviour.sway;
    case 'build':
      return (behaviour.handsUp + behaviour.jump) / 2;
    case 'bass-back':
      return 1;
  }
}

/**
 * The share of the crowd that reacts to a moment: a dead room barely lifts an
 * arm, and a lively one goes up as one, more or less as the Venue's Crowd
 * Behaviour says (a warehouse sways through a Breakdown, a festival jumps).
 */
export function momentShare(kind: MusicMomentKind, energy: number, behaviour: CrowdBehaviour): number {
  const lively = DEAD_ROOM_SHARE + (1 - DEAD_ROOM_SHARE) * smoothstep(5, 80, energy);
  return Math.min(1, Math.max(0, lively * venueResponse(kind, behaviour)));
}

/** True when this person reacts to a moment of this kind: the keenest first, so a growing share keeps who's already reacting. */
export function reactsTo(person: Pick<CrowdPerson, 'turnRank' | 'keen' | 'phase'>, role: PersonRole, jumper: boolean, kind: MusicMomentKind, energy: number, behaviour: CrowdBehaviour): boolean {
  const rank = 0.6 * (1 - person.keen) + 0.4 * roll(person, 0x5eed);
  const share = momentShare(kind, energy, behaviour) * (role.age === 'older' ? OLDER_RESPONSE : 1) * (jumper ? 1 : NON_JUMPER_RESPONSE);
  return rank < share;
}

/** How far behind the beat a person moves into a moment, in beats: most are on it, some a little late. */
export function momentLag(person: Pick<CrowdPerson, 'turnRank' | 'keen' | 'phase'>): number {
  return roll(person, 0x1a9) < OUT_OF_STEP_SHARE ? OUT_OF_STEP_BEATS * (0.35 + 0.65 * roll(person, 0x1a10)) : 0;
}

/** True for the jumpers who crouch before a Drop. */
export function crouches(person: Pick<CrowdPerson, 'turnRank' | 'keen' | 'phase'>, jumper: boolean): boolean {
  return jumper && roll(person, 0xc40) < CROUCH_SHARE;
}

/** How far into a moment someone is, `beats` from its downbeat (negative before it): 0 to 1, peaking on the downbeat for those on the beat. */
export function momentIn(beats: number, lag: number): number {
  return smoothstep(-ANTICIPATE_BEATS, -ANTICIPATE_BEATS + BLEND_BEATS, beats - lag);
}

/** How much of a moment is left `beats` after its downbeat: 1 until it's held its length, then out over a beat. */
export function momentOut(beats: number, hold: number, lag: number): number {
  return 1 - smoothstep(hold, hold + BLEND_BEATS, beats - lag);
}

/** What a person does for a moment of this kind. */
export function reactionFor(kind: MusicMomentKind, role: PersonRole, jumper: boolean, beatsToDrop: number | null): MomentReaction | null {
  switch (kind) {
    case 'lead-in':
      return 'hands-up';
    case 'breakdown':
      return role.prop === 'phone' ? 'sway-phone' : role.prop === 'lighter' ? 'sway-lighter' : 'sway';
    case 'build':
      return beatsToDrop !== null && beatsToDrop <= ROLL_BEATS ? 'clap-fast' : 'clap';
    case 'drop':
      return jumper ? 'jump' : 'hands-up';
    case 'bass-back':
      return null;
  }
}

export interface MomentWeight {
  reaction: MomentReaction;
  weight: number;
  /** The beat, counted from now, the reaction's moment lands on: where its clip starts. */
  at: number;
  /** How far behind that beat this person starts it (`momentLag`). */
  lag: number;
}

export interface PersonMomentInput {
  energy: number;
  behaviour: CrowdBehaviour;
  role: PersonRole;
  /** True for someone who jumps at the top of the Energy Groups. */
  jumper: boolean;
  /** Beats earlier to start moving into a moment, for a crowd whose crossfades take that long: 0 when absent. */
  lead?: number;
}

/**
 * What a person does for the gated moment and the one coming, and how much
 * of each (together at most 1; the rest is their dance): moving into the
 * next moment over the beat before it, out of the current one as it ends or
 * the next comes, crouching in a Build's last bar and springing out on the
 * Drop. Nothing for someone who doesn't react.
 */
export function personMoment(person: Pick<CrowdPerson, 'turnRank' | 'keen' | 'phase'>, gated: GatedMoment, input: PersonMomentInput): MomentWeight[] {
  const { energy, behaviour, role, jumper } = input;
  const lag = momentLag(person);
  // Moving in starts earlier for a crowd whose crossfades take a while; ending doesn't.
  const inLag = lag - (input.lead ?? 0);
  const out = new Map<MomentReaction, { weight: number; at: number }>();
  const add = (reaction: MomentReaction | null, weight: number, at: number) => {
    if (!reaction || weight <= 1e-4) return;
    const had = out.get(reaction);
    out.set(reaction, { weight: (had?.weight ?? 0) + weight, at: had?.at ?? at });
  };
  const next = gated.next;
  const nextIn = next && reactsTo(person, role, jumper, next.kind, energy, behaviour) ? momentIn(-next.beatsUntil, inLag) : 0;
  const crouching = crouches(person, jumper);
  const toDrop = next?.kind === 'drop' ? next.beatsUntil : null;

  // Across a change nobody saw coming, the old reaction fades out as the new one fades in.
  const switched = gated.switched;
  const switchIn = switched ? smoothstep(0, BLEND_BEATS, switched.beatsAgo - lag) : 1;
  if (switched?.from && switchIn < 1 && reactsTo(person, role, jumper, switched.from, energy, behaviour)) add(reactionFor(switched.from, role, jumper, null), 1 - switchIn, 0);

  const current = gated.current;
  if (current && reactsTo(person, role, jumper, current.kind, energy, behaviour)) {
    let weight = switchIn * momentIn(current.beatsSince, inLag) * momentOut(current.beatsSince, HOLD_BEATS[current.kind], lag);
    // Springing out of a crouch on the Drop, before jumping with everyone.
    if (current.kind === 'drop' && crouching && current.source !== 'forced' && current.beatsSince < SPRING_BEATS + BLEND_BEATS) {
      const spring = 1 - smoothstep(SPRING_BEATS, SPRING_BEATS + BLEND_BEATS, current.beatsSince);
      add('crouch', weight * spring, -current.beatsSince);
      weight *= 1 - spring;
    }
    if (current.kind === 'build' && crouching && toDrop !== null) {
      // Down into a crouch over the beat before the last bar.
      const crouch = smoothstep(CROUCH_BEATS + BLEND_BEATS, CROUCH_BEATS, toDrop);
      add('crouch', weight * crouch * (1 - nextIn), toDrop);
      weight *= 1 - crouch;
    }
    add(reactionFor(current.kind, role, jumper, toDrop), weight * (1 - nextIn), -current.beatsSince);
  }
  if (next && nextIn > 0) {
    // A croucher is already down and springs on the downbeat, so their next reaction is the crouch until then.
    add(next.kind === 'drop' && crouching && current?.kind === 'build' ? 'crouch' : reactionFor(next.kind, role, jumper, null), nextIn, next.beatsUntil);
  }
  const total = [...out.values()].reduce((sum, entry) => sum + entry.weight, 0);
  const scale = total > 1 ? 1 / total : 1;
  return [...out]
    .map(([reaction, entry]) => ({ reaction, weight: entry.weight * scale, at: entry.at, lag }))
    .toSorted((a, b) => b.weight - a.weight);
}

/** The beat of the Dance Clock a Drop lands on, `beatsUntil` from now: the crouch clip's spring is timed to it. */
export function dropBeat(clockBeats: number, beatsUntil: number): number {
  return Math.round(clockBeats + beatsUntil);
}

/** The offset that puts a clip's beat 0 on a given beat of the Dance Clock: the shader plays `(beats + offset) mod clip beats`. */
export function offsetFor(clipBeats: number, onBeat: number): number {
  return (((-onBeat) % clipBeats) + clipBeats) % clipBeats;
}

// ---------------------------------------------------------------------------
// The Mannequin Crowd's poses (#208).
// ---------------------------------------------------------------------------

/** The pose controls a moment moves on a mannequin: what `personPose` gives, in the same units. */
export interface MomentPose {
  /** How much of this pose to blend over the dance, 0 to 1. */
  weight: number;
  lift: number;
  lean: number;
  sway: number;
  armRaise: number;
  jumping: number;
  swaying: number;
  holdUp: number;
  /** 0 to 1: hands together overhead, clapping on the beat. */
  clapping: number;
  /** 0 to 1: crouched low, ready to spring. */
  crouching: number;
}

const NO_POSE: MomentPose = { weight: 0, lift: 0, lean: 0, sway: 0, armRaise: 0, jumping: 0, swaying: 0, holdUp: 0, clapping: 0, crouching: 0 };

/** A mannequin's pose for each reaction, `beats` into the Lead Deck's Track for this person (their own lag taken off). */
function reactionPose(reaction: MomentReaction, beats: number, holdsProp: boolean): Omit<MomentPose, 'weight'> {
  const local = beats - Math.floor(beats);
  switch (reaction) {
    case 'hands-up':
      // Up, waving slowly side to side over two beats, highest on the downbeat.
      return { ...NO_POSE, armRaise: 0.9 + 0.1 * Math.cos(Math.PI * local), sway: 0.06 * Math.sin(Math.PI * beats), swaying: 0.4 };
    case 'sway':
    case 'sway-phone':
    case 'sway-lighter':
      // A loose sway over two beats, a phone or a lighter held high where the Venue has them.
      return { ...NO_POSE, sway: 0.2 * Math.sin(Math.PI * beats), swaying: 1, armRaise: 0.15, holdUp: holdsProp ? 1 : 0 };
    case 'clap':
    case 'clap-fast': {
      // Arms up but low, hands meeting on each beat (twice a beat in the roll).
      const rate = reaction === 'clap-fast' ? 2 : 1;
      const hit = 1 - Math.abs(Math.sin(Math.PI * beats * rate));
      return { ...NO_POSE, armRaise: 0.5 + 0.08 * hit, lean: 0.03 * hit, clapping: 1 };
    }
    case 'crouch':
      return { ...NO_POSE, lift: -0.16, lean: 0.22, armRaise: 0.08, crouching: 1 };
    case 'jump':
      return { ...NO_POSE, lift: 0.26 * Math.sin(Math.PI * local), armRaise: 0.85, jumping: 1 };
  }
}

/** A mannequin's pose for its moment weights: each reaction's pose, mixed by weight. */
export function momentPose(weights: readonly MomentWeight[], beats: number, holdsProp: boolean): MomentPose {
  const out: MomentPose = { ...NO_POSE };
  for (const { reaction, weight } of weights) {
    out.weight += weight;
    const pose = reactionPose(reaction, beats, holdsProp);
    for (const key of ['lift', 'lean', 'sway', 'armRaise', 'jumping', 'swaying', 'holdUp', 'clapping', 'crouching'] as const) out[key] += pose[key] * weight;
  }
  // The pose is the weighted average; `weight` says how much of it shows over the dance.
  if (out.weight > 0) for (const key of ['lift', 'lean', 'sway', 'armRaise', 'jumping', 'swaying', 'holdUp', 'clapping', 'crouching'] as const) out[key] /= out.weight;
  return out;
}

/**
 * How much a Music Moment may show on someone, 0 to 1, after the game's
 * reactions take their share: booing, turned away, looking aside in a Clash,
 * cheering, or off the dance floor all come first.
 */
export function momentRoom(reactions: { boo: number; away: number; uneasy: number; cheer: number; offFloor: number }): number {
  const { boo, away, uneasy, cheer, offFloor } = reactions;
  return Math.max(0, (1 - boo) * (1 - away) * (1 - uneasy) * (1 - cheer) * (1 - offFloor));
}
