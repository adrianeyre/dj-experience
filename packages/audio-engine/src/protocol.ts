/**
 * The engine's one typed API (ADR-0010): commands in, events and snapshots out.
 * Every input source (the UI, keyboard, MIDI, tutorial scripts and tests)
 * sends these same commands, so any behaviour can be reproduced in a test.
 */
import { BEAT_JUMP_SIZES, BEAT_LOOP_SIZES } from './analysis/beat-grid.ts';
import { isAuthoredMoment, isMusicMomentKind, type AuthoredMoment, type MusicMoment } from './analysis/moments.ts';
import type { AnalysisStatus, BeatGrid, Waveform } from './analysis/types.ts';
import type { JogMode, JogZone } from './dsp/jog.ts';
import { isTempoRange, TEMPO_RANGES, type TempoRange } from './dsp/rate.ts';
import { isPlatterSpeed, MAX_MOTOR_RAMP_SECONDS, PLATTER_SPEEDS, type PlatterSpeed } from './dsp/turntable.ts';
import { isMixerCommandType, validateMixerCommand, type MixerCommand, type MixerSnapshot } from './mixer/state.ts';
import type { TrackId } from './analysis/track-id.ts';
import type { McShout } from './sampler/mc.ts';
import type { SamplerSound } from './sampler/kits.ts';
import { isSamplerCommandType, validateSamplerCommand, type SamplerCommand, type SamplerId, type SamplerSnapshot } from './sampler/state.ts';
import type { TrackTags } from './tags.ts';

/** The two Decks in the Booth. */
export const DECK_IDS = ['left', 'right'] as const;

export type DeckId = (typeof DECK_IDS)[number];

/** Hot cues per Deck. */
export const HOT_CUE_COUNT = 8;

type DeckCommand<Type extends string, Fields = object> = { type: Type; deck: DeckId } & Fields;

/**
 * What the Deck Model in a Deck's slot can do (ADR-0011). The engine refuses
 * commands for anything it can't, whichever input they come from, so a
 * reverse switch mapped in MIDI does nothing on a model without one.
 */
export interface DeckModelCapabilities {
  /** Reverse playback (PRD §3.2). */
  reverse: boolean;
  /** Slip (PRD §3.2). */
  slip: boolean;
  keyLock: boolean;
  /** `switchable` has a vinyl mode button; `always` is a turntable, whose record always scratches. */
  vinylMode: 'switchable' | 'always';
  /** The platter speeds it can select: 33 alone on a CDJ-style Deck, 33 and 45 on a turntable. */
  platterSpeeds: readonly PlatterSpeed[];
  /** The tempo fader ranges it can select. */
  tempoRanges: readonly TempoRange[];
}

/** Before a Deck Model is set, a Deck can do everything any Deck Model can, so tests and dev tools reach every feature. */
export const ANY_DECK_MODEL: Readonly<DeckModelCapabilities> = {
  reverse: true,
  slip: true,
  keyLock: true,
  vinylMode: 'switchable',
  platterSpeeds: [33, 45],
  tempoRanges: TEMPO_RANGES,
};

export type EngineCommand =
  /** Creates and resumes the AudioContext. Send it from a user gesture ("Start the night"). */
  | { type: 'engine.start' }
  /** Decodes a local audio file and loads it as the Deck's Track. */
  /** `moments` are a bundled Track's authored Music Moments, placed on its Beat Grid in place of detected ones (ADR-0060). */
  | DeckCommand<'deck.load', { file: Blob; fileName: string; moments?: readonly AuthoredMoment[] }>
  /** `motorRampSeconds` is a turntable's start-up time; without it, play is instant, as on a CDJ. */
  | DeckCommand<'deck.play', { motorRampSeconds?: number }>
  /** `motorRampSeconds` is a turntable's brake time; without it, the Deck stops dead. */
  | DeckCommand<'deck.pause', { motorRampSeconds?: number }>
  /** The cue button, pressed or released (CDJ-style). */
  | DeckCommand<'deck.cue', { pressed: boolean }>
  /** Moves the playhead, as a needle drop does. */
  | DeckCommand<'deck.seek', { seconds: number }>
  /** The tempo fader: -1 is slowest, 0 the centre and 1 fastest. */
  | DeckCommand<'deck.setTempo', { fader: number }>
  | DeckCommand<'deck.setTempoRange', { range: TempoRange }>
  /** Pitch bend from -1 (slow down) to 1 (speed up); 0 releases it. */
  | DeckCommand<'deck.pitchBend', { amount: number }>
  | DeckCommand<'deck.setKeyLock', { enabled: boolean }>
  | DeckCommand<'deck.setVinylMode', { enabled: boolean }>
  /** Plays backwards (PRD §3.2). Only on a Deck Model with the `reverse` capability. */
  | DeckCommand<'deck.setReverse', { enabled: boolean }>
  /** Slip mode (PRD §3.2). Only on a Deck Model with the `slip` capability. */
  | DeckCommand<'deck.setSlip', { enabled: boolean }>
  /** A turntable's 33 and 45 buttons. */
  | DeckCommand<'deck.setPlatterSpeed', { speed: PlatterSpeed }>
  /** Sets what the Deck Model in this slot can do. Sent whenever the Booth changes; works before the night starts. */
  | DeckCommand<'deck.setCapabilities', { capabilities: DeckModelCapabilities }>
  /** Jog wheel or platter input, whatever the device. Moves are in revolutions, positive clockwise. */
  | DeckCommand<'deck.jog', { action: 'touch'; zone: JogZone } | { action: 'move'; revolutions: number } | { action: 'release' }>
  | DeckCommand<'deck.loopIn'>
  | DeckCommand<'deck.loopOut'>
  /** Sets a loop by position, for example from a beat-aligned control or a test. */
  | DeckCommand<'deck.setLoop', { startSeconds: number; endSeconds: number }>
  | DeckCommand<'deck.loopExit'>
  | DeckCommand<'deck.reloop'>
  | DeckCommand<'deck.loopHalve'>
  | DeckCommand<'deck.loopDouble'>
  | DeckCommand<'deck.setHotCue', { index: number }>
  | DeckCommand<'deck.triggerHotCue', { index: number }>
  | DeckCommand<'deck.clearHotCue', { index: number }>
  /** Matches this Deck's tempo and beat phase to the other Deck's, once. */
  | DeckCommand<'deck.sync'>
  /** Moves the playhead by a whole number of beats (±1, 2, 4, 8, 16 or 32), keeping the beat phase. */
  | DeckCommand<'deck.beatJump', { beats: number }>
  /** Sets a loop of `beats` beats (1/8 to 32) from the beat at or before the playhead. */
  | DeckCommand<'deck.beatLoop', { beats: number }>
  /** Snaps loop-in and loop-out to the Beat Grid. */
  | DeckCommand<'deck.setQuantize', { enabled: boolean }>
  /** One tap of tap tempo. Four or more taps in a row set the BPM. */
  | DeckCommand<'deck.tapTempo'>
  /** Moves the Beat Grid by `seconds`: negative is earlier. */
  | DeckCommand<'deck.shiftBeatGrid', { seconds: number }>
  /** Puts a downbeat of the Beat Grid at the playhead. */
  | DeckCommand<'deck.setDownbeat'>
  | DeckCommand<'deck.halveBpm'>
  | DeckCommand<'deck.doubleBpm'>
  /** Adds a Drop marker at `seconds`. */
  | DeckCommand<'deck.addDrop', { seconds: number }>
  /** Moves Drop marker `index` (in the snapshot's sorted `drops`) to `seconds`. */
  | DeckCommand<'deck.moveDrop', { index: number; seconds: number }>
  | DeckCommand<'deck.deleteDrop', { index: number }>
  /**
   * Replaces the Track's Music Moments with the player's timeline (#221). Its
   * Drops become the Drop markers, at the positions given; every other moment
   * snaps to its nearest bar line, one a bar. Saved with the analysis, and used
   * in place of authored or detected moments from then on. Needs a Beat Grid.
   */
  | DeckCommand<'deck.setMoments', { moments: readonly MusicMoment[] }>
  /** Forgets the player's edited Music Moments, going back to the authored or detected ones. The Drop markers stay. */
  | DeckCommand<'deck.resetMoments'>
  /** Channel, crossfader and master controls (see `MixerCommand`). */
  | MixerCommand
  /** The sample pads, the Drum Machine and the MC button (see `SamplerCommand`). */
  | SamplerCommand;

export type EngineCommandType = EngineCommand['type'];

export type AudioState = 'suspended' | 'starting' | 'running' | 'interrupted' | 'closed';

/** Why a Track could not be loaded. */
export type TrackLoadError = 'unsupported' | 'corrupt' | 'empty';

export type EngineEvent =
  | { type: 'EngineStarted'; sampleRate: number; baseLatency: number; outputLatency: number }
  | { type: 'AudioStateChanged'; state: AudioState }
  | { type: 'EngineFailed'; message: string }
  | { type: 'CommandRejected'; command: string; reason: string }
  | { type: 'TrackLoading'; deck: DeckId; fileName: string }
  /** `tags` is what the file's tags say (ADR-0021). */
  | { type: 'TrackLoaded'; deck: DeckId; fileName: string; durationSeconds: number; tags?: TrackTags; trackId?: TrackId }
  | { type: 'TrackLoadFailed'; deck: DeckId; fileName: string; error: TrackLoadError; message: string }
  | { type: 'PlaybackStarted'; deck: DeckId; positionSeconds: number }
  | { type: 'PlaybackPaused'; deck: DeckId; positionSeconds: number }
  | { type: 'TrackEnded'; deck: DeckId }
  | { type: 'CueSet'; deck: DeckId; positionSeconds: number }
  | { type: 'CueReturned'; deck: DeckId; positionSeconds: number }
  | { type: 'HotCueSet'; deck: DeckId; index: number; positionSeconds: number }
  | { type: 'HotCueTriggered'; deck: DeckId; index: number; positionSeconds: number }
  | { type: 'HotCueCleared'; deck: DeckId; index: number }
  | { type: 'LoopInSet'; deck: DeckId; positionSeconds: number }
  | { type: 'LoopSet'; deck: DeckId; startSeconds: number; endSeconds: number }
  | { type: 'LoopExited'; deck: DeckId }
  | { type: 'TrackAnalysing'; deck: DeckId }
  /** `cached` is true when the analysis came from the cache by TrackId rather than being worked out again (ADR-0018). */
  | { type: 'TrackAnalysed'; deck: DeckId; beatGrid: BeatGrid | null; drops: readonly number[]; cached?: boolean }
  | { type: 'TrackAnalysisFailed'; deck: DeckId; message: string }
  /** The Beat Grid changed by tap tempo or a correction. */
  | { type: 'BeatGridChanged'; deck: DeckId; beatGrid: BeatGrid }
  | { type: 'DropsChanged'; deck: DeckId; drops: readonly number[] }
  /** The player edited the Deck's Music Moments, or went back to the Track's own (#221). `edited` is true while the player's are used. */
  | { type: 'MomentsChanged'; deck: DeckId; moments: readonly MusicMoment[]; edited: boolean }
  /** The Deck's playhead played forward through Drop marker `index`. Only a Drop on the Lead Deck lands (ADR-0027). */
  | { type: 'DropCrossed'; deck: DeckId; index: number; seconds: number }
  | { type: 'DeckSynced'; deck: DeckId; to: DeckId; bpm: number }
  | { type: 'BeatJumped'; deck: DeckId; beats: number }
  /**
   * A Sample Pad played: `pad` is its sound. Its moment (a riser's peak) lands `landsInBeats` beats from now; it lasts `seconds`.
   * `sampler` is the Sampler Model's unit it was played on; the HUD Sampler's pads have none. The Step Sequencer and Drum Machine send none.
   */
  | { type: 'SamplePadTriggered'; pad: SamplerSound; sampler?: SamplerId; landsInBeats: number; seconds: number; sample?: string }
  /** The MC shouted to the crowd. */
  | { type: 'McShouted'; shout: McShout }
  /** A sampler setting changed: a level, the Drum Machine's pattern or a unit's kit, sync, steps or transport. `sampler` is the unit, if it was one. */
  | { type: 'SamplerChanged'; sampler?: SamplerId }
  /** The player's own sample couldn't be put on a unit's pad (#184); the pad keeps playing what it played before. */
  | { type: 'SampleLoadFailed'; sampler: SamplerId; pad: number; fileName: string; message: string }
  | { type: 'KeyLockAvailable'; deck: DeckId }
  | { type: 'KeyLockUnavailable'; deck: DeckId; message: string };

export type EngineEventType = EngineEvent['type'];
export interface TrackInfo {
  fileName: string;
  durationSeconds: number;
  /** What the file's tags say (ADR-0021). The engine always fills it in; test doubles and older recordings may leave it out. */
  tags?: TrackTags;
  /** The SHA-256 of the file's bytes (ADR-0018). Missing when the browser couldn't hash it (Web Crypto needs a secure page). */
  trackId?: TrackId;
}

export interface DeckSnapshot {
  track: TrackInfo | null;
  /** The name of a file being decoded, if any. */
  loading: string | null;
  playing: boolean;
  /** The playhead position, estimated for the snapshot's `contextTime` (ADR-0003). */
  positionSeconds: number;
  /** The effective playback rate: seconds of Track per second, negative when backwards. */
  rate: number;
  tempo: {
    fader: number;
    range: TempoRange;
    /** The rate the tempo fader asks for, before bend, nudge and scratching. */
    rate: number;
  };
  pitchBend: number;
  /** The platter speed: 33 or 45 (a turntable's buttons). */
  platterSpeed: PlatterSpeed;
  /** The platter motor's rate: what the platter turns at under a held record. It ramps on start-up and brake, and is negative in reverse. */
  motorRate: number;
  reverse: boolean;
  slip: {
    enabled: boolean;
    /** Where the silent slip playhead is while slip covers a scratch, loop or reverse; null otherwise. */
    positionSeconds: number | null;
  };
  /** What the Deck Model in this slot can do. */
  capabilities: DeckModelCapabilities;
  keyLock: {
    enabled: boolean;
    /** True while the stretched signal is heard (on, and not bypassed). */
    active: boolean;
    /** Signalsmith Stretch has loaded in the playhead worklet. */
    available: boolean;
  };
  vinylMode: boolean;
  /** What the jog is doing right now, or null when untouched. */
  jog: JogMode | null;
  cueSeconds: number;
  /** One entry per hot cue: its position, or null when empty. */
  hotCues: (number | null)[];
  loop: { startSeconds: number; endSeconds: number | null; active: boolean } | null;
  /** Where the Track's analysis has got to. */
  analysis: AnalysisStatus;
  /** The Track's Beat Grid, once analysed or tapped. */
  beatGrid: BeatGrid | null;
  /** The BPM playing now: the Beat Grid's BPM at the tempo fader's rate. */
  bpm: number | null;
  /** Drop marker positions in seconds, sorted. */
  drops: readonly number[];
  /**
   * The Track's Music Moments (ADR-0060), sorted, each on a bar line of the Beat
   * Grid; its Drops are the Drop markers. Empty without a Beat Grid.
   */
  moments: readonly MusicMoment[];
  /** True when the moments are the player's own edits (#221), saved with the Track in the Library. */
  momentsEdited: boolean;
  /** Waveform summaries for the Deck screens, once analysed. The same object until the Track changes. */
  waveform: Waveform | null;
  /** Loop-in and loop-out snap to the Beat Grid. */
  quantize: boolean;
  /** Taps so far in the current tap tempo run. */
  tapCount: number;
}

export interface EngineSnapshot {
  audio: AudioState;
  /** The AudioContext time the snapshot is true at, or 0 before the engine starts. */
  contextTime: number;
  sampleRate: number | null;
  /** Seconds between the playhead rendering audio and it reaching the speakers, as the browser reports it. */
  outputLatency: number | null;
  baseLatency: number | null;
  decks: Record<DeckId, DeckSnapshot>;
  mixer: MixerSnapshot;
  /** The sample pads, the Drum Machine and the MC. */
  sampler: SamplerSnapshot;
}

export type CommandValidation = { ok: true; command: EngineCommand } | { ok: false; reason: string };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isDeckId = (value: unknown): value is DeckId => DECK_IDS.some((deck) => deck === value);
const isHotCueIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < HOT_CUE_COUNT;
const isInRange = (value: unknown, min: number, max: number): value is number => isFiniteNumber(value) && value >= min && value <= max;
const isIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isPosition = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;
const motorRamp = (c: Record<string, unknown>) =>
  c['motorRampSeconds'] === undefined || isInRange(c['motorRampSeconds'], 0, MAX_MOTOR_RAMP_SECONDS) ? null : `motorRampSeconds must be from 0 to ${MAX_MOTOR_RAMP_SECONDS}`;

function checkCapabilities(value: unknown): string | null {
  if (!isObject(value)) return 'capabilities must be an object';
  for (const flag of ['reverse', 'slip', 'keyLock'] as const) if (typeof value[flag] !== 'boolean') return `capabilities.${flag} must be true or false`;
  if (value['vinylMode'] !== 'switchable' && value['vinylMode'] !== 'always') return 'capabilities.vinylMode must be "switchable" or "always"';
  const speeds = value['platterSpeeds'];
  if (!Array.isArray(speeds) || speeds.length === 0 || !speeds.every(isPlatterSpeed)) return `capabilities.platterSpeeds must list some of ${PLATTER_SPEEDS.join(', ')}`;
  const ranges = value['tempoRanges'];
  if (!Array.isArray(ranges) || ranges.length === 0 || !ranges.every(isTempoRange)) return `capabilities.tempoRanges must list some of ${TEMPO_RANGES.join(', ')}`;
  return null;
}

const DECK_FIELD_CHECKS: Record<Exclude<EngineCommandType, 'engine.start' | MixerCommand['type'] | SamplerCommand['type']>, (command: Record<string, unknown>) => string | null> = {
  'deck.load': (c) =>
    typeof Blob !== 'undefined' && c['file'] instanceof Blob
      ? typeof c['fileName'] !== 'string'
        ? 'fileName must be a string'
        : c['moments'] !== undefined && !(Array.isArray(c['moments']) && c['moments'].every(isAuthoredMoment))
          ? 'moments must list Music Moments, each a kind and a whole bar'
          : null
      : 'file must be a Blob or File',
  'deck.play': motorRamp,
  'deck.pause': motorRamp,
  'deck.cue': (c) => (typeof c['pressed'] === 'boolean' ? null : 'pressed must be true or false'),
  'deck.seek': (c) => (isFiniteNumber(c['seconds']) && c['seconds'] >= 0 ? null : 'seconds must be a number of seconds from the start'),
  'deck.setTempo': (c) => (isInRange(c['fader'], -1, 1) ? null : 'fader must be between -1 and 1'),
  'deck.setTempoRange': (c) => (isTempoRange(c['range']) ? null : `range must be ${TEMPO_RANGES.slice(0, -1).join(', ')} or "wide"`),
  'deck.pitchBend': (c) => (isInRange(c['amount'], -1, 1) ? null : 'amount must be between -1 and 1'),
  'deck.setKeyLock': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'deck.setVinylMode': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'deck.setReverse': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'deck.setSlip': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'deck.setPlatterSpeed': (c) => (isPlatterSpeed(c['speed']) ? null : 'speed must be 33 or 45'),
  'deck.setCapabilities': (c) => checkCapabilities(c['capabilities']),
  'deck.jog': (c) => {
    switch (c['action']) {
      case 'touch':
        return c['zone'] === 'top' || c['zone'] === 'edge' ? null : 'zone must be "top" or "edge"';
      case 'move':
        return isFiniteNumber(c['revolutions']) ? null : 'revolutions must be a number';
      case 'release':
        return null;
      default:
        return 'action must be "touch", "move" or "release"';
    }
  },
  'deck.loopIn': () => null,
  'deck.loopOut': () => null,
  'deck.setLoop': (c) =>
    isFiniteNumber(c['startSeconds']) && isFiniteNumber(c['endSeconds']) && c['startSeconds'] >= 0 && c['endSeconds'] > c['startSeconds']
      ? null
      : 'startSeconds and endSeconds must be positions with the end after the start',
  'deck.loopExit': () => null,
  'deck.reloop': () => null,
  'deck.loopHalve': () => null,
  'deck.loopDouble': () => null,
  'deck.setHotCue': (c) => (isHotCueIndex(c['index']) ? null : `index must be a whole number from 0 to ${HOT_CUE_COUNT - 1}`),
  'deck.triggerHotCue': (c) => (isHotCueIndex(c['index']) ? null : `index must be a whole number from 0 to ${HOT_CUE_COUNT - 1}`),
  'deck.clearHotCue': (c) => (isHotCueIndex(c['index']) ? null : `index must be a whole number from 0 to ${HOT_CUE_COUNT - 1}`),
  'deck.sync': () => null,
  'deck.beatJump': (c) =>
    BEAT_JUMP_SIZES.some((size) => size === c['beats'] || -size === c['beats']) ? null : `beats must be ±${BEAT_JUMP_SIZES.join(', ±')}`,
  'deck.beatLoop': (c) => (BEAT_LOOP_SIZES.some((size) => size === c['beats']) ? null : `beats must be one of ${BEAT_LOOP_SIZES.join(', ')}`),
  'deck.setQuantize': (c) => (typeof c['enabled'] === 'boolean' ? null : 'enabled must be true or false'),
  'deck.tapTempo': () => null,
  'deck.shiftBeatGrid': (c) => (isInRange(c['seconds'], -1, 1) && c['seconds'] !== 0 ? null : 'seconds must be a non-zero number from -1 to 1'),
  'deck.setDownbeat': () => null,
  'deck.halveBpm': () => null,
  'deck.doubleBpm': () => null,
  'deck.addDrop': (c) => (isPosition(c['seconds']) ? null : 'seconds must be a number of seconds from the start'),
  'deck.moveDrop': (c) =>
    isIndex(c['index']) ? (isPosition(c['seconds']) ? null : 'seconds must be a number of seconds from the start') : 'index must be a whole number from 0',
  'deck.deleteDrop': (c) => (isIndex(c['index']) ? null : 'index must be a whole number from 0'),
  'deck.setMoments': (c) =>
    Array.isArray(c['moments']) && c['moments'].every((moment: unknown) => isObject(moment) && isMusicMomentKind(moment['kind']) && isPosition(moment['seconds']))
      ? null
      : 'moments must list Music Moments, each a kind and a number of seconds from the start',
  'deck.resetMoments': () => null,
};

/**
 * Checks a command at runtime. The types already stop unknown commands at
 * compile time; this catches bad values from untyped sources such as MIDI
 * mappings or tutorial scripts.
 */
export function validateCommand(input: unknown): CommandValidation {
  if (!isObject(input) || typeof input['type'] !== 'string') return { ok: false, reason: 'A command must be an object with a type' };
  const type = input['type'];
  if (type === 'engine.start') return { ok: true, command: input as EngineCommand };
  if (isMixerCommandType(type)) {
    const problem = validateMixerCommand({ ...input, type });
    return problem ? { ok: false, reason: problem } : { ok: true, command: input as EngineCommand };
  }
  if (isSamplerCommandType(type)) {
    const problem = validateSamplerCommand({ ...input, type });
    return problem ? { ok: false, reason: problem } : { ok: true, command: input as EngineCommand };
  }
  if (!Object.hasOwn(DECK_FIELD_CHECKS, type)) return { ok: false, reason: `Unknown command "${type}"` };
  if (!isDeckId(input['deck'])) return { ok: false, reason: 'deck must be "left" or "right"' };
  const problem = DECK_FIELD_CHECKS[type as keyof typeof DECK_FIELD_CHECKS](input);
  return problem ? { ok: false, reason: problem } : { ok: true, command: input as EngineCommand };
}
