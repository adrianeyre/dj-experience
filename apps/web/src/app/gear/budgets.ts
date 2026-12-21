/**
 * Polygon, draw-call and texture budgets per model (PRD §9.4, #99, ADR-0045).
 * Decks and the Mixer are where the camera looks, so they get the detail; the
 * Booth's six pieces of gear together stay a small part of a frame at the
 * medium Graphics Preset. The browser tests measure every shipped model
 * against its budget, so a manifest that grows past it fails CI.
 */
import type { GearManifest } from './manifest.ts';

export interface GearBudget {
  triangles: number;
  /** Meshes drawn, one draw call each. */
  drawCalls: number;
  /** Pixels across the model's own textures: its panel print, screens and record. */
  texturePixels: number;
}

/** Budgets by kind of model. A turntable has fewer controls but a printed record and a strobe; a club Mixer has the most controls. */
export const GEAR_BUDGETS: Record<GearManifest['style'], GearBudget> = {
  digital: { triangles: 30_000, drawCalls: 64, texturePixels: 2_500_000 },
  vinyl: { triangles: 16_000, drawCalls: 48, texturePixels: 3_500_000 },
  club: { triangles: 30_000, drawCalls: 140, texturePixels: 2_500_000 },
  battle: { triangles: 22_000, drawCalls: 110, texturePixels: 2_000_000 },
  // 16 pads, 16 step buttons and a screen: as many controls as a club Mixer, but each one simple.
  // The published Step Sampler, with the parts still drawn over it, comes to about 31,000 triangles.
  sampler: { triangles: 32_000, drawCalls: 140, texturePixels: 2_500_000 },
};

/** The budget a model is held to. */
export function budgetFor(model: Pick<GearManifest, 'style'>): GearBudget {
  return GEAR_BUDGETS[model.style];
}
