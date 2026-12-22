/**
 * Cosmetics (PRD §8.2, #120): Unlocks that change how the Booth or the Venue
 * looks, not how the game plays. Each is data: how it's unlocked (an XP
 * threshold, or an Achievement), where it's applied, which slot it fills and
 * what the app draws. The player wears one Cosmetic per slot, picked on the
 * menu; the XP ones are in the unlock table with the gear and Venues
 * (`UNLOCKS`), so they show on the Set Summary and as the next unlock.
 */
import type { Progress } from './progress.ts';

/** Where a Cosmetic shows: on the Booth, or out in the Venue. */
export type CosmeticPlace = 'booth' | 'venue';

/** One Cosmetic per slot can be worn at a time. */
export const COSMETIC_SLOTS = ['boothFront', 'headphones', 'overhead', 'drops'] as const;
export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = {
  boothFront: 'Booth front',
  headphones: 'Headphones',
  overhead: 'Over the Booth',
  drops: 'On a Drop',
};

/** What the app draws for a Cosmetic. Colours are CSS hex, `#rrggbb`. */
export type CosmeticLook =
  /** A glowing strip along the front edge of the Booth's table. */
  | { kind: 'boothTrim'; colour: string }
  /** Striped tape along the front of the Booth's table. */
  | { kind: 'boothTape'; colours: readonly [string, string] }
  /** A pair of headphones on the table beside the Mixer. */
  | { kind: 'headphones'; colour: string }
  /** A turning mirror ball hung over the Booth, silver unless it has a tint. */
  | { kind: 'mirrorBall'; colour?: string }
  /** Confetti thrown over the crowd when a Drop lands. */
  | { kind: 'confetti'; colours: readonly string[] };

/** How a Cosmetic is unlocked: at a total XP, or with an Achievement. */
export type CosmeticUnlock = { xp: number } | { achievement: string };

export interface Cosmetic {
  id: string;
  name: string;
  /** What it looks like, for the menu. */
  description: string;
  place: CosmeticPlace;
  slot: CosmeticSlot;
  unlock: CosmeticUnlock;
  look: CosmeticLook;
}

export const COSMETICS: readonly Cosmetic[] = [
  // In unlock order: the XP Cosmetics by threshold, then the Achievement ones.
  {
    id: 'neon-booth-trim',
    name: 'Neon Booth trim',
    description: 'A pink neon strip along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 250 },
    look: { kind: 'boothTrim', colour: '#ff3fa4' },
  },
  {
    id: 'gold-headphones',
    name: 'Gold headphones',
    description: 'A pair of gold headphones on the table beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { xp: 1500 },
    look: { kind: 'headphones', colour: '#d4a72c' },
  },
  {
    id: 'laser-green-trim',
    name: 'Laser green trim',
    description: 'A laser-green strip along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 1750 },
    look: { kind: 'boothTrim', colour: '#2bff5a' },
  },
  {
    id: 'chrome-headphones',
    name: 'Chrome headphones',
    description: 'A pair of mirror-chrome headphones beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { xp: 2000 },
    look: { kind: 'headphones', colour: '#cfd4dc' },
  },
  {
    id: 'ice-blue-trim',
    name: 'Ice blue trim',
    description: 'A cold blue strip along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 2250 },
    look: { kind: 'boothTrim', colour: '#5ad7ff' },
  },
  {
    id: 'sunset-trim',
    name: 'Sunset trim',
    description: 'A warm orange strip along the front of the Booth, for the Beach Bar\'s golden hour.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 2750 },
    look: { kind: 'boothTrim', colour: '#ff8a2b' },
  },
  {
    id: 'crowd-control-tape',
    name: 'Crowd control tape',
    description: 'Blue and white barrier tape along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 3250 },
    look: { kind: 'boothTape', colours: ['#1f5fff', '#f4f6fb'] },
  },
  {
    id: 'white-headphones',
    name: 'White headphones',
    description: 'A pair of matte white headphones beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { xp: 3750 },
    look: { kind: 'headphones', colour: '#f1f1ee' },
  },
  {
    id: 'candy-stripe-tape',
    name: 'Candy stripe tape',
    description: 'Pink and white stripes along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 4250 },
    look: { kind: 'boothTape', colours: ['#ff5fa8', '#fff4f9'] },
  },
  {
    id: 'tropical-tape',
    name: 'Tropical tape',
    description: 'Teal and coral stripes along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { xp: 5500 },
    look: { kind: 'boothTape', colours: ['#13c2b0', '#ff7a5c'] },
  },
  {
    id: 'olive-headphones',
    name: 'Olive headphones',
    description: 'A pair of olive green headphones beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { xp: 6500 },
    look: { kind: 'headphones', colour: '#6b7a3a' },
  },
  {
    id: 'gold-rain',
    name: 'Gold rain',
    description: 'Gold and silver confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { xp: 7000 },
    look: { kind: 'confetti', colours: ['#ffd23f', '#e8b830', '#f4f4f4', '#c9ccd3'] },
  },
  {
    id: 'mirror-ball-booth',
    name: 'Mirror-ball Booth',
    description: 'A mirror ball turning over the Booth.',
    place: 'venue',
    slot: 'overhead',
    unlock: { xp: 8000 },
    look: { kind: 'mirrorBall' },
  },
  {
    id: 'gold-mirror-ball',
    name: 'Gold mirror ball',
    description: 'A gold mirror ball turning over the Booth.',
    place: 'venue',
    slot: 'overhead',
    unlock: { xp: 9000 },
    look: { kind: 'mirrorBall', colour: '#e3b54a' },
  },
  {
    id: 'rose-mirror-ball',
    name: 'Rose mirror ball',
    description: 'A rose-tinted mirror ball turning over the Booth.',
    place: 'venue',
    slot: 'overhead',
    unlock: { xp: 10000 },
    look: { kind: 'mirrorBall', colour: '#f2a7c3' },
  },
  {
    id: 'ice-storm',
    name: 'Ice storm',
    description: 'Blue and white confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { xp: 11000 },
    look: { kind: 'confetti', colours: ['#5ad7ff', '#2f7bff', '#ffffff', '#bfe9ff'] },
  },
  {
    id: 'monochrome-confetti',
    name: 'Monochrome confetti',
    description: 'Black and white confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { xp: 14000 },
    look: { kind: 'confetti', colours: ['#ffffff', '#141414', '#8a8a8a'] },
  },
  {
    id: 'confetti-cannons',
    name: 'Confetti cannons',
    description: 'Confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { achievement: 'hands-in-the-air' },
    look: { kind: 'confetti', colours: ['#ff4f8b', '#ffd23f', '#4ea8ff', '#7bff8a', '#ffffff'] },
  },
  {
    id: 'hazard-tape',
    name: 'Hazard tape',
    description: 'Yellow and black tape along the front of the Booth, for a DJ who keeps calm.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { achievement: 'keep-calm' },
    look: { kind: 'boothTape', colours: ['#f5c400', '#141414'] },
  },
  {
    id: 'ultraviolet-trim',
    name: 'Ultraviolet trim',
    description: 'A deep violet strip along the front of the Booth.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { achievement: 'clean-sheet' },
    look: { kind: 'boothTrim', colour: '#7b2bff' },
  },
  {
    id: 'gold-trim',
    name: 'Gold trim',
    description: 'A gold strip along the front of the Booth, for a big night.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { achievement: 'big-night' },
    look: { kind: 'boothTrim', colour: '#ffc83d' },
  },
  {
    id: 'red-alert-trim',
    name: 'Red alert trim',
    description: 'A red strip along the front of the Booth, for a DJ who\'s seen a Trainwreck.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { achievement: 'trainspotter' },
    look: { kind: 'boothTrim', colour: '#ff2a3a' },
  },
  {
    id: 'chequered-flag-tape',
    name: 'Chequered flag tape',
    description: 'Black and white stripes along the front of the Booth, for a DJ on a roll.',
    place: 'booth',
    slot: 'boothFront',
    unlock: { achievement: 'on-a-roll' },
    look: { kind: 'boothTape', colours: ['#f2f2f2', '#121212'] },
  },
  {
    id: 'neon-pink-headphones',
    name: 'Neon pink headphones',
    description: 'A pair of hot pink headphones beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { achievement: 'first-scratch' },
    look: { kind: 'headphones', colour: '#ff3fd2' },
  },
  {
    id: 'electric-blue-headphones',
    name: 'Electric blue headphones',
    description: 'A pair of electric blue headphones beside the Mixer.',
    place: 'booth',
    slot: 'headphones',
    unlock: { achievement: 'perfect-blend' },
    look: { kind: 'headphones', colour: '#2f7bff' },
  },
  {
    id: 'rose-gold-headphones',
    name: 'Rose gold headphones',
    description: 'A pair of rose gold headphones beside the Mixer, for a DJ who maxed out the Combo.',
    place: 'booth',
    slot: 'headphones',
    unlock: { achievement: 'maxed-out' },
    look: { kind: 'headphones', colour: '#e8a48f' },
  },
  {
    id: 'blacklight-mirror-ball',
    name: 'Blacklight mirror ball',
    description: 'A violet mirror ball turning over the Booth.',
    place: 'venue',
    slot: 'overhead',
    unlock: { achievement: 'marathon' },
    look: { kind: 'mirrorBall', colour: '#8a5cff' },
  },
  {
    id: 'emerald-mirror-ball',
    name: 'Emerald mirror ball',
    description: 'A green mirror ball turning over the Booth, for a local favourite.',
    place: 'venue',
    slot: 'overhead',
    unlock: { achievement: 'local-favourite' },
    look: { kind: 'mirrorBall', colour: '#3ccf7a' },
  },
  {
    id: 'heartbreaker-confetti',
    name: 'Heartbreaker confetti',
    description: 'Red and pink confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { achievement: 'crowd-pleaser' },
    look: { kind: 'confetti', colours: ['#ff2a3a', '#ff5fa8', '#ffc2d9', '#ffffff'] },
  },
  {
    id: 'laser-confetti',
    name: 'Laser confetti',
    description: 'Green, cyan and magenta confetti over the crowd every time a Drop lands.',
    place: 'venue',
    slot: 'drops',
    unlock: { achievement: 'full-house' },
    look: { kind: 'confetti', colours: ['#2bff5a', '#19e0d0', '#ff3fd2', '#4ea8ff'] },
  },
];

export function findCosmetic(id: string, cosmetics: readonly Cosmetic[] = COSMETICS): Cosmetic | null {
  return cosmetics.find((cosmetic) => cosmetic.id === id) ?? null;
}

/** Whether the player has unlocked a Cosmetic: saved as unlocked, within their XP, or its Achievement earned. Free Play doesn't unlock them: they're earned. */
export function isCosmeticUnlocked(progress: Progress, cosmetic: Cosmetic): boolean {
  if (progress.unlocks.includes(cosmetic.id)) return true;
  if ('achievement' in cosmetic.unlock) return cosmetic.unlock.achievement in progress.achievements;
  return cosmetic.unlock.xp <= progress.xp;
}

/** How to unlock a Cosmetic, in words, given the Achievements' names. */
export function cosmeticRequirement(cosmetic: Cosmetic, achievementName: (id: string) => string | null = () => null): string {
  if ('achievement' in cosmetic.unlock) {
    const name = achievementName(cosmetic.unlock.achievement);
    return name ? `Earn the “${name}” Achievement to unlock` : 'Earn an Achievement to unlock';
  }
  return `Reach ${new Intl.NumberFormat('en-GB').format(cosmetic.unlock.xp)} XP to unlock`;
}

/** The kinds of Cosmetic in the order the menu groups them: trims, then tapes, along the Booth's front; headphones; mirror balls; confetti. */
const MENU_KINDS: readonly CosmeticLook['kind'][] = ['boothTrim', 'boothTape', 'headphones', 'mirrorBall', 'confetti'];

/**
 * The Cosmetics as the menu lists them: like with like, so every trim is
 * together, then every tape, every pair of headphones, every mirror ball and
 * every confetti, slot by slot; each group in unlock order.
 */
export function cosmeticsInMenuOrder(cosmetics: readonly Cosmetic[] = COSMETICS): Cosmetic[] {
  const rank = (cosmetic: Cosmetic) => COSMETIC_SLOTS.indexOf(cosmetic.slot) * MENU_KINDS.length + MENU_KINDS.indexOf(cosmetic.look.kind);
  return cosmetics.toSorted((a, b) => rank(a) - rank(b));
}

/** Every Cosmetic the player has unlocked. */
export function unlockedCosmetics(progress: Progress, cosmetics: readonly Cosmetic[] = COSMETICS): Cosmetic[] {
  return cosmetics.filter((cosmetic) => isCosmeticUnlocked(progress, cosmetic));
}

/** The Cosmetics that Achievements unlock, for the Set Summary and the notification. */
export function cosmeticsUnlockedBy(achievementIds: Iterable<string>, cosmetics: readonly Cosmetic[] = COSMETICS): Cosmetic[] {
  const ids = new Set(achievementIds);
  return cosmetics.filter((cosmetic) => 'achievement' in cosmetic.unlock && ids.has(cosmetic.unlock.achievement));
}

/** The Cosmetics the XP thresholds unlock, as entries for the unlock table. */
export function cosmeticXpUnlocks(cosmetics: readonly Cosmetic[] = COSMETICS): { id: string; kind: 'cosmetic'; name: string; xp: number }[] {
  return cosmetics.flatMap((cosmetic) => ('xp' in cosmetic.unlock ? [{ id: cosmetic.id, kind: 'cosmetic' as const, name: cosmetic.name, xp: cosmetic.unlock.xp }] : []));
}

/**
 * The Cosmetics worn: the ids given that are known and unlocked, at most one
 * per slot (the first wins). A saved list from another browser, or one with a
 * Cosmetic since locked, is tidied this way.
 */
export function wornCosmetics(ids: readonly string[], progress: Progress, cosmetics: readonly Cosmetic[] = COSMETICS): Cosmetic[] {
  const worn: Cosmetic[] = [];
  for (const id of ids) {
    const cosmetic = findCosmetic(id, cosmetics);
    if (!cosmetic || !isCosmeticUnlocked(progress, cosmetic) || worn.some((other) => other.slot === cosmetic.slot)) continue;
    worn.push(cosmetic);
  }
  return worn;
}

/** Puts a Cosmetic on, taking off whatever was in its slot; or takes it off. Returns the new list of ids. */
export function wearCosmetic(ids: readonly string[], id: string, on: boolean, cosmetics: readonly Cosmetic[] = COSMETICS): string[] {
  const cosmetic = findCosmetic(id, cosmetics);
  if (!cosmetic) return [...ids];
  const others = ids.filter((other) => other !== id && findCosmetic(other, cosmetics)?.slot !== cosmetic.slot);
  return on ? [...others, id] : ids.filter((other) => other !== id);
}
