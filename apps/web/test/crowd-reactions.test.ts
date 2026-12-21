import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import type { CrowdClip } from '../src/app/assets/manifest.ts';
import { boneTable, holdInRightHand, MATRIX_FLOATS, mirrorBone, sampleBone } from '../src/app/booth3d/crowd-bones.ts';
import { clipFrame, dominant, stepMix, type ClipMix } from '../src/app/booth3d/crowd-dance.ts';
import { crowdLayout, personRole, type CrowdFeel } from '../src/app/booth3d/crowd-pose.ts';
import {
  danceTarget,
  handsUpIn,
  HANDS_UP_SHARE,
  KEEP_DANCING_KEEN,
  loopWeight,
  moodWeight,
  personKinds,
  raisesHands,
  reactionWeights,
  type PersonState,
  type PlayedClip,
} from '../src/app/booth3d/people-crowd.ts';
import { parseVenueConfig, type CrowdBehaviour, type VenueConfig } from '../src/app/venue/config.ts';
import { VENUES, type VenueId } from '../src/app/venue/venues.ts';

// Crowd reactions as layers over the dance (#162) and every Venue's Crowd
// Behaviour weighting the clips (#163), on the crowd drawn from its assets
// (ADR-0054). Pure maths; the browser tests check them on screen.

const thresholds = DEFAULT_GAME_PARAMS.crowd;
const configs = new Map<VenueId, VenueConfig>();
for (const id of Object.keys(VENUES) as VenueId[]) {
  const result = parseVenueConfig(await VENUES[id]());
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  configs.set(id, result.venue);
}
const behaviourOf = (id: VenueId) => configs.get(id)!.crowd.behaviour;
const club = behaviourOf('club');

const clip = (id: string, group: string, row: number, beats = 4, extra: Partial<CrowdClip> = {}): CrowdClip => ({ id, group, beats, bpm: 120, row, frames: beats * 8, ...extra });
/** The catalogue's clips, as the assets have them. */
const CLIPS: Record<string, CrowdClip> = Object.fromEntries(
  [
    clip('idle-wait', 'idle', 0, 8),
    clip('idle-shift', 'idle', 64, 8),
    clip('groove-nod', 'groove', 128),
    clip('groove-two-step', 'groove', 160),
    clip('groove-bob-clap', 'groove', 192),
    clip('dance-111', 'dance', 224, 8),
    clip('dance-twist', 'dance', 288, 8),
    clip('jump-hands-up', 'jump', 352),
    clip('jump-fist-pump', 'jump', 384),
    clip('jump-pogo', 'jump', 416),
    ...['boo', 'turn-away', 'look-aside', 'murmur', 'cheer', 'phone', 'lighter', 'crowd-surf', 'walk', 'shout', 'stand-side'].map((id, n) => clip(id, 'reaction', 448 + n * 32)),
  ].map((entry) => [entry.id, entry]),
);
const animations = { clips: CLIPS };

const state = (feel: Partial<CrowdFeel> = {}, changes: Partial<PersonState> = {}): PersonState => ({
  feel: { energy: 50, boo: 0, uneasy: 0, ...feel },
  role: { age: 'adult', prop: null },
  behaviour: club,
  thresholds,
  turnedAway: false,
  ...changes,
});

const people = crowdLayout();
const sways = (played: PlayedClip) => played.kind === 'dance' || played.kind === 'idle';
/** The share of a crowd whose heaviest clip passes `test`. */
const shareOf = (behaviour: CrowdBehaviour, feel: Partial<CrowdFeel>, test: (played: PlayedClip) => boolean, crowd = people) =>
  crowd.filter((person) => {
    const target = danceTarget(person, state(feel, { behaviour, role: personRole(person, behaviour) }), animations, null);
    return target[0] && test(target[0].clip);
  }).length / crowd.length;

describe('crowd reactions as layers over the dance (#162)', () => {
  it('fades each reaction in and out with its eased mood value, with no step', () => {
    expect(moodWeight(0)).toBe(0);
    expect(moodWeight(1)).toBe(1);
    let last = 0;
    for (let mood = 0; mood <= 1.0001; mood += 0.01) {
      const weight = moodWeight(mood);
      expect(weight).toBeGreaterThanOrEqual(last);
      expect(weight - last).toBeLessThan(0.04);
      last = weight;
    }
  });

  it('boos after a Trainwreck, with arms out, while the keenest keep dancing on the beat', () => {
    const booer = { keen: 0.4, turnRank: 0.3 };
    const dancer = { keen: KEEP_DANCING_KEEN + 0.05, turnRank: 0.3 };
    expect(personKinds(booer, state({ energy: 80, boo: 1 }))).toEqual([{ kind: 'boo', weight: 1 }]);
    expect(personKinds(dancer, state({ energy: 80, boo: 1 }))[0]!.kind).toBe('jump');
    // Halfway into the boo, half booing and half still dancing.
    const halfway = personKinds(booer, state({ energy: 80, boo: 0.5 }));
    expect(halfway.map((layer) => layer.kind).toSorted()).toEqual(['boo', 'jump']);
    expect(halfway[0]!.weight + halfway[1]!.weight).toBeCloseTo(1);
    // Most of the crowd boos.
    expect(shareOf(club, { energy: 80, boo: 1 }, (played) => played.kind === 'boo')).toBeGreaterThan(0.75);
    expect(shareOf(club, { energy: 80, boo: 1 }, (played) => played.kind === 'boo')).toBeLessThan(1);
  });

  it('turns away in Dead Air whoever `isTurnedAway` picks, over their dancing', () => {
    expect(personKinds({ keen: 0.9, turnRank: 0.1 }, state({ energy: 95 }, { turnedAway: true }))).toEqual([{ kind: 'turn-away', weight: 1 }]);
    expect(reactionWeights({ keen: 0.9 }, state({ energy: 95 }))).toEqual([]);
  });

  it('turns heads aside and murmurs through a Clash, the least keen first', () => {
    expect(personKinds({ keen: 0.2, turnRank: 0.1 }, state({ uneasy: 1 }))[0]).toEqual({ kind: 'look-aside', weight: 1 });
    expect(personKinds({ keen: 0.6, turnRank: 0.1 }, state({ uneasy: 1 }))[0]).toEqual({ kind: 'murmur', weight: 1 });
    expect(personKinds({ keen: 0.9, turnRank: 0.1 }, state({ uneasy: 1 }))[0]!.kind).not.toMatch(/look-aside|murmur/);
    const uneasy = shareOf(club, { uneasy: 1 }, (played) => played.kind === 'look-aside' || played.kind === 'murmur');
    expect(uneasy).toBeGreaterThan(0.5);
    expect(uneasy).toBeLessThan(0.85);
  });

  it('puts hands up at high Crowd Energy, as many as the Venue asks', () => {
    const handsUp = shareOf(club, { energy: 95 }, handsUpIn);
    expect(handsUp).toBeGreaterThan(0.5);
    expect(shareOf(club, { energy: 50 }, handsUpIn)).toBe(0);
    expect(shareOf({ ...club, handsUp: 0.3 }, { energy: 95 }, handsUpIn)).toBeLessThan(handsUp);
    // Hands up are jumping with both hands up, or cheering for those who don't jump.
    expect(handsUpIn({ kind: 'jump', id: 'jump-hands-up' })).toBe(true);
    expect(handsUpIn({ kind: 'jump', id: 'jump-pogo' })).toBe(false);
    expect(handsUpIn({ kind: 'cheer', id: 'cheer' })).toBe(true);
  });

  it('blends a reaction in through the crossfade, never snapping', () => {
    const person = { keen: 0.4, turnRank: 0.3, phase: 0.2 };
    let mix: ClipMix<PlayedClip> = { a: null, b: null, w: 0 };
    let previous: string | null = null;
    let lastWeight = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      const boo = Math.min(1, frame / 20);
      mix = stepMix(mix, danceTarget(person, state({ energy: 80, boo }), animations, null), 1 / 45);
      const booWeight = mix.a?.kind === 'boo' ? 1 - mix.w : mix.b?.kind === 'boo' ? mix.w : 0;
      expect(Math.abs(booWeight - lastWeight)).toBeLessThanOrEqual(1 / 45 + 1e-9);
      lastWeight = booWeight;
      previous = dominant(mix)?.kind ?? previous;
    }
    expect(previous).toBe('boo');
  });

  it('walks, stands at the side, shouts and surfs in place of dancing and reacting', () => {
    for (const [activity, kind] of [
      ['walk', 'walk'],
      ['side', 'stand-side'],
      ['shout', 'shout'],
      ['surf', 'crowd-surf'],
    ] as const) {
      expect(personKinds({ keen: 0.5, turnRank: 0.5 }, state({ energy: 80, boo: 1 }, { activity }))).toEqual([{ kind, weight: 1 }]);
    }
  });
});

describe("every Venue's Crowd Behaviour on the new crowd (#163)", () => {
  it('weights the clip groups by jump, sway, nod and handsUp: the festival jumps, the warehouse sways', () => {
    const festival = behaviourOf('festival');
    const warehouse = behaviourOf('warehouse');
    expect(shareOf(festival, { energy: 95 }, (played) => played.kind === 'jump')).toBeGreaterThan(0.6);
    expect(shareOf(warehouse, { energy: 95 }, (played) => played.kind === 'jump')).toBe(0);
    expect(shareOf(warehouse, { energy: 70 }, sways)).toBeGreaterThan(0.8);
    expect(shareOf(behaviourOf('beach-bar'), { energy: 70 }, sways)).toBeGreaterThan(0.8);
    // In the groove, the warehouse nods and two-steps more than the Club's crowd does.
    const nods = (behaviour: CrowdBehaviour) => shareOf(behaviour, { energy: 45 }, (played) => played.id === 'groove-nod' || played.id === 'groove-two-step');
    expect(nods(warehouse)).toBeGreaterThan(nods(club));
    // The festival pogos more than a crowd that hardly jumps.
    expect(loopWeight({ id: 'jump-pogo' }, festival, false)).toBeGreaterThan(loopWeight({ id: 'jump-pogo' }, { ...club, jump: 0.5 }, false));
    // Hands up follow `handsUp`.
    const handsUp = people.filter((person) => raisesHands(person, club)).length / people.length;
    expect(handsUp).toBeCloseTo(HANDS_UP_SHARE, 1);
    expect(people.filter((person) => raisesHands(person, { ...club, handsUp: 0 }))).toEqual([]);
  });

  it('holds phones up at high energy and lighters in the groove', () => {
    const festival = behaviourOf('festival');
    expect(shareOf(festival, { energy: 95 }, (played) => played.kind === 'phone')).toBeGreaterThan(0.1);
    expect(shareOf(festival, { energy: 45 }, (played) => played.kind === 'lighter')).toBeGreaterThan(0.03);
  });
});

describe("the crowd's bones on the CPU (#163)", () => {
  const BONES = ['hips', 'hand-l', 'hand-r', 'prop-hand-l', 'prop-hand-r', 'prop-head'];
  const format = { width: BONES.length * 3, height: 8, bones: BONES, texelsPerBone: 3 };
  /** A bone animation texture where each bone's matrix moves it by (bone, row, 0), with a rotation for the hands. */
  const texture = () => {
    const texels = new Uint16Array(format.width * format.height * 4);
    for (let row = 0; row < format.height; row += 1) {
      BONES.forEach((bone, index) => {
        const side = bone.endsWith('-l') ? 0.5 : 0;
        const matrix = [1, side, 0, index + 0.25, 0, 1, 0, row, 0, 0, 1, side];
        matrix.forEach((value, n) => (texels[(row * format.width + index * 3) * 4 + n] = DataUtils.toHalfFloat(value)));
      });
    }
    return texels;
  };

  it('samples a bone as the shader does: the frames either side, then the crossfade', () => {
    const table = boneTable(texture(), format, ['prop-hand-r', 'prop-head']);
    const out = new Float32Array(MATRIX_FLOATS);
    const walk = { id: 'a', clip: { row: 0, frames: 8, beats: 4 }, offset: 1 };
    const beats = 1.3;
    expect(sampleBone(table, 'prop-hand-r', { a: walk, b: null, w: 0 }, beats, out)).toBe(true);
    // Row = frame of the clip, so the translation's y is the frame.
    expect(out[7]).toBeCloseTo(clipFrame(walk.clip, beats, walk.offset), 2);
    expect(out[3]).toBeCloseTo(4.25, 2);
    const other = { id: 'b', clip: { row: 4, frames: 4, beats: 4 }, offset: 0 };
    sampleBone(table, 'prop-hand-r', { a: walk, b: other, w: 0.25 }, 0, out);
    expect(out[7]).toBeCloseTo(0.75 * clipFrame(walk.clip, 0, 1) + 0.25 * (4 + clipFrame(other.clip, 0, 0)), 2);
    expect(sampleBone(table, 'hips', { a: walk, b: null, w: 0 }, 0, out)).toBe(false);
  });

  it('holds every prop in the right hand: a clip keyed with it in the left is mirrored', () => {
    expect(mirrorBone('prop-hand-l')).toBe('prop-hand-r');
    expect(mirrorBone('hand-r')).toBe('hand-l');
    expect(mirrorBone('hips')).toBe('hips');
    const texels = texture();
    const clips = {
      lighter: clip('lighter', 'reaction', 0, 1, { frames: 4, holds: { 'prop-hand-l': 'lighter' } }),
      phone: clip('phone', 'reaction', 4, 1, { frames: 4, holds: { 'prop-hand-r': 'phone' } }),
    };
    const held = holdInRightHand(texels, format, clips);
    expect(held['lighter']!.holds).toEqual({ 'prop-hand-r': 'lighter' });
    expect(held['phone']).toBe(clips.phone);
    const decoded = boneTable(texels, format, BONES);
    const at = (row: number, bone: string) => Array.from(decoded.data.subarray((row * BONES.length + BONES.indexOf(bone)) * 12, (row * BONES.length + BONES.indexOf(bone) + 1) * 12));
    // The right hand plays the left hand's move, mirrored across the body's middle: x negated.
    const before = boneTable(texture(), format, BONES);
    const left = Array.from(before.data.subarray((1 * BONES.length + BONES.indexOf('prop-hand-l')) * 12, (1 * BONES.length + BONES.indexOf('prop-hand-l') + 1) * 12));
    const mirrored = at(1, 'prop-hand-r');
    expect(mirrored[3]).toBeCloseTo(-left[3]!);
    expect(mirrored[1]).toBeCloseTo(-left[1]!);
    expect(mirrored[7]).toBeCloseTo(left[7]!);
    expect(mirrored[11]).toBeCloseTo(left[11]!);
    // The phone's rows are untouched.
    expect(at(5, 'prop-hand-r')).toEqual(Array.from(before.data.subarray((5 * BONES.length + BONES.indexOf('prop-hand-r')) * 12, (5 * BONES.length + BONES.indexOf('prop-hand-r') + 1) * 12)));
  });
});
