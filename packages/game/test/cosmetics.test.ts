import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/achievements.ts';
import {
  COSMETIC_SLOTS,
  COSMETICS,
  cosmeticRequirement,
  cosmeticsInMenuOrder,
  cosmeticsUnlockedBy,
  findCosmetic,
  isCosmeticUnlocked,
  unlockedCosmetics,
  wearCosmetic,
  wornCosmetics,
} from '../src/cosmetics.ts';
import { EMPTY_PROGRESS, recordSet, UNLOCKS, type Progress } from '../src/progress.ts';
import { setSummary } from './set-summary.ts';

const cosmetic = (id: string) => findCosmetic(id)!;
const withXp = (xp: number): Progress => ({ ...EMPTY_PROGRESS, xp });

describe('Cosmetics as data', () => {
  it('each has a unique id, a slot, a place and a look, and is unlocked by XP or a real Achievement', () => {
    expect(new Set(COSMETICS.map((item) => item.id)).size).toBe(COSMETICS.length);
    for (const item of COSMETICS) {
      expect(COSMETIC_SLOTS, item.id).toContain(item.slot);
      expect(['booth', 'venue'], item.id).toContain(item.place);
      expect(item.name && item.description, item.id).toBeTruthy();
      if ('achievement' in item.unlock) expect(ACHIEVEMENTS.map((achievement) => achievement.id), item.id).toContain(item.unlock.achievement);
      else expect(item.unlock.xp, item.id).toBeGreaterThan(0);
    }
    // Some show on the Booth and some in the Venue, some unlock by XP and some by Achievement.
    expect(new Set(COSMETICS.map((item) => item.place))).toEqual(new Set(['booth', 'venue']));
    expect(COSMETICS.some((item) => 'xp' in item.unlock)).toBe(true);
    expect(COSMETICS.some((item) => 'achievement' in item.unlock)).toBe(true);
  });

  it('puts the XP Cosmetics in the unlock table, in threshold order', () => {
    const table = UNLOCKS.filter((unlock) => unlock.kind === 'cosmetic');
    expect(table.map((unlock) => unlock.id)).toEqual(COSMETICS.filter((item) => 'xp' in item.unlock).map((item) => item.id));
    for (const unlock of table) expect(unlock.xp).toBe((cosmetic(unlock.id).unlock as { xp: number }).xp);
    expect(UNLOCKS.map((unlock) => unlock.xp)).toEqual(UNLOCKS.map((unlock) => unlock.xp).toSorted((a, b) => a - b));
  });
});

describe('Cosmetic unlock rules', () => {
  it('unlocks an XP Cosmetic at its threshold', () => {
    expect(isCosmeticUnlocked(withXp(249), cosmetic('neon-booth-trim'))).toBe(false);
    expect(isCosmeticUnlocked(withXp(250), cosmetic('neon-booth-trim'))).toBe(true);
    // Saved as unlocked counts for an Achievement's Cosmetic too.
    const achievementCosmetic = COSMETICS.find((candidate) => 'achievement' in candidate.unlock)!;
    expect(isCosmeticUnlocked(EMPTY_PROGRESS, achievementCosmetic)).toBe(false);
    expect(isCosmeticUnlocked({ ...EMPTY_PROGRESS, unlocks: [achievementCosmetic.id] }, achievementCosmetic)).toBe(true);
    expect(unlockedCosmetics(withXp(1500)).map((item) => item.id)).toEqual(['neon-booth-trim', 'gold-headphones']);
  });

  it('never takes an XP Cosmetic away once saved as unlocked, even if its threshold rises', () => {
    expect(isCosmeticUnlocked({ ...EMPTY_PROGRESS, unlocks: ['mirror-ball-booth'] }, cosmetic('mirror-ball-booth'))).toBe(true);
  });

  it('unlocks an Achievement Cosmetic with its Achievement, whatever the XP', () => {
    const confetti = cosmetic('confetti-cannons');
    expect(isCosmeticUnlocked(withXp(1_000_000), confetti)).toBe(false);
    expect(isCosmeticUnlocked({ ...EMPTY_PROGRESS, achievements: { 'hands-in-the-air': '2026-12-18' } }, confetti)).toBe(true);
    expect(cosmeticsUnlockedBy(['hands-in-the-air', 'keep-calm', 'regular']).map((item) => item.id)).toEqual(['confetti-cannons', 'hazard-tape']);
  });

  it('unlocks XP Cosmetics through a Set, listing them on the Set Summary', () => {
    const outcome = recordSet(withXp(200), setSummary({ score: 600 }), null);
    expect(outcome.summary.unlocks).toContain('Neon Booth trim');
    expect(isCosmeticUnlocked(outcome.progress, cosmetic('neon-booth-trim'))).toBe(true);
  });

  it('says how to unlock each', () => {
    expect(cosmeticRequirement(cosmetic('gold-headphones'))).toBe('Reach 1,500 XP to unlock');
    expect(cosmeticRequirement(cosmetic('confetti-cannons'), (id) => ACHIEVEMENTS.find((achievement) => achievement.id === id)?.name ?? null)).toBe(
      'Earn the “Hands in the air” Achievement to unlock',
    );
  });
});

describe('Wearing Cosmetics', () => {
  const everything: Progress = { ...EMPTY_PROGRESS, xp: 100_000, achievements: { 'hands-in-the-air': 'x', 'keep-calm': 'x' } };

  it('wears one per slot: putting one on takes off whatever was in its slot', () => {
    let worn = wearCosmetic([], 'neon-booth-trim', true);
    worn = wearCosmetic(worn, 'gold-headphones', true);
    expect(worn).toEqual(['neon-booth-trim', 'gold-headphones']);
    worn = wearCosmetic(worn, 'hazard-tape', true);
    expect(worn).toEqual(['gold-headphones', 'hazard-tape']);
    expect(wearCosmetic(worn, 'gold-headphones', false)).toEqual(['hazard-tape']);
    expect(wearCosmetic(worn, 'no-such-thing', true)).toEqual(worn);
  });

  it('wears only known, unlocked Cosmetics, one per slot', () => {
    expect(wornCosmetics(['neon-booth-trim', 'hazard-tape', 'mirror-ball-booth', 'gone'], everything).map((item) => item.id)).toEqual(['neon-booth-trim', 'mirror-ball-booth']);
    expect(wornCosmetics(['mirror-ball-booth', 'confetti-cannons', 'neon-booth-trim'], withXp(300)).map((item) => item.id)).toEqual(['neon-booth-trim']);
  });
});

describe('the Cosmetics on the menu', () => {
  it('lists like with like: each kind of Cosmetic together, slot by slot, each kind in unlock order', () => {
    const listed = cosmeticsInMenuOrder();
    expect(listed.map((item) => item.id).toSorted()).toEqual(COSMETICS.map((item) => item.id).toSorted());
    const kinds = listed.map((item) => item.look.kind);
    // Each kind is one run: once the list moves on from a kind, it never comes back to it.
    expect(new Set(kinds).size).toBe(kinds.filter((kind, index) => kind !== kinds[index - 1]).length);
    expect(listed.map((item) => COSMETIC_SLOTS.indexOf(item.slot))).toEqual(listed.map((item) => COSMETIC_SLOTS.indexOf(item.slot)).toSorted((a, b) => a - b));
    const trims = listed.filter((item) => item.look.kind === 'boothTrim').map((item) => item.id);
    expect(trims).toEqual(COSMETICS.filter((item) => item.look.kind === 'boothTrim').map((item) => item.id));
    expect(kinds[0]).toBe('boothTrim');
    expect(kinds.at(-1)).toBe('confetti');
  });
});
