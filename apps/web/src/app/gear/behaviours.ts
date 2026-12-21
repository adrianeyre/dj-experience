/**
 * What gear controls do (ADR-0011). Each shared behaviour turns a control's
 * input into engine commands and reads the value it shows from the engine
 * snapshot (ADR-0010), so the 3D controls keep no audio state of their own.
 *
 * Manifests refer to these by name. The rare control that doesn't fit uses
 * the escape hatch: a named custom behaviour registered in code with
 * `registerCustomBehaviour()`, never a fork of the shared components.
 */
import {
  DECK_IDS,
  EFFECT_BEATS,
  EFFECT_TYPES_TEXT,
  EQ_LAYOUTS,
  isEffectTarget,
  isEffectType,
  isPlatterSpeed,
  KIT_PADS,
  MAX_MOTOR_RAMP_SECONDS,
  ROLL_DIVISIONS,
  UNIT_EFFECT_BEATS,
  UNIT_EFFECT_TYPES,
  type RollDivision,
  needleDropSeconds,
  needleRadius,
  onRecord,
  SAMPLER_KIT_NAMES,
  SAMPLER_SYNC_SOURCES,
  SEQUENCER_STEPS,
  TEMPO_RANGES,
  tempoRangeFraction,
  type DeckId,
  type EffectType,
  type EngineSnapshot,
  type Engine,
  type EqBand,
  type JogMode,
  type JogZone,
  type SamplerId,
  type SamplerUnitSnapshot,
  type TempoRange,
} from '@dj-experience/audio-engine';
import { BEAT_JUMP_SIZES, SECONDS_PER_REVOLUTION } from '@dj-experience/audio-engine';
import { platterSpeeds, type BehaviourCatalogue, type BehaviourSpec, type ControlType, type DeckModelManifest, type GearManifest, type MixerModelManifest } from './manifest.ts';
import type { BoothUi } from './booth-ui.ts';

export type Params = Record<string, string | number>;

/** Everything a behaviour needs to act: the engine, the Deck or sampler slot the model sits in, its parameters and the Booth's UI state. */
export interface BehaviourContext {
  engine: Engine;
  /** The Deck slot holding the Deck Model; null on a Mixer or Sampler Model. */
  deck: DeckId | null;
  /** The engine unit a Sampler Model in a sampler slot plays (ADR-0056); absent or null on other models. */
  sampler?: SamplerId | null;
  params: Params;
  model: GearManifest;
  ui: BoothUi;
}

export interface ContinuousBehaviour {
  kind: 'continuous';
  read(snapshot: EngineSnapshot, context: BehaviourContext): number;
  write(value: number, context: BehaviourContext): void;
}

export interface ButtonBehaviour {
  kind: 'button';
  /** Whether the button is lit. */
  lit(snapshot: EngineSnapshot, context: BehaviourContext): boolean;
  /** `shift` is held for a button's second function, such as clearing a hot cue. */
  press(context: BehaviourContext, modifiers: { shift: boolean }): void;
  release?(context: BehaviourContext): void;
}

export interface JogBehaviour {
  kind: 'jog';
  /** How far the platter has turned, in revolutions, so it spins with the Track. */
  turns(snapshot: EngineSnapshot, context: BehaviourContext): number;
  /** How fast the platter's motor turns it, in revolutions a second: it keeps turning under a held record, and ramps on start-up and brake. */
  motor(snapshot: EngineSnapshot, context: BehaviourContext): number;
  mode(snapshot: EngineSnapshot, context: BehaviourContext): JogMode | null;
  vinylMode(snapshot: EngineSnapshot, context: BehaviourContext): boolean;
  touch(zone: JogZone, context: BehaviourContext): void;
  move(revolutions: number, context: BehaviourContext): void;
  release(context: BehaviourContext): void;
}

/**
 * A turntable's tonearm. Positions are fractions of the record's radius,
 * measured from the spindle.
 */
export interface TonearmBehaviour {
  kind: 'tonearm';
  /** Where the stylus sits on the record now, following playback; null with no Track loaded, when the arm rests. */
  needle(snapshot: EngineSnapshot, context: BehaviourContext): number | null;
  /** Drops the needle at `radius`: sets the playback position if it lands on the record. Returns whether it did. */
  drop(radius: number, context: BehaviourContext): boolean;
}

export type Behaviour = ContinuousBehaviour | ButtonBehaviour | JogBehaviour | TonearmBehaviour;

export interface BehaviourDefinition extends BehaviourSpec {
  behaviour: Behaviour;
}

const deckOf = (context: BehaviourContext): DeckId => {
  if (!context.deck) throw new Error('A Deck behaviour needs a Deck slot');
  return context.deck;
};
const channelOf = (context: BehaviourContext): DeckId => context.params['channel'] as DeckId;
/** Whether a unit's running Step Sequencer is playing this pad on the step it's on now. */
export const sequencerPlaysPad = (unit: Pick<SamplerUnitSnapshot, 'playing' | 'step' | 'steps'>, pad: number): boolean =>
  unit.playing && unit.step !== null && unit.steps[pad]?.[unit.step] === 'x';

/**
 * The touch strip's zones (#182, ADR-0057): a strip's value is 0 when nothing
 * touches it, else where the finger is, from just above 0 to 1. It's split
 * into one zone per Pad Roll division, slowest nearest the player's hand.
 */
export function rollDivisionAt(value: number): RollDivision | null {
  if (!(value > 0)) return null;
  return ROLL_DIVISIONS[Math.min(ROLL_DIVISIONS.length - 1, Math.floor(value * ROLL_DIVISIONS.length))]!;
}

/** The middle of a division's zone on the strip, which it shows while that roll plays. */
export const rollZoneCentre = (division: RollDivision): number => (ROLL_DIVISIONS.indexOf(division) + 0.5) / ROLL_DIVISIONS.length;

const samplerOf = (context: BehaviourContext): SamplerId => {
  if (!context.sampler) throw new Error('A Sampler behaviour needs a sampler slot');
  return context.sampler;
};
const checkIndex = (name: string, count: number) => (params: Params) =>
  Number.isInteger(params[name]) && (params[name] as number) >= 0 && (params[name] as number) < count ? [] : [`${name} must be a whole number from 0 to ${count - 1}`];
/** A choice turned on a knob with detents, as an index into its list. */
const choiceIndex = (value: number, count: number) => Math.min(count - 1, Math.max(0, Math.round(value)));
const isDeckModel = (model: GearManifest): model is DeckModelManifest => model.kind === 'deck';
const isMixerModel = (model: GearManifest): model is MixerModelManifest => model.kind === 'mixer';

const needsDeckFlag =
  (flag: 'keyLock' | 'vinylMode' | 'sync' | 'beatJump' | 'quantize' | 'reverse' | 'slip') =>
  (model: GearManifest): string | null =>
    isDeckModel(model) && !model.capabilities[flag] ? `needs the "${flag}" capability, which this model doesn't have` : null;

const needsMixerFlag =
  (flag: 'filter' | 'headphoneCue' | 'effects') =>
  (model: GearManifest): string | null =>
    isMixerModel(model) && !model.capabilities[flag] ? `needs the "${flag}" capability, which this model doesn't have` : null;

const checkChannel = (params: Params): string[] => (DECK_IDS.some((deck) => deck === params['channel']) ? [] : ['channel must be "left" or "right"']);

const needsVinyl = (model: GearManifest): string | null => (isDeckModel(model) && model.style !== 'vinyl' ? 'belongs on a vinyl Deck Model (a turntable)' : null);

const checkRamp = (name: string) => (params: Params) => {
  const value = params[name];
  return value === undefined || (typeof value === 'number' && value >= 0 && value <= MAX_MOTOR_RAMP_SECONDS) ? [] : [`${name} must be from 0 to ${MAX_MOTOR_RAMP_SECONDS} seconds`];
};

/** Cycles the effects section's beat selector one step either way, stopping at each end. */
function nextBeats(current: number, direction: number): (typeof EFFECT_BEATS)[number] {
  const index = EFFECT_BEATS.findIndex((beats) => beats === current);
  return EFFECT_BEATS[Math.min(EFFECT_BEATS.length - 1, Math.max(0, (index === -1 ? 3 : index) + direction))]!;
}

const BUTTON: readonly ControlType[] = ['button'];
const CONTINUOUS: readonly ControlType[] = ['knob', 'fader'];
const STRIP: readonly ControlType[] = ['strip'];

/** A button that sends one Deck command when pressed. */
function deckTrigger(send: (context: BehaviourContext) => void, lit: (snapshot: EngineSnapshot, deck: DeckId) => boolean = () => false): ButtonBehaviour {
  return { kind: 'button', lit: (snapshot, context) => lit(snapshot, deckOf(context)), press: (context) => send(context) };
}


const definitions: Record<string, BehaviourDefinition> = {
  // ---- Deck Models ----
  'deck.load': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: deckTrigger((context) => context.ui.requestLoad(deckOf(context))),
  },
  'deck.playPause': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        const playing = context.engine.getSnapshot().decks[deck].playing;
        context.engine.send({ type: playing ? 'deck.pause' : 'deck.play', deck });
      },
      (snapshot, deck) => snapshot.decks[deck].playing,
    ),
  },
  'deck.cue': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => {
        const deck = snapshot.decks[deckOf(context)];
        return deck.track !== null && !deck.playing && Math.abs(deck.positionSeconds - deck.cueSeconds) < 0.05;
      },
      press: (context) => context.engine.send({ type: 'deck.cue', deck: deckOf(context), pressed: true }),
      release: (context) => context.engine.send({ type: 'deck.cue', deck: deckOf(context), pressed: false }),
    },
  },
  'deck.hotCue': {
    kind: 'deck',
    controlTypes: BUTTON,
    checkParams: (params, model) => {
      const index = params['index'];
      const count = isDeckModel(model) ? model.capabilities.hotCues : 0;
      return Number.isInteger(index) && (index as number) >= 0 && (index as number) < count ? [] : [`index must be a hot cue from 0 to ${count - 1}`];
    },
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => (snapshot.decks[deckOf(context)].hotCues[context.params['index'] as number] ?? null) !== null,
      press: (context, { shift }) => {
        const deck = deckOf(context);
        const index = context.params['index'] as number;
        const set = (context.engine.getSnapshot().decks[deck].hotCues[index] ?? null) !== null;
        // Shift-click clears a hot cue; a click sets an empty one or jumps to a set one.
        if (shift) context.engine.send({ type: 'deck.clearHotCue', deck, index });
        else context.engine.send({ type: set ? 'deck.triggerHotCue' : 'deck.setHotCue', deck, index });
      },
    },
  },
  'deck.loopIn': { kind: 'deck', controlTypes: BUTTON, behaviour: deckTrigger((context) => context.engine.send({ type: 'deck.loopIn', deck: deckOf(context) })) },
  'deck.loopOut': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: deckTrigger(
      (context) => context.engine.send({ type: 'deck.loopOut', deck: deckOf(context) }),
      (snapshot, deck) => snapshot.decks[deck].loop?.active ?? false,
    ),
  },
  'deck.reloopExit': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        const active = context.engine.getSnapshot().decks[deck].loop?.active ?? false;
        context.engine.send({ type: active ? 'deck.loopExit' : 'deck.reloop', deck });
      },
      (snapshot, deck) => snapshot.decks[deck].loop?.active ?? false,
    ),
  },
  'deck.loopHalve': { kind: 'deck', controlTypes: BUTTON, behaviour: deckTrigger((context) => context.engine.send({ type: 'deck.loopHalve', deck: deckOf(context) })) },
  'deck.loopDouble': { kind: 'deck', controlTypes: BUTTON, behaviour: deckTrigger((context) => context.engine.send({ type: 'deck.loopDouble', deck: deckOf(context) })) },
  'deck.beatJump': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('beatJump'),
    checkParams: (params) => (params['direction'] === 1 || params['direction'] === -1 ? [] : ['direction must be 1 (forward) or -1 (back)']),
    behaviour: deckTrigger((context) => {
      const deck = deckOf(context);
      context.engine.send({ type: 'deck.beatJump', deck, beats: (context.params['direction'] as number) * context.ui.beatJumpSize(deck) });
    }),
  },
  'deck.sync': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('sync'),
    behaviour: deckTrigger((context) => context.engine.send({ type: 'deck.sync', deck: deckOf(context) })),
  },
  'deck.quantize': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('quantize'),
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        context.engine.send({ type: 'deck.setQuantize', deck, enabled: !context.engine.getSnapshot().decks[deck].quantize });
      },
      (snapshot, deck) => snapshot.decks[deck].quantize,
    ),
  },
  'deck.tempo': {
    kind: 'deck',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.decks[deckOf(context)].tempo.fader,
      write: (fader, context) => context.engine.send({ type: 'deck.setTempo', deck: deckOf(context), fader }),
    },
  },
  'deck.tempoRange': {
    kind: 'deck',
    controlTypes: BUTTON,
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        const ranges: readonly TempoRange[] = isDeckModel(context.model) ? context.model.capabilities.tempoRanges : TEMPO_RANGES;
        const current = context.engine.getSnapshot().decks[deck].tempo.range;
        const next = ranges[(ranges.indexOf(current) + 1) % ranges.length]!;
        context.engine.send({ type: 'deck.setTempoRange', deck, range: next });
      },
      // Lit on the model's widest range.
      (snapshot, deck) => {
        const ranges = snapshot.decks[deck].capabilities.tempoRanges;
        const widest = ranges.reduce((wide, range) => (tempoRangeFraction(range) > tempoRangeFraction(wide) ? range : wide), ranges[0] ?? 'wide');
        return snapshot.decks[deck].tempo.range === widest;
      },
    ),
  },
  'deck.tempoReset': {
    kind: 'deck',
    controlTypes: BUTTON,
    // A turntable's pitch reset: the fader's position no longer matters until it's moved.
    behaviour: deckTrigger(
      (context) => context.engine.send({ type: 'deck.setTempo', deck: deckOf(context), fader: 0 }),
      (snapshot, deck) => snapshot.decks[deck].tempo.fader === 0,
    ),
  },
  'deck.startStop': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsVinyl,
    checkParams: (params) => [...checkRamp('startSeconds')(params), ...checkRamp('brakeSeconds')(params)],
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        const playing = context.engine.getSnapshot().decks[deck].playing;
        const ramp = Number(context.params[playing ? 'brakeSeconds' : 'startSeconds'] ?? 0);
        context.engine.send({ type: playing ? 'deck.pause' : 'deck.play', deck, motorRampSeconds: ramp });
      },
      (snapshot, deck) => snapshot.decks[deck].playing,
    ),
  },
  'deck.platterSpeed': {
    kind: 'deck',
    controlTypes: BUTTON,
    checkParams: (params, model) => {
      const speed = params['speed'];
      if (!isPlatterSpeed(speed)) return ['speed must be 33 or 45'];
      return isDeckModel(model) && !platterSpeeds(model).includes(speed) ? [`speed ${speed} is not one of this model's platterSpeeds`] : [];
    },
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.decks[deckOf(context)].platterSpeed === context.params['speed'],
      press: (context) => context.engine.send({ type: 'deck.setPlatterSpeed', deck: deckOf(context), speed: context.params['speed'] as 33 | 45 }),
    },
  },
  'deck.reverse': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('reverse'),
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        context.engine.send({ type: 'deck.setReverse', deck, enabled: !context.engine.getSnapshot().decks[deck].reverse });
      },
      (snapshot, deck) => snapshot.decks[deck].reverse,
    ),
  },
  'deck.slip': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('slip'),
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        context.engine.send({ type: 'deck.setSlip', deck, enabled: !context.engine.getSnapshot().decks[deck].slip.enabled });
      },
      (snapshot, deck) => snapshot.decks[deck].slip.enabled,
    ),
  },
  'deck.needleDrop': {
    kind: 'deck',
    controlTypes: ['tonearm'],
    requires: needsVinyl,
    behaviour: {
      kind: 'tonearm',
      needle: (snapshot, context) => {
        const deck = snapshot.decks[deckOf(context)];
        return deck.track ? needleRadius(deck.positionSeconds, deck.track.durationSeconds) : null;
      },
      drop: (radius, context) => {
        const deck = deckOf(context);
        const track = context.engine.getSnapshot().decks[deck].track;
        if (!track || !onRecord(radius)) return false;
        context.engine.send({ type: 'deck.seek', deck, seconds: needleDropSeconds(radius, track.durationSeconds) });
        return true;
      },
    },
  },
  'deck.keyLock': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('keyLock'),
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        context.engine.send({ type: 'deck.setKeyLock', deck, enabled: !context.engine.getSnapshot().decks[deck].keyLock.enabled });
      },
      (snapshot, deck) => snapshot.decks[deck].keyLock.enabled,
    ),
  },
  'deck.vinylMode': {
    kind: 'deck',
    controlTypes: BUTTON,
    requires: needsDeckFlag('vinylMode'),
    behaviour: deckTrigger(
      (context) => {
        const deck = deckOf(context);
        context.engine.send({ type: 'deck.setVinylMode', deck, enabled: !context.engine.getSnapshot().decks[deck].vinylMode });
      },
      (snapshot, deck) => snapshot.decks[deck].vinylMode,
    ),
  },
  'deck.jog': {
    kind: 'deck',
    controlTypes: ['jog'],
    behaviour: {
      kind: 'jog',
      turns: (snapshot, context) => snapshot.decks[deckOf(context)].positionSeconds / SECONDS_PER_REVOLUTION,
      motor: (snapshot, context) => snapshot.decks[deckOf(context)].motorRate / SECONDS_PER_REVOLUTION,
      mode: (snapshot, context) => snapshot.decks[deckOf(context)].jog,
      vinylMode: (snapshot, context) => snapshot.decks[deckOf(context)].vinylMode,
      touch: (zone, context) => context.engine.send({ type: 'deck.jog', deck: deckOf(context), action: 'touch', zone }),
      move: (revolutions, context) => context.engine.send({ type: 'deck.jog', deck: deckOf(context), action: 'move', revolutions }),
      release: (context) => context.engine.send({ type: 'deck.jog', deck: deckOf(context), action: 'release' }),
    },
  },

  // ---- Mixer Models ----
  'mixer.trim': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    checkParams: checkChannel,
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.mixer.channels[channelOf(context)].trim,
      write: (value, context) => context.engine.send({ type: 'mixer.setTrim', deck: channelOf(context), value }),
    },
  },
  'mixer.eq': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    checkParams: (params, model) => {
      const bands = isMixerModel(model) ? EQ_LAYOUTS[model.capabilities.eqBands].bands : [];
      return [...checkChannel(params), ...(bands.some((band) => band === params['band']) ? [] : [`band must be one of this Mixer's bands: ${bands.join(', ')}`])];
    },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => {
        const index = snapshot.mixer.eqBands.indexOf(context.params['band'] as EqBand);
        return snapshot.mixer.channels[channelOf(context)].eq[index] ?? 0;
      },
      write: (value, context) => context.engine.send({ type: 'mixer.setEq', deck: channelOf(context), band: context.params['band'] as EqBand, value }),
    },
  },
  'mixer.filter': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    checkParams: checkChannel,
    requires: needsMixerFlag('filter'),
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.mixer.channels[channelOf(context)].filter,
      write: (value, context) => context.engine.send({ type: 'mixer.setFilter', deck: channelOf(context), value }),
    },
  },
  'mixer.fader': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    checkParams: checkChannel,
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.mixer.channels[channelOf(context)].fader,
      write: (position, context) => context.engine.send({ type: 'mixer.setFader', deck: channelOf(context), position }),
    },
  },
  'mixer.cue': {
    kind: 'mixer',
    controlTypes: BUTTON,
    checkParams: checkChannel,
    requires: needsMixerFlag('headphoneCue'),
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.mixer.channels[channelOf(context)].cue,
      press: (context) => {
        const deck = channelOf(context);
        context.engine.send({ type: 'mixer.setCue', deck, enabled: !context.engine.getSnapshot().mixer.channels[deck].cue });
      },
    },
  },
  'mixer.cueMix': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    requires: needsMixerFlag('headphoneCue'),
    behaviour: {
      kind: 'continuous',
      read: (snapshot) => snapshot.mixer.headphones.cueMix,
      write: (value, context) => context.engine.send({ type: 'mixer.setCueMix', value }),
    },
  },
  'mixer.splitCue': {
    kind: 'mixer',
    controlTypes: BUTTON,
    requires: needsMixerFlag('headphoneCue'),
    behaviour: {
      kind: 'button',
      lit: (snapshot) => snapshot.mixer.headphones.splitCue,
      press: (context) => context.engine.send({ type: 'mixer.setSplitCue', enabled: !context.engine.getSnapshot().mixer.headphones.splitCue }),
    },
  },
  'mixer.crossfader': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: -1, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot) => snapshot.mixer.crossfader.position,
      write: (position, context) => context.engine.send({ type: 'mixer.setCrossfader', position }),
    },
  },
  'mixer.crossfaderCurve': {
    kind: 'mixer',
    controlTypes: BUTTON,
    behaviour: {
      kind: 'button',
      // Lit on the sharp cut curve, for scratching.
      lit: (snapshot) => snapshot.mixer.crossfader.curve === 'cut',
      press: (context) =>
        context.engine.send({ type: 'mixer.setCrossfaderCurve', curve: context.engine.getSnapshot().mixer.crossfader.curve === 'cut' ? 'blend' : 'cut' }),
    },
  },
  'mixer.crossfaderShape': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot) => snapshot.mixer.crossfader.shape ?? (snapshot.mixer.crossfader.curve === 'cut' ? 1 : 0),
      write: (shape, context) => context.engine.send({ type: 'mixer.setCrossfaderShape', shape }),
    },
  },
  'mixer.effectType': {
    kind: 'mixer',
    controlTypes: BUTTON,
    requires: needsMixerFlag('effects'),
    checkParams: (params) => (isEffectType(params['effect']) ? [] : [`effect must be ${EFFECT_TYPES_TEXT}`]),
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.mixer.effects.type === context.params['effect'],
      press: (context) => context.engine.send({ type: 'mixer.setEffect', effect: context.params['effect'] as EffectType }),
    },
  },
  'mixer.effectTarget': {
    kind: 'mixer',
    controlTypes: BUTTON,
    requires: needsMixerFlag('effects'),
    checkParams: (params) => (isEffectTarget(params['target']) ? [] : ['target must be "left", "right" or "master"']),
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.mixer.effects.target === context.params['target'],
      press: (context) => context.engine.send({ type: 'mixer.setEffectTarget', target: context.params['target'] as 'left' | 'right' | 'master' }),
    },
  },
  'mixer.effectBeats': {
    kind: 'mixer',
    controlTypes: BUTTON,
    requires: needsMixerFlag('effects'),
    checkParams: (params) => (params['direction'] === 1 || params['direction'] === -1 ? [] : ['direction must be 1 (longer) or -1 (shorter)']),
    behaviour: {
      kind: 'button',
      lit: () => false,
      press: (context) =>
        context.engine.send({ type: 'mixer.setEffectBeats', beats: nextBeats(context.engine.getSnapshot().mixer.effects.beats, context.params['direction'] as number) }),
    },
  },
  'mixer.effectLevel': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    requires: needsMixerFlag('effects'),
    behaviour: {
      kind: 'continuous',
      read: (snapshot) => snapshot.mixer.effects.level,
      write: (level, context) => context.engine.send({ type: 'mixer.setEffectLevel', level }),
    },
  },
  'mixer.effectOn': {
    kind: 'mixer',
    controlTypes: BUTTON,
    requires: needsMixerFlag('effects'),
    behaviour: {
      kind: 'button',
      lit: (snapshot) => snapshot.mixer.effects.on,
      press: (context) => context.engine.send({ type: 'mixer.setEffectOn', enabled: !context.engine.getSnapshot().mixer.effects.on }),
    },
  },
  // ---- Sampler Models (ADR-0056) ----
  'sampler.pad': {
    kind: 'sampler',
    controlTypes: BUTTON,
    checkParams: checkIndex('pad', KIT_PADS),
    behaviour: {
      kind: 'button',
      // Lit for a moment when hit (by any input), and on each step the Step Sequencer plays it (#176). The pad the step buttons show is on the screen.
      lit: (snapshot, context) => {
        const sampler = samplerOf(context);
        const pad = context.params['pad'] as number;
        const unit = snapshot.sampler.units[sampler];
        return context.ui.padFlashing(sampler, pad) || sequencerPlaysPad(unit, pad) || unit.roll?.pad === pad;
      },
      press: (context) => {
        const sampler = samplerOf(context);
        const pad = context.params['pad'] as number;
        context.ui.setSelectedPad(sampler, pad);
        context.engine.send({ type: 'sampler.trigger', sampler, pad });
      },
    },
  },
  'sampler.step': {
    kind: 'sampler',
    controlTypes: BUTTON,
    checkParams: checkIndex('step', SEQUENCER_STEPS),
    behaviour: {
      kind: 'button',
      // The selected pad's steps, with the playing step flipped so the playhead shows on a step that's on as well as one that's off (#176).
      lit: (snapshot, context) => {
        const sampler = samplerOf(context);
        const unit = snapshot.sampler.units[sampler];
        const step = context.params['step'] as number;
        const on = unit.steps[context.ui.selectedPad(sampler)]?.[step] === 'x';
        return on !== (unit.playing && unit.step === step);
      },
      press: (context) => {
        const sampler = samplerOf(context);
        const pad = context.ui.selectedPad(sampler);
        const step = context.params['step'] as number;
        const on = context.engine.getSnapshot().sampler.units[sampler].steps[pad]?.[step] !== 'x';
        context.engine.send({ type: 'sampler.setStep', sampler, pad, step, on });
      },
    },
  },
  'sampler.transport': {
    kind: 'sampler',
    controlTypes: BUTTON,
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.sampler.units[samplerOf(context)].playing,
      press: (context) => {
        const sampler = samplerOf(context);
        context.engine.send({ type: 'sampler.setPlaying', sampler, playing: !context.engine.getSnapshot().sampler.units[sampler].playing });
      },
    },
  },
  'sampler.level': {
    kind: 'sampler',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.sampler.units[samplerOf(context)].level,
      write: (level, context) => context.engine.send({ type: 'sampler.setLevel', sampler: samplerOf(context), level }),
    },
  },
  'sampler.kit': {
    kind: 'sampler',
    controlTypes: ['knob'],
    domain: { min: 0, max: SAMPLER_KIT_NAMES.length - 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => SAMPLER_KIT_NAMES.indexOf(snapshot.sampler.units[samplerOf(context)].kit),
      write: (value, context) => context.engine.send({ type: 'sampler.setKit', sampler: samplerOf(context), kit: SAMPLER_KIT_NAMES[choiceIndex(value, SAMPLER_KIT_NAMES.length)]! }),
    },
  },
  'sampler.sync': {
    kind: 'sampler',
    controlTypes: ['knob'],
    domain: { min: 0, max: SAMPLER_SYNC_SOURCES.length - 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => SAMPLER_SYNC_SOURCES.indexOf(snapshot.sampler.units[samplerOf(context)].sync),
      write: (value, context) =>
        context.engine.send({ type: 'sampler.setSync', sampler: samplerOf(context), sync: SAMPLER_SYNC_SOURCES[choiceIndex(value, SAMPLER_SYNC_SOURCES.length)]! }),
    },
  },
  'sampler.strip': {
    kind: 'sampler',
    controlTypes: STRIP,
    domain: { min: 0, max: 1 },
    behaviour: {
      kind: 'continuous',
      // Where the roll's zone is while it plays, else 0: the strip springs back when let go.
      read: (snapshot, context) => {
        const roll = snapshot.sampler.units[samplerOf(context)].roll;
        return roll ? rollZoneCentre(roll.division) : 0;
      },
      // Touching rolls the pad the step buttons show (the last one pressed) at the zone's division; letting go stops it.
      write: (value, context) => {
        const sampler = samplerOf(context);
        const division = rollDivisionAt(value);
        const roll = context.engine.getSnapshot().sampler.units[sampler].roll;
        if (division === null) {
          if (roll) context.engine.send({ type: 'sampler.stopRoll', sampler });
          return;
        }
        const pad = roll?.pad ?? context.ui.selectedPad(sampler);
        if (roll?.pad === pad && roll.division === division) return;
        context.engine.send({ type: 'sampler.startRoll', sampler, pad, division });
      },
    },
  },
  'sampler.effect': {
    kind: 'sampler',
    controlTypes: ['knob'],
    domain: { min: 0, max: UNIT_EFFECT_TYPES.length - 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => UNIT_EFFECT_TYPES.indexOf(snapshot.sampler.units[samplerOf(context)].effect.type),
      write: (value, context) =>
        context.engine.send({ type: 'sampler.setEffect', sampler: samplerOf(context), effect: UNIT_EFFECT_TYPES[choiceIndex(value, UNIT_EFFECT_TYPES.length)]! }),
    },
  },
  'sampler.effectBeats': {
    kind: 'sampler',
    controlTypes: ['knob'],
    domain: { min: 0, max: UNIT_EFFECT_BEATS.length - 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => UNIT_EFFECT_BEATS.indexOf(snapshot.sampler.units[samplerOf(context)].effect.beats),
      write: (value, context) =>
        context.engine.send({ type: 'sampler.setEffectBeats', sampler: samplerOf(context), beats: UNIT_EFFECT_BEATS[choiceIndex(value, UNIT_EFFECT_BEATS.length)]! }),
    },
  },
  'sampler.effectDepth': {
    kind: 'sampler',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot, context) => snapshot.sampler.units[samplerOf(context)].effect.depth,
      write: (depth, context) => context.engine.send({ type: 'sampler.setEffectDepth', sampler: samplerOf(context), depth }),
    },
  },
  'sampler.effectOn': {
    kind: 'sampler',
    controlTypes: BUTTON,
    behaviour: {
      kind: 'button',
      lit: (snapshot, context) => snapshot.sampler.units[samplerOf(context)].effect.on,
      press: (context) => {
        const sampler = samplerOf(context);
        context.engine.send({ type: 'sampler.setEffectOn', sampler, on: !context.engine.getSnapshot().sampler.units[sampler].effect.on });
      },
    },
  },
  'mixer.master': {
    kind: 'mixer',
    controlTypes: CONTINUOUS,
    domain: { min: 0, max: 1 },
    behaviour: {
      kind: 'continuous',
      read: (snapshot) => snapshot.mixer.master.level,
      write: (level, context) => context.engine.send({ type: 'mixer.setMasterLevel', level }),
    },
  },
};

const customDefinitions = new Map<string, BehaviourDefinition>();

/**
 * The escape hatch (ADR-0011): registers a named behaviour for a control that
 * the shared behaviours can't express. Manifests use it as
 * `{ "custom": "<name>" }`. Register before loading the manifests.
 */
export function registerCustomBehaviour(name: string, definition: BehaviourDefinition): void {
  if (Object.hasOwn(definitions, name)) throw new Error(`"${name}" is already a shared behaviour`);
  if (customDefinitions.has(name)) throw new Error(`A custom behaviour called "${name}" is already registered`);
  customDefinitions.set(name, definition);
}

/** Removes a custom behaviour (for tests). */
export function unregisterCustomBehaviour(name: string): void {
  customDefinitions.delete(name);
}

export const behaviourCatalogue: BehaviourCatalogue = {
  binding: (name) => (Object.hasOwn(definitions, name) ? definitions[name] : undefined),
  custom: (name) => customDefinitions.get(name),
};

/** The behaviour a validated control uses. */
export function resolveBehaviour(reference: { binding: string } | { custom: string }): Behaviour {
  const definition = 'custom' in reference ? customDefinitions.get(reference.custom) : definitions[reference.binding];
  if (!definition) throw new Error(`Unknown behaviour ${JSON.stringify(reference)}`);
  return definition.behaviour;
}

/** The shared behaviour names, for documentation and tests. */
export const SHARED_BEHAVIOURS = Object.keys(definitions);

// The digital Deck Models' beat jump size knob is a UI setting, not engine
// state, so it doesn't fit a shared behaviour: it is the first custom one.
registerCustomBehaviour('deck.beatJumpSize', {
  kind: 'deck',
  controlTypes: ['knob'],
  requires: needsDeckFlag('beatJump'),
  behaviour: {
    kind: 'continuous',
    read: (_snapshot, context) => Math.log2(context.ui.beatJumpSize(deckOf(context))),
    write: (value, context) => {
      const size = BEAT_JUMP_SIZES.reduce((best, candidate) => (Math.abs(Math.log2(candidate) - value) < Math.abs(Math.log2(best) - value) ? candidate : best));
      context.ui.setBeatJumpSize(deckOf(context), size);
    },
  },
});

