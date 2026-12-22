/**
 * The Booth's gear (PRD §3.1): two Decks, each holding a Deck Model, one
 * Mixer Model, and optionally a Sampler Model in a sampler slot either side
 * (ADR-0056), picked in the Booth builder. The manifests are validated when
 * they load, so a broken manifest fails at start-up with a clear error rather
 * than half-working.
 */
import { SAMPLER_IDS, type DeckId, type SamplerId } from '@dj-experience/audio-engine';
import { behaviourCatalogue } from './behaviours.ts';
import { GEAR_KIND_NAMES, validateManifest, type DeckModelManifest, type GearManifest, type MixerModelManifest, type SamplerModelManifest } from './manifest.ts';
import battleMixer from './models/battle-mixer.json';
import apexDigitalDeck from './models/apex-digital-deck.json';
import battleTurntable from './models/battle-turntable.json';
import clubDigitalDeck from './models/club-digital-deck.json';
import clubMixer from './models/club-mixer.json';
import compactDigitalDeck from './models/compact-digital-deck.json';
import stepSampler from './models/step-sampler.json';
import flagshipDigitalDeck from './models/flagship-digital-deck.json';
import neonDigitalDeck from './models/neon-digital-deck.json';
import studioTurntable from './models/studio-turntable.json';
import vintageTurntable from './models/vintage-turntable.json';
import vinylTurntable from './models/vinyl-turntable.json';

/**
 * Every gear manifest the app ships (ADR-0045, ADR-0056): five digital Deck
 * Models, four vinyl Deck Models, a club Mixer Model, a battle Mixer Model
 * and a Sampler Model. The five newest Deck Models draw from their parametric
 * parts, as the turntables do, until they have 3D assets of their own.
 */
export const GEAR_MANIFESTS: readonly unknown[] = [
  compactDigitalDeck,
  flagshipDigitalDeck,
  clubDigitalDeck,
  apexDigitalDeck,
  neonDigitalDeck,
  vinylTurntable,
  battleTurntable,
  studioTurntable,
  vintageTurntable,
  clubMixer,
  battleMixer,
  stepSampler,
];

export interface BoothGear {
  decks: Record<DeckId, DeckModelManifest>;
  mixer: MixerModelManifest;
  /** The Sampler Model in each sampler slot, if any: both are empty by default. */
  samplers?: Partial<Record<SamplerId, SamplerModelManifest>>;
}

export interface BoothChoice {
  decks: Record<DeckId, string>;
  mixer: string;
  /** The Sampler Model id in each sampler slot, if any. */
  samplers?: Partial<Record<SamplerId, string>>;
}

/** The Booth a new player starts with: the compact digital Deck Model on both Decks and the club Mixer Model. */
export const DEFAULT_BOOTH: BoothChoice = {
  decks: { left: 'compact-digital', right: 'compact-digital' },
  mixer: 'club-mixer',
};

/** Validates every manifest. Throws a `ManifestError` for a bad one, or an error for two with the same id. */
export function loadGearModels(manifests: readonly unknown[] = GEAR_MANIFESTS): Map<string, GearManifest> {
  const models = new Map<string, GearManifest>();
  for (const manifest of manifests) {
    const model = validateManifest(manifest, behaviourCatalogue);
    if (models.has(model.id)) throw new Error(`Two gear manifests have the id "${model.id}"`);
    models.set(model.id, model);
  }
  return models;
}

/** Validates every manifest and puts the chosen ones in the Booth. Throws a `ManifestError` for a bad manifest. */
export function loadBooth(choice: BoothChoice = DEFAULT_BOOTH, manifests: readonly unknown[] | Map<string, GearManifest> = GEAR_MANIFESTS): BoothGear {
  const models = manifests instanceof Map ? manifests : loadGearModels(manifests);
  const pick = <Kind extends GearManifest['kind']>(id: string, kind: Kind) => {
    const model = models.get(id);
    if (!model) throw new Error(`The Booth asks for gear "${id}", but there is no such manifest`);
    if (model.kind !== kind) throw new Error(`The Booth asks for "${id}" as a ${GEAR_KIND_NAMES[kind]}, but it is a ${GEAR_KIND_NAMES[model.kind]}`);
    return model as Extract<GearManifest, { kind: Kind }>;
  };
  const gear: BoothGear = {
    decks: { left: pick(choice.decks.left, 'deck'), right: pick(choice.decks.right, 'deck') },
    mixer: pick(choice.mixer, 'mixer'),
  };
  const samplers: Partial<Record<SamplerId, SamplerModelManifest>> = {};
  for (const side of SAMPLER_IDS) {
    const id = choice.samplers?.[side];
    if (id) samplers[side] = pick(id, 'sampler');
  }
  if (Object.keys(samplers).length > 0) gear.samplers = samplers;
  return gear;
}
