/** Crowd Energy is always between 0 and 100 (GLOSSARY.md, PRD §6.1). */
export const CROWD_ENERGY_MIN = 0;
export const CROWD_ENERGY_MAX = 100;

export function clampCrowdEnergy(value: number): number {
  return Math.min(CROWD_ENERGY_MAX, Math.max(CROWD_ENERGY_MIN, value));
}
