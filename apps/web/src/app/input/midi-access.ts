/**
 * Web MIDI in the app (PRD §3.7): finds MIDI controllers where the browser
 * supports Web MIDI, runs each controller's saved mapping, and learns new
 * bindings on the mapping screen. Mappings are saved by controller name in
 * the `settings` collection, so a controller keeps its mapping between visits
 * (ADR-0020).
 *
 * Asking for MIDI access can show a permission prompt, so it waits for the
 * player to press "Connect a MIDI controller"; after that the app reconnects
 * by itself on later visits.
 */
import { useSyncExternalStore } from 'react';
import type { Repository } from '../storage/repository.ts';
import type { InputTarget } from './actions.ts';
import type { BoothInput } from './booth-input.ts';
import {
  createMidiMapper,
  learnBinding,
  parseMidiMessage,
  readMidiMappings,
  withBinding,
  withoutBindings,
  type MidiBinding,
  type MidiMapper,
  type MidiMapping,
  type MidiMappings,
  type MidiMessage,
  type MidiOperation,
  type RelativeEncoding,
} from './midi.ts';

/** Where the mappings and the "reconnect next time" flag are saved, in the `settings` collection. */
export const MIDI_MAPPINGS_KEY = 'midiMappings';
export const MIDI_ENABLED_KEY = 'midiEnabled';

export type MidiStatus =
  /** The browser has no Web MIDI (Safari, for one). */
  | 'unsupported'
  | 'off'
  | 'connecting'
  | 'on'
  /** The player, or the browser, said no. */
  | 'denied';

export interface MidiController {
  id: string;
  name: string;
}

export interface MidiLearning {
  target: InputTarget;
  /** For a jog: whether the next message is its turn or its touch. */
  jogPart: 'turn' | 'touch';
}

export interface MidiState {
  status: MidiStatus;
  /** Why access failed, when it did. */
  error: string | null;
  /** The MIDI controllers plugged in now. */
  controllers: readonly MidiController[];
  /** The controller whose mapping the mapping screen shows. */
  selected: string | null;
  mappings: MidiMappings;
  /** The Input Action waiting for a message in learn mode. */
  learning: MidiLearning | null;
  /** The last message received, for the mapping screen. */
  lastMessage: { controller: string; message: MidiMessage } | null;
}

/** The slice of the Web MIDI API this uses, so tests can hand in a fake. */
export interface MidiInputLike {
  id: string;
  name: string | null;
  state?: string;
  addEventListener(type: 'midimessage', listener: (event: { data: Uint8Array | null }) => void): void;
}
export interface MidiAccessLike {
  inputs: { forEach(callback: (input: MidiInputLike) => void): void };
  addEventListener(type: 'statechange', listener: () => void): void;
}
export type RequestMidiAccess = (options: { sysex: boolean }) => Promise<MidiAccessLike>;

export interface MidiStoreOptions {
  /** The browser's `navigator.requestMIDIAccess`, or null where there's none. */
  requestAccess: RequestMidiAccess | null;
  /** Milliseconds, for telling when a nudged jog has gone still. */
  now?: () => number;
  /** Runs `callback` every so often, to end nudges; returns a function that stops it. */
  every?: (ms: number, callback: () => void) => () => void;
}

export interface MidiStore {
  get(): MidiState;
  subscribe(listener: () => void): () => void;
  /** Asks for MIDI access and starts listening to every controller. */
  connect(): Promise<void>;
  select(controller: string): void;
  /** Learn mode: the next message from the selected controller binds to this Input Action. */
  learn(learning: MidiLearning | null): void;
  clear(target: InputTarget): void;
  /** Forgets the selected controller's whole mapping. */
  reset(): void;
  /** Changes how a jog or relative binding reads its ticks. */
  updateBinding(binding: MidiBinding, change: { ticksPerRevolution?: number; encoding?: RelativeEncoding; mode?: 'absolute' | 'relative' }): void;
  /** Where mapped messages go: the Booth's controls, while the Booth is open. */
  attach(input: BoothInput | null): void;
  /** Reads saved mappings, and reconnects if the player connected before. */
  load(repository: Repository): Promise<void>;
  /** Feeds a message in as if from a controller. The browser tests use it too. */
  receive(controller: string, data: ArrayLike<number>): void;
}

export function applyMidiOperation(input: BoothInput, operation: MidiOperation): void {
  switch (operation.op) {
    case 'press':
      input.press(operation.target);
      return;
    case 'release':
      input.release(operation.target);
      return;
    case 'set':
      input.set(operation.target, operation.fraction);
      return;
    case 'step':
      input.step(operation.target, operation.by);
      return;
    case 'jogTouch':
      input.jogTouch(operation.deck, operation.zone);
      return;
    case 'jogMove':
      input.jogMove(operation.deck, operation.revolutions);
      return;
    case 'jogRelease':
      input.jogRelease(operation.deck);
      return;
    case 'pitchBend':
      input.pitchBend(operation.deck, operation.amount);
      return;
  }
}

const EMPTY: MidiMapping = { bindings: [] };
const defaultEvery = (ms: number, callback: () => void) => {
  const timer = setInterval(callback, ms);
  return () => clearInterval(timer);
};

export function createMidiStore({ requestAccess, now = () => performance.now(), every = defaultEvery }: MidiStoreOptions): MidiStore {
  let state: MidiState = {
    status: requestAccess ? 'off' : 'unsupported',
    error: null,
    controllers: [],
    selected: null,
    mappings: {},
    learning: null,
    lastMessage: null,
  };
  let repository: Repository | null = null;
  let input: BoothInput | null = null;
  let stopTicking: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const mappers = new Map<string, MidiMapper>();
  /** Inputs already listened to: a controller plugged back in keeps its listener. */
  const heard = new WeakSet<MidiInputLike>();

  const change = (next: Partial<MidiState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  const run = (operations: MidiOperation[]) => {
    if (input) for (const operation of operations) applyMidiOperation(input, operation);
  };
  const mapperFor = (controller: string) => {
    let mapper = mappers.get(controller);
    if (!mapper) mappers.set(controller, (mapper = createMidiMapper(() => state.mappings[controller] ?? EMPTY)));
    return mapper;
  };
  const saveMappings = (mappings: MidiMappings) => {
    change({ mappings });
    void repository?.set('settings', MIDI_MAPPINGS_KEY, mappings);
  };
  const updateMapping = (controller: string, update: (mapping: MidiMapping) => MidiMapping) => saveMappings({ ...state.mappings, [controller]: update(state.mappings[controller] ?? EMPTY) });

  const receive = (controller: string, data: ArrayLike<number>) => {
    const message = parseMidiMessage(data);
    if (!message) return;
    const { learning } = state;
    if (learning && (state.selected === null || state.selected === controller)) {
      const binding = learnBinding(message, learning.target, learning.jogPart);
      change({ lastMessage: { controller, message } });
      if (binding) {
        updateMapping(controller, (mapping) => withBinding(mapping, binding));
        change({ learning: null, selected: controller });
      }
      // While learning, messages bind rather than play.
      return;
    }
    change({ lastMessage: { controller, message } });
    run(mapperFor(controller).handle(message, now()));
  };

  const listControllers = (access: MidiAccessLike) => {
    const controllers: MidiController[] = [];
    access.inputs.forEach((midiInput) => {
      if (midiInput.state === 'disconnected') return;
      const name = midiInput.name?.trim() || `MIDI controller ${controllers.length + 1}`;
      controllers.push({ id: midiInput.id, name });
      if (heard.has(midiInput)) return;
      heard.add(midiInput);
      midiInput.addEventListener('midimessage', (event) => {
        if (event.data) receive(name, event.data);
      });
    });
    // A controller unplugged mid-scratch lets go of everything it held.
    for (const [name, mapper] of mappers) {
      if (!controllers.some((controller) => controller.name === name)) {
        run(mapper.releaseAll());
        mappers.delete(name);
      }
    }
    const selected = state.selected && controllers.some((controller) => controller.name === state.selected) ? state.selected : (controllers[0]?.name ?? state.selected);
    change({ controllers, selected });
  };

  const store: MidiStore = {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async connect() {
      if (!requestAccess || state.status === 'connecting' || state.status === 'on') return;
      change({ status: 'connecting', error: null });
      try {
        const access = await requestAccess({ sysex: false });
        access.addEventListener('statechange', () => listControllers(access));
        listControllers(access);
        stopTicking ??= every(40, () => {
          for (const mapper of mappers.values()) run(mapper.tick(now()));
        });
        change({ status: 'on' });
        void repository?.set('settings', MIDI_ENABLED_KEY, true);
      } catch (failure) {
        change({ status: 'denied', error: failure instanceof Error ? failure.message : String(failure) });
        void repository?.set('settings', MIDI_ENABLED_KEY, false);
      }
    },
    select: (controller) => change({ selected: controller, learning: null }),
    learn: (learning) => change({ learning }),
    clear(target) {
      if (state.selected) updateMapping(state.selected, (mapping) => withoutBindings(mapping, target));
    },
    reset() {
      if (!state.selected) return;
      const { [state.selected]: _forgotten, ...rest } = state.mappings;
      saveMappings(rest);
    },
    updateBinding(binding, { ticksPerRevolution, encoding, mode }) {
      if (!state.selected) return;
      const next: MidiBinding = { ...binding };
      if (ticksPerRevolution !== undefined && Number.isFinite(ticksPerRevolution)) next.ticksPerRevolution = Math.round(Math.min(8192, Math.max(8, ticksPerRevolution)));
      if (mode !== undefined && (binding.mode === 'absolute' || binding.mode === 'relative')) {
        next.mode = mode;
        if (mode === 'relative') next.encoding = encoding ?? binding.encoding ?? 'twosComplement';
        else delete next.encoding;
      }
      if (encoding !== undefined && (next.mode === 'relative' || next.mode === 'jogTurn')) next.encoding = encoding;
      updateMapping(state.selected, (mapping) => ({ bindings: mapping.bindings.map((existing) => (existing === binding ? next : existing)) }));
    },
    attach(next) {
      if (input && input !== next) for (const mapper of mappers.values()) run(mapper.releaseAll());
      input = next;
    },
    async load(from) {
      repository = from;
      change({ mappings: readMidiMappings(await from.get('settings', MIDI_MAPPINGS_KEY)) });
      if ((await from.get('settings', MIDI_ENABLED_KEY)) === true) void store.connect();
    },
    receive,
  };
  return store;
}

const browserRequestAccess = (): RequestMidiAccess | null => {
  if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') return null;
  return (options) => navigator.requestMIDIAccess(options) as unknown as Promise<MidiAccessLike>;
};

/** The app's MIDI. */
export const midi = createMidiStore({ requestAccess: browserRequestAccess() });

declare global {
  interface Window {
    /** The app's MIDI, so browser tests can play recorded messages into it. */
    djMidi?: MidiStore;
  }
}
if (typeof window !== 'undefined') window.djMidi = midi;

export function useMidi(store: MidiStore = midi): MidiState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
