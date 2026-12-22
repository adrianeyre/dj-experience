import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { approach, CROWD_AREA, CROWD_DENSITIES, CrowdSafeguard, crowdLayout, danceLevels, isTurnedAway, personPose, type CrowdFeel } from '../src/app/booth3d/crowd-pose.ts';
import { crowdEnergyTrend } from '../src/app/hud/trend.ts';

const thresholds = DEFAULT_GAME_PARAMS.crowd;
const people = crowdLayout();
const feel = (changes: Partial<CrowdFeel> = {}): CrowdFeel => ({ energy: 50, boo: 0, uneasy: 0, ...changes });

/** The largest value of `pick` across the crowd over one beat. */
function peak(pick: (pose: ReturnType<typeof personPose>) => number, mood: CrowdFeel, turnedAway = false): number {
  let most = -Infinity;
  for (const person of people) {
    for (let step = 0; step < 8; step += 1) most = Math.max(most, pick(personPose(person, mood, step / 8, 3, thresholds, turnedAway)));
  }
  return most;
}

describe('crowd layout', () => {
  it('fills the dance floor in front of the Booth, the same every time', () => {
    expect(people.length).toBeGreaterThan(150);
    expect(crowdLayout()).toEqual(people);
    for (const person of people) {
      expect(person.z).toBeLessThan(CROWD_AREA.front + CROWD_AREA.spacing);
      expect(person.z).toBeGreaterThan(CROWD_AREA.back - CROWD_AREA.spacing);
      expect(Math.abs(person.x)).toBeLessThan(CROWD_AREA.halfWidth + CROWD_AREA.spacing);
    }
  });
});

describe('crowd poses follow Crowd Energy', () => {
  it('stands idle at low energy', () => {
    const idle = feel({ energy: 10 });
    expect(peak((pose) => pose.lift, idle)).toBe(0);
    expect(peak((pose) => pose.headNod, idle)).toBe(0);
    expect(peak((pose) => pose.armRaise, idle)).toBe(0);
  });

  it('nods along in the middle', () => {
    const nodding = feel({ energy: 50 });
    expect(peak((pose) => pose.headNod, nodding)).toBeGreaterThan(0.25);
    expect(peak((pose) => pose.lift, nodding)).toBe(0);
  });

  it('jumps with hands up when the energy is high', () => {
    const jumping = feel({ energy: 90 });
    expect(peak((pose) => pose.lift, jumping)).toBeGreaterThan(0.15);
    expect(peak((pose) => pose.armRaise, jumping)).toBeGreaterThan(0.9);
    expect(danceLevels(90, thresholds)).toEqual({ nod: 1, jump: 1 });
  });

  it('jumps on the beat: feet down on the beat itself', () => {
    const person = { ...people[0]!, phase: 0, keen: 1 };
    expect(personPose(person, feel({ energy: 90 }), 0, 0, thresholds).lift).toBeCloseTo(0, 9);
    expect(personPose(person, feel({ energy: 90 }), 0.5, 0, thresholds).lift).toBeGreaterThan(0.2);
  });
});

describe('crowd reactions', () => {
  it('stops dancing to boo: arms out, heads shaking, leaning back', () => {
    const booing = feel({ energy: 90, boo: 1 });
    expect(peak((pose) => pose.lift, booing)).toBe(0);
    expect(peak((pose) => pose.armRaise, booing)).toBe(0);
    expect(peak((pose) => pose.armForward, booing)).toBe(1);
    expect(peak((pose) => Math.abs(pose.headTurn), booing)).toBeGreaterThan(0.3);
    expect(personPose(people[0]!, booing, 0, 0, thresholds).lean).toBeLessThan(-0.1);
  });

  it('turns some heads during a Clash', () => {
    const turned = people.filter((person) => Math.abs(personPose(person, feel({ uneasy: 1 }), 0, 0, thresholds).headTurn) > 0.5);
    expect(turned.length).toBeGreaterThan(people.length * 0.2);
    expect(turned.length).toBeLessThan(people.length * 0.7);
  });

  it('turns away the share of the crowd the simulation asks for, and they stop dancing', () => {
    const share = (amount: number, seed: number) => people.filter((person) => isTurnedAway(person, amount, seed)).length / people.length;
    expect(share(0, 0.3)).toBe(0);
    expect(share(0.4, 0.3)).toBeCloseTo(0.4, 1);
    // A growing share keeps everyone already turned away.
    const before = people.filter((person) => isTurnedAway(person, 0.2, 0.7));
    for (const person of before) expect(isTurnedAway(person, 0.5, 0.7)).toBe(true);
    // A new seed picks different people.
    expect(people.filter((person) => isTurnedAway(person, 0.2, 0.1))).not.toEqual(before);
    expect(peak((pose) => pose.lift, feel({ energy: 90 }), true)).toBe(0);
  });

  it('eases values at a fixed rate', () => {
    expect(approach(0, 1, 2, 0.1)).toBeCloseTo(0.2, 9);
    expect(approach(0.95, 1, 2, 0.1)).toBe(1);
    expect(approach(1, 0, 2, 0.1)).toBeCloseTo(0.8, 9);
  });
});

describe('Crowd Energy meter trend', () => {
  const history = [
    { seconds: 9, energy: 50 },
    { seconds: 9.5, energy: 50.5 },
  ];
  it('rises, falls or holds over the last second', () => {
    expect(crowdEnergyTrend(history, { seconds: 10, energy: 51 })).toBe('rising');
    expect(crowdEnergyTrend(history, { seconds: 10, energy: 35 })).toBe('falling');
    expect(crowdEnergyTrend(history, { seconds: 10, energy: 50.1 })).toBe('steady');
    expect(crowdEnergyTrend([], { seconds: 10, energy: 50 })).toBe('steady');
  });
});

/** Feeds the safeguard `seconds` of frames at `fps`. */
function run(safeguard: CrowdSafeguard, fps: number, seconds: number): void {
  for (let frame = 0; frame < fps * seconds; frame += 1) safeguard.frame(1 / fps);
}

describe('crowd FPS safeguard', () => {
  it('keeps the whole crowd while frames are fast', () => {
    const safeguard = new CrowdSafeguard();
    run(safeguard, 60, 10);
    expect(safeguard.density).toBe(1);
  });

  it('thins the crowd a step a second while frames are slow, down to the last step, and never back', () => {
    const safeguard = new CrowdSafeguard();
    run(safeguard, 20, 1);
    expect(safeguard.density).toBe(1);
    run(safeguard, 20, 1);
    expect(safeguard.density).toBe(CROWD_DENSITIES[1]);
    run(safeguard, 20, 5);
    expect(safeguard.density).toBe(CROWD_DENSITIES.at(-1));
    run(safeguard, 120, 5);
    expect(safeguard.density).toBe(CROWD_DENSITIES.at(-1));
  });

  it('thins evenly: any first part of the crowd is spread over the floor', () => {
    const quarter = people.slice(0, Math.round(people.length / 4));
    const meanZ = (group: typeof people) => group.reduce((sum, person) => sum + person.z, 0) / group.length;
    expect(Math.abs(meanZ(quarter) - meanZ(people))).toBeLessThan(0.6);
    expect(quarter.some((person) => person.z > CROWD_AREA.front - 1)).toBe(true);
    expect(quarter.some((person) => person.z < CROWD_AREA.back + 1)).toBe(true);
  });
});
