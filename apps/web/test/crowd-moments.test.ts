import { describe, expect, it } from 'vitest';
import type { BeatGrid, MixerSnapshot, MusicMoment } from '@dj-experience/audio-engine';
import {
  ANTICIPATE_BEATS,
  BAR_LINE_BEATS,
  BASS_FILTER_HZ,
  BASS_KILL_GAIN,
  BLEND_BEATS,
  bassCut,
  DROP_CATCH_BEATS,
  HOLD_BEATS,
  MIN_CUT_BEATS,
  MomentGate,
  momentIn,
  momentLag,
  momentOut,
  momentPose,
  momentRoom,
  momentShare,
  OLDER_RESPONSE,
  OUT_OF_STEP_SHARE,
  personMoment,
  reactsTo,
  type GateInput,
  type GatedMoment,
} from '../src/app/booth3d/crowd-moments.ts';
import { crowdLayout, type PersonRole } from '../src/app/booth3d/crowd-pose.ts';
import { DEFAULT_CROWD_BEHAVIOUR, type CrowdBehaviour } from '../src/app/venue/config.ts';

// 120 BPM: a beat is half a second, a bar two.
const GRID: BeatGrid = { bpm: 120, firstDownbeatSeconds: 0, beatsPerBar: 4, confidence: 1, edited: false } as BeatGrid;
const BEAT = 0.5;
const BAR = 2;
const MOMENTS: MusicMoment[] = [
  { kind: 'lead-in', seconds: 4 * BAR },
  { kind: 'breakdown', seconds: 8 * BAR },
  { kind: 'build', seconds: 10 * BAR },
  { kind: 'drop', seconds: 12 * BAR },
];

const ADULT: PersonRole = { age: 'adult', prop: null };
const people = crowdLayout();
const NO_TRACK = { current: null, next: null };

/** The share of the crowd that puts its hands up for a Lead In. */
const reacting = (energy: number, behaviour: CrowdBehaviour = DEFAULT_CROWD_BEHAVIOUR, role: PersonRole = ADULT, jumper = true) =>
  people.filter((person) => reactsTo(person, role, jumper, 'lead-in', energy, behaviour)).length / people.length;

/** A gated moment for the person tests: the current moment, the next one, and any change being blended across. */
const gated = (current: GatedMoment['current'], next: GatedMoment['next'] = null, switched: GatedMoment['switched'] = null): GatedMoment => ({ deck: 'left', current, next, bassCut: false, track: NO_TRACK, switched });
const leadIn = (beatsSince: number) => (beatsSince >= 0 ? gated({ kind: 'lead-in', source: 'track', beatsSince }) : gated(null, { kind: 'lead-in', beatsUntil: -beatsSince }));
const build = (beatsUntil: number) => gated({ kind: 'build', source: 'track', beatsSince: 20 - beatsUntil }, { kind: 'drop', beatsUntil });
const dropAt = (beatsSince: number) => gated({ kind: 'drop', source: 'track', beatsSince });
const cutFromLeadIn = (beatsAgo: number) => gated({ kind: 'breakdown', source: 'mixer', beatsSince: 2 + beatsAgo }, null, { from: 'lead-in', beatsAgo });

const channel = (values: { eq: number[]; filter: number }) => ({ fader: 1, trim: 0, eq: values.eq, filter: values.filter, audibleGain: 1, cue: false });

function mixer(eq: number[], filter = 0, other: { eq: number[]; filter: number } = { eq: [0, 0, 0], filter: 0 }): Pick<MixerSnapshot, 'eqBands' | 'channels'> {
  return { eqBands: ['low', 'mid', 'high'], channels: { left: channel({ eq, filter }), right: channel(other) } } as unknown as Pick<MixerSnapshot, 'eqBands' | 'channels'>;
}

/** Steps a gate through the Track from `from` to `to` seconds, a frame every 50 ms, with the bass cut where `cut` says. */
function play(gate: MomentGate, from: number, to: number, cut: (seconds: number) => boolean = () => false, input: Partial<GateInput> = {}): GatedMoment {
  let last: GatedMoment | null = null;
  for (let seconds = from; seconds <= to + 1e-9; seconds += 0.05) {
    last = gate.update({ deck: 'left', grid: GRID, positionSeconds: seconds, moments: MOMENTS, bassCut: cut(seconds), now: 1000 + seconds, ...input });
  }
  return last!;
}

describe('the Mixer gating Music Moments', () => {
  it('counts the bass as cut on a low EQ kill or a strong high-pass, and not for the other Deck or a low-pass', () => {
    expect(bassCut(mixer([-1, 0, 0]), 'left')).toBe(true);
    // −0.5 on the knob is a quarter gain: turned down, not killed.
    expect(BASS_KILL_GAIN).toBeLessThan(0.25);
    expect(bassCut(mixer([-0.5, 0, 0]), 'left')).toBe(false);
    expect(bassCut(mixer([0, 0, 0], 1), 'left')).toBe(true);
    expect(bassCut(mixer([0, 0, 0], 0.3), 'left')).toBe(false);
    expect(bassCut(mixer([0, 0, 0], -1), 'left')).toBe(false);
    expect(bassCut(mixer([0, 0, 0], 0, { eq: [-1, 0, 0], filter: 0 }), 'left')).toBe(false);
    expect(BASS_FILTER_HZ).toBeGreaterThan(150);
  });

  it("follows the Lead Deck's timeline, seeing the next moment coming", () => {
    const gate = new MomentGate();
    const before = play(gate, 0, 4 * BAR - 0.4);
    expect(before.current).toBeNull();
    expect(before.next).toEqual({ kind: 'lead-in', beatsUntil: expect.closeTo(0.8, 1) });
    const on = play(gate, 4 * BAR - 0.35, 4 * BAR + 1);
    expect(on.current).toMatchObject({ kind: 'lead-in', source: 'track', beatsSince: expect.closeTo(2, 1) });
    expect(on.track).toEqual({ current: 'lead-in', next: 'breakdown' });
  });

  it('makes a Breakdown when the bass is killed for longer than a twitch, whatever the Track is doing', () => {
    const gate = new MomentGate();
    const cutAt = 5 * BAR;
    const cut = (seconds: number) => seconds >= cutAt;
    const twitch = play(gate, 0, cutAt + (MIN_CUT_BEATS - 0.5) * BEAT, cut);
    expect(twitch.current).toMatchObject({ kind: 'lead-in', source: 'track' });
    const held = play(gate, cutAt + (MIN_CUT_BEATS - 0.45) * BEAT, cutAt + 4 * BAR, cut);
    expect(held.current).toMatchObject({ kind: 'breakdown', source: 'mixer' });
    expect(held.bassCut).toBe(true);
  });

  it('gives Bass Back when the bass comes back on a bar line, and nothing off it', () => {
    const onBar = new MomentGate();
    const back = play(onBar, 4 * BAR, 7 * BAR + 0.1, (seconds) => seconds >= 5 * BAR && seconds < 7 * BAR);
    expect(back.current).toMatchObject({ kind: 'bass-back', source: 'mixer' });
    const offBar = new MomentGate();
    const late = play(offBar, 4 * BAR, 7 * BAR + 1, (seconds) => seconds >= 5 * BAR && seconds < 7 * BAR + 2 * BAR_LINE_BEATS * BEAT + 0.1);
    expect(late.current).toMatchObject({ kind: 'lead-in', source: 'track' });
  });

  it('gives the full Drop when the bass comes back on a marked Drop', () => {
    const gate = new MomentGate();
    const drop = play(gate, 9 * BAR, 12 * BAR + 0.2, (seconds) => seconds < 12 * BAR - 0.1);
    expect(drop.current).toMatchObject({ kind: 'drop', source: 'mixer' });
    // A beat after the marker still catches it.
    const late = new MomentGate();
    expect(play(late, 9 * BAR, 12 * BAR + DROP_CATCH_BEATS * BEAT - 0.05, (seconds) => seconds < 12 * BAR + DROP_CATCH_BEATS * BEAT - 0.1).current).toMatchObject({ kind: 'drop' });
  });

  it("doesn't land a Track's Drop while the bass is still killed", () => {
    const gate = new MomentGate();
    const cut = (seconds: number) => seconds >= 11 * BAR && seconds < 13 * BAR + 0.7;
    const during = play(gate, 9 * BAR, 12 * BAR + 1, cut);
    expect(during.current).toMatchObject({ kind: 'breakdown', source: 'mixer' });
    // Brought back off the bar line, the Drop is gone: no moment at all.
    const after = play(gate, 12 * BAR + 1.05, 13 * BAR + 2, cut);
    expect(after.current).toBeNull();
    // An untouched Drop lands.
    expect(play(new MomentGate(), 9 * BAR, 12 * BAR + 1).current).toMatchObject({ kind: 'drop', source: 'track' });
  });

  it('starts afresh on a new Lead Deck, blending from what the crowd was doing', () => {
    const gate = new MomentGate();
    play(gate, 4 * BAR, 5 * BAR);
    const moved = gate.update({ deck: 'right', grid: GRID, positionSeconds: 0.5, moments: [], bassCut: false, now: 1000 + 5 * BAR + 0.05 });
    expect(moved.deck).toBe('right');
    expect(moved.current).toBeNull();
    expect(moved.switched).toEqual({ from: 'lead-in', beatsAgo: 0 });
  });

  it('forces a moment from the next downbeat, for the debug panel', () => {
    const gate = new MomentGate();
    const none = { moments: [] };
    play(gate, 0, 0.6, undefined, none);
    gate.force('drop');
    const forced = play(gate, 0.65, 2.1, undefined, none);
    expect(forced.current).toMatchObject({ kind: 'drop', source: 'forced', beatsSince: expect.closeTo(0.2, 1) });
    expect(play(gate, 2.15, 2 + HOLD_BEATS.drop * BEAT + 0.2, undefined, none).current).toBeNull();
  });
});

describe('who reacts to a Music Moment', () => {
  const warehouse: CrowdBehaviour = { ...DEFAULT_CROWD_BEHAVIOUR, jump: 0.3, sway: 1.1, handsUp: 0.4 };

  it('grows with Crowd Energy: a dead room barely lifts an arm, a lively one goes up as one', () => {
    expect(momentShare('lead-in', 0, DEFAULT_CROWD_BEHAVIOUR)).toBeLessThan(0.1);
    expect(momentShare('lead-in', 100, DEFAULT_CROWD_BEHAVIOUR)).toBe(1);
    expect(reacting(0)).toBeLessThan(0.1);
    expect(reacting(50)).toBeGreaterThan(reacting(20));
    expect(reacting(100)).toBe(1);
  });

  it("follows the Venue's Crowd Behaviour", () => {
    expect(reacting(100, warehouse)).toBeLessThan(0.5);
    expect(momentShare('breakdown', 60, warehouse)).toBeGreaterThan(momentShare('breakdown', 60, DEFAULT_CROWD_BEHAVIOUR));
    expect(momentShare('drop', 100, warehouse)).toBeLessThan(momentShare('drop', 100, DEFAULT_CROWD_BEHAVIOUR));
  });

  it("has older guests and people who don't jump react less, keeping who reacts as the share grows", () => {
    expect(reacting(100, DEFAULT_CROWD_BEHAVIOUR, { age: 'older', prop: null })).toBeCloseTo(OLDER_RESPONSE, 1);
    expect(reacting(100, DEFAULT_CROWD_BEHAVIOUR, ADULT, false)).toBeLessThan(1);
    for (const person of people) if (reactsTo(person, ADULT, true, 'lead-in', 30, DEFAULT_CROWD_BEHAVIOUR)) expect(reactsTo(person, ADULT, true, 'lead-in', 60, DEFAULT_CROWD_BEHAVIOUR)).toBe(true);
  });

  it('puts some people a little behind the beat', () => {
    const late = people.filter((person) => momentLag(person) > 0).length / people.length;
    expect(late).toBeGreaterThan(OUT_OF_STEP_SHARE - 0.1);
    expect(late).toBeLessThan(OUT_OF_STEP_SHARE + 0.1);
  });
});

describe('blending into and out of a Music Moment', () => {
  it('moves in over the beat before the downbeat, so hands are at the top on it', () => {
    expect(momentIn(-ANTICIPATE_BEATS, 0)).toBe(0);
    expect(momentIn(-0.5, 0)).toBeGreaterThan(0);
    expect(momentIn(0, 0)).toBe(1);
    // Someone behind the beat gets there a little later.
    expect(momentIn(0, 0.5)).toBeLessThan(1);
    expect(momentOut(HOLD_BEATS['lead-in'], HOLD_BEATS['lead-in'], 0)).toBe(1);
    expect(momentOut(HOLD_BEATS['lead-in'] + BLEND_BEATS, HOLD_BEATS['lead-in'], 0)).toBe(0);
  });

  it('peaks a Lead In with hands at the top on the downbeat', () => {
    const keen = people.find((person) => momentLag(person) === 0 && reactsTo(person, ADULT, true, 'lead-in', 90, DEFAULT_CROWD_BEHAVIOUR))!;
    const input = { energy: 90, behaviour: DEFAULT_CROWD_BEHAVIOUR, role: ADULT, jumper: true };
    expect(personMoment(keen, leadIn(-1.5), input)).toEqual([]);
    const halfway = personMoment(keen, leadIn(-0.5), input);
    expect(halfway[0]!.reaction).toBe('hands-up');
    expect(halfway[0]!.weight).toBeGreaterThan(0.2);
    expect(halfway[0]!.weight).toBeLessThan(0.8);
    const down = personMoment(keen, leadIn(0), input);
    expect(down).toMatchObject([{ reaction: 'hands-up', weight: 1 }]);
    expect(momentPose(down, 16, false).armRaise).toBeCloseTo(1, 5);
  });

  it('springs from a crouch into the jump on the Drop, after claps through the Build', () => {
    const input = { energy: 100, behaviour: DEFAULT_CROWD_BEHAVIOUR, role: ADULT, jumper: true };
    const reactions = (moment: GatedMoment) => new Set(people.flatMap((person) => personMoment(person, moment, input).filter((weight) => weight.weight > 0.5).map((weight) => weight.reaction)));
    expect(reactions(build(16))).toEqual(new Set(['clap']));
    expect(reactions(build(6))).toEqual(new Set(['clap-fast']));
    expect(reactions(build(2))).toEqual(new Set(['clap-fast', 'crouch']));
    expect(reactions(dropAt(0.1))).toContain('crouch');
    expect(reactions(dropAt(3))).toEqual(new Set(['jump']));
  });

  it('blends across a change nobody saw coming, rather than snapping', () => {
    const person = people.find((candidate) => momentLag(candidate) === 0 && reactsTo(candidate, ADULT, true, 'breakdown', 90, DEFAULT_CROWD_BEHAVIOUR) && reactsTo(candidate, ADULT, true, 'lead-in', 90, DEFAULT_CROWD_BEHAVIOUR))!;
    const input = { energy: 90, behaviour: DEFAULT_CROWD_BEHAVIOUR, role: ADULT, jumper: true };
    expect(personMoment(person, cutFromLeadIn(0), input)).toMatchObject([{ reaction: 'hands-up', weight: 1 }]);
    const mid = personMoment(person, cutFromLeadIn(0.5), input);
    expect(mid.map((weight) => weight.reaction).toSorted()).toEqual(['hands-up', 'sway']);
    expect(personMoment(person, cutFromLeadIn(1), input)).toMatchObject([{ reaction: 'sway', weight: 1 }]);
  });

  it('sends the crowd back to its Energy Group on Bass Back', () => {
    const back = gated({ kind: 'bass-back', source: 'mixer', beatsSince: 2 });
    for (const person of people) expect(personMoment(person, back, { energy: 100, behaviour: DEFAULT_CROWD_BEHAVIOUR, role: ADULT, jumper: true })).toEqual([]);
  });
});

describe("the game's reactions come before a Music Moment", () => {
  it('leaves no room for a moment on someone booing, turned away, looking aside, cheering or off the floor', () => {
    const calm = { boo: 0, away: 0, uneasy: 0, cheer: 0, offFloor: 0 };
    expect(momentRoom(calm)).toBe(1);
    // A Trainwreck during a Lead In: the crowd boos.
    expect(momentRoom({ ...calm, boo: 1 })).toBe(0);
    expect(momentRoom({ ...calm, away: 1 })).toBe(0);
    expect(momentRoom({ ...calm, uneasy: 1 })).toBe(0);
    expect(momentRoom({ ...calm, cheer: 1 })).toBe(0);
    expect(momentRoom({ ...calm, offFloor: 1 })).toBe(0);
    // Halfway into a boo, halfway out of the moment: a blend, not a snap.
    expect(momentRoom({ ...calm, boo: 0.5 })).toBe(0.5);
  });
});
