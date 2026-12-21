/**
 * Puts the Booth's gear in force in the engine (ADR-0011): each Deck Model's
 * capability flags and the Mixer Model's EQ and effects section. The engine
 * then refuses anything the model can't do from every input (the 3D controls,
 * the keyboard, MIDI, tutorial scripts), not just the 3D panel, and switches
 * off what a newly placed model lacks.
 */
import { DECK_IDS, type DeckModelCapabilities, type Engine, type MixerModelCapabilities } from '@dj-experience/audio-engine';
import type { BoothGear } from './booth.ts';
import { platterSpeeds, type DeckModelManifest, type MixerModelManifest } from './manifest.ts';

export function deckModelCapabilities(model: DeckModelManifest): DeckModelCapabilities {
  const { reverse, slip, keyLock, tempoRanges } = model.capabilities;
  return {
    reverse,
    slip,
    keyLock,
    // A turntable's record always scratches; a CDJ-style Deck Model has a vinyl mode button, or keeps vinyl mode on.
    vinylMode: model.style === 'vinyl' ? 'always' : 'switchable',
    platterSpeeds: [...platterSpeeds(model)],
    tempoRanges: [...tempoRanges],
  };
}

export function mixerModelCapabilities(model: MixerModelManifest): MixerModelCapabilities {
  return { eqBands: model.capabilities.eqBands, effects: model.capabilities.effects };
}

/** Sends the Booth's capabilities to the engine. Safe before the night starts, and to repeat. */
export function applyBoothToEngine(engine: Engine, gear: BoothGear): void {
  for (const deck of DECK_IDS) engine.send({ type: 'deck.setCapabilities', deck, capabilities: deckModelCapabilities(gear.decks[deck]) });
  engine.send({ type: 'mixer.setCapabilities', capabilities: mixerModelCapabilities(gear.mixer) });
}
