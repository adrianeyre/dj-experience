import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import type { CrowdClip } from '../src/app/assets/manifest.ts';
import { clipFrame } from '../src/app/booth3d/crowd-dance.ts';
import type { MomentWeight } from '../src/app/booth3d/crowd-moments.ts';
import { crowdLayout } from '../src/app/booth3d/crowd-pose.ts';
import { danceTarget, handsUpIn, MOMENT_CLIPS, personKinds, type PersonState } from '../src/app/booth3d/people-crowd.ts';
import { DEFAULT_CROWD_BEHAVIOUR } from '../src/app/venue/config.ts';

// The crowd drawn from its assets plays the Music Moment clips (#212,
// ADR-0060): layered under the game's reactions and over the dance, each
// started so its first beat lands on the moment's downbeat.

const clip = (id: string, group: string, row: number, beats = 4, extra: Partial<CrowdClip> = {}): CrowdClip => ({ id, group, beats, bpm: 120, row, frames: beats * 8, ...extra });
const MOMENT_BEATS: Record<string, number> = { 'moment-hands-up': 4, 'moment-clap': 4, 'moment-crouch': 8, 'moment-sway': 8, 'moment-sway-phone': 8, 'moment-sway-lighter': 8 };
const CLIPS: Record<string, CrowdClip> = Object.fromEntries(
  [
    clip('groove-nod', 'groove', 0),
    clip('jump-pogo', 'jump', 32),
    clip('jump-hands-up', 'jump', 64),
    ...['boo', 'turn-away', 'look-aside', 'murmur', 'cheer', 'phone', 'lighter'].map((id, n) => clip(id, 'reaction', 96 + n * 32)),
    ...MOMENT_CLIPS.flatMap((id, n) => {
      const beats = MOMENT_BEATS[id]!;
      const row = 400 + n * 64;
      return [clip(id, 'moment', row, beats), clip(`${id}-half-time`, 'moment', row, beats * 2, { timing: 'half-time', bpm: 240 }), clip(`${id}-double-time`, 'moment', row, beats / 2, { timing: 'double-time', bpm: 60 })];
    }),
  ].map((entry) => [entry.id, entry]),
);
const animations = { clips: CLIPS };
const person = crowdLayout()[3]!;
const CLOCK = 101.25;

const state = (moment: MomentWeight[], changes: Partial<PersonState> = {}): PersonState => ({
  feel: { energy: 50, boo: 0, uneasy: 0 },
  role: { age: 'adult', prop: null },
  behaviour: DEFAULT_CROWD_BEHAVIOUR,
  thresholds: DEFAULT_GAME_PARAMS.crowd,
  turnedAway: false,
  moment,
  clockBeats: CLOCK,
  ...changes,
});

describe('the crowd from its assets plays Music Moment clips', () => {
  it('starts the hands-up clip so its first beat, hands highest, lands on the Lead In', () => {
    const target = danceTarget(person, state([{ reaction: 'hands-up', weight: 1, at: 0.75, lag: 0 }]), animations, null);
    expect(target).toHaveLength(1);
    const played = target[0]!.clip;
    expect(played.kind).toBe('moment-hands-up');
    expect(clipFrame(played.clip, CLOCK + 0.75, played.offset)).toBeCloseTo(0, 6);
    expect(handsUpIn(played)).toBe(true);
  });

  it('layers a moment over the dance as much as it weighs', () => {
    const kinds = personKinds(person, state([{ reaction: 'hands-up', weight: 0.4, at: 1, lag: 0 }]));
    const hands = kinds.find((layer) => layer.kind === 'moment-hands-up')!;
    // Only the two heaviest clips play, so the moment shares with the person's main Energy Group, as they weigh.
    const dance = personKinds(person, state([]))[0]!;
    expect(hands.weight).toBeCloseTo(0.4 / (0.4 + 0.6 * dance.weight), 5);
    expect(kinds.filter((layer) => layer !== hands).map((layer) => layer.kind)).toEqual(personKinds(person, state([])).slice(0, 1).map((layer) => layer.kind));
  });

  it("puts the game's reactions first: a boo during a Lead In is a boo, and a cheer comes before the moment", () => {
    expect(personKinds(person, state([{ reaction: 'hands-up', weight: 1, at: 0, lag: 0 }], { feel: { energy: 50, boo: 1, uneasy: 0 } }))).toEqual([{ kind: 'boo', weight: 1 }]);
    expect(personKinds(person, state([{ reaction: 'sway', weight: 1, at: 0, lag: 0 }], { cheer: 1 }))).toEqual([{ kind: 'cheer', weight: 1 }]);
    expect(personKinds(person, state([{ reaction: 'sway', weight: 1, at: 0, lag: 0 }], { turnedAway: true }))).toEqual([{ kind: 'turn-away', weight: 1 }]);
  });

  it('claps a Build on the beat, faster in the roll before the Drop', () => {
    const clap = danceTarget(person, state([{ reaction: 'clap', weight: 1, at: -3.25, lag: 0 }]), animations, null)[0]!.clip;
    expect(clap.clip.id).toBe('moment-clap');
    expect(clipFrame(clap.clip, CLOCK - 3.25, clap.offset)).toBeCloseTo(0, 6);
    expect(danceTarget(person, state([{ reaction: 'clap-fast', weight: 1, at: -3.25, lag: 0 }]), animations, null)[0]!.clip.clip.id).toBe('moment-clap-double-time');
    // For a very fast Track the crowd already dances half-time; the roll plays at normal speed.
    expect(danceTarget(person, state([{ reaction: 'clap-fast', weight: 1, at: -3.25, lag: 0 }]), animations, 'half-time')[0]!.clip.clip.id).toBe('moment-clap');
  });

  it('springs out of the crouch on the Drop, then jumps in the jump Energy Group', () => {
    const crouch = danceTarget(person, state([{ reaction: 'crouch', weight: 1, at: 2.75, lag: 0 }]), animations, null)[0]!.clip;
    expect(crouch.kind).toBe('moment-crouch');
    // The clip's first beat, the spring, is on the Drop three beats away.
    expect(clipFrame(crouch.clip, CLOCK + 2.75, crouch.offset)).toBeCloseTo(0, 6);
    const jump = danceTarget(person, state([{ reaction: 'jump', weight: 1, at: -2, lag: 0 }]), animations, null)[0]!.clip;
    expect(jump.clip.group).toBe('jump');
  });

  it("sways through a Breakdown holding up a phone or a lighter where the Venue's crowd has them", () => {
    const phone = danceTarget(person, state([{ reaction: 'sway-phone', weight: 1, at: 0, lag: 0 }], { role: { age: 'adult', prop: 'phone' } }), animations, null)[0]!.clip;
    expect(phone.kind).toBe('moment-sway-phone');
    const lighter = danceTarget(person, state([{ reaction: 'sway-lighter', weight: 1, at: 0, lag: 0 }], { role: { age: 'adult', prop: 'lighter' } }), animations, null)[0]!.clip;
    expect(lighter.kind).toBe('moment-sway-lighter');
    // A phone holder's Drop is their phone held up, as at the top of the Energy Groups.
    expect(personKinds(person, state([{ reaction: 'jump', weight: 1, at: 0, lag: 0 }], { role: { age: 'adult', prop: 'phone' } }))[0]!.kind).toBe('phone');
  });

  it('starts someone behind the beat on the next whole beat', () => {
    const late = danceTarget(person, state([{ reaction: 'hands-up', weight: 1, at: 0.75, lag: 0.5 }]), animations, null)[0]!.clip;
    expect(clipFrame(late.clip, CLOCK + 1.75, late.offset)).toBeCloseTo(0, 6);
  });

  it('keeps the same moment clip while the moment lasts, whatever the rounding, so the crossfade settles', () => {
    const first = danceTarget(person, state([{ reaction: 'hands-up', weight: 1, at: 0.75 + 1e-9, lag: 0 }]), animations, null)[0]!.clip;
    const later = danceTarget(person, state([{ reaction: 'hands-up', weight: 1, at: -2.25 - 1e-9, lag: 0 }], { clockBeats: CLOCK + 3 }), animations, null)[0]!.clip;
    expect(later.id).toBe(first.id);
    expect(later.offset).toBe(first.offset);
  });
});
