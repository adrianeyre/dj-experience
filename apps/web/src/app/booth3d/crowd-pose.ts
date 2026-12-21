/**
 * The placeholder crowd's layout and body language (PRD §6.3): pure maths, so
 * it's unit-tested and the frame loop only applies it to instanced meshes.
 * How lively the crowd is follows Crowd Energy: idle, then nodding along, then
 * jumping with hands up. A Trainwreck makes it boo, a Clash turns some heads
 * and Dead Air turns some people away from the Booth.
 */
import { createRng } from '@dj-experience/game';
import { DEFAULT_CROWD_BEHAVIOUR, type CrowdBehaviour } from '../venue/config.ts';

export interface CrowdPerson {
  x: number;
  z: number;
  /** Body scale, about 1. */
  height: number;
  /** Offsets this person's timing, 0 to 1, so the crowd isn't in lockstep. */
  phase: number;
  /** How keen this person is, 0 to 1: the keenest jump and raise their hands first. */
  keen: number;
  /** Which people turn away first, 0 to 1 (see `isTurnedAway`). */
  turnRank: number;
  /** Indexes into the colour palettes. `skin` only helps pick their body: their skin tone is drawn afresh each visit (skin-tone.ts). */
  clothes: number;
  skin: number;
  hair: number;
  /**
   * Rolls, 0 to 1, that a Venue's crowd behaviour turns into who's who: a
   * child or an older guest (`age`), who holds up a phone or a lighter
   * (`prop`), who dances when the floor is part full (`fill`, lowest first),
   * who surfs the crowd (`surf`, lowest first) and which silent-disco
   * channel they're on (`channel`).
   */
  rolls: { age: number; prop: number; fill: number; surf: number; channel: number };
}

export interface CrowdArea {
  /** Front edge (nearest the Booth) and back edge, along z. */
  front: number;
  back: number;
  /** Half the width, along x. */
  halfWidth: number;
  /** Spacing between people. */
  spacing: number;
}

export const CROWD_AREA: CrowdArea = { front: -1.5, back: -7.6, halfWidth: 5.4, spacing: 0.58 };

/**
 * The closest the crowd drawn from its assets stands, centre to centre, in
 * metres. Its people are life size (1.3-1.9 m tall, about 0.45 m across the
 * shoulders and more with their elbows out as they dance), where the
 * Mannequin Crowd's are 1.2 m stick figures; at the Venues' own spacings
 * (0.52-0.68 m, jittered by a quarter either way) neighbours stood inside
 * each other.
 */
export const LIFE_SIZE_SPACING = 0.7;
/** How far the life-size crowd is jittered from its rows: a tenth of the spacing either way, so nobody starts closer than 0.56 m. */
export const LIFE_SIZE_JITTER = 0.2;

/** A Venue's crowd area, spaced out for life-size people: the same floor, with fewer people on it. */
export function lifeSizeArea(area: CrowdArea): CrowdArea {
  return area.spacing >= LIFE_SIZE_SPACING ? area : { ...area, spacing: LIFE_SIZE_SPACING };
}

/**
 * People in rows across the dance floor, a little jittered, the same every
 * time. They're listed in a shuffled order, so the first N of them are spread
 * over the whole floor: the FPS safeguard thins the crowd by drawing fewer.
 */
export function crowdLayout(area: CrowdArea = CROWD_AREA, seed = 2027, jitter = 0.5): CrowdPerson[] {
  const random = createRng(seed);
  // A second stream for the rolls, so adding them didn't move anyone in the Club.
  const roll = createRng(seed + 1);
  const people: CrowdPerson[] = [];
  for (let z = area.front; z >= area.back; z -= area.spacing) {
    // Each row is offset by half a place, so people see between the heads in front.
    const offset = people.length % 2 === 0 ? 0 : area.spacing / 2;
    for (let x = -area.halfWidth + offset; x <= area.halfWidth; x += area.spacing) {
      people.push({
        x: x + (random() - 0.5) * area.spacing * jitter,
        z: z + (random() - 0.5) * area.spacing * jitter,
        height: 0.9 + random() * 0.2,
        phase: random(),
        keen: random(),
        turnRank: random(),
        clothes: Math.floor(random() * 1000),
        skin: Math.floor(random() * 1000),
        hair: Math.floor(random() * 1000),
        rolls: { age: roll(), prop: roll(), fill: roll(), surf: roll(), channel: roll() },
      });
    }
  }
  const order = people.map((person) => ({ person, key: random() }));
  return order.toSorted((a, b) => a.key - b.key).map((entry) => entry.person);
}

/** The share of the crowd drawn at each step of the FPS safeguard. */
export const CROWD_DENSITIES = [1, 0.5, 0.25] as const;
/** Frames slower than this on average (40 fps) thin the crowd. */
export const SLOW_FRAME_SECONDS = 1 / 40;

/**
 * The crowd's FPS safeguard (PRD §12.6): it watches frame times and, while
 * they average slower than 40 fps, draws fewer people, one step a second. A
 * real GPU draws the whole crowd easily; a software renderer, or a struggling
 * laptop, gets a thinner one. It never steps back up, so it can't flicker.
 */
export class CrowdSafeguard {
  level = 0;
  private readonly windowSeconds: number;
  private warmUp: number;
  private sum = 0;
  private frames = 0;

  constructor(windowSeconds = 1, warmUpSeconds = 1) {
    this.windowSeconds = windowSeconds;
    this.warmUp = warmUpSeconds;
  }

  get density(): number {
    return CROWD_DENSITIES[this.level]!;
  }

  /** Records one frame's length. Returns true when the density changed. */
  frame(seconds: number): boolean {
    if (this.warmUp > 0) {
      this.warmUp -= seconds;
      return false;
    }
    this.sum += seconds;
    this.frames += 1;
    if (this.sum < this.windowSeconds) return false;
    const mean = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    if (mean <= SLOW_FRAME_SECONDS || this.level >= CROWD_DENSITIES.length - 1) return false;
    this.level += 1;
    return true;
  }
}

/**
 * True when this person is one of the `share` of the crowd facing away. The
 * seed (from the simulation) changes who turns, while a growing share keeps
 * everyone already turned away still turned.
 */
export function isTurnedAway(person: Pick<CrowdPerson, 'turnRank'>, share: number, seed: number): boolean {
  if (!(share > 0)) return false;
  return (person.turnRank + seed) % 1 < share;
}

/** The crowd's mood as the frame loop eases it: each value moves smoothly between snapshots. */
export interface CrowdFeel {
  /** Crowd Energy, 0 to 100. */
  energy: number;
  /** 0 to 1: how much the crowd is booing. */
  boo: number;
  /** 0 to 1: how uneasy (murmuring, heads turning) the crowd is. */
  uneasy: number;
}

/** Where the mood changes, from the game parameters. */
export interface MoodThresholds {
  noddingAt: number;
  jumpingAt: number;
}

export interface Pose {
  /** Metres off the floor. */
  lift: number;
  /** Radians the body leans back (negative) or forwards. */
  lean: number;
  /** Radians the body sways side to side. */
  sway: number;
  /** Radians the head nods down. */
  headNod: number;
  /** Radians the head turns: shaking while booing, or looking aside during a Clash. */
  headTurn: number;
  /** 0 (arms down) to 1 (hands up). */
  armRaise: number;
  /** 0 (arms down) to 1 (arms out in front, booing). */
  armForward: number;
  /** How hard this person is nodding and jumping, 0 to 1, whatever the moment in the beat. */
  nodding: number;
  jumping: number;
  /** How far this person is swaying in the groove, 0 to 1, whatever the moment in the beat. */
  swaying: number;
  /** 0 to 1: one hand held high with a phone or a lighter in it. */
  holdUp: number;
}

/** Who a person is, in a Venue's crowd: their age group and what they might hold up. */
export interface PersonRole {
  age: 'child' | 'adult' | 'older';
  prop: 'phone' | 'lighter' | null;
}

/** A person's age group and prop in a crowd with this behaviour. */
export function personRole(person: Pick<CrowdPerson, 'rolls'>, behaviour: CrowdBehaviour = DEFAULT_CROWD_BEHAVIOUR): PersonRole {
  const { age, prop } = person.rolls;
  return {
    age: age < behaviour.ages.children ? 'child' : age < behaviour.ages.children + behaviour.ages.older ? 'older' : 'adult',
    prop: prop < behaviour.phones ? 'phone' : prop < behaviour.phones + behaviour.lighters ? 'lighter' : null,
  };
}

/** Body scale and how much they move for an age group: children are small and bouncy, older guests greyer and gentler. */
export const AGE_GROUPS: Record<PersonRole['age'], { scale: number; energy: number }> = {
  child: { scale: 0.62, energy: 1.2 },
  adult: { scale: 1, energy: 1 },
  older: { scale: 0.97, energy: 0.45 },
};

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How much the crowd nods and jumps at a Crowd Energy, each 0 to 1. */
export function danceLevels(energy: number, thresholds: MoodThresholds): { nod: number; jump: number } {
  return {
    nod: smoothstep(thresholds.noddingAt - 8, thresholds.noddingAt + 4, energy),
    jump: smoothstep(thresholds.jumpingAt - 4, thresholds.jumpingAt + 6, energy),
  };
}

/**
 * One person's pose. `beat` is how far through the Lead Deck's beat the music
 * is (0 to 1), so the crowd moves in time; `seconds` drives the slower sway.
 * Someone turned away has stopped dancing.
 */
export interface PoseOptions {
  /** How this Venue's crowd moves (PRD §6.4). The Club's crowd when absent. */
  behaviour?: CrowdBehaviour;
  /** Beats into the Track, for moves that take more than one beat (a sway is two). `beat` when absent. */
  beats?: number;
  /** 0 to 1: off the dance floor, at the side, so not dancing. */
  offFloor?: number;
}

/**
 * One person's pose. `beat` is how far through the Lead Deck's beat the music
 * is (0 to 1), so the crowd moves in time; `seconds` drives the slower sway.
 * Someone turned away has stopped dancing. The Venue's crowd behaviour scales
 * each move: a warehouse sways and nods more than it jumps, a festival jumps
 * and holds phones and lighters up, a wedding has children and older guests.
 */
export function personPose(person: CrowdPerson, feel: CrowdFeel, beat: number, seconds: number, thresholds: MoodThresholds, turnedAway = false, options: PoseOptions = {}): Pose {
  const behaviour = options.behaviour ?? DEFAULT_CROWD_BEHAVIOUR;
  const role = personRole(person, behaviour);
  const group = AGE_GROUPS[role.age];
  const levels = danceLevels(feel.energy, thresholds);
  const dancing = (1 - feel.boo) * (turnedAway ? 0 : 1) * (1 - (options.offFloor ?? 0));
  const local = (beat + person.phase * 0.12) % 1;
  const beats = options.beats ?? beat;
  // The keenest jump first and highest; the rest bounce.
  const jump = Math.min(1.5, levels.jump * dancing * (person.keen > 0.2 ? 1 : 0.35) * behaviour.jump * group.energy);
  const nod = Math.min(1.5, levels.nod * dancing * behaviour.nod * Math.min(1, group.energy * 1.4));
  const handsUp = levels.jump * dancing * (person.keen > 0.3 ? 1 : 0.3) * behaviour.handsUp * Math.min(1, group.energy);
  // Swaying in the groove: side to side over two beats, growing with the nod, and fading as people start to jump.
  const swaying = Math.min(1.5, behaviour.sway * levels.nod * dancing * (1 - 0.5 * Math.min(1, levels.jump * behaviour.jump)));
  // Phones go up once the crowd is jumping; lighters in the calmer, swaying stretches.
  const holdUp = role.prop === 'phone' ? levels.jump * dancing : role.prop === 'lighter' ? levels.nod * (1 - levels.jump * 0.7) * dancing : 0;
  const lookAside = feel.uneasy * (person.keen < 0.45 ? 1 : 0) * (person.phase < 0.5 ? -0.75 : 0.75);
  const shake = feel.boo * 0.45 * Math.sin(seconds * 11 + person.phase * 6.28);
  return {
    lift: jump * 0.22 * Math.sin(Math.PI * local),
    lean: -0.14 * feel.boo + nod * 0.05 * Math.sin(2 * Math.PI * local),
    sway: 0.05 * Math.sin(2 * Math.PI * (seconds * 0.23 + person.phase)) * (1 - levels.jump * 0.6) + swaying * 0.16 * Math.sin(Math.PI * (beats + person.phase * 0.2)),
    headNod: nod * 0.32 * (0.5 - 0.5 * Math.cos(2 * Math.PI * local)),
    headTurn: shake + lookAside,
    armRaise: Math.min(1, handsUp + handsUp * 0.12 * Math.sin(2 * Math.PI * local)),
    armForward: feel.boo * (person.keen > 0.4 ? 1 : 0.55),
    nodding: nod,
    jumping: jump,
    swaying,
    holdUp,
  };
}

/** The share of the crowd dancing on a part-full floor: the base share, or the favoured share while a Favoured Genre leads. Everyone without a floor fill dances. */
export function floorShare(behaviour: CrowdBehaviour, favouredGenreLeads: boolean): number {
  if (!behaviour.floorFill) return 1;
  return favouredGenreLeads ? behaviour.floorFill.favoured : behaviour.floorFill.base;
}

/** True when this person is on the dance floor at a floor share: the lowest fill rolls dance first, so a filling floor keeps who's already there. */
export function isOnFloor(person: Pick<CrowdPerson, 'rolls'>, share: number): boolean {
  return person.rolls.fill < share;
}

/** Where someone off the floor stands: at the nearer side of the room, in a loose line or two. */
export function sidePlace(person: Pick<CrowdPerson, 'x' | 'z' | 'rolls'>, area: CrowdArea): { x: number; z: number } {
  const side = person.x < 0 ? -1 : 1;
  const row = (person.rolls.fill * 7.3) % 1;
  return { x: side * (area.halfWidth + 0.6 + row * 1.1), z: person.z };
}

/** Crowd surfing needs the crowd this lively: jumping hard. */
export const SURF_FROM_JUMP = 0.8;
/** Seconds for a surfer to be passed from the back of the crowd to the front. */
export const SURF_SECONDS = 9;

/**
 * The share of the crowd surfers are picked from: the first people in the
 * layout's shuffled order, so they're drawn even when the Graphics Preset and
 * the FPS safeguard thin the crowd to its least.
 */
export const ALWAYS_DRAWN_SHARE = 0.12;

/**
 * The people surfing the crowd: the `surfers` lowest surf rolls among those
 * always drawn, once the crowd is jumping hard enough. Returns their indexes
 * into `people`.
 */
export function crowdSurfers(people: readonly Pick<CrowdPerson, 'rolls'>[], surfers: number, jumpLevel: number): number[] {
  if (surfers <= 0 || jumpLevel < SURF_FROM_JUMP) return [];
  return people
    .slice(0, Math.max(surfers, Math.floor(people.length * ALWAYS_DRAWN_SHARE)))
    .map((person, index) => ({ index, roll: person.rolls.surf }))
    .toSorted((a, b) => a.roll - b.roll)
    .slice(0, surfers)
    .map((entry) => entry.index);
}

/** Where a crowd surfer is: lying on the crowd's hands, passed from the back towards the Booth and round again. */
export function surferPlace(person: Pick<CrowdPerson, 'x' | 'phase'>, area: CrowdArea, seconds: number): { x: number; z: number; lift: number } {
  const through = (seconds / SURF_SECONDS + person.phase) % 1;
  return {
    x: person.x * 0.8 + Math.sin(seconds * 0.9 + person.phase * 6.28) * 0.3,
    z: area.back + through * (area.front - area.back),
    // Held up at arm's length, bobbing as hands pass them on.
    lift: 1.75 + 0.08 * Math.sin(seconds * 7 + person.phase * 6.28),
  };
}

/** Moves `current` towards `target` by at most `rate × dt`. */
export function approach(current: number, target: number, rate: number, dt: number): number {
  const step = rate * dt;
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step;
}
