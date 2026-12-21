/**
 * The sampler's commands and state (PRD §4.4, ADR-0049, ADR-0056, ADR-0057):
 * the HUD Sampler's sample pads, the Drum Machine and the MC button, and the
 * two Sampler Models' units, keyed by side like the Decks. Like every other
 * input they arrive as engine commands (ADR-0010), so the HUD, the 3D
 * controls, the keyboard, MIDI and tests all use the same ones.
 */
import type { DeckId } from '../protocol.ts';
import { DRUM_PATTERN_NAMES, isDrumPattern, type DrumPattern } from './drums.ts';
import { EMPTY_STEPS, isSamplerKit, KIT_PADS, SAMPLER_KIT_NAMES, SEQUENCER_PRESET_KIT, SEQUENCER_PRESETS, SEQUENCER_STEPS, type SamplerKit, type SamplerSound } from './kits.ts';
import type { McShout } from './mc.ts';
import { isSamplePad, SAMPLE_PADS, type SamplePad } from './pads.ts';
import {
  DEFAULT_UNIT_EFFECT,
  isUnitEffectBeats,
  isUnitEffectType,
  UNIT_EFFECT_BEATS,
  UNIT_EFFECT_TYPES,
  type UnitEffectBeats,
  type UnitEffectState,
  type UnitEffectType,
} from './unit-effects.ts';

/** A Sampler Model's unit, by the side of the Decks it stands on (ADR-0056). */
export const SAMPLER_IDS = ['left', 'right'] as const;
export type SamplerId = (typeof SAMPLER_IDS)[number];
export const isSamplerId = (value: unknown): value is SamplerId => value === 'left' || value === 'right';

/**
 * What a unit's Step Sequencer and synced pads lock to: `auto`, the playing
 * Deck heard loudest (as the HUD Sampler does); a Deck by name; or `free`,
 * carrying on at its last tempo (else 120 BPM). A Deck that isn't playing
 * leaves the unit carrying on the same way.
 */
export const SAMPLER_SYNC_SOURCES = ['auto', 'left', 'right', 'free'] as const;
export type SamplerSync = (typeof SAMPLER_SYNC_SOURCES)[number];
export const isSamplerSync = (value: unknown): value is SamplerSync => SAMPLER_SYNC_SOURCES.some((sync) => sync === value);

/**
 * How fast a Pad Roll repeats its pad, in hits per bar: quarter notes to
 * thirty-second notes, on the unit's clock (#182, ADR-0057).
 */
export const ROLL_DIVISIONS = [4, 8, 16, 32] as const;
export type RollDivision = (typeof ROLL_DIVISIONS)[number];
export const isRollDivision = (value: unknown): value is RollDivision => ROLL_DIVISIONS.some((division) => division === value);

/** A Pad Roll in progress: the pad it repeats and how fast. */
export interface SamplerRoll {
  pad: number;
  division: RollDivision;
}

export type SamplerCommand =
  /** Plays one of the HUD Sampler's sample pads now. */
  | { type: 'sampler.trigger'; pad: SamplePad }
  /** Plays pad 0 to 15 of a Sampler Model's unit now, from its kit. */
  | { type: 'sampler.trigger'; sampler: SamplerId; pad: number }
  /** The HUD Sampler's pad level, or with `sampler` that unit's level (its pads and Step Sequencer), from 0 to 1. */
  | { type: 'sampler.setLevel'; level: number; sampler?: SamplerId }
  /** Picks a unit's kit. Its pattern stays, pad by pad. */
  | { type: 'sampler.setKit'; sampler: SamplerId; kit: SamplerKit }
  /** A unit's sync switch: Auto, Left Deck, Right Deck or Free. */
  | { type: 'sampler.setSync'; sampler: SamplerId; sync: SamplerSync }
  /** Starts or stops a unit's Step Sequencer. */
  | { type: 'sampler.setPlaying'; sampler: SamplerId; playing: boolean }
  /** Turns step 0 to 15 of pad 0 to 15 on or off in a unit's Step Sequencer. */
  | { type: 'sampler.setStep'; sampler: SamplerId; pad: number; step: number; on: boolean }
  /** Clears one pad's steps, or every pad's without `pad`. */
  | { type: 'sampler.clearSteps'; sampler: SamplerId; pad?: number }
  /** Loads a preset pattern (the Drum Machine's patterns) and the kit it plays on. */
  | { type: 'sampler.loadPreset'; sampler: SamplerId; preset: DrumPattern }
  /** Replaces a unit's whole pattern: one row of 16 steps per pad, `x` to play and `.` to rest (a saved pattern, ADR-0057). */
  | { type: 'sampler.setSteps'; sampler: SamplerId; steps: readonly string[] }
  /** Starts a Pad Roll, or changes it: the pad repeats on the unit's clock, `division` hits a bar, until it's stopped (the touch strip, #182). */
  | { type: 'sampler.startRoll'; sampler: SamplerId; pad: number; division: RollDivision }
  /** Stops a unit's Pad Roll. */
  | { type: 'sampler.stopRoll'; sampler: SamplerId }
  /** Picks a unit's on-board effect (#183). */
  | { type: 'sampler.setEffect'; sampler: SamplerId; effect: UnitEffectType }
  /** The beat length the unit's effect syncs to. */
  | { type: 'sampler.setEffectBeats'; sampler: SamplerId; beats: UnitEffectBeats }
  /** How deep the unit's effect goes, from 0 to 1. */
  | { type: 'sampler.setEffectDepth'; sampler: SamplerId; depth: number }
  /** Turns the unit's effect on or off. */
  | { type: 'sampler.setEffectOn'; sampler: SamplerId; on: boolean }
  /** Puts the player's own audio file on a pad in place of its kit sound (#184). It's decoded here, locally (ADR-0017). */
  | { type: 'sampler.loadSample'; sampler: SamplerId; pad: number; file: Blob; fileName: string }
  /** Puts a pad's kit sound back. */
  | { type: 'sampler.clearSample'; sampler: SamplerId; pad: number }
  | { type: 'drumMachine.setOn'; enabled: boolean }
  | { type: 'drumMachine.setPattern'; pattern: DrumPattern }
  /** The Drum Machine's level, from 0 to 1. */
  | { type: 'drumMachine.setLevel'; level: number }
  /** The MC button: the hype man shouts to the crowd. */
  | { type: 'mc.shout' }
  /** The MC's mic level, from 0 to 1. */
  | { type: 'mc.setLevel'; level: number };
export type SamplerCommandType = SamplerCommand['type'];

/** One Sampler Model's unit: its kit, level, sync switch, Step Sequencer, Pad Roll, effect and the player's own samples. */
export interface SamplerUnitState {
  kit: SamplerKit;
  level: number;
  sync: SamplerSync;
  /** Whether the Step Sequencer is running. */
  playing: boolean;
  /** One row per pad, one bar of steps each: `x` plays the step, `.` rests. */
  steps: readonly string[];
  /** The Pad Roll in progress, or null. */
  roll: SamplerRoll | null;
  effect: UnitEffectState;
  /** The file name of the player's own sample on each pad, or null where the kit sound plays. */
  samples: readonly (string | null)[];
}

export interface SamplerState {
  padLevel: number;
  drumMachine: { on: boolean; pattern: DrumPattern; level: number };
  mcLevel: number;
  /** Shouts so far, which picks the next one: they take turns. */
  shouts: number;
  units: Readonly<Record<SamplerId, SamplerUnitState>>;
}

/** Every pad playing its kit sound. */
export const NO_SAMPLES: readonly (string | null)[] = Array.from({ length: KIT_PADS }, () => null);

/** A unit as it starts: the Drums kit with the Drum Machine's house pattern loaded, stopped, synced to Auto, no roll, its effect off and no samples of the player's own. */
export const DEFAULT_SAMPLER_UNIT: Readonly<SamplerUnitState> = {
  kit: SEQUENCER_PRESET_KIT,
  level: 0.8,
  sync: 'auto',
  playing: false,
  steps: SEQUENCER_PRESETS.house,
  roll: null,
  effect: DEFAULT_UNIT_EFFECT,
  samples: NO_SAMPLES,
};

export const DEFAULT_SAMPLER: Readonly<SamplerState> = {
  padLevel: 0.8,
  drumMachine: { on: false, pattern: 'house', level: 0.7 },
  mcLevel: 0.9,
  shouts: 0,
  units: { left: DEFAULT_SAMPLER_UNIT, right: DEFAULT_SAMPLER_UNIT },
};

/** A Sampler Model's unit as the snapshot shows it. */
export interface SamplerUnitSnapshot {
  kit: SamplerKit;
  /** The kit's sounds, pad 0 first. */
  pads: readonly SamplerSound[];
  level: number;
  /** The sync switch. */
  sync: SamplerSync;
  /** The tempo it runs at now: the Deck it's locked to, else its own last tempo, else 120 BPM. */
  bpm: number;
  /** The Deck whose Beat Grid it's locked to now, or null when it's free or carrying on. */
  syncDeck: DeckId | null;
  playing: boolean;
  /** The step playing now, 0 to 15 from the bar's downbeat, while the Step Sequencer runs. */
  step: number | null;
  /** One row per pad, one bar of steps each: `x` plays the step, `.` rests. */
  steps: readonly string[];
  /** The Pad Roll in progress, or null. */
  roll: SamplerRoll | null;
  /** The on-board effect. */
  effect: UnitEffectState;
  /** The file name of the player's own sample on each pad, or null where the kit sound plays. */
  samples: readonly (string | null)[];
}

export interface SamplerSnapshot {
  /** The sample pads' level. */
  padLevel: number;
  /** The tempo the sampler syncs to: the Deck it's locked to, else the Drum Machine's own. */
  bpm: number;
  /** The Deck whose Beat Grid the sampler is locked to: the playing Deck with a Beat Grid heard loudest on the master. Null when none is. */
  syncDeck: DeckId | null;
  drumMachine: {
    on: boolean;
    pattern: DrumPattern;
    level: number;
    /** The step playing now, 0 to 15 from the bar's downbeat, while it's on. */
    step: number | null;
  };
  mc: { level: number; lastShout: McShout | null };
  /** The Sampler Models' units, by side. They run whether or not a Sampler Model is in the Booth; the HUD Sampler is the fallback when none is. */
  units: Readonly<Record<SamplerId, SamplerUnitSnapshot>>;
}

const isLevel = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

const isIndex = (value: unknown, count: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < count;
const SAMPLER_PROBLEM = 'sampler must be "left" or "right"';

/** Whether a value is a whole pattern: one row per pad, each one bar of `x` and `.`. */
export function isSteps(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length === KIT_PADS && value.every((row) => typeof row === 'string' && row.length === SEQUENCER_STEPS && /^[x.]*$/.test(row));
}
const PAD_PROBLEM = `pad must be a whole number from 0 to ${KIT_PADS - 1}`;

/** Checks a unit command's `sampler`, then the rest. */
const forUnit =
  (check: (command: Record<string, unknown>) => string | null) =>
  (command: Record<string, unknown>): string | null =>
    isSamplerId(command['sampler']) ? check(command) : SAMPLER_PROBLEM;

const CHECKS: Record<SamplerCommandType, (command: Record<string, unknown>) => string | null> = {
  'sampler.trigger': (c) => {
    if (c['sampler'] === undefined) return isSamplePad(c['pad']) ? null : `pad must be one of ${SAMPLE_PADS.join(', ')}`;
    return forUnit((u) => (isIndex(u['pad'], KIT_PADS) ? null : PAD_PROBLEM))(c);
  },
  'sampler.setLevel': (c) => (c['sampler'] !== undefined && !isSamplerId(c['sampler']) ? SAMPLER_PROBLEM : isLevel(c['level']) ? null : 'level must be between 0 and 1'),
  'sampler.setKit': forUnit((c) => (isSamplerKit(c['kit']) ? null : `kit must be one of ${SAMPLER_KIT_NAMES.join(', ')}`)),
  'sampler.setSync': forUnit((c) => (isSamplerSync(c['sync']) ? null : 'sync must be "auto", "left", "right" or "free"')),
  'sampler.setPlaying': forUnit((c) => (typeof c['playing'] === 'boolean' ? null : 'playing must be true or false')),
  'sampler.setStep': forUnit((c) => {
    if (!isIndex(c['pad'], KIT_PADS)) return PAD_PROBLEM;
    if (!isIndex(c['step'], SEQUENCER_STEPS)) return `step must be a whole number from 0 to ${SEQUENCER_STEPS - 1}`;
    return typeof c['on'] === 'boolean' ? null : 'on must be true or false';
  }),
  'sampler.clearSteps': forUnit((c) => (c['pad'] === undefined || isIndex(c['pad'], KIT_PADS) ? null : PAD_PROBLEM)),
  'sampler.loadPreset': forUnit((c) => (isDrumPattern(c['preset']) ? null : `preset must be one of ${DRUM_PATTERN_NAMES.join(', ')}`)),
  'sampler.setSteps': forUnit((c) => (isSteps(c['steps']) ? null : `steps must be ${KIT_PADS} rows of ${SEQUENCER_STEPS} steps, each "x" or "."`)),
  'sampler.startRoll': forUnit((c) => {
    if (!isIndex(c['pad'], KIT_PADS)) return PAD_PROBLEM;
    return isRollDivision(c['division']) ? null : `division must be one of ${ROLL_DIVISIONS.join(', ')}`;
  }),
  'sampler.stopRoll': forUnit(() => null),
  'sampler.setEffect': forUnit((c) => (isUnitEffectType(c['effect']) ? null : `effect must be one of ${UNIT_EFFECT_TYPES.join(', ')}`)),
  'sampler.setEffectBeats': forUnit((c) => (isUnitEffectBeats(c['beats']) ? null : `beats must be one of ${UNIT_EFFECT_BEATS.join(', ')}`)),
  'sampler.setEffectDepth': forUnit((c) => (isLevel(c['depth']) ? null : 'depth must be between 0 and 1')),
  'sampler.setEffectOn': forUnit((c) => (typeof c['on'] === 'boolean' ? null : 'on must be true or false')),
  'sampler.loadSample': forUnit((c) => {
    if (!isIndex(c['pad'], KIT_PADS)) return PAD_PROBLEM;
    if (typeof Blob === 'undefined' || !(c['file'] instanceof Blob)) return 'file must be a Blob or File';
    return typeof c['fileName'] === 'string' ? null : 'fileName must be a string';
  }),
  'sampler.clearSample': forUnit((c) => (isIndex(c['pad'], KIT_PADS) ? null : PAD_PROBLEM)),
  'drumMachine.setOn': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'drumMachine.setPattern': (c) => (isDrumPattern(c['pattern']) ? null : `pattern must be one of ${DRUM_PATTERN_NAMES.join(', ')}`),
  'drumMachine.setLevel': (c) => (isLevel(c['level']) ? null : 'level must be between 0 and 1'),
  'mc.shout': () => null,
  'mc.setLevel': (c) => (isLevel(c['level']) ? null : 'level must be between 0 and 1'),
};

export const isSamplerCommandType = (type: string): type is SamplerCommandType => Object.hasOwn(CHECKS, type);

/** Why a sampler command's fields are invalid, or null. */
export function validateSamplerCommand(command: Record<string, unknown> & { type: SamplerCommandType }): string | null {
  return CHECKS[command.type](command);
}

/** A row of steps with one step turned on or off. */
function withStep(row: string, step: number, on: boolean): string {
  return row.slice(0, step) + (on ? 'x' : '.') + row.slice(step + 1);
}

/** The unit after one of its setting commands. */
function applyUnitSetting(unit: SamplerUnitState, command: SamplerCommand): SamplerUnitState {
  switch (command.type) {
    case 'sampler.setLevel':
      return { ...unit, level: command.level };
    case 'sampler.setKit':
      return { ...unit, kit: command.kit };
    case 'sampler.setSync':
      return { ...unit, sync: command.sync };
    case 'sampler.setPlaying':
      return { ...unit, playing: command.playing };
    case 'sampler.setStep':
      return { ...unit, steps: unit.steps.map((row, pad) => (pad === command.pad ? withStep(row, command.step, command.on) : row)) };
    case 'sampler.clearSteps':
      return { ...unit, steps: command.pad === undefined ? EMPTY_STEPS : unit.steps.map((row, pad) => (pad === command.pad ? EMPTY_STEPS[pad]! : row)) };
    case 'sampler.loadPreset':
      return { ...unit, kit: SEQUENCER_PRESET_KIT, steps: SEQUENCER_PRESETS[command.preset] };
    case 'sampler.setSteps':
      return { ...unit, steps: [...command.steps] };
    case 'sampler.startRoll':
      return { ...unit, roll: { pad: command.pad, division: command.division } };
    case 'sampler.stopRoll':
      return { ...unit, roll: null };
    case 'sampler.setEffect':
      return { ...unit, effect: { ...unit.effect, type: command.effect } };
    case 'sampler.setEffectBeats':
      return { ...unit, effect: { ...unit.effect, beats: command.beats } };
    case 'sampler.setEffectDepth':
      return { ...unit, effect: { ...unit.effect, depth: command.depth } };
    case 'sampler.setEffectOn':
      return { ...unit, effect: { ...unit.effect, on: command.on } };
    case 'sampler.clearSample':
      return { ...unit, samples: unit.samples.map((name, pad) => (pad === command.pad ? null : name)) };
    default:
      return unit;
  }
}

/** The unit a command is for, if it's for one. */
export function commandSampler(command: SamplerCommand): SamplerId | null {
  return 'sampler' in command && command.sampler !== undefined ? command.sampler : null;
}

/** The state after a command that only changes settings. Triggers (pads, shouts) are the engine's to play. */
export function applySamplerSetting(state: SamplerState, command: SamplerCommand): SamplerState {
  const id = commandSampler(command);
  if (id) return { ...state, units: { ...state.units, [id]: applyUnitSetting(state.units[id], command) } };
  switch (command.type) {
    case 'sampler.setLevel':
      return { ...state, padLevel: command.level };
    case 'drumMachine.setOn':
      return { ...state, drumMachine: { ...state.drumMachine, on: command.enabled } };
    case 'drumMachine.setPattern':
      return { ...state, drumMachine: { ...state.drumMachine, pattern: command.pattern } };
    case 'drumMachine.setLevel':
      return { ...state, drumMachine: { ...state.drumMachine, level: command.level } };
    case 'mc.setLevel':
      return { ...state, mcLevel: command.level };
    default:
      return state;
  }
}
