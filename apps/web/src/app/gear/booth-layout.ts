/**
 * Where the gear stands along the Booth's table (#94, ADR-0056). Turntables
 * are wider than digital Deck Models, so the Decks sit either side of the
 * Mixer Model, a small gap from it, at whatever width each model is. A
 * Sampler Model in a sampler slot stands outside its Deck, the same gap
 * away: sampler, Deck, Mixer, Deck, sampler. With no sampler, nothing moves.
 */
import type { DeckId, SamplerId } from '@dj-experience/audio-engine';
import type { BoothGear } from './booth.ts';

/** The gap between neighbouring gear, in metres. */
export const GEAR_GAP = 0.02;
/** How far along the table the gear is centred (towards the Venue is negative), in metres. */
export const GEAR_DEPTH = -0.05;

/** A sampler slot, by the side of the Decks it's on. */
export type SamplerSlot = 'leftSampler' | 'rightSampler';
export const SAMPLER_SLOTS: Readonly<Record<SamplerId, SamplerSlot>> = { left: 'leftSampler', right: 'rightSampler' };

export type GearSlot = DeckId | 'mixer' | SamplerSlot;

/** The Deck a slot holds, or null for the Mixer and the sampler slots. */
export const slotDeck = (slot: GearSlot): DeckId | null => (slot === 'left' || slot === 'right' ? slot : null);
/** The engine's Sampler unit a slot's Sampler Model plays, or null for the other slots. */
export const slotSampler = (slot: GearSlot): SamplerId | null => (slot === 'leftSampler' ? 'left' : slot === 'rightSampler' ? 'right' : null);

/** Where each slot's centre is along the table, in metres: the Decks and Mixer always, a sampler slot only when it holds a Sampler Model. */
export type GearLayout = Record<DeckId | 'mixer', number> & Partial<Record<SamplerSlot, number>>;

/** The x of each slot's centre on the table, in metres: the Mixer Model at 0, each Deck a gap from its side, each sampler a gap outside its Deck. */
export function gearLayout(gear: BoothGear, gap: number = GEAR_GAP): GearLayout {
  const mixerHalf = gear.mixer.body.size[0] / 2;
  const layout: GearLayout = {
    left: -(mixerHalf + gap + gear.decks.left.body.size[0] / 2),
    mixer: 0,
    right: mixerHalf + gap + gear.decks.right.body.size[0] / 2,
  };
  const left = gear.samplers?.left;
  const right = gear.samplers?.right;
  if (left) layout.leftSampler = layout.left - gear.decks.left.body.size[0] / 2 - gap - left.body.size[0] / 2;
  if (right) layout.rightSampler = layout.right + gear.decks.right.body.size[0] / 2 + gap + right.body.size[0] / 2;
  return layout;
}

/** How far the gear reaches either side of the Mixer's centre, in metres: the left end is at `-left`, the right at `right`. */
export function gearExtent(gear: BoothGear, gap: number = GEAR_GAP): { left: number; right: number } {
  const layout = gearLayout(gear, gap);
  const leftModel = gear.samplers?.left ?? gear.decks.left;
  const rightModel = gear.samplers?.right ?? gear.decks.right;
  return {
    left: -(layout.leftSampler ?? layout.left) + leftModel.body.size[0] / 2,
    right: (layout.rightSampler ?? layout.right) + rightModel.body.size[0] / 2,
  };
}

/** How wide the gear is end to end, in metres. */
export function gearSpan(gear: BoothGear, gap: number = GEAR_GAP): number {
  const { left, right } = gearExtent(gear, gap);
  return left + right;
}
