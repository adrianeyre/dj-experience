/**
 * MIDI mapping (PRD §3.7, ADR-0051): turning a controller's MIDI messages into
 * Input Actions, so a physical controller works the Booth's controls and sends
 * the same engine commands as the 3D UI (ADR-0010).
 *
 * Everything here is plain data and pure functions, tested with recorded MIDI
 * messages. `midi-access.ts` connects it to the browser's Web MIDI.
 */
import { DECK_IDS, type DeckId } from '@dj-experience/audio-engine';
import { INPUT_ACTIONS, isInputActionId, type InputTarget } from './actions.ts';

/** One MIDI message, decoded. Channels are 1 to 16, as controllers' manuals number them. */
export type MidiMessage =
  | { kind: 'noteOn'; channel: number; note: number; velocity: number }
  | { kind: 'noteOff'; channel: number; note: number }
  | { kind: 'cc'; channel: number; controller: number; value: number }
  /** The pitch bend wheel, 0 to 16383 with 8192 in the centre. */
  | { kind: 'pitchBend'; channel: number; value: number };

/** Decodes a MIDI message's bytes. System messages (clock, active sensing, SysEx) and anything malformed give null. */
export function parseMidiMessage(data: ArrayLike<number>): MidiMessage | null {
  if (data.length < 2) return null;
  const status = data[0]!;
  const type = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  const first = data[1]!;
  const second = data.length > 2 ? data[2]! : 0;
  if (first > 127 || second > 127) return null;
  switch (type) {
    case 0x90:
      if (data.length < 3) return null;
      // Note on with no velocity is how many controllers send note off.
      return second === 0 ? { kind: 'noteOff', channel, note: first } : { kind: 'noteOn', channel, note: first, velocity: second };
    case 0x80:
      return data.length < 3 ? null : { kind: 'noteOff', channel, note: first };
    case 0xb0:
      return data.length < 3 ? null : { kind: 'cc', channel, controller: first, value: second };
    case 0xe0:
      return data.length < 3 ? null : { kind: 'pitchBend', channel, value: first | (second << 7) };
    default:
      return null;
  }
}

/** Which control on the controller a binding listens to. A note's on and off belong to the same control. */
export type MidiSource = { kind: 'note'; channel: number; number: number } | { kind: 'cc'; channel: number; number: number } | { kind: 'pitchBend'; channel: number };

export function sourceOf(message: MidiMessage): MidiSource {
  switch (message.kind) {
    case 'noteOn':
    case 'noteOff':
      return { kind: 'note', channel: message.channel, number: message.note };
    case 'cc':
      return { kind: 'cc', channel: message.channel, number: message.controller };
    case 'pitchBend':
      return { kind: 'pitchBend', channel: message.channel };
  }
}

export const sameSource = (a: MidiSource, b: MidiSource): boolean => a.kind === b.kind && a.channel === b.channel && (a.kind === 'pitchBend' || a.number === (b as { number: number }).number);

/** "Note 11 (channel 1)", "CC 33 (channel 2)", for the mapping screen. */
export function describeSource(source: MidiSource): string {
  return source.kind === 'pitchBend' ? `Pitch wheel (channel ${source.channel})` : `${source.kind === 'note' ? 'Note' : 'CC'} ${source.number} (channel ${source.channel})`;
}

/**
 * What a binding does with its control's messages:
 * - `button`: note on presses, note off releases; a CC at 64 or more presses, below releases.
 * - `absolute`: a knob or fader's position, 0 to 127 (or the pitch wheel's 0 to 16383).
 * - `relative`: an endless encoder's turns, as relative ticks (see `RelativeEncoding`).
 * - `jogTouch`: a jog's touch-sensitive top, a note held while it's touched.
 * - `jogTurn`: a jog turning, as relative ticks.
 */
export type MidiBindingMode = 'button' | 'absolute' | 'relative' | 'jogTouch' | 'jogTurn';

/**
 * How a controller sends relative ticks:
 * - `twosComplement`: 1 to 63 clockwise, 127 down to 65 anticlockwise (127 is one tick back).
 * - `offset64`: centred on 64, so 65 is one tick clockwise and 63 one tick anticlockwise.
 */
export type RelativeEncoding = 'twosComplement' | 'offset64';
export const RELATIVE_ENCODINGS: readonly RelativeEncoding[] = ['twosComplement', 'offset64'];

export interface MidiBinding {
  source: MidiSource;
  target: InputTarget;
  mode: MidiBindingMode;
  /** For `jogTurn`: how many ticks the controller sends in one full turn of its jog. */
  ticksPerRevolution?: number;
  /** For `jogTurn` and `relative`: how the controller sends its ticks. */
  encoding?: RelativeEncoding;
}

/** A sensible tick count for an unknown controller's jog wheel. */
export const DEFAULT_TICKS_PER_REVOLUTION = 256;
/** How far one tick of a relative encoder moves a knob or fader, as a fraction of its travel. */
export const RELATIVE_STEP = 1 / 128;
/** A jog turned without its top touched nudges (bends) until it has been still this long. */
export const JOG_NUDGE_IDLE_MS = 80;

/** The saved mapping for one controller, under its name. */
export interface MidiMapping {
  bindings: MidiBinding[];
}

/** Every saved mapping, by controller name. */
export type MidiMappings = Record<string, MidiMapping>;

/** Whether a binding's mode suits its Input Action. */
export function modesFor(target: InputTarget): MidiBindingMode[] {
  switch (INPUT_ACTIONS[target.action].kind) {
    case 'button':
      return ['button'];
    case 'continuous':
      return ['absolute', 'relative'];
    case 'pitchBend':
      return ['absolute'];
    case 'jog':
      return ['jogTurn', 'jogTouch'];
  }
}

/**
 * Learn mode: the binding a message makes for the Input Action waiting to be
 * learned, or null if the message can't make one (a note off, or a note for a
 * knob or fader). A note makes a button (or a jog's touch); a CC makes a knob
 * or fader absolute, or a jog's turn; the pitch wheel makes an absolute control.
 */
export function learnBinding(message: MidiMessage, target: InputTarget, jogPart: 'turn' | 'touch' = 'turn'): MidiBinding | null {
  const kind = INPUT_ACTIONS[target.action].kind;
  const source = sourceOf(message);
  if (message.kind === 'noteOff') return null;
  if (kind === 'jog') {
    if (jogPart === 'touch') return source.kind === 'note' ? { source, target, mode: 'jogTouch' } : null;
    return message.kind === 'cc' ? { source, target, mode: 'jogTurn', ticksPerRevolution: DEFAULT_TICKS_PER_REVOLUTION, encoding: guessEncoding(message.value) } : null;
  }
  if (kind === 'button') return source.kind === 'pitchBend' ? null : { source, target, mode: 'button' };
  // Knobs, faders and Pitch Bend move with a CC or the pitch wheel.
  return source.kind === 'note' ? null : { source, target, mode: 'absolute' };
}

const sameTarget = (a: InputTarget, b: InputTarget) => a.action === b.action && a.deck === b.deck;
const sameJogPart = (a: MidiBinding, b: MidiBinding) => (a.mode === 'jogTouch') === (b.mode === 'jogTouch');

/**
 * Adds a learned binding. A controller's control does one thing, and an Input
 * Action listens to one control (a jog to one for turning and one for touch),
 * so any binding for the same control or the same Input Action goes.
 */
export function withBinding(mapping: MidiMapping, binding: MidiBinding): MidiMapping {
  const kept = mapping.bindings.filter((existing) => !sameSource(existing.source, binding.source) && !(sameTarget(existing.target, binding.target) && sameJogPart(existing, binding)));
  return { bindings: [...kept, binding] };
}

export function withoutBindings(mapping: MidiMapping, target: InputTarget): MidiMapping {
  return { bindings: mapping.bindings.filter((existing) => !sameTarget(existing.target, target)) };
}

/** What a MIDI message asks the Booth to do: the operations `BoothInput` performs. */
export type MidiOperation =
  | { op: 'press'; target: InputTarget }
  | { op: 'release'; target: InputTarget }
  | { op: 'set'; target: InputTarget; fraction: number }
  | { op: 'step'; target: InputTarget; by: number }
  | { op: 'jogTouch'; deck: DeckId; zone: 'top' | 'edge' }
  | { op: 'jogMove'; deck: DeckId; revolutions: number }
  | { op: 'jogRelease'; deck: DeckId }
  | { op: 'pitchBend'; deck: DeckId; amount: number };

/** A relative control's turn, in ticks, clockwise positive. */
export function relativeTicks(value: number, encoding: RelativeEncoding = 'twosComplement'): number {
  if (encoding === 'offset64') return value - 64;
  return value === 64 || value === 0 ? 0 : value < 64 ? value : value - 128;
}

/**
 * Guesses a relative control's encoding from its first message in learn mode.
 * A jog's first tick is small: near 64 means offset64; near 0 or 127, two's complement.
 */
export function guessEncoding(value: number): RelativeEncoding {
  return value >= 32 && value <= 96 ? 'offset64' : 'twosComplement';
}

/** What each jog is doing, from the controller's side: the mapper keeps it between messages. */
export interface MidiJogState {
  /** The top is touched (a held jog-touch note). */
  touched: boolean;
  /** Turning without the top touched nudges at the edge until the jog goes still. */
  nudging: boolean;
}

export interface MidiMapper {
  /** The operations for one message, in order. */
  handle(message: MidiMessage, now: number): MidiOperation[];
  /** Operations due by `now` without a message: a nudge ending once the jog goes still. */
  tick(now: number): MidiOperation[];
  /** Lets go of everything held, as when the controller is unplugged. */
  releaseAll(): MidiOperation[];
}

/**
 * Applies a mapping to a stream of messages. It keeps a little state: which
 * buttons are held, and each jog's touch and nudge, so a jog turned without
 * its top touched nudges until it goes still (the jog's edge, ADR-0028).
 */
export function createMidiMapper(mapping: () => MidiMapping): MidiMapper {
  const jogs = new Map<DeckId, MidiJogState & { lastTurn: number }>();
  const held: InputTarget[] = [];
  const jog = (deck: DeckId) => {
    let state = jogs.get(deck);
    if (!state) jogs.set(deck, (state = { touched: false, nudging: false, lastTurn: 0 }));
    return state;
  };

  const handleBinding = (binding: MidiBinding, message: MidiMessage, now: number): MidiOperation[] => {
    const { target } = binding;
    const deck = target.deck;
    switch (binding.mode) {
      case 'button': {
        const down = message.kind === 'noteOn' || (message.kind === 'cc' && message.value >= 64);
        const up = message.kind === 'noteOff' || (message.kind === 'cc' && message.value < 64);
        const index = held.findIndex((candidate) => sameTarget(candidate, target));
        if (down && index === -1) {
          held.push(target);
          return [{ op: 'press', target }];
        }
        if (up && index !== -1) {
          held.splice(index, 1);
          return [{ op: 'release', target }];
        }
        return [];
      }
      case 'absolute': {
        const fraction = message.kind === 'pitchBend' ? message.value / 16383 : message.kind === 'cc' ? message.value / 127 : null;
        if (fraction === null) return [];
        if (INPUT_ACTIONS[target.action].kind === 'pitchBend') return deck ? [{ op: 'pitchBend', deck, amount: fraction * 2 - 1 }] : [];
        return [{ op: 'set', target, fraction }];
      }
      case 'relative':
        return message.kind === 'cc' ? [{ op: 'step', target, by: relativeTicks(message.value, binding.encoding) * RELATIVE_STEP }] : [];
      case 'jogTouch': {
        if (!deck) return [];
        const state = jog(deck);
        if (message.kind === 'noteOn' && !state.touched) {
          // Touching the top takes over from a nudge.
          const ops: MidiOperation[] = state.nudging ? [{ op: 'jogRelease', deck }] : [];
          state.touched = true;
          state.nudging = false;
          return [...ops, { op: 'jogTouch', deck, zone: 'top' }];
        }
        if (message.kind === 'noteOff' && state.touched) {
          state.touched = false;
          return [{ op: 'jogRelease', deck }];
        }
        return [];
      }
      case 'jogTurn': {
        if (!deck || message.kind !== 'cc') return [];
        const ticks = relativeTicks(message.value, binding.encoding);
        if (ticks === 0) return [];
        const state = jog(deck);
        const revolutions = ticks / (binding.ticksPerRevolution ?? DEFAULT_TICKS_PER_REVOLUTION);
        state.lastTurn = now;
        if (state.touched || state.nudging) return [{ op: 'jogMove', deck, revolutions }];
        state.nudging = true;
        return [
          { op: 'jogTouch', deck, zone: 'edge' },
          { op: 'jogMove', deck, revolutions },
        ];
      }
    }
  };

  const tick = (now: number): MidiOperation[] => {
    const ops: MidiOperation[] = [];
    for (const [deck, state] of jogs) {
      if (state.nudging && now - state.lastTurn >= JOG_NUDGE_IDLE_MS) {
        state.nudging = false;
        ops.push({ op: 'jogRelease', deck });
      }
    }
    return ops;
  };

  return {
    handle(message, now) {
      const source = sourceOf(message);
      const ops = tick(now);
      for (const binding of mapping().bindings) if (sameSource(binding.source, source)) ops.push(...handleBinding(binding, message, now));
      return ops;
    },
    tick,
    releaseAll() {
      const ops: MidiOperation[] = held.splice(0).map((target) => ({ op: 'release', target }));
      for (const [deck, state] of jogs) {
        if (state.touched || state.nudging) ops.push({ op: 'jogRelease', deck });
        state.touched = false;
        state.nudging = false;
      }
      return ops;
    },
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isChannel = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 16;
const isDataByte = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 127;
const MODES: readonly MidiBindingMode[] = ['button', 'absolute', 'relative', 'jogTouch', 'jogTurn'];

function readSource(value: unknown): MidiSource | null {
  if (!isObject(value) || !isChannel(value['channel'])) return null;
  const channel = value['channel'] as number;
  if (value['kind'] === 'pitchBend') return { kind: 'pitchBend', channel };
  if ((value['kind'] === 'note' || value['kind'] === 'cc') && isDataByte(value['number'])) return { kind: value['kind'], channel, number: value['number'] as number };
  return null;
}

function readBinding(value: unknown): MidiBinding | null {
  if (!isObject(value) || !isObject(value['target'])) return null;
  const source = readSource(value['source']);
  const { action, deck } = value['target'];
  const mode = MODES.find((known) => known === value['mode']);
  if (!source || !mode || !isInputActionId(action)) return null;
  const scope = INPUT_ACTIONS[action].scope;
  const targetDeck = DECK_IDS.find((known) => known === deck) ?? null;
  // A Deck action is mapped to one Deck; Mixer actions, and Sampler actions (which follow Deck Focus), to none.
  if ((scope === 'deck') !== (targetDeck !== null)) return null;
  const target: InputTarget = { action, deck: targetDeck };
  if (!modesFor(target).includes(mode)) return null;
  const ticks = value['ticksPerRevolution'];
  const encoding = RELATIVE_ENCODINGS.find((known) => known === value['encoding']) ?? 'twosComplement';
  return {
    source,
    target,
    mode,
    ...(mode === 'jogTurn' ? { ticksPerRevolution: typeof ticks === 'number' && ticks >= 8 && ticks <= 8192 ? ticks : DEFAULT_TICKS_PER_REVOLUTION } : {}),
    ...(mode === 'jogTurn' || mode === 'relative' ? { encoding } : {}),
  };
}

/** Reads saved mappings, dropping any binding that doesn't make sense (a hand-edited record, or an Input Action since removed). */
export function readMidiMappings(value: unknown): MidiMappings {
  if (!isObject(value)) return {};
  const mappings: MidiMappings = {};
  for (const [name, mapping] of Object.entries(value)) {
    if (!isObject(mapping) || !Array.isArray(mapping['bindings'])) continue;
    mappings[name] = { bindings: mapping['bindings'].map(readBinding).filter((binding): binding is MidiBinding => binding !== null) };
  }
  return mappings;
}
