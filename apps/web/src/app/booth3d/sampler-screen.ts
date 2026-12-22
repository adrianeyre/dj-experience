/**
 * What a Sampler Model's screen shows (#176, ADR-0056, ADR-0057): the kit,
 * the pad names (an own sample's file name where one is on the pad), the
 * pattern grid with the playing step, the tempo, the sync source, the
 * on-board effect and a Pad Roll. Worked out as plain data first, so it is unit-tested, like
 * `deck-screen.ts`; `SamplerScreen` draws it.
 */
import { SAMPLER_KIT_LABELS, UNIT_EFFECT_LABELS, type DeckId, type SamplerUnitSnapshot } from '@dj-experience/audio-engine';
import { beatsText, SOUND_LABELS, SYNC_LABELS } from '../hud/extras.ts';

export interface SamplerScreenPad {
  /** The pad's sound, by name: its own sample's file name (without the extension) where it has one. */
  name: string;
  /** Whether the pad plays the player's own sample. */
  own: boolean;
  /** The pad whose steps the step buttons show and edit. */
  selected: boolean;
  /** Its row of the pattern: one entry per step, true where it plays. */
  steps: readonly boolean[];
}

export interface SamplerScreenModel {
  kit: string;
  /** Pad 1 first, as the pads are laid out (top left first). */
  pads: readonly SamplerScreenPad[];
  /** The selected pad, from 1, and its sound. */
  selected: string;
  /** The step playing now, 0 to 15, while the Step Sequencer runs; else null. */
  playingStep: number | null;
  /** The tempo the unit runs at, such as "124.0 BPM". */
  tempo: string;
  /** The sync switch and what it's locked to now, such as "Auto · Left Deck". */
  sync: string;
  transport: 'PLAYING' | 'STOPPED';
  /** The level, as a percentage. */
  level: string;
  /** The on-board effect, its beats and depth, such as "ECHO 1/2 · 50%", and whether it's on. */
  effect: { text: string; on: boolean };
  /** The Pad Roll in progress, such as "ROLL PAD 3 · 1/16", or null. */
  roll: string | null;
}

/** A file name without its extension, for a pad's name on the screen. */
const withoutExtension = (name: string) => name.replace(/\.[^./]{1,5}$/, '');

const DECK_NAMES: Readonly<Record<DeckId, string>> = { left: 'Left Deck', right: 'Right Deck' };

/** The sync switch, and the Deck it's locked to now. A chosen Deck that isn't playing leaves the unit carrying on at its last tempo. */
export function samplerSyncText(unit: Pick<SamplerUnitSnapshot, 'sync' | 'syncDeck'>): string {
  switch (unit.sync) {
    case 'free':
      return SYNC_LABELS.free;
    case 'auto':
      return `${SYNC_LABELS.auto} · ${unit.syncDeck ? DECK_NAMES[unit.syncDeck] : 'no Deck playing'}`;
    default:
      return unit.syncDeck === unit.sync ? SYNC_LABELS[unit.sync] : `${SYNC_LABELS[unit.sync]} · not playing`;
  }
}

export function samplerScreenModel(unit: SamplerUnitSnapshot, selectedPad: number): SamplerScreenModel {
  const pads = unit.pads.map((sound, index) => ({
    name: unit.samples[index] ? withoutExtension(unit.samples[index]) : (SOUND_LABELS[sound] ?? sound),
    own: unit.samples[index] !== null && unit.samples[index] !== undefined,
    selected: index === selectedPad,
    steps: [...(unit.steps[index] ?? '')].map((step) => step === 'x'),
  }));
  return {
    kit: SAMPLER_KIT_LABELS[unit.kit] ?? unit.kit,
    pads,
    selected: `PAD ${selectedPad + 1} ${pads[selectedPad]?.name ?? ''}`.trim(),
    playingStep: unit.playing ? unit.step : null,
    tempo: `${unit.bpm.toFixed(1)} BPM`,
    sync: samplerSyncText(unit),
    transport: unit.playing ? 'PLAYING' : 'STOPPED',
    level: `${Math.round(unit.level * 100)}%`,
    effect: { text: `${UNIT_EFFECT_LABELS[unit.effect.type]} ${beatsText(unit.effect.beats)} · ${Math.round(unit.effect.depth * 100)}%`.toUpperCase(), on: unit.effect.on },
    roll: unit.roll ? `ROLL PAD ${unit.roll.pad + 1} · 1/${unit.roll.division}` : null,
  };
}
