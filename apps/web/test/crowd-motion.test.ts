import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import {
  activeGroups,
  BODY_RADIUS,
  BOOTH,
  crowdDrift,
  DRIFT_RADIUS,
  driftAt,
  facesFriends,
  floorFillPath,
  FRIENDS_WITHIN,
  nearestDistances,
  pairShare,
  PAIR_SHARE,
  pathLength,
  SHOUT_GAP,
  shoutPath,
  shouterFor,
  socialGroups,
  turnTowards,
  walkPlace,
  walkSpeed,
  wrapAngle,
  yawTowards,
} from '../src/app/booth3d/crowd-motion.ts';
import { ALWAYS_DRAWN_SHARE, CROWD_AREA, crowdLayout, LIFE_SIZE_JITTER, LIFE_SIZE_SPACING, lifeSizeArea, sidePlace, type CrowdArea } from '../src/app/booth3d/crowd-pose.ts';
import { parseVenueConfig, type VenueConfig } from '../src/app/venue/config.ts';
import { VENUES, type VenueId } from '../src/app/venue/venues.ts';

// The crowd drifts, pairs up and turns to the Booth on the Drop (#161,
// ADR-0054): pure maths, checked here; the browser tests check it on screen.

const thresholds = DEFAULT_GAME_PARAMS.crowd;
const configs = new Map<VenueId, VenueConfig>();
for (const id of Object.keys(VENUES) as VenueId[]) {
  const result = parseVenueConfig(await VENUES[id]());
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  configs.set(id, result.venue);
}
/** Every Venue with a crowd in the room, and where it stands. */
const ROOMS = [...configs].filter(([, config]) => config.crowd.audience === 'room').map(([id, config]) => [id, config.crowd.area] as const);
const TIMES = Array.from({ length: 24 }, (_, n) => n * 7.3);

/** Where everyone stands `seconds` into a Set. */
const placesAt = (people: ReturnType<typeof crowdLayout>, drift: ReturnType<typeof crowdDrift>, seconds: number) =>
  people.map((person, index) => {
    const moved = driftAt(drift, index, person, seconds);
    return { x: person.x + moved.x, z: person.z + moved.z };
  });

describe('the crowd drifts around its spots', () => {
  const people = crowdLayout(CROWD_AREA);
  const drift = crowdDrift(people);

  it('keeps everyone within about 0.4 m of their spot, turning a little, and never towards the Booth past it', () => {
    let furthest = 0;
    for (const seconds of TIMES) {
      people.forEach((person, index) => {
        const moved = driftAt(drift, index, person, seconds);
        furthest = Math.max(furthest, Math.hypot(moved.x, moved.z));
        expect(Math.hypot(moved.x, moved.z)).toBeLessThanOrEqual(DRIFT_RADIUS + 1e-9);
        expect(moved.z).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(moved.yaw)).toBeLessThan(0.35);
      });
    }
    // They really do move about, not just shuffle.
    expect(furthest).toBeGreaterThan(0.25);
  });

  it('moves slowly and smoothly, from a seeded stream: the same Set moves the crowd the same way every time', () => {
    const again = crowdDrift(crowdLayout(CROWD_AREA));
    for (const seconds of TIMES) expect(placesAt(people, again, seconds)).toEqual(placesAt(people, drift, seconds));
    // Under a metre a second, so nobody darts about.
    people.slice(0, 40).forEach((person, index) => {
      for (const seconds of TIMES) {
        const a = driftAt(drift, index, person, seconds);
        const b = driftAt(drift, index, person, seconds + 0.1);
        expect(Math.hypot(b.x - a.x, b.z - a.z) / 0.1).toBeLessThan(0.5);
        expect(Math.abs(b.yaw - a.yaw) / 0.1).toBeLessThan(0.3);
      }
    });
    // Another seed moves them differently.
    expect(placesAt(people, crowdDrift(people, 7), 30)).not.toEqual(placesAt(people, drift, 30));
  });

  it.each(ROOMS)('never walks anyone through anyone else in %s', (_, area) => {
    // The crowd drawn from its assets stands in the life-size layout.
    const crowd = crowdLayout(lifeSizeArea(area), undefined, LIFE_SIZE_JITTER);
    const drifting = crowdDrift(crowd);
    // Tracked and asserted once: an `expect` per pair is slow enough to time out on a CI runner.
    let closest = Infinity;
    for (const seconds of TIMES) {
      const places = placesAt(crowd, drifting, seconds);
      for (let i = 0; i < places.length; i += 1) {
        for (let j = i + 1; j < places.length; j += 1) {
          const dx = places[i]!.x - places[j]!.x;
          if (dx > 1 || dx < -1) continue;
          closest = Math.min(closest, Math.hypot(dx, places[i]!.z - places[j]!.z));
        }
      }
    }
    // Never closer than two bodies' width, shoulder to shoulder.
    expect(closest).toBeGreaterThanOrEqual(2 * BODY_RADIUS - 1e-9);
  });

  it.each(ROOMS)('lays life-size people out at least 0.56 m apart in %s, on the same floor as the mannequins', (_, area) => {
    const spaced = lifeSizeArea(area);
    expect(spaced.spacing).toBe(Math.max(area.spacing, LIFE_SIZE_SPACING));
    expect({ ...spaced, spacing: 0 }).toEqual({ ...area, spacing: 0 });
    const crowd = crowdLayout(spaced, undefined, LIFE_SIZE_JITTER);
    expect(Math.min(...nearestDistances(crowd))).toBeGreaterThanOrEqual(spaced.spacing * (1 - LIFE_SIZE_JITTER) - 1e-9);
    expect(crowd.length).toBeLessThanOrEqual(crowdLayout(area).length);
  });

  it.each(ROOMS)('keeps out of the Floor Fill’s side areas and the strip in front of the crowd in %s', (_, area) => {
    const crowd = crowdLayout(area);
    const drifting = crowdDrift(crowd);
    for (const seconds of TIMES) {
      placesAt(crowd, drifting, seconds).forEach((place, index) => {
        // The side areas start 0.6 m beyond the floor's edge (`sidePlace`).
        expect(Math.abs(place.x)).toBeLessThan(Math.abs(sidePlace(crowd[index]!, area).x) - 0.15);
        // A guest shouting a Request stands this far in front, with a body's width to spare.
        expect(place.z).toBeLessThan(area.front + SHOUT_GAP - BODY_RADIUS);
      });
    }
  });
});

describe('friends turn to face each other at middling Crowd Energy', () => {
  const people = crowdLayout(CROWD_AREA);
  const { groups, groupOf } = socialGroups(people);

  it('groups everyone it can into pairs, or threes, of near neighbours', () => {
    for (const group of groups) {
      expect(group.members.length).toBeGreaterThanOrEqual(2);
      expect(group.members.length).toBeLessThanOrEqual(3);
      for (const a of group.members) for (const b of group.members) expect(Math.hypot(people[a]!.x - people[b]!.x, people[a]!.z - people[b]!.z)).toBeLessThanOrEqual(FRIENDS_WITHIN * 2);
    }
    const grouped = groups.reduce((sum, group) => sum + group.members.length, 0);
    expect(grouped / people.length).toBeGreaterThan(0.9);
    groups.forEach((group, index) => group.members.forEach((member) => expect(groupOf[member]).toBe(index)));
    // The same layout makes the same friends.
    expect(socialGroups(crowdLayout(CROWD_AREA)).groups).toEqual(groups);
  });

  /** The share of the crowd facing a friend at a Crowd Energy. */
  const facing = (energy: number, dropping = false) => {
    const active = activeGroups(groups, people.length, pairShare(energy, thresholds), dropping);
    return people.filter((_, index) => facesFriends(groupOf, groups, active, index, () => true, () => false)).length / people.length;
  };

  it('turns about a fifth of the crowd to each other once it’s nodding along, and nobody while it idles or jumps', () => {
    const middle = (thresholds.noddingAt + thresholds.jumpingAt) / 2;
    expect(pairShare(middle, thresholds)).toBeCloseTo(PAIR_SHARE);
    expect(facing(middle)).toBeGreaterThan(0.14);
    expect(facing(middle)).toBeLessThan(0.26);
    expect(facing(thresholds.noddingAt + 8)).toBeGreaterThan(0.1);
    expect(facing(5)).toBe(0);
    expect(facing(thresholds.noddingAt - 6)).toBe(0);
    // High Crowd Energy: everyone back to the Booth.
    expect(facing(thresholds.jumpingAt)).toBe(0);
    expect(facing(95)).toBe(0);
    // A growing share keeps those already facing each other.
    const few = activeGroups(groups, people.length, 0.1, false);
    const more = activeGroups(groups, people.length, 0.2, false);
    for (const group of few) expect(more.has(group)).toBe(true);
  });

  it('turns everyone back to the Booth when a Drop lands', () => {
    const middle = (thresholds.noddingAt + thresholds.jumpingAt) / 2;
    expect(facing(middle, true)).toBe(0);
    // With nobody facing a friend, everyone faces the Booth: towards it from wherever they stand.
    for (const person of people) {
      const yaw = yawTowards(person, BOOTH);
      expect(Math.cos(yaw) * (BOOTH.z - person.z) + Math.sin(yaw) * (BOOTH.x - person.x)).toBeCloseTo(Math.hypot(BOOTH.x - person.x, BOOTH.z - person.z));
    }
  });

  it('lets turning away in Dead Air win over pairing up, and pairs only friends who are all on the floor', () => {
    const active = activeGroups(groups, people.length, 1, false);
    const pair = groups.findIndex((group) => group.members.length === 2)!;
    const [a, b] = groups[pair]!.members as [number, number];
    expect(facesFriends(groupOf, groups, active, a, () => true, () => false)).toBe(true);
    expect(facesFriends(groupOf, groups, active, a, () => true, (member) => member === a)).toBe(false);
    // Their friend turned away, so they face the Booth too.
    expect(facesFriends(groupOf, groups, active, a, () => true, (member) => member === b)).toBe(false);
    // Their friend walked off the floor.
    expect(facesFriends(groupOf, groups, active, a, (member) => member !== b, () => false)).toBe(false);
  });

  it('turns slowly, the short way round', () => {
    expect(turnTowards(0, 1, 1.6, 0.1)).toBeCloseTo(0.16);
    expect(turnTowards(3, -3, 1.6, 0.1)).toBeGreaterThan(3);
    expect(wrapAngle(turnTowards(3, -3, 1.6, 1))).toBeCloseTo(-3);
  });
});

describe('walking on to and off the floor, and up to the Booth', () => {
  const area: CrowdArea = CROWD_AREA;
  const people = crowdLayout(area);

  it('walks along a path at the walk clip’s stride, facing the way it goes', () => {
    const walk = { points: [{ x: 0, z: -3 }, { x: 0, z: -2 }, { x: 2, z: -2 }], travelled: 0.5 };
    expect(walkPlace(walk)).toMatchObject({ x: 0, z: -2.5, done: false });
    expect(walkPlace(walk).yaw).toBeCloseTo(0);
    walk.travelled = 2;
    expect(walkPlace(walk)).toMatchObject({ x: 1, z: -2, done: false });
    expect(walkPlace(walk).yaw).toBeCloseTo(Math.PI / 2);
    walk.travelled = 5;
    expect(walkPlace(walk)).toMatchObject({ x: 2, z: -2, done: true });
    expect(pathLength(walk.points)).toBeCloseTo(3);
    // 0.73 m a beat at 120 BPM.
    expect(walkSpeed(0.73, 120)).toBeCloseTo(1.46);
  });

  it('walks to the side of the floor along the lane behind their row, not through it', () => {
    const spaced = lifeSizeArea(area);
    const crowd = crowdLayout(spaced, undefined, LIFE_SIZE_JITTER);
    for (const person of crowd.slice(0, 40)) {
      const to = sidePlace(person, spaced);
      const path = floorFillPath(person, to, person.z, spaced);
      expect(path[0]).toEqual(person);
      expect(path.at(-1)).toEqual(to);
      // Straight back into the lane, along it, then out: the lane is halfway between rows, behind theirs.
      const lane = path[1]!.z;
      expect(path[1]!.x).toBe(person.x);
      expect(path[2]).toEqual({ x: to.x, z: lane });
      expect(person.z - lane).toBeGreaterThan(spaced.spacing * (0.5 - LIFE_SIZE_JITTER / 2) - 1e-9);
      expect(person.z - lane).toBeLessThan(spaced.spacing * (0.5 + LIFE_SIZE_JITTER / 2) + 1e-9);
      // Everyone else in the lane's rows stands at least a body's width from it.
      for (const other of crowd) expect(Math.abs(other.z - lane)).toBeGreaterThanOrEqual(spaced.spacing * (0.5 - LIFE_SIZE_JITTER / 2) - 1e-9);
    }
  });

  it('sends a guest from the front of the crowd to shout a Request, through the clear strip in front of it', () => {
    const always = Math.floor(people.length * ALWAYS_DRAWN_SHARE);
    for (const seed of [0, 0.2, 0.5, 0.9]) {
      const index = shouterFor(people, always, area, seed);
      expect(index).toBeLessThan(always);
      expect(people[index]!.z).toBeGreaterThan(area.front - area.spacing);
      const path = shoutPath(people[index]!, area);
      expect(path[0]).toEqual(people[index]);
      // Straight out of the crowd, then along the strip in front of everyone else.
      for (const point of path.slice(1)) expect(point.z).toBeCloseTo(area.front + SHOUT_GAP);
      expect(Math.abs(path.at(-1)!.x)).toBeLessThanOrEqual(1.6);
    }
  });
});
