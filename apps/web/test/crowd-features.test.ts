import { describe, expect, it } from 'vitest';
import { BLINK, blinkClosure, faceFeatures, FEATURE_FUNCTIONS, hashRoll, IRIS, irisFor, linearRgb } from '../src/app/booth3d/crowd-features.ts';
import { MANNEQUIN_FACE } from '../src/app/booth3d/mannequin-face.ts';
import { packFeatures, packMix, PERSON_TEXELS, TEXEL } from '../src/app/booth3d/people-crowd.ts';

// Each face in the crowd is someone's own: their eye colour, their brows and when they blink.

/** The share of people with this skin roll who have brown eyes. */
const brownShare = (skinRoll: number) => {
  let brown = 0;
  for (let n = 0; n < 1000; n += 1) if (irisFor((n + 0.5) / 1000, skinRoll) <= 1) brown += 1;
  return brown / 1000;
};

/** How many of the first 100 people are mid-blink at `t`. */
const blinking = (t: number) => Array.from({ length: 100 }, (_, index) => blinkClosure(t, faceFeatures(index, 0).seed) > 0).filter(Boolean).length;

describe('irisFor', () => {
  it('gives brown eyes to half the palest and nearly everyone with dark skin', () => {
    const share = brownShare;
    expect(share(0)).toBeCloseTo(0.5, 1);
    expect(share(1)).toBeGreaterThan(0.95);
    expect(share(0.5)).toBeGreaterThan(share(0));
  });

  it('shows every colour among paler skin', () => {
    const seen = new Set<number>();
    for (let n = 0; n < 1000; n += 1) seen.add(irisFor(n / 1000, 0));
    expect([...seen].toSorted()).toEqual(IRIS.map((_, index) => index));
  });
});

describe('faceFeatures', () => {
  it('is the same for the same person and differs between people', () => {
    expect(faceFeatures(7, 0.3)).toEqual(faceFeatures(7, 0.3));
    const seeds = new Set(Array.from({ length: 200 }, (_, index) => faceFeatures(index, 0.3).seed));
    expect(seeds.size).toBe(200);
    for (let index = 0; index < 200; index += 1) {
      const { seed, brows } = faceFeatures(index, 0.3);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(1);
      expect(brows).toBeGreaterThanOrEqual(0);
      expect(brows).toBeLessThan(1);
    }
  });

  it('spreads its rolls evenly', () => {
    const rolls = Array.from({ length: 4000 }, (_, n) => hashRoll(n));
    const mean = rolls.reduce((sum, roll) => sum + roll, 0) / rolls.length;
    expect(mean).toBeCloseTo(0.5, 1);
  });
});

describe('blinkClosure', () => {
  it('closes fast, opens a little slower, and is open the rest of the time', () => {
    const seed = 0.37;
    const step = 0.005;
    const period = BLINK.shortest + BLINK.spread * seed;
    let shut = 0;
    let peak = 0;
    for (let t = 0; t < period; t += step) {
      const closure = blinkClosure(t, seed);
      expect(closure).toBeGreaterThanOrEqual(0);
      expect(closure).toBeLessThanOrEqual(1);
      if (closure > 0) shut += step;
      peak = Math.max(peak, closure);
    }
    expect(peak).toBeGreaterThan(0.9);
    // About a sixth of a second, once a period.
    expect(shut).toBeCloseTo(BLINK.closing + BLINK.opening, 1);
    expect(blinkClosure(5, seed)).toBe(blinkClosure(5 + period, seed));
  });

  it('keeps people off each other’s rhythm', () => {
    for (const t of [1, 2.5, 7, 13]) expect(blinking(t)).toBeLessThan(20);
  });
});

describe('the shaders’ features', () => {
  it('turns the irises into linear light, as three.js does', () => {
    expect(linearRgb('#ffffff')).toEqual([1, 1, 1]);
    expect(linearRgb('#000000')).toEqual([0, 0, 0]);
    expect(linearRgb('#808080')[0]).toBeCloseTo(0.2158, 3);
    for (const hex of IRIS) expect(FEATURE_FUNCTIONS).toContain(linearRgb(hex)[0].toFixed(5));
  });

  it('puts the mannequins’ eyes above their mouths, either side of the nose', () => {
    expect(MANNEQUIN_FACE.eye[1]).toBeGreaterThan(MANNEQUIN_FACE.mouth[1]);
    expect(Math.abs(MANNEQUIN_FACE.eye[0])).toBeGreaterThan(MANNEQUIN_FACE.eyeHalf[0]);
  });

  it('packs a person’s features after their crossfade, which keeps its place', () => {
    const data = new Float32Array(2 * PERSON_TEXELS * 4);
    packFeatures(data, 1, { iris: 4, seed: 0.25, brows: 0.75 });
    const mixAt = (PERSON_TEXELS + TEXEL.mix) * 4;
    expect([...data.subarray(mixAt, mixAt + 4)]).toEqual([0, 4, 0.25, 0.75]);
    packMix(data, 1, { a: null, b: null, w: 0 });
    expect([...data.subarray(mixAt, mixAt + 4)]).toEqual([0, 4, 0.25, 0.75]);
  });
});
