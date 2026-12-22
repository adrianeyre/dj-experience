/**
 * The Mixer's commands, state and snapshot, as plain data and pure functions
 * (ADR-0010, ADR-0025). The engine keeps one `MixerState`, changes it with
 * `applyMixerCommand`, publishes `mixerSnapshot` and hands `mixerParams` to the
 * audio graph.
 */
import { DECK_IDS, type DeckId } from '../protocol.ts';
import { headphoneMatrix, type HeadphoneMatrix } from './cue.ts';
import { EQ_BAND_COUNTS, EQ_LAYOUTS, eqLoudness, isEqBand, type EqBand, type EqBandCount } from './eq.ts';
import { crossfaderGains, eqBandGain, faderGain, filterSettings, isCrossfaderCurve, trimGain, type CrossfaderCurve } from './levels.ts';
import { DRY_ROOM, roomGains, validateRoomSettings, type RoomSettings, type RoomShape } from './room.ts';
import {
  DEFAULT_EFFECTS,
  EFFECT_BEATS,
  EFFECT_TYPES_TEXT,
  effectParams,
  isEffectBeats,
  isEffectTarget,
  isEffectType,
  type EffectBeats,
  type EffectParams,
  type EffectsState,
  type EffectTarget,
  type EffectType,
} from './effects.ts';

type ChannelCommand<Type extends string, Fields = object> = { type: Type; deck: DeckId } & Fields;

export type MixerCommand =
  /** A channel fader: 0 is closed, 1 is fully up. */
  | ChannelCommand<'mixer.setFader', { position: number }>
  /** A channel's trim knob: -1 is -12 dB, 0 unity, 1 +12 dB. */
  | ChannelCommand<'mixer.setTrim', { value: number }>
  /** One EQ band: -1 is a full kill, 0 flat, 1 +6 dB. The band must be one this Mixer has. */
  | ChannelCommand<'mixer.setEq', { band: EqBand; value: number }>
  /** A channel's filter knob: below 0 is low-pass, above 0 high-pass, 0 flat. */
  | ChannelCommand<'mixer.setFilter', { value: number }>
  /** The crossfader: -1 is fully left, 0 the centre, 1 fully right. */
  | { type: 'mixer.setCrossfader'; position: number }
  | { type: 'mixer.setCrossfaderCurve'; curve: CrossfaderCurve }
  /** A battle mixer's curve-shape knob: 0 is a smooth blend, 1 a crisp cut. It takes over from the named curve. */
  | { type: 'mixer.setCrossfaderShape'; shape: number }
  /** Sets what the Mixer Model can do (ADR-0011): its EQ bands and whether it has an effects section. Sent whenever the Booth changes. */
  | { type: 'mixer.setCapabilities'; capabilities: MixerModelCapabilities }
  /** The effects section's effect selector. */
  | { type: 'mixer.setEffect'; effect: EffectType }
  /** The effects section's beat selector: an echo's spacing, a reverb's decay, or a flanger's or sweep filter's sweep. */
  | { type: 'mixer.setEffectBeats'; beats: EffectBeats }
  /** The effects section's Channel selector. */
  | { type: 'mixer.setEffectTarget'; target: EffectTarget }
  /** The effects section's Level/Depth knob, from 0 to 1. */
  | { type: 'mixer.setEffectLevel'; level: number }
  /** The effects section's on button. */
  | { type: 'mixer.setEffectOn'; enabled: boolean }
  /** The master level: 0 is silent, 1 unity. */
  | { type: 'mixer.setMasterLevel'; level: number }
  /** A Channel's cue button: on sends the Channel, before its fader, to the cue bus (ADR-0012). */
  | ChannelCommand<'mixer.setCue', { enabled: boolean }>
  /** The Cue Mix knob: -1 is cue only, 0 an even blend, 1 master only. */
  | { type: 'mixer.setCueMix'; value: number }
  /** Split Cue: cue in the left ear and master in the right, each in mono. */
  | { type: 'mixer.setSplitCue'; enabled: boolean }
  /**
   * The Venue's room effect (ADR-0035): what the room does to the master and
   * the crowd on the way to the speakers. The Venue sets it, not the player.
   */
  | { type: 'mixer.setRoom'; room: RoomSettings };

export type MixerCommandType = MixerCommand['type'];

/** What the Mixer Model can do (ADR-0011). */
export interface MixerModelCapabilities {
  eqBands: EqBandCount;
  /** An effects section (PRD §3.4). */
  effects: boolean;
}

/** Commands for the effects section, which a Mixer Model without one refuses. */
const EFFECT_COMMANDS = new Set<MixerCommandType>(['mixer.setEffect', 'mixer.setEffectBeats', 'mixer.setEffectTarget', 'mixer.setEffectLevel', 'mixer.setEffectOn']);

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isInRange = (value: unknown, min: number, max: number): value is number => isFiniteNumber(value) && value >= min && value <= max;
const isDeckId = (value: unknown): value is DeckId => DECK_IDS.some((deck) => deck === value);

const knob = (field: string) => (c: Record<string, unknown>) => (isInRange(c[field], -1, 1) ? null : `${field} must be between -1 and 1`);
const level = (field: string) => (c: Record<string, unknown>) => (isInRange(c[field], 0, 1) ? null : `${field} must be between 0 and 1`);
const flag = (field: string) => (c: Record<string, unknown>) => (typeof c[field] === 'boolean' ? null : `${field} must be true or false`);
const onChannel = (check: (c: Record<string, unknown>) => string | null) => (c: Record<string, unknown>) =>
  isDeckId(c['deck']) ? check(c) : 'deck must be "left" or "right"';

/** Field checks for each Mixer command, for values from untyped sources such as MIDI mappings. */
export const MIXER_FIELD_CHECKS: Record<MixerCommandType, (command: Record<string, unknown>) => string | null> = {
  'mixer.setFader': onChannel(level('position')),
  'mixer.setTrim': onChannel(knob('value')),
  'mixer.setEq': onChannel((c) => (isEqBand(c['band']) ? knob('value')(c) : 'band must be "low", "lowMid", "mid", "highMid" or "high"')),
  'mixer.setFilter': onChannel(knob('value')),
  'mixer.setCrossfader': knob('position'),
  'mixer.setCrossfaderCurve': (c) => (isCrossfaderCurve(c['curve']) ? null : 'curve must be "blend" or "cut"'),
  'mixer.setCrossfaderShape': level('shape'),
  'mixer.setCapabilities': (c) => {
    const capabilities = c['capabilities'];
    if (typeof capabilities !== 'object' || capabilities === null) return 'capabilities must be an object';
    const fields = capabilities as Record<string, unknown>;
    if (!EQ_BAND_COUNTS.some((count) => count === fields['eqBands'])) return 'capabilities.eqBands must be 3 or 4';
    return typeof fields['effects'] === 'boolean' ? null : 'capabilities.effects must be true or false';
  },
  'mixer.setEffect': (c) => (isEffectType(c['effect']) ? null : `effect must be ${EFFECT_TYPES_TEXT}`),
  'mixer.setEffectBeats': (c) => (isEffectBeats(c['beats']) ? null : `beats must be one of ${EFFECT_BEATS.join(', ')}`),
  'mixer.setEffectTarget': (c) => (isEffectTarget(c['target']) ? null : 'target must be "left", "right" or "master"'),
  'mixer.setEffectLevel': level('level'),
  'mixer.setEffectOn': flag('enabled'),
  'mixer.setMasterLevel': level('level'),
  'mixer.setCue': onChannel(flag('enabled')),
  'mixer.setCueMix': knob('value'),
  'mixer.setSplitCue': flag('enabled'),
  'mixer.setRoom': (c) => validateRoomSettings(c['room']),
};

export const isMixerCommandType = (type: string): type is MixerCommandType => Object.hasOwn(MIXER_FIELD_CHECKS, type);

/** Checks a Mixer command's fields at runtime. Returns why it is invalid, or null. */
export function validateMixerCommand(command: Record<string, unknown> & { type: MixerCommandType }): string | null {
  return MIXER_FIELD_CHECKS[command.type](command);
}

export interface ChannelState {
  fader: number;
  trim: number;
  /** One knob value per EQ band, lowest band first. */
  eq: number[];
  filter: number;
  /** The cue button. */
  cue: boolean;
}

export interface MixerState {
  eqBands: EqBandCount;
  channels: Record<DeckId, ChannelState>;
  crossfader: number;
  crossfaderCurve: CrossfaderCurve;
  /** The curve-shape knob's setting, or null while the named curve is in use. */
  crossfaderShape: number | null;
  /** Whether the Mixer Model has an effects section. */
  effectsAvailable: boolean;
  effects: EffectsState;
  masterLevel: number;
  cueMix: number;
  splitCue: boolean;
  room: RoomSettings;
}

/**
 * A fresh Mixer: faders up, every knob at its centre, the crossfader in the
 * middle on the blend curve, and the master at unity, so both Decks are heard.
 * Nothing is cued, so the headphones hear the master. The room is dry until
 * a Venue sets one.
 */
export function createMixerState(eqBands: EqBandCount = 3): MixerState {
  const channel = (): ChannelState => ({ fader: 1, trim: 0, eq: EQ_LAYOUTS[eqBands].bands.map(() => 0), filter: 0, cue: false });
  return {
    eqBands,
    channels: { left: channel(), right: channel() },
    crossfader: 0,
    crossfaderCurve: 'blend',
    crossfaderShape: null,
    effectsAvailable: true,
    effects: { ...DEFAULT_EFFECTS },
    masterLevel: 1,
    cueMix: 0,
    splitCue: false,
    room: DRY_ROOM,
  };
}

/**
 * Applies a valid Mixer command. Returns the new state, or why the command
 * can't apply to this Mixer (an EQ band it doesn't have).
 */
export function applyMixerCommand(state: MixerState, command: MixerCommand): { state: MixerState } | { reason: string } {
  const withChannel = (deck: DeckId, change: Partial<ChannelState>): { state: MixerState } => ({
    state: { ...state, channels: { ...state.channels, [deck]: { ...state.channels[deck], ...change } } },
  });
  const withEffects = (change: Partial<EffectsState>): { state: MixerState } => ({ state: { ...state, effects: { ...state.effects, ...change } } });
  if (EFFECT_COMMANDS.has(command.type) && !state.effectsAvailable) return { reason: 'This Mixer Model has no effects section' };
  switch (command.type) {
    case 'mixer.setCapabilities': {
      const { eqBands, effects } = command.capabilities;
      // A different EQ starts flat; the same one keeps its knobs.
      const channels =
        eqBands === state.eqBands
          ? state.channels
          : (Object.fromEntries(DECK_IDS.map((deck) => [deck, { ...state.channels[deck], eq: EQ_LAYOUTS[eqBands].bands.map(() => 0) }])) as Record<DeckId, ChannelState>);
      return { state: { ...state, eqBands, channels, effectsAvailable: effects, effects: effects ? state.effects : { ...state.effects, on: false } } };
    }
    case 'mixer.setCrossfaderShape':
      return { state: { ...state, crossfaderShape: command.shape, crossfaderCurve: command.shape >= 0.5 ? 'cut' : 'blend' } };
    case 'mixer.setEffect':
      return withEffects({ type: command.effect });
    case 'mixer.setEffectBeats':
      return withEffects({ beats: command.beats });
    case 'mixer.setEffectTarget':
      return withEffects({ target: command.target });
    case 'mixer.setEffectLevel':
      return withEffects({ level: command.level });
    case 'mixer.setEffectOn':
      return withEffects({ on: command.enabled });
    case 'mixer.setFader':
      return withChannel(command.deck, { fader: command.position });
    case 'mixer.setTrim':
      return withChannel(command.deck, { trim: command.value });
    case 'mixer.setEq': {
      const { bands } = EQ_LAYOUTS[state.eqBands];
      const index = bands.indexOf(command.band);
      if (index === -1) {
        return { reason: `This Mixer has a ${state.eqBands}-band EQ with no "${command.band}" band; its bands are ${bands.join(', ')}` };
      }
      const eq = [...state.channels[command.deck].eq];
      eq[index] = command.value;
      return withChannel(command.deck, { eq });
    }
    case 'mixer.setFilter':
      return withChannel(command.deck, { filter: command.value });
    case 'mixer.setCrossfader':
      return { state: { ...state, crossfader: command.position } };
    case 'mixer.setCrossfaderCurve':
      return { state: { ...state, crossfaderCurve: command.curve, crossfaderShape: null } };
    case 'mixer.setCue':
      return withChannel(command.deck, { cue: command.enabled });
    case 'mixer.setCueMix':
      return { state: { ...state, cueMix: command.value } };
    case 'mixer.setSplitCue':
      return { state: { ...state, splitCue: command.enabled } };
    case 'mixer.setRoom': {
      const { reverb, decaySeconds, preDelaySeconds, damping } = command.room;
      return { state: { ...state, room: { reverb, decaySeconds, preDelaySeconds, damping } } };
    }
    default:
      return { state: { ...state, masterLevel: command.level } };
  }
}

export interface MixerChannelSnapshot {
  fader: number;
  trim: number;
  /** One knob value per EQ band, in the order of `MixerSnapshot.eqBands`. */
  eq: number[];
  filter: number;
  /**
   * How loud this channel's Deck is on the master bus, as a gain: trim × fader
   * × EQ × crossfader, where the EQ counts as the power average of its band
   * gains. 0 means it can't be heard on the master; the filter and the master
   * level are left out. Clash and Lead Deck detection read this (ADR-0013).
   */
  audibleGain: number;
  /** The cue button: the Channel is in the headphones' cue bus. */
  cue: boolean;
}

/** Peak sample levels (1 is full scale) for each Channel's send to the master bus, and for the master output. */
export interface MixerLevels {
  left: number;
  right: number;
  master: number;
}

export const SILENT_LEVELS: MixerLevels = { left: 0, right: 0, master: 0 };

export interface MixerSnapshot {
  /** The EQ band names this Mixer has, lowest first. */
  eqBands: readonly EqBand[];
  channels: Record<DeckId, MixerChannelSnapshot>;
  /** `shape` is a curve-shape knob's setting (0 smooth to 1 crisp), or null while the named curve is in use. */
  crossfader: { position: number; curve: CrossfaderCurve; shape: number | null };
  /** The effects section. `available` is false on a Mixer Model without one. */
  effects: EffectsState & { available: boolean };
  master: { level: number };
  /** The headphone cue (ADR-0012). It never changes the master. */
  headphones: { cueMix: number; splitCue: boolean };
  /** The Venue's room effect on the way to the speakers (ADR-0035). It never changes the master bus either. */
  room: RoomSettings;
  /** Meter readings from the audio graph; all 0 until audio starts. */
  levels: MixerLevels;
}

export function mixerSnapshot(state: MixerState, levels: MixerLevels = SILENT_LEVELS): MixerSnapshot {
  const crossfader = crossfaderGains(state.crossfader, state.crossfaderCurve, state.crossfaderShape);
  const channel = (deck: DeckId): MixerChannelSnapshot => {
    const { fader, trim, eq, filter, cue } = state.channels[deck];
    return {
      fader,
      trim,
      eq: [...eq],
      filter,
      audibleGain: trimGain(trim) * faderGain(fader) * eqLoudness(eq.map(eqBandGain)) * crossfader[deck],
      cue,
    };
  };
  return {
    eqBands: EQ_LAYOUTS[state.eqBands].bands,
    channels: { left: channel('left'), right: channel('right') },
    crossfader: { position: state.crossfader, curve: state.crossfaderCurve, shape: state.crossfaderShape },
    effects: { ...state.effects, available: state.effectsAvailable },
    master: { level: state.masterLevel },
    headphones: { cueMix: state.cueMix, splitCue: state.splitCue },
    room: { ...state.room },
    levels: { ...levels },
  };
}

/** Everything the audio graph sets for one channel. */
export interface ChannelParams {
  trimGain: number;
  /** One gain per EQ band, lowest first. */
  bandGains: number[];
  lowpassHz: number;
  highpassHz: number;
  /** How much of the Channel goes through the filter (the rest bypasses it). */
  filterWet: number;
  faderGain: number;
  crossfaderGain: number;
  /** How much of the Channel, taken before its fader, goes to the cue bus: 1 when cued, else 0. */
  cueSend: number;
}

/** Everything the audio graph sets, already worked out from the control positions. */
export interface MixerParams {
  eqBands: EqBandCount;
  channels: Record<DeckId, ChannelParams>;
  masterGain: number;
  /** How the cue bus and the master reach the headphone output. */
  headphones: HeadphoneMatrix;
  /** The room effect: dry and wet levels, and the impulse response's shape (null when there's no reverb to build). */
  room: { dryGain: number; wetGain: number; shape: RoomShape | null };
  /** The effects section. */
  effects: EffectParams;
}

/** `effectBpm` is the tempo the effects sync to: the target Deck's BPM, or the louder Deck's for the master. */
export function mixerParams(state: MixerState, sampleRate: number, effectBpm: number | null = null): MixerParams {
  const crossfader = crossfaderGains(state.crossfader, state.crossfaderCurve, state.crossfaderShape);
  const channel = (deck: DeckId): ChannelParams => {
    const { fader, trim, eq, filter } = state.channels[deck];
    const { lowpassHz, highpassHz, wet } = filterSettings(filter, sampleRate);
    return {
      trimGain: trimGain(trim),
      bandGains: eq.map(eqBandGain),
      lowpassHz,
      highpassHz,
      filterWet: wet,
      faderGain: faderGain(fader),
      crossfaderGain: crossfader[deck],
      cueSend: state.channels[deck].cue ? 1 : 0,
    };
  };
  const cueing = DECK_IDS.some((deck) => state.channels[deck].cue);
  return {
    eqBands: state.eqBands,
    channels: { left: channel('left'), right: channel('right') },
    masterGain: faderGain(state.masterLevel),
    headphones: headphoneMatrix({ cueing, cueMix: state.cueMix, splitCue: state.splitCue }),
    room: roomParams(state.room),
    effects: effectParams(state.effects, effectBpm, state.effectsAvailable),
  };
}

/** The room effect's gains, and its shape only when there's reverb to hear. */
export function roomParams(room: RoomSettings): MixerParams['room'] {
  const { dry, wet } = roomGains(room.reverb);
  return { dryGain: dry, wetGain: wet, shape: wet > 0 ? { decaySeconds: room.decaySeconds, preDelaySeconds: room.preDelaySeconds, damping: room.damping } : null };
}
