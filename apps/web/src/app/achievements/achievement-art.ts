/**
 * How each Achievement looks on the Achievements page: its medal's metal and
 * the rendered 3D art. The art is rendered offline by
 * `scripts/achievement-art.ts` into `public/images/achievements/` and committed,
 * so the page loads plain images and never Three.js.
 */

/** A medal's metal, from the easiest Achievements to the hardest. */
export type AchievementTier = 'bronze' | 'silver' | 'gold';

export const TIER_LABELS: Readonly<Record<AchievementTier, string>> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

/** Each Achievement's medal, by id. An Achievement missing here shows as bronze. */
export const ACHIEVEMENT_TIERS: Readonly<Record<string, AchievementTier>> = {
  'first-scratch': 'bronze',
  'first-transition': 'bronze',
  'trainspotter': 'bronze',
  'cleared-the-floor': 'bronze',
  'hands-in-the-air': 'bronze',
  'perfect-blend': 'silver',
  'full-house': 'silver',
  'on-a-roll': 'silver',
  'crowd-pleaser': 'silver',
  'keep-calm': 'silver',
  'regular': 'silver',
  'maxed-out': 'gold',
  'clean-sheet': 'gold',
  'big-night': 'gold',
  'marathon': 'gold',
  'rising-star': 'gold',
  'local-favourite': 'gold',
};

export function achievementTier(id: string): AchievementTier {
  return ACHIEVEMENT_TIERS[id] ?? 'bronze';
}

/** The sizes the art is rendered at, in pixels square. */
export const ART_SIZES = [512, 1024] as const;

export function achievementArtUrl(id: string, size: (typeof ART_SIZES)[number]): string {
  return `/images/achievements/${id}-${size}.webp`;
}
