import { describe, expect, it } from 'vitest';
import { faceOf, IDLE_FACE, isFrowning, isSmiling, KIND_FACES, mannequinFace } from '../src/app/booth3d/crowd-face.ts';
import { packFace, packTints, PERSON_TEXELS, TEXEL, type ClipKind } from '../src/app/booth3d/people-crowd.ts';

// The crowd's faces: glad to be there unless they're booing or otherwise unhappy.

const played = (kind: ClipKind) => ({ id: kind, kind });
const HAPPY: ClipKind[] = ['idle', 'groove', 'dance', 'jump', 'cheer', 'phone', 'lighter', 'crowd-surf', 'stand-side', 'walk', 'shout'];
const UNHAPPY: ClipKind[] = ['boo', 'turn-away', 'look-aside', 'murmur'];

describe('KIND_FACES', () => {
  it('has everyone dancing, standing about or walking smile, and only the unhappy frown', () => {
    for (const kind of HAPPY) expect(isSmiling(KIND_FACES[kind]), kind).toBe(true);
    for (const kind of UNHAPPY) expect(isFrowning(KIND_FACES[kind]), kind).toBe(true);
  });

  it('smiles wider and grins more as the Energy Groups climb', () => {
    const groups = (['idle', 'groove', 'dance', 'jump'] as const).map((kind) => KIND_FACES[kind]);
    for (let n = 1; n < groups.length; n += 1) {
      expect(groups[n]!.smile).toBeGreaterThanOrEqual(groups[n - 1]!.smile);
      expect(groups[n]!.grin).toBeGreaterThan(groups[n - 1]!.grin);
    }
  });

  it('smiles with the lips together standing about, showing teeth only once they dance', () => {
    for (const kind of ['idle', 'stand-side', 'walk'] as const) expect(KIND_FACES[kind].grin, kind).toBe(0);
    for (const kind of ['dance', 'jump', 'cheer', 'crowd-surf'] as const) expect(KIND_FACES[kind].grin, kind).toBeGreaterThan(0.5);
  });

  it('boos with the deepest frown and a round, open mouth', () => {
    expect(KIND_FACES.boo).toEqual({ smile: -1, grin: 0, shout: 1 });
    for (const kind of UNHAPPY) expect(KIND_FACES.boo.smile).toBeLessThanOrEqual(KIND_FACES[kind].smile);
  });
});

describe('faceOf', () => {
  it('is the idle face before any clip, and a clip’s own face on its own', () => {
    expect(faceOf({ a: null, b: null, w: 0 })).toEqual(IDLE_FACE);
    expect(faceOf({ a: played('jump'), b: null, w: 0 })).toEqual(KIND_FACES.jump);
  });

  it('crossfades with the clips, from a grin to a boo', () => {
    const half = faceOf({ a: played('jump'), b: played('boo'), w: 0.5 });
    expect(half.smile).toBeCloseTo((KIND_FACES.jump.smile + KIND_FACES.boo.smile) / 2);
    expect(half.grin).toBeCloseTo((KIND_FACES.jump.grin + KIND_FACES.boo.grin) / 2);
    expect(half.shout).toBeCloseTo((KIND_FACES.jump.shout + KIND_FACES.boo.shout) / 2);
    expect(faceOf({ a: played('jump'), b: played('boo'), w: 1 })).toEqual(KIND_FACES.boo);
  });
});

describe('mannequinFace', () => {
  const calm = { nod: 0, jump: 0, boo: 0, away: 0, uneasy: 0 };
  it('smiles even at the bottom of the Energy Groups, and grins wider jumping', () => {
    expect(isSmiling(mannequinFace(calm))).toBe(true);
    expect(mannequinFace({ ...calm, nod: 1, jump: 1 }).grin).toBeGreaterThan(mannequinFace(calm).grin);
  });

  it('frowns booing, turned away or put off by a Clash', () => {
    expect(mannequinFace({ ...calm, jump: 1, boo: 1 })).toEqual(KIND_FACES.boo);
    expect(isFrowning(mannequinFace({ ...calm, away: 1 }))).toBe(true);
    expect(isFrowning(mannequinFace({ ...calm, uneasy: 1 }))).toBe(true);
  });
});

describe('packFace', () => {
  it('writes the face into the alphas of a body’s tints, leaving the tints alone', () => {
    const data = new Float32Array(2 * PERSON_TEXELS * 4);
    packTints(data, 1, [
      [0.1, 0.2, 0.3],
      [0.4, 0.5, 0.6],
      [0.7, 0.8, 0.9],
    ]);
    packFace(data, 1, { smile: -0.5, grin: 0.25, shout: 0.75 });
    const tint = (which: number) => [...data.subarray((PERSON_TEXELS + TEXEL.tints + which) * 4, (PERSON_TEXELS + TEXEL.tints + which + 1) * 4)];
    expect(tint(0)).toEqual([0.1, 0.2, 0.3, -0.5].map(Math.fround));
    expect(tint(1)).toEqual([0.4, 0.5, 0.6, 0.25].map(Math.fround));
    expect(tint(2)).toEqual([0.7, 0.8, 0.9, 0.75].map(Math.fround));
    expect(data.subarray(0, PERSON_TEXELS * 4).every((value) => value === 0)).toBe(true);
  });
});
