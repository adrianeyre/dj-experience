/**
 * Input Actions (ADR-0051): the things a keyboard shortcut or a MIDI mapping
 * can do in the Booth, such as "play or pause a Deck" or "move the crossfader".
 *
 * An Input Action doesn't send engine commands itself. It finds the control on
 * the Booth's gear that does that job (by its behaviour, ADR-0011) and works
 * that control, so a shortcut does exactly what clicking the 3D control does
 * and sends the same engine commands (ADR-0010). Play on a turntable starts
 * its motor with the model's start-up time; a shortcut for a control the gear
 * doesn't have (Sync on a turntable, say) does nothing, as on the real thing.
 *
 * Pitch Bend is the one exception: it's what the jog's edge does, held at a
 * steady speed, so it sends `deck.pitchBend` straight to the engine.
 *
 * Sampler actions (ADR-0056) work the Sampler Model on the Deck Focus side,
 * or the only one in the Booth when the other sampler slot is empty.
 */
import { KIT_PADS, type DeckId, type SamplerId } from '@dj-experience/audio-engine';
import type { BoothGear } from '../gear/booth.ts';
import type { ControlManifest, GearManifest } from '../gear/manifest.ts';

/** How an Input Action is worked: pressed and released, set to a position, or turned like a jog. */
export type InputActionKind = 'button' | 'continuous' | 'jog' | 'pitchBend';

export interface InputActionSpec {
  label: string;
  /**
   * Deck actions work on one Deck (and its Channel on the Mixer); Mixer actions on the Mixer as a whole;
   * Sampler actions on the Sampler Model on the Deck Focus side (or the only one placed).
   */
  scope: 'deck' | 'mixer' | 'sampler';
  kind: InputActionKind;
  /** Where its control is: on the Deck Model, the Mixer Model (a Deck action on its Channel) or a Sampler Model. */
  slot: 'deck' | 'mixer' | 'sampler';
  /** The behaviours its control may use, in order of preference. */
  bindings: readonly string[];
  /** Parameters the control's behaviour must have. `channel: 'deck'` means the Deck's own Channel. */
  params?: Record<string, string | number>;
}

const deckButton = (label: string, bindings: string | readonly string[], params?: Record<string, string | number>): InputActionSpec => ({
  label,
  scope: 'deck',
  kind: 'button',
  slot: 'deck',
  bindings: typeof bindings === 'string' ? [bindings] : bindings,
  ...(params ? { params } : {}),
});

const channel = (label: string, kind: 'button' | 'continuous', binding: string, params: Record<string, string | number> = {}): InputActionSpec => ({
  label,
  scope: 'deck',
  kind,
  slot: 'mixer',
  bindings: [binding],
  params: { channel: 'deck', ...params },
});

const mixer = (label: string, kind: 'button' | 'continuous', binding: string, params?: Record<string, string | number>): InputActionSpec => ({
  label,
  scope: 'mixer',
  kind,
  slot: 'mixer',
  bindings: [binding],
  ...(params ? { params } : {}),
});

const samplerAction = (label: string, kind: 'button' | 'continuous', binding: string, params?: Record<string, string | number>): InputActionSpec => ({
  label,
  scope: 'sampler',
  kind,
  slot: 'sampler',
  bindings: [binding],
  ...(params ? { params } : {}),
});

/** Pad numbers as players and the gear's legends count them: 1 to 16. */
export type PadNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16;
export const PAD_NUMBERS = Array.from({ length: KIT_PADS }, (_, index) => (index + 1) as PadNumber);

const HOT_CUE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

export const INPUT_ACTIONS = {
  // ---- On a Deck ----
  playPause: deckButton('Play/pause', ['deck.playPause', 'deck.startStop']),
  cue: deckButton('Cue', 'deck.cue'),
  sync: deckButton('Sync', 'deck.sync'),
  load: deckButton('Load a Track', 'deck.load'),
  loopIn: deckButton('Loop in', 'deck.loopIn'),
  loopOut: deckButton('Loop out', 'deck.loopOut'),
  reloopExit: deckButton('Reloop/exit', 'deck.reloopExit'),
  loopHalve: deckButton('Halve the Loop', 'deck.loopHalve'),
  loopDouble: deckButton('Double the Loop', 'deck.loopDouble'),
  beatJumpBack: deckButton('Beat Jump back', 'deck.beatJump', { direction: -1 }),
  beatJumpForward: deckButton('Beat Jump forward', 'deck.beatJump', { direction: 1 }),
  ...(Object.fromEntries(HOT_CUE_LETTERS.map((letter, index) => [`hotCue${letter}`, deckButton(`Hot Cue ${letter}`, 'deck.hotCue', { index })])) as Record<
    `hotCue${(typeof HOT_CUE_LETTERS)[number]}`,
    InputActionSpec
  >),
  keyLock: deckButton('Key Lock', 'deck.keyLock'),
  vinylMode: deckButton('Vinyl Mode', 'deck.vinylMode'),
  quantize: deckButton('Quantise', 'deck.quantize'),
  slip: deckButton('Slip', 'deck.slip'),
  reverse: deckButton('Reverse', 'deck.reverse'),
  tempoRange: deckButton('Tempo range', 'deck.tempoRange'),
  tempo: { label: 'Tempo fader', scope: 'deck', kind: 'continuous', slot: 'deck', bindings: ['deck.tempo'] },
  jog: { label: 'Jog wheel', scope: 'deck', kind: 'jog', slot: 'deck', bindings: ['deck.jog'] },
  pitchBend: { label: 'Pitch Bend', scope: 'deck', kind: 'pitchBend', slot: 'deck', bindings: [] },
  // ---- On the Deck's Channel ----
  channelFader: channel('Channel fader', 'continuous', 'mixer.fader'),
  trim: channel('Trim', 'continuous', 'mixer.trim'),
  eqHigh: channel('EQ high', 'continuous', 'mixer.eq', { band: 'high' }),
  eqHighMid: channel('EQ high-mid', 'continuous', 'mixer.eq', { band: 'highMid' }),
  eqMid: channel('EQ mid', 'continuous', 'mixer.eq', { band: 'mid' }),
  eqLowMid: channel('EQ low-mid', 'continuous', 'mixer.eq', { band: 'lowMid' }),
  eqLow: channel('EQ low', 'continuous', 'mixer.eq', { band: 'low' }),
  filter: channel('Filter', 'continuous', 'mixer.filter'),
  headphoneCue: channel('Headphone cue', 'button', 'mixer.cue'),
  // ---- On the Mixer ----
  crossfader: mixer('Crossfader', 'continuous', 'mixer.crossfader'),
  master: mixer('Master level', 'continuous', 'mixer.master'),
  cueMix: mixer('Cue Mix', 'continuous', 'mixer.cueMix'),
  splitCue: mixer('Split Cue', 'button', 'mixer.splitCue'),
  effectOn: mixer('Effect on/off', 'button', 'mixer.effectOn'),
  effectLevel: mixer('Effect level', 'continuous', 'mixer.effectLevel'),
  // ---- On the Sampler Model on the Deck Focus side ----
  ...(Object.fromEntries(PAD_NUMBERS.map((number) => [`samplerPad${number}`, samplerAction(`Sample Pad ${number}`, 'button', 'sampler.pad', { pad: number - 1 })])) as Record<
    `samplerPad${PadNumber}`,
    InputActionSpec
  >),
  samplerStartStop: samplerAction('Step Sequencer start/stop', 'button', 'sampler.transport'),
  samplerLevel: samplerAction('Sampler level', 'continuous', 'sampler.level'),
  samplerKit: samplerAction('Sampler Kit', 'continuous', 'sampler.kit'),
  samplerSync: samplerAction('Sync Source', 'continuous', 'sampler.sync'),
  // The touch strip (#182, ADR-0057): 0 lets go, anything above rolls the selected pad at that zone's division.
  samplerRoll: samplerAction('Pad Roll (touch strip)', 'continuous', 'sampler.strip'),
  samplerEffectOn: samplerAction('Sampler effect on/off', 'button', 'sampler.effectOn'),
} satisfies Record<string, InputActionSpec>;

export type InputActionId = keyof typeof INPUT_ACTIONS;

export const INPUT_ACTION_IDS = Object.keys(INPUT_ACTIONS) as InputActionId[];

export const isInputActionId = (value: unknown): value is InputActionId => typeof value === 'string' && Object.hasOwn(INPUT_ACTIONS, value);

/** What an Input Action works on: a Deck for a Deck action, nothing more for a Mixer action. */
export interface InputTarget {
  action: InputActionId;
  /**
   * The Deck, for a Deck action; null for a Mixer action. For a Sampler action, the side whose
   * Sampler Model it prefers (the Deck Focus side when a shortcut is pressed), or null to follow
   * Deck Focus when it acts, as a MIDI mapping does.
   */
  deck: DeckId | null;
}

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };
const SAMPLER_NAMES: Record<SamplerId, string> = { left: 'Left Sampler', right: 'Right Sampler' };

/** "Left Deck: Play/pause", "Crossfader", or "Sampler: Sample Pad 1" (on the Deck Focus side). */
export function describeTarget(target: InputTarget): string {
  const { label, scope } = INPUT_ACTIONS[target.action];
  if (scope === 'sampler') return `${target.deck ? SAMPLER_NAMES[target.deck] : 'Sampler'}: ${label}`;
  return target.deck ? `${DECK_NAMES[target.deck]}: ${label}` : label;
}

/**
 * The Sampler Model a Sampler action works: the one on the preferred side (Deck Focus), else
 * the other one when it's the only one in the Booth, else none.
 */
export function samplerFor(gear: BoothGear, side: DeckId): SamplerId | null {
  if (gear.samplers?.[side]) return side;
  const other: SamplerId = side === 'left' ? 'right' : 'left';
  return gear.samplers?.[other] ? other : null;
}

/** A control found for an Input Action, the model it's on, and the Sampler unit that model plays (for a Sampler action). */
export interface FoundControl {
  control: ControlManifest;
  model: GearManifest;
  sampler: SamplerId | null;
}

/**
 * The control on the Booth's gear that does this Input Action for this Deck, if the gear has one.
 * `focus` is the Deck with Deck Focus, which a Sampler action with no side of its own follows.
 */
export function findControl(gear: BoothGear, target: InputTarget, focus: DeckId = 'left'): FoundControl | null {
  const spec: InputActionSpec = INPUT_ACTIONS[target.action];
  if (spec.scope === 'deck' && !target.deck) return null;
  let model: GearManifest;
  let sampler: SamplerId | null = null;
  if (spec.slot === 'sampler') {
    sampler = samplerFor(gear, target.deck ?? focus);
    const placed = sampler ? gear.samplers?.[sampler] : undefined;
    if (!placed) return null;
    model = placed;
  } else {
    model = spec.slot === 'mixer' ? gear.mixer : gear.decks[target.deck!];
  }
  const wanted = Object.entries(spec.params ?? {}).map(([name, value]) => [name, value === 'deck' ? target.deck : value] as const);
  for (const binding of spec.bindings) {
    const control = model.controls.find(
      (candidate) => 'binding' in candidate.behaviour && candidate.behaviour.binding === binding && wanted.every(([name, value]) => candidate.behaviour.params?.[name] === value),
    );
    if (control) return { control, model, sampler };
  }
  return null;
}
