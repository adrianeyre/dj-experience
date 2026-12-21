import { describe, expect, it } from 'vitest';
import { createRng } from '@dj-experience/game';
import { SKIN, skinRolls, skinTone } from '../src/app/booth3d/skin-tone.ts';

describe("the crowd's skin tones", () => {
  it('runs from the palest stop to the darkest', () => {
    expect(skinTone(0)).toBe(SKIN[0]);
    expect(skinTone(1)).toBe(SKIN.at(-1));
    expect(skinTone(0.4)).toBe(SKIN[2]);
  });

  it('blends between neighbouring stops, so there are more than six shades', () => {
    expect(skinTone(0.1, ['#000000', '#ffffff'])).toBe('#1a1a1a');
    const shades = new Set(Array.from({ length: 200 }, (_, index) => skinTone(index / 199)));
    expect(shades.size).toBeGreaterThan(SKIN.length * 10);
  });

  it('keeps out-of-range rolls on the palette', () => {
    expect(skinTone(-1)).toBe(SKIN[0]);
    expect(skinTone(2)).toBe(SKIN.at(-1));
    expect(skinTone(Number.NaN)).toBe(SKIN[0]);
  });

  it('gives each person a roll that stays theirs for the visit', () => {
    const roll = skinRolls(createRng(1));
    const fifth = roll(5);
    expect(roll(2)).not.toBe(fifth);
    expect(roll(5)).toBe(fifth);
  });

  it('draws a different crowd on a different visit', () => {
    const first = skinRolls(createRng(1));
    const second = skinRolls(createRng(2));
    const people = Array.from({ length: 50 }, (_, index) => index);
    expect(people.map(first)).not.toEqual(people.map(second));
  });

  it('spreads the crowd across the whole range, light to dark', () => {
    const roll = skinRolls(createRng(7));
    const rolls = Array.from({ length: 200 }, (_, index) => roll(index));
    const thirds = [0, 1, 2].map((third) => rolls.filter((value) => Math.floor(value * 3) === third).length);
    for (const count of thirds) expect(count).toBeGreaterThan(40);
  });
});
