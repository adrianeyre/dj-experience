/**
 * How the crowd drawn from its assets moves around the dance floor
 * (ADR-0054, #161, #163): pure maths, so it's unit-tested, and
 * `PeopleCrowd.tsx` only applies it.
 *
 * - **Drift:** everyone wanders within about 0.4 m of their spot and turns a
 *   little, slowly, from a seeded stream, so the same Set moves the crowd the
 *   same way every time. Most of the drift is a slow swell the whole floor
 *   shares, so neighbours move together and nobody walks through anyone else;
 *   each person adds a small wander of their own, only as far as the room
 *   around them allows. Nobody drifts towards the Booth past their spot,
 *   which keeps the strip in front of the crowd clear for a guest shouting a
 *   Request, or out of the crowd into the Floor Fill's side areas.
 * - **Pairs:** at middling Crowd Energy about a fifth of the crowd turns to
 *   face each other, in pairs or groups of three, and everyone turns back to
 *   the Booth when a Drop lands or the crowd is up for jumping.
 * - **Walking:** people walking on to or off the floor, or up to the Booth to
 *   shout a Request, follow a path at the walk clip's pace, facing the way
 *   they go.
 */
import type { CrowdArea, CrowdPerson, MoodThresholds } from './crowd-pose.ts';

/** The furthest anyone drifts from their spot, in metres. */
export const DRIFT_RADIUS = 0.4;
/**
 * How close two people's centres may come: twice this, half a metre. A
 * person is about 0.45 m across the shoulders and 0.3 m front to back, so
 * two people this close stand shoulder to shoulder without passing through
 * each other. The life-size layout (`lifeSizeArea`) starts nobody closer
 * than 0.56 m, which the swell can close to just over this.
 */
export const BODY_RADIUS = 0.25;
/** The crowd's slow swell: how far it moves everyone along each axis, and how many radians it turns through a metre. */
export const SWELL_AMPLITUDE = 0.15;
export const SWELL_WAVENUMBER = 0.45;
/**
 * The most the swell can move two people relative to each other, a metre
 * apart: neighbours drift together, so they can't close on each other faster.
 */
export const SWELL_STRETCH = Math.SQRT2 * SWELL_AMPLITUDE * SWELL_WAVENUMBER;
/** The swell's reach: across ±amplitude, and back from the Booth by up to twice it. */
const SWELL_REACH = SWELL_AMPLITUDE * Math.sqrt(5);
/** The most a person wanders on their own, on top of the swell. */
export const WANDER_MAX = DRIFT_RADIUS - SWELL_REACH;
/** How far people turn from the way they face as they drift, in radians. */
export const DRIFT_TURN = 0.3;

/** A seeded 32-bit hash to a number from 0 to 1, so each person's stream is their own and the same every time. */
function unit(...values: number[]): number {
  let h = 0x9e3779b9;
  for (const value of values) {
    h = Math.imul(h ^ (Math.floor(value * 2 ** 24) >>> 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 2 ** 32;
}

interface Wave {
  /** Direction across the floor, frequency in radians a second and phase. */
  dx: number;
  dz: number;
  rate: number;
  phase: number;
}

const wave = (seed: number, which: number, rates: readonly [number, number]): Wave => {
  const angle = unit(seed, which, 1) * Math.PI * 2;
  return { dx: Math.cos(angle), dz: Math.sin(angle), rate: rates[0] + unit(seed, which, 2) * (rates[1] - rates[0]), phase: unit(seed, which, 3) * Math.PI * 2 };
};

/** One person's own wander: how far they may go, and their streams for it and for turning. */
export interface Wanderer {
  radius: number;
  x: Wave;
  z: Wave;
  turn: Wave;
}

/** Everyone's drift: the swell the floor shares, and each person's own wander. */
export interface Drift {
  swell: { x: Wave; z: Wave };
  people: Wanderer[];
}

/** The distance from each person to their nearest neighbour. */
export function nearestDistances(people: readonly Pick<CrowdPerson, 'x' | 'z'>[]): Float64Array {
  const nearest = new Float64Array(people.length).fill(Infinity);
  for (let i = 0; i < people.length; i += 1) {
    const a = people[i]!;
    for (let j = i + 1; j < people.length; j += 1) {
      const b = people[j]!;
      const distance = Math.hypot(a.x - b.x, a.z - b.z);
      if (distance < nearest[i]!) nearest[i] = distance;
      if (distance < nearest[j]!) nearest[j] = distance;
    }
  }
  return nearest;
}

/**
 * Seeds everyone's drift for a layout. A person's own wander reaches only as
 * far as the room around them: half the gap to their nearest neighbour, less
 * what the swell can close it by and a body's width, so two people never
 * come within two body radii of each other however their wanders line up.
 */
export function crowdDrift(people: readonly Pick<CrowdPerson, 'x' | 'z'>[], seed = 2029): Drift {
  const nearest = nearestDistances(people);
  return {
    swell: { x: wave(seed, -1, [0.18, 0.3]), z: wave(seed, -2, [0.18, 0.3]) },
    people: people.map((_, index) => {
      const room = ((1 - SWELL_STRETCH) * nearest[index]!) / 2 - BODY_RADIUS;
      return {
        radius: Math.min(WANDER_MAX, Math.max(0, Number.isFinite(room) ? room : WANDER_MAX)),
        x: wave(seed, index * 3, [0.3, 0.6]),
        z: wave(seed, index * 3 + 1, [0.3, 0.6]),
        turn: wave(seed, index * 3 + 2, [0.12, 0.25]),
      };
    }),
  };
}

const swellAt = (w: Wave, x: number, z: number, seconds: number) => Math.sin(SWELL_WAVENUMBER * (w.dx * x + w.dz * z) + w.rate * seconds + w.phase);

/**
 * How far a person has drifted from their spot `seconds` into the Set, and
 * how far they've turned. Never towards the Booth (z only falls), and never
 * more than `DRIFT_RADIUS`.
 */
export function driftAt(drift: Drift, index: number, person: Pick<CrowdPerson, 'x' | 'z'>, seconds: number): { x: number; z: number; yaw: number } {
  const own = drift.people[index]!;
  // The swell: across the floor and back from the Booth, the same for neighbours.
  const sx = SWELL_AMPLITUDE * swellAt(drift.swell.x, person.x, person.z, seconds);
  const sz = SWELL_AMPLITUDE * (swellAt(drift.swell.z, person.x, person.z, seconds) - 1);
  // Their own wander, within the room around them.
  let wx = own.radius * Math.sin(own.x.rate * seconds + own.x.phase);
  let wz = (own.radius * (Math.sin(own.z.rate * seconds + own.z.phase) - 1)) / 2;
  const length = Math.hypot(wx, wz);
  if (length > own.radius && length > 0) {
    wx *= own.radius / length;
    wz *= own.radius / length;
  }
  return { x: sx + wx, z: sz + wz, yaw: DRIFT_TURN * Math.sin(own.turn.rate * seconds + own.turn.phase) };
}

/** The point the crowd faces: the Booth. */
export const BOOTH = { x: 0, z: 0 } as const;

/** The way to face from (x, z) towards a point: 0 faces +z, the Booth from straight in front of it. */
export function yawTowards(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** An angle brought to between −π and π. */
export function wrapAngle(angle: number): number {
  return angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));
}

/** Turns `current` towards `target` the short way round, by at most `rate × dt` radians. */
export function turnTowards(current: number, target: number, rate: number, dt: number): number {
  const apart = wrapAngle(target - current);
  const step = rate * dt;
  return Math.abs(apart) <= step ? current + apart : current + Math.sign(apart) * step;
}

/** How fast people turn, in radians a second: slowly, as people do on a dance floor. */
export const TURN_RATE = 1.6;

/** A pair or small group of friends who turn to face each other. */
export interface Group {
  members: number[];
  /** 0 to 1: groups with lower ranks turn to each other first. */
  rank: number;
}

/** Friends stand at most this far apart. */
export const FRIENDS_WITHIN = 1;

/**
 * Pairs everyone with a neighbour, closest pairs first, and puts anyone left
 * over into the nearest pair as a group of three. The same layout always
 * makes the same groups.
 */
export function socialGroups(people: readonly Pick<CrowdPerson, 'x' | 'z'>[], seed = 2030): { groups: Group[]; groupOf: Int32Array } {
  const candidates: [number, number, number][] = [];
  for (let i = 0; i < people.length; i += 1) {
    for (let j = i + 1; j < people.length; j += 1) {
      const distance = Math.hypot(people[i]!.x - people[j]!.x, people[i]!.z - people[j]!.z);
      if (distance <= FRIENDS_WITHIN) candidates.push([distance, i, j]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const groupOf = new Int32Array(people.length).fill(-1);
  const groups: Group[] = [];
  for (const [, i, j] of candidates) {
    if (groupOf[i]! >= 0 || groupOf[j]! >= 0) continue;
    groupOf[i] = groupOf[j] = groups.length;
    groups.push({ members: [i, j], rank: unit(seed, i, j) });
  }
  // Anyone left joins the nearest pair, if one is close.
  for (const [, i, j] of candidates) {
    for (const [alone, other] of [
      [i, j],
      [j, i],
    ] as const) {
      if (groupOf[alone]! >= 0 || groupOf[other]! < 0) continue;
      const group = groups[groupOf[other]!]!;
      if (group.members.length >= 3) continue;
      group.members.push(alone);
      groupOf[alone] = groupOf[other]!;
    }
  }
  return { groups, groupOf };
}

/** The share of the crowd facing each other at the liveliest middling Crowd Energy. */
export const PAIR_SHARE = 0.2;

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * The share of the crowd that turns to face each other at a Crowd Energy:
 * none while it idles, about a fifth once it's nodding along, and none again
 * as it gets up for jumping, when everyone faces the Booth.
 */
export function pairShare(energy: number, thresholds: MoodThresholds): number {
  const middle = (thresholds.noddingAt + thresholds.jumpingAt) / 2;
  return PAIR_SHARE * smoothstep(thresholds.noddingAt - 5, thresholds.noddingAt + 5, energy) * (1 - smoothstep(middle + 5, thresholds.jumpingAt - 3, energy));
}

/** Seconds after a Drop lands that everyone faces the Booth. */
export const DROP_FACE_SECONDS = 8;

/**
 * The groups facing each other: the lowest-ranked groups, enough of them for
 * `share` of everyone. None while a Drop holds everyone's attention.
 */
export function activeGroups(groups: readonly Group[], people: number, share: number, dropping: boolean): Set<number> {
  const active = new Set<number>();
  if (dropping || share <= 0 || people === 0) return active;
  const grouped = groups.reduce((sum, group) => sum + group.members.length, 0);
  if (grouped === 0) return active;
  // Ranks are uniform, so a group turns when its rank is under the share of the grouped people it needs.
  const cut = Math.min(1, (share * people) / grouped);
  groups.forEach((group, index) => {
    if (group.rank < cut) active.add(index);
  });
  return active;
}

/**
 * True when a person turns to face their friends: their group is one of the
 * active ones, and every friend in it is free to (on the floor, not walking,
 * surfing or shouting) and none is turned away in Dead Air, which wins over
 * pairing up.
 */
export function facesFriends(groupOf: Int32Array, groups: readonly Group[], active: ReadonlySet<number>, index: number, free: (member: number) => boolean, turnedAway: (member: number) => boolean): boolean {
  const group = groupOf[index]!;
  if (group < 0 || !active.has(group)) return false;
  return groups[group]!.members.every((member) => free(member) && !turnedAway(member));
}

/** Where a person in a facing group looks: the middle of the friends with them. */
export function friendsCentre(group: Group, self: number, at: (index: number) => { x: number; z: number }): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let count = 0;
  for (const member of group.members) {
    if (member === self) continue;
    const place = at(member);
    x += place.x;
    z += place.z;
    count += 1;
  }
  return count > 0 ? { x: x / count, z: z / count } : at(self);
}

/** A path someone walks, as points, and how far along it they are, in metres. */
export interface Walk {
  points: { x: number; z: number }[];
  travelled: number;
}

/** A path's length, in metres. */
export function pathLength(points: readonly { x: number; z: number }[]): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.z - points[index - 1]!.z);
  return length;
}

/** Where a walker is on their path, and which way they're heading. */
export function walkPlace(walk: Walk): { x: number; z: number; yaw: number; done: boolean } {
  let left = walk.travelled;
  for (let index = 1; index < walk.points.length; index += 1) {
    const from = walk.points[index - 1]!;
    const to = walk.points[index]!;
    const leg = Math.hypot(to.x - from.x, to.z - from.z);
    if (left <= leg || index === walk.points.length - 1) {
      const t = leg > 0 ? Math.min(1, left / leg) : 1;
      return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t, yaw: yawTowards(from, to), done: left >= leg };
    }
    left -= leg;
  }
  const last = walk.points.at(-1)!;
  return { x: last.x, z: last.z, yaw: 0, done: true };
}

/** How fast someone walks at a tempo: the walk clip's stride, a beat at a time, so their feet don't slide. */
export function walkSpeed(metresPerBeat: number, bpm: number): number {
  return (metresPerBeat * bpm) / 60;
}

/**
 * The way a person walks between their spot and the side of the floor in
 * the Floor Fill: back into the lane between their row and the one behind
 * it, along the lane to the side, then out to their place. Walking straight
 * there would take them through everyone else in their row.
 */
export function floorFillPath(from: { x: number; z: number }, to: { x: number; z: number }, row: number, area: Pick<CrowdArea, 'front' | 'back' | 'spacing'>): { x: number; z: number }[] {
  const rowZ = area.front - Math.max(0, Math.round((area.front - row) / area.spacing)) * area.spacing;
  const lane = Math.max(area.back - area.spacing / 2, rowZ - area.spacing / 2);
  return [from, { x: from.x, z: lane }, { x: to.x, z: lane }, to];
}

/** How far in front of the crowd a guest stands to shout a Request at the Booth. */
export const SHOUT_GAP = 0.45;

/**
 * Who shouts a Request: one of the people always drawn, from the front row
 * if any are there, so their walk to the Booth crosses nobody.
 */
export function shouterFor(people: readonly Pick<CrowdPerson, 'z'>[], alwaysDrawn: number, area: Pick<CrowdArea, 'front' | 'spacing'>, seed: number): number {
  const eligible = Math.max(1, Math.min(people.length, alwaysDrawn));
  const front = people
    .slice(0, eligible)
    .map((person, index) => ({ index, z: person.z }))
    .filter((entry) => entry.z > area.front - area.spacing);
  const pool = front.length > 0 ? front.map((entry) => entry.index) : [people.slice(0, eligible).reduce((best, person, index) => (person.z > people[best]!.z ? index : best), 0)];
  return pool[Math.min(pool.length - 1, Math.floor(Math.abs(seed % 1) * pool.length))]!;
}

/**
 * A shouting guest's way to the Booth: forward out of the crowd to the clear
 * strip in front of it, then along it to their place in front of the Booth.
 */
export function shoutPath(from: { x: number; z: number }, area: Pick<CrowdArea, 'front'>): { x: number; z: number }[] {
  const z = area.front + SHOUT_GAP;
  return [from, { x: from.x, z }, { x: Math.max(-1.6, Math.min(1.6, from.x * 0.3)), z }];
}
