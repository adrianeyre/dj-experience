/**
 * Loads the gear manifests once, at start-up. A broken manifest is caught here
 * so the app can show what is wrong instead of a blank page. The Booth
 * builder lists the models, and the Booth is built from the player's choice.
 */
import { SAMPLER_IDS, type DeckId, type SamplerId } from '@dj-experience/audio-engine';
import { DEFAULT_BOOTH, loadBooth, loadGearModels, type BoothChoice, type BoothGear } from './booth.ts';
import type { DeckModelManifest, GearManifest, MixerModelManifest, SamplerModelManifest } from './manifest.ts';

export type GearLoad = { ok: true; models: ReadonlyMap<string, GearManifest> } | { ok: false; message: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const gearLoad: GearLoad = (() => {
  try {
    return { ok: true, models: loadGearModels() } as const;
  } catch (error) {
    return { ok: false, message: message(error) } as const;
  }
})();

/** Every Deck Model, in the order the manifests are listed. */
export const DECK_MODELS: readonly DeckModelManifest[] = gearLoad.ok ? [...gearLoad.models.values()].filter((model) => model.kind === 'deck') : [];
/** Every Mixer Model, in the order the manifests are listed. */
export const MIXER_MODELS: readonly MixerModelManifest[] = gearLoad.ok ? [...gearLoad.models.values()].filter((model) => model.kind === 'mixer') : [];

/** Every Sampler Model, in the order the manifests are listed. */
export const SAMPLER_MODELS: readonly SamplerModelManifest[] = gearLoad.ok ? [...gearLoad.models.values()].filter((model) => model.kind === 'sampler') : [];

export type BoothLoad = { ok: true; gear: BoothGear } | { ok: false; message: string };

/** Builds a Booth from the player's choice, or says what is wrong. */
export function buildBooth(choice: BoothChoice): BoothLoad {
  if (!gearLoad.ok) return gearLoad;
  try {
    return { ok: true, gear: loadBooth(choice, new Map(gearLoad.models)) };
  } catch (error) {
    return { ok: false, message: message(error) };
  }
}

/** The Booth a new player starts with. The engine's Mixer is set up from its Mixer Model. */
export const boothLoad: BoothLoad = buildBooth(DEFAULT_BOOTH);

/** The Deck Model ids on each Deck, the Mixer Model id and any Sampler Model ids, for the browser tests. */
export function boothIds(gear: BoothGear): { decks: Record<DeckId, string>; mixer: string; samplers?: Partial<Record<SamplerId, string>> } {
  const ids = { decks: { left: gear.decks.left.id, right: gear.decks.right.id }, mixer: gear.mixer.id };
  const samplers: Partial<Record<SamplerId, string>> = {};
  for (const side of SAMPLER_IDS) {
    const model = gear.samplers?.[side];
    if (model) samplers[side] = model.id;
  }
  return Object.keys(samplers).length > 0 ? { ...ids, samplers } : ids;
}
