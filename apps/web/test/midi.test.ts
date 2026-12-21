import { describe, expect, it } from 'vitest';
import { createEngine, type EngineCommand } from '@dj-experience/audio-engine';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { createBoothUi } from '../src/app/gear/booth-ui.ts';
import { loadBooth } from '../src/app/gear/booth.ts';
import type { InputTarget } from '../src/app/input/actions.ts';
import { createBoothInput } from '../src/app/input/booth-input.ts';
import { createMidiStore, MIDI_ENABLED_KEY, MIDI_MAPPINGS_KEY, type MidiAccessLike, type MidiInputLike } from '../src/app/input/midi-access.ts';
import {
  createMidiMapper,
  DEFAULT_TICKS_PER_REVOLUTION,
  guessEncoding,
  JOG_NUDGE_IDLE_MS,
  learnBinding,
  parseMidiMessage,
  readMidiMappings,
  relativeTicks,
  withBinding,
  withoutBindings,
  type MidiBinding,
  type MidiMapping,
  type MidiMessage,
  type MidiOperation,
} from '../src/app/input/midi.ts';
import type { Entry, Repository } from '../src/app/storage/repository.ts';
import {
  CROSSFADER_CC,
  CROSSFADER_SWEEP,
  CUE_HOLD,
  CUE_LEFT_NOTE,
  FADER_DOWN,
  JOG_TOUCH_NOTE,
  JOG_TURN_CC,
  NUDGE_OFFSET_64,
  PLAY_LEFT_NOTE,
  PLAY_PRESS,
  SCRATCH_TWOS_COMPLEMENT,
  type RecordedMessage,
} from './midi-recordings.ts';

const parse = (data: number[]): MidiMessage => {
  const message = parseMidiMessage(data);
  if (!message) throw new Error(`${data.join(' ')} is not a channel message`);
  return message;
};

/** Learns a binding from the first message of a recording that makes one. */
function learn(recording: RecordedMessage[], target: InputTarget, jogPart: 'turn' | 'touch' = 'turn'): MidiBinding {
  for (const { data } of recording) {
    const message = parseMidiMessage(data);
    const binding = message && learnBinding(message, target, jogPart);
    if (binding) return binding;
  }
  throw new Error('Nothing in the recording could be learned');
}

/** Plays a recording through a mapper and returns every operation, in order. */
function play(mapping: MidiMapping, recording: RecordedMessage[], { thenWait = 0 } = {}): MidiOperation[] {
  const mapper = createMidiMapper(() => mapping);
  const ops: MidiOperation[] = [];
  for (const { at, data } of recording) {
    const message = parseMidiMessage(data);
    if (message) ops.push(...mapper.handle(message, at));
  }
  if (thenWait > 0) ops.push(...mapper.tick((recording.at(-1)?.at ?? 0) + thenWait));
  return ops;
}

const PLAY: InputTarget = { action: 'playPause', deck: 'left' };
const CUE: InputTarget = { action: 'cue', deck: 'left' };
const JOG_LEFT: InputTarget = { action: 'jog', deck: 'left' };
const JOG_RIGHT: InputTarget = { action: 'jog', deck: 'right' };
const CROSSFADER: InputTarget = { action: 'crossfader', deck: null };
const FADER: InputTarget = { action: 'channelFader', deck: 'left' };

describe('MIDI messages', () => {
  it('decode notes, CCs and the pitch wheel, with channels counted from 1', () => {
    expect(parse([0x90, 0x0b, 0x7f])).toEqual({ kind: 'noteOn', channel: 1, note: 11, velocity: 127 });
    expect(parse([0x81, 0x0b, 0x40])).toEqual({ kind: 'noteOff', channel: 2, note: 11 });
    // Note on with velocity 0 is a note off.
    expect(parse([0x9f, 0x0b, 0x00])).toEqual({ kind: 'noteOff', channel: 16, note: 11 });
    expect(parse([0xb6, 0x1f, 0x40])).toEqual({ kind: 'cc', channel: 7, controller: 31, value: 64 });
    expect(parse([0xe0, 0x00, 0x40])).toEqual({ kind: 'pitchBend', channel: 1, value: 8192 });
  });

  it('ignore clock, active sensing, SysEx and anything malformed', () => {
    expect(parseMidiMessage([0xf8])).toBeNull();
    expect(parseMidiMessage([0xfe])).toBeNull();
    expect(parseMidiMessage([0xf0, 0x7e, 0xf7])).toBeNull();
    expect(parseMidiMessage([0x90, 0x0b])).toBeNull();
    expect(parseMidiMessage([0xb0, 0x80, 0x00])).toBeNull();
    expect(parseMidiMessage([0xc0, 0x05])).toBeNull();
  });

  it('read relative ticks in both encodings, and guess the encoding from a first tick', () => {
    expect([1, 3, 127, 125, 64].map((value) => relativeTicks(value))).toEqual([1, 3, -1, -3, 0]);
    expect([65, 66, 63, 61, 64].map((value) => relativeTicks(value, 'offset64'))).toEqual([1, 2, -1, -3, 0]);
    expect(guessEncoding(0x41)).toBe('offset64');
    expect(guessEncoding(0x02)).toBe('twosComplement');
    expect(guessEncoding(0x7e)).toBe('twosComplement');
  });
});

describe('learn mode', () => {
  it('binds a button to a note, and a fader or knob to a CC', () => {
    expect(learn(PLAY_PRESS, PLAY)).toEqual({ source: { kind: 'note', channel: 1, number: PLAY_LEFT_NOTE }, target: PLAY, mode: 'button' });
    expect(learn(CROSSFADER_SWEEP, CROSSFADER)).toEqual({ source: { kind: 'cc', channel: 7, number: CROSSFADER_CC }, target: CROSSFADER, mode: 'absolute' });
  });

  it('skips messages that can’t make the binding: a note off, a note for a fader, clock bytes', () => {
    expect(learnBinding(parse([0x80, 0x0b, 0x00]), PLAY)).toBeNull();
    expect(learnBinding(parse([0x90, 0x0b, 0x7f]), CROSSFADER)).toBeNull();
    expect(learn(CUE_HOLD.slice(1).concat(CUE_HOLD[0]!), CUE).source).toEqual({ kind: 'note', channel: 1, number: CUE_LEFT_NOTE });
  });

  it('binds a jog’s turn to its CC with the encoding it uses, and its touch to its note', () => {
    expect(learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'touch')).toEqual({ source: { kind: 'note', channel: 1, number: JOG_TOUCH_NOTE }, target: JOG_LEFT, mode: 'jogTouch' });
    expect(learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'turn')).toEqual({
      source: { kind: 'cc', channel: 1, number: JOG_TURN_CC },
      target: JOG_LEFT,
      mode: 'jogTurn',
      ticksPerRevolution: DEFAULT_TICKS_PER_REVOLUTION,
      encoding: 'twosComplement',
    });
    expect(learn(NUDGE_OFFSET_64, JOG_RIGHT, 'turn').encoding).toBe('offset64');
  });

  it('gives each control one job and each Input Action one control', () => {
    const playBinding = learn(PLAY_PRESS, PLAY);
    let mapping = withBinding({ bindings: [] }, playBinding);
    // The same note learned for Cue moves to Cue.
    const cue = { ...playBinding, target: CUE };
    mapping = withBinding(mapping, cue);
    expect(mapping.bindings).toEqual([cue]);
    // Cue learned again on another note replaces its old one.
    const other = learn(CUE_HOLD, CUE);
    mapping = withBinding(mapping, other);
    expect(mapping.bindings).toEqual([other]);
    // A jog keeps one binding for turning and one for touch.
    mapping = withBinding(mapping, learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'touch'));
    mapping = withBinding(mapping, learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'turn'));
    expect(mapping.bindings.map((binding) => binding.mode)).toEqual(['button', 'jogTouch', 'jogTurn']);
    expect(withoutBindings(mapping, JOG_LEFT).bindings).toEqual([other]);
  });
});

describe('mapped messages', () => {
  it('press and let go of a button, whichever way the controller sends note off', () => {
    const mapping = { bindings: [learn(PLAY_PRESS, PLAY), learn(CUE_HOLD, CUE)] };
    expect(play(mapping, PLAY_PRESS)).toEqual([
      { op: 'press', target: PLAY },
      { op: 'release', target: PLAY },
    ]);
    expect(play(mapping, CUE_HOLD)).toEqual([
      { op: 'press', target: CUE },
      { op: 'release', target: CUE },
    ]);
  });

  it('move a fader and the crossfader to where the controller’s are', () => {
    const mapping = { bindings: [learn(CROSSFADER_SWEEP, CROSSFADER), learn(FADER_DOWN, FADER)] };
    expect(play(mapping, CROSSFADER_SWEEP).map((op) => (op.op === 'set' ? Number(op.fraction.toFixed(3)) : op.op))).toEqual([0, 0.126, 0.252, 0.504, 0.756, 1]);
    expect(play(mapping, FADER_DOWN).at(-1)).toEqual({ op: 'set', target: FADER, fraction: 0 });
  });

  it('scratch: touch the jog’s top, turn it, let go (touch, move, release)', () => {
    const mapping = { bindings: [learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'touch'), learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'turn')] };
    const tick = 1 / DEFAULT_TICKS_PER_REVOLUTION;
    expect(play(mapping, SCRATCH_TWOS_COMPLEMENT)).toEqual([
      { op: 'jogTouch', deck: 'left', zone: 'top' },
      { op: 'jogMove', deck: 'left', revolutions: 2 * tick },
      { op: 'jogMove', deck: 'left', revolutions: 3 * tick },
      { op: 'jogMove', deck: 'left', revolutions: 3 * tick },
      { op: 'jogMove', deck: 'left', revolutions: -2 * tick },
      { op: 'jogMove', deck: 'left', revolutions: -3 * tick },
      { op: 'jogRelease', deck: 'left' },
    ]);
  });

  it('nudge: a jog turned without its top touched works the edge, and lets go once it goes still', () => {
    const turn = { ...learn(NUDGE_OFFSET_64, JOG_RIGHT, 'turn'), ticksPerRevolution: 100 };
    const ops = play({ bindings: [turn] }, NUDGE_OFFSET_64, { thenWait: JOG_NUDGE_IDLE_MS });
    expect(ops).toEqual([
      { op: 'jogTouch', deck: 'right', zone: 'edge' },
      { op: 'jogMove', deck: 'right', revolutions: 0.01 },
      { op: 'jogMove', deck: 'right', revolutions: 0.02 },
      { op: 'jogMove', deck: 'right', revolutions: 0.01 },
      { op: 'jogRelease', deck: 'right' },
    ]);
  });

  it('turn an endless encoder by steps, and the pitch wheel into Pitch Bend', () => {
    const encoder: MidiBinding = { source: { kind: 'cc', channel: 1, number: 0x10 }, target: { action: 'filter', deck: 'left' }, mode: 'relative', encoding: 'twosComplement' };
    const bend: MidiBinding = { source: { kind: 'pitchBend', channel: 1 }, target: { action: 'pitchBend', deck: 'left' }, mode: 'absolute' };
    const ops = play({ bindings: [encoder, bend] }, [
      { at: 0, data: [0xb0, 0x10, 0x01] },
      { at: 5, data: [0xb0, 0x10, 0x7f] },
      { at: 10, data: [0xe0, 0x7f, 0x7f] },
      { at: 15, data: [0xe0, 0x00, 0x00] },
    ]);
    expect(ops).toEqual([
      { op: 'step', target: encoder.target, by: 1 / 128 },
      { op: 'step', target: encoder.target, by: -1 / 128 },
      { op: 'pitchBend', deck: 'left', amount: 1 },
      { op: 'pitchBend', deck: 'left', amount: -1 },
    ]);
  });

  it('let go of everything held when the controller goes', () => {
    const mapping = { bindings: [learn(CUE_HOLD, CUE), learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'touch')] };
    const mapper = createMidiMapper(() => mapping);
    mapper.handle(parse(CUE_HOLD[0]!.data), 0);
    mapper.handle(parse(SCRATCH_TWOS_COMPLEMENT[0]!.data), 0);
    expect(mapper.releaseAll()).toEqual([
      { op: 'release', target: CUE },
      { op: 'jogRelease', deck: 'left' },
    ]);
    expect(mapper.releaseAll()).toEqual([]);
  });
});

describe('saved mappings', () => {
  it('read back what was saved, dropping bindings that don’t make sense', () => {
    const good = learn(PLAY_PRESS, PLAY);
    const saved = {
      'DJ Controller': {
        bindings: [
          good,
          { ...good, target: { action: 'noSuchAction', deck: 'left' } },
          { ...good, target: { action: 'crossfader', deck: 'left' } },
          { ...good, mode: 'absolute' },
          { ...good, source: { kind: 'note', channel: 17, number: 1 } },
          { ...learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'turn'), ticksPerRevolution: -1 },
        ],
      },
      broken: 'nonsense',
    };
    const read = readMidiMappings(saved);
    expect(Object.keys(read)).toEqual(['DJ Controller']);
    expect(read['DJ Controller']!.bindings).toEqual([good, { ...learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'turn'), ticksPerRevolution: DEFAULT_TICKS_PER_REVOLUTION }]);
    expect(readMidiMappings(null)).toEqual({});
  });
});

/** A repository in memory, for the store tests. */
function memoryRepository(initial: Record<string, unknown> = {}): Repository & { saved: Map<string, unknown> } {
  const saved = new Map(Object.entries(initial));
  return {
    saved,
    get: async (_collection, key) => saved.get(key),
    set: async (_collection, key, value) => void saved.set(key, value),
    list: async () => [...saved].map(([key, value]): Entry => ({ key, value })),
    delete: async (_collection, key) => void saved.delete(key),
  };
}

/** A fake Web MIDI controller the test can play messages from. */
function fakeController(name: string) {
  const listeners: ((event: { data: Uint8Array | null }) => void)[] = [];
  const input: MidiInputLike = { id: name, name, state: 'connected', addEventListener: (_type, listener) => void listeners.push(listener) };
  return { input, send: (recording: RecordedMessage[]) => recording.forEach(({ data }) => listeners.forEach((listener) => listener({ data: Uint8Array.from(data) }))) };
}

function fakeAccess(inputs: MidiInputLike[]): MidiAccessLike & { plug(input: MidiInputLike): void; unplug(input: MidiInputLike): void } {
  const listeners: (() => void)[] = [];
  const current = [...inputs];
  return {
    inputs: { forEach: (callback) => current.forEach(callback) },
    addEventListener: (_type, listener) => void listeners.push(listener),
    plug(input) {
      current.push(input);
      listeners.forEach((listener) => listener());
    },
    unplug(input) {
      current.splice(current.indexOf(input), 1);
      listeners.forEach((listener) => listener());
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: () => Promise.reject(new Error('no audio')) }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const gear = loadBooth();
  const input = createBoothInput({ engine, ui: createBoothUi(), gear: () => gear });
  return { sent, input };
}

describe('the MIDI store', () => {
  it('says when the browser has no Web MIDI', () => {
    expect(createMidiStore({ requestAccess: null }).get().status).toBe('unsupported');
  });

  it('detects controllers, learns a binding, saves it, and plays mapped messages into the Booth as engine commands', async () => {
    const { sent, input } = setup();
    const controller = fakeController('DJ Controller');
    const access = fakeAccess([controller.input]);
    const repository = memoryRepository();
    const store = createMidiStore({ requestAccess: async () => access, every: () => () => {} });
    await store.load(repository);
    store.attach(input);
    await store.connect();
    expect(store.get()).toMatchObject({ status: 'on', controllers: [{ name: 'DJ Controller' }], selected: 'DJ Controller' });
    expect(repository.saved.get(MIDI_ENABLED_KEY)).toBe(true);

    store.learn({ target: PLAY, jogPart: 'turn' });
    controller.send(PLAY_PRESS);
    expect(store.get().learning).toBeNull();
    // Learning doesn't play.
    expect(sent).toEqual([]);
    expect(repository.saved.get(MIDI_MAPPINGS_KEY)).toEqual({ 'DJ Controller': { bindings: [learn(PLAY_PRESS, PLAY)] } });

    controller.send(PLAY_PRESS);
    expect(sent).toEqual([{ type: 'deck.play', deck: 'left' }]);
  });

  it('loads saved mappings and reconnects by itself if the player connected before', async () => {
    const { sent, input } = setup();
    const controller = fakeController('DJ Controller');
    const repository = memoryRepository({ [MIDI_ENABLED_KEY]: true, [MIDI_MAPPINGS_KEY]: { 'DJ Controller': { bindings: [learn(CROSSFADER_SWEEP, CROSSFADER)] } } });
    const store = createMidiStore({ requestAccess: async () => fakeAccess([controller.input]), every: () => () => {} });
    store.attach(input);
    await store.load(repository);
    await flush();
    expect(store.get().status).toBe('on');
    controller.send(CROSSFADER_SWEEP.slice(-1));
    expect(sent).toEqual([{ type: 'mixer.setCrossfader', position: 1 }]);
  });

  it('lets go of a held jog when its controller is unplugged', async () => {
    const { sent, input } = setup();
    const controller = fakeController('DJ Controller');
    const access = fakeAccess([controller.input]);
    const store = createMidiStore({ requestAccess: async () => access, every: () => () => {} });
    await store.load(memoryRepository({ [MIDI_MAPPINGS_KEY]: { 'DJ Controller': { bindings: [learn(SCRATCH_TWOS_COMPLEMENT, JOG_LEFT, 'touch')] } } }));
    store.attach(input);
    await store.connect();
    controller.send(SCRATCH_TWOS_COMPLEMENT.slice(0, 1));
    access.unplug(controller.input);
    expect(sent).toEqual([
      { type: 'deck.jog', deck: 'left', action: 'touch', zone: 'top' },
      { type: 'deck.jog', deck: 'left', action: 'release' },
    ]);
    expect(store.get().controllers).toEqual([]);
  });

  it('says when MIDI access is refused', async () => {
    const store = createMidiStore({ requestAccess: () => Promise.reject(new Error('Permission denied')), every: () => () => {} });
    await store.connect();
    expect(store.get()).toMatchObject({ status: 'denied', error: 'Permission denied' });
  });

  it('changes how a binding reads its ticks, and forgets a controller’s mapping', async () => {
    const controller = fakeController('DJ Controller');
    const store = createMidiStore({ requestAccess: async () => fakeAccess([controller.input]), every: () => () => {} });
    await store.load(memoryRepository());
    await store.connect();
    store.learn({ target: JOG_LEFT, jogPart: 'turn' });
    controller.send(NUDGE_OFFSET_64.map(({ at, data }) => ({ at, data: [0xb0, data[1]!, data[2]!] })));
    const [binding] = store.get().mappings['DJ Controller']!.bindings;
    store.updateBinding(binding!, { ticksPerRevolution: 720, encoding: 'twosComplement' });
    expect(store.get().mappings['DJ Controller']!.bindings[0]).toMatchObject({ ticksPerRevolution: 720, encoding: 'twosComplement' });
    store.reset();
    expect(store.get().mappings).toEqual({});
  });
});
