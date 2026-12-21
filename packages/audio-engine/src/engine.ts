/**
 * `createEngine()`: the single entry point for driving audio (ADR-0010). It
 * turns commands into playhead messages, turns playhead messages into events,
 * and builds snapshots with positions estimated between the playhead's
 * reports (ADR-0003). It depends on nothing but an `AudioBackend`, so it has
 * no React and no DOM beyond Web Audio (ADR-0004).
 */
import { analysisInput } from './analysis/analyse.ts';
import {
  beatAtOrBefore,
  beatPhase,
  beatSeconds,
  createBeatGrid,
  MIN_TAPS,
  phaseDifference,
  retempoBeatGrid,
  scaleBpm,
  setDownbeat,
  shiftBeatGrid,
  TAP_RESET_SECONDS,
  tapTempoBpm,
} from './analysis/beat-grid.ts';
import type { AnalysisCache } from './analysis/cache.ts';
import { checkEditedTimeline, MIN_DROP_SPACING_SECONDS, placeTimeline, type AuthoredMoment, type MusicMoment } from './analysis/moments.ts';
import { createInProcessAnalysisRunner, type AnalysisRunner } from './analysis/runner.ts';
import { computeTrackId, type TrackId } from './analysis/track-id.ts';
import type { AnalysisStatus, BeatGrid, TrackAnalysis, Waveform } from './analysis/types.ts';
import type { AudioBackend, DeckVoice, MixerVoice } from './backend.ts';
import { jogModeFor, type JogMode } from './dsp/jog.ts';
import { DEFAULT_TEMPO_RANGE, pitchBendOffset, tempoRangeFraction, tempoRate, type TempoRange } from './dsp/rate.ts';
import { DEFAULT_PLATTER_SPEED, platterSpeedFactor, type PlatterSpeed } from './dsp/turntable.ts';
import { estimatePosition } from './estimate.ts';
import type { EqBandCount } from './mixer/eq.ts';
import { applyMixerCommand, createMixerState, isMixerCommandType, mixerParams, mixerSnapshot, type MixerCommand } from './mixer/state.ts';
import { describeLoadError } from './load-errors.ts';
import { NO_TAGS, readTags, type TrackTags } from './tags.ts';
import type { FromPlayhead, PlayheadReport, ToPlayhead } from './playhead/messages.ts';
import { createSamplerRuntime, type Repeater, type SyncSource } from './sampler/runtime.ts';
import { isSamplerCommandType, type SamplerCommand } from './sampler/state.ts';
import {
  ANY_DECK_MODEL,
  DECK_IDS,
  HOT_CUE_COUNT,
  validateCommand,
  type DeckModelCapabilities,
  type AudioState,
  type DeckId,
  type DeckSnapshot,
  type EngineCommand,
  type EngineEvent,
  type EngineSnapshot,
  type TrackInfo,
} from './protocol.ts';

export interface Engine {
  /** Sends one command. Invalid or impossible commands produce a `CommandRejected` event. */
  send(command: EngineCommand): void;
  /** Listens to every engine event. Returns a function that stops listening. */
  subscribe(listener: (event: EngineEvent) => void): () => void;
  /** The engine's state now, with playhead positions estimated for the current audio time. */
  getSnapshot(): EngineSnapshot;
}

export interface EngineOptions {
  backend: AudioBackend;
  /** The Mixer Model's capabilities (ADR-0011). The EQ has 3 bands unless it says 4. */
  mixer?: { eqBands?: EqBandCount };
  /**
   * Where Track analysis runs. The app gives it a Web Worker
   * (`createWorkerAnalysisRunner`); without one it runs in-process, as tests do.
   */
  analysis?: AnalysisRunner;
  /**
   * Where analysis is kept by TrackId (ADR-0018). A Track found here, even
   * renamed, loads with its saved analysis and corrections instead of being
   * analysed again. Without one, every Track is analysed.
   */
  cache?: AnalysisCache;
  /**
   * How the Drum Machine's scheduler runs: every 25 ms on a timer unless
   * given. Tests pass one they drive by hand, with the fake backend's clock.
   */
  repeat?: Repeater;
}

/** Commands for one Deck: everything but starting the engine, the Mixer's and the sampler's. */
type DeckCommandOf = Exclude<EngineCommand, { type: 'engine.start' } | MixerCommand | SamplerCommand>;

/** The sampler locks only to a Deck playing forwards at least this fast. */
const SYNC_MIN_RATE = 0.25;


interface DeckState {
  voice: DeckVoice | null;
  track: TrackInfo | null;
  loading: string | null;
  loadSerial: number;
  pendingFileName: string | null;
  /** The tags read from the file being loaded, until the Playhead has it. */
  pendingTags: TrackTags;
  /** The TrackId of the file being loaded, until the Playhead has it. */
  pendingTrackId: TrackId | null;
  /** Cached analysis for the file being loaded, applied once the Playhead has it. */
  pendingAnalysis: TrackAnalysis | null;
  /** The loaded Track's TrackId, or null when it couldn't be hashed. */
  trackId: TrackId | null;
  report: PlayheadReport | null;
  tempoFader: number;
  tempoRange: TempoRange;
  pitchBend: number;
  keyLock: boolean;
  keyLockAvailable: boolean;
  vinylMode: boolean;
  reverse: boolean;
  slip: boolean;
  platterSpeed: PlatterSpeed;
  capabilities: DeckModelCapabilities;
  hotCues: (number | null)[];
  /** The loop command the playhead is answering, for rejection messages. */
  lastLoopCommand: string;
  analysis: AnalysisStatus;
  beatGrid: BeatGrid | null;
  drops: readonly number[];
  /** The Track's Music Moments (ADR-0060), on bar lines, its Drops the Drop markers. */
  moments: readonly MusicMoment[];
  /** Detected moments from analysis, kept so a corrected Beat Grid or Drop can place them again. */
  analysedMoments: readonly MusicMoment[];
  /** Authored moments for the Track being loaded or loaded (a bundled Track's), which win over detected ones. */
  authoredMoments: readonly AuthoredMoment[] | null;
  pendingAuthoredMoments: readonly AuthoredMoment[] | null;
  /** The player's own moments, by bar, without Drops (#221), which win over authored and detected ones. Saved with the analysis. */
  editedMoments: readonly AuthoredMoment[] | null;
  waveform: Waveform | null;
  quantize: boolean;
  /** Audio-clock times of the current tap tempo run. */
  taps: number[];
}

const TRANSPORT_COMMANDS = new Set<EngineCommand['type']>([
  'deck.play',
  'deck.pause',
  'deck.cue',
  'deck.seek',
  'deck.loopIn',
  'deck.loopOut',
  'deck.setLoop',
  'deck.loopExit',
  'deck.reloop',
  'deck.loopHalve',
  'deck.loopDouble',
  'deck.setHotCue',
  'deck.triggerHotCue',
  'deck.sync',
  'deck.beatJump',
  'deck.beatLoop',
  'deck.tapTempo',
  'deck.shiftBeatGrid',
  'deck.setDownbeat',
  'deck.halveBpm',
  'deck.doubleBpm',
  'deck.addDrop',
  'deck.moveDrop',
  'deck.deleteDrop',
  'deck.setMoments',
  'deck.resetMoments',
]);

/** Commands that change a Deck's BPM, which the effects section syncs to. */
const TEMPO_COMMANDS = new Set<EngineCommand['type']>(['deck.setTempo', 'deck.setTempoRange', 'deck.setPlatterSpeed', 'deck.sync', 'deck.setCapabilities']);

/** Commands that change a Beat Grid, which needs one to work on. */
const GRID_COMMANDS = new Set<EngineCommand['type']>([
  'deck.sync',
  'deck.beatJump',
  'deck.beatLoop',
  'deck.shiftBeatGrid',
  'deck.setDownbeat',
  'deck.halveBpm',
  'deck.doubleBpm',
  'deck.setMoments',
  'deck.resetMoments',
]);

export function createEngine({ backend, mixer: mixerOptions, analysis: analysisRunner = createInProcessAnalysisRunner(), cache, repeat }: EngineOptions): Engine {
  const listeners = new Set<(event: EngineEvent) => void>();
  const decks = Object.fromEntries(DECK_IDS.map((deck) => [deck, newDeckState()])) as Record<DeckId, DeckState>;
  // Mixer controls can move before the night starts; the graph picks them up when it's built.
  let mixer = createMixerState(mixerOptions?.eqBands ?? 3);
  let mixerVoice: MixerVoice | null = null;
  let audio: AudioState = 'suspended';
  let info: { sampleRate: number; baseLatency: number } | null = null;
  let version = 0;
  let cached: { version: number; time: number; snapshot: EngineSnapshot } | null = null;
  const sampler = createSamplerRuntime({ currentTime: () => (info ? backend.currentTime() : 0), sync: syncSource, ...(repeat ? { repeat } : {}) });

  const emit = (event: EngineEvent) => {
    version += 1;
    for (const listener of listeners) listener(event);
  };
  const reject = (command: string, reason: string) => emit({ type: 'CommandRejected', command, reason });
  const setAudio = (state: AudioState) => {
    if (state === audio) return;
    audio = state;
    emit({ type: 'AudioStateChanged', state });
  };

  function start(): void {
    if (audio !== 'suspended' || info) {
      reject('engine.start', audio === 'starting' ? 'The engine is already starting' : 'The engine has already started');
      return;
    }
    setAudio('starting');
    // The analysis Worker starts now, so it's ready before the first Track loads.
    analysisRunner.prepare?.();
    backend.onStateChange((state) => {
      if (info) setAudio(state);
    });
    // `backend.start()` creates and resumes the context synchronously, inside the user gesture.
    backend.start().then(
      (started) => {
        info = { sampleRate: started.sampleRate, baseLatency: started.baseLatency };
        mixerVoice = backend.mixer(mixer.eqBands);
        mixerVoice.apply(mixerParams(mixer, info.sampleRate, effectBpm()));
        sampler.connect(backend.sampler(), info.sampleRate);
        for (const deck of DECK_IDS) connectDeck(deck);
        setAudio('running');
        emit({ type: 'EngineStarted', ...started });
        // Samples chosen (or restored) before the night started decode now there's an audio context.
        for (const waiting of waitingSamples.splice(0)) void loadSample(waiting);
      },
      (error: unknown) => {
        setAudio('suspended');
        emit({ type: 'EngineFailed', message: error instanceof Error ? error.message : String(error) });
      },
    );
  }

  function connectDeck(deck: DeckId): void {
    const state = decks[deck];
    const voice = backend.voice(deck);
    state.voice = voice;
    voice.onMessage((message) => receive(deck, message));
    voice.post({ type: 'setTempoRate', rate: deckRate(state) });
    voice.post({ type: 'setBend', offset: pitchBendOffset(state.pitchBend) });
    voice.post({ type: 'setKeyLock', enabled: state.keyLock });
    voice.post({ type: 'setQuantize', enabled: state.quantize });
    voice.post({ type: 'setReverse', enabled: state.reverse });
    voice.post({ type: 'setSlip', enabled: state.slip });
  }

  /** Sends a message to a Deck's playhead if the night has started; before then, `connectDeck` sends the state. */
  function postIfConnected(deck: DeckId, message: ToPlayhead): void {
    decks[deck].voice?.post(message);
  }

  /**
   * Puts a Deck Model's capabilities in force (ADR-0011): anything the model
   * can't do is switched off, and settings it doesn't have go back to ones it
   * does.
   */
  function setCapabilities(deck: DeckId, capabilities: DeckModelCapabilities): void {
    const state = decks[deck];
    state.capabilities = { ...capabilities, platterSpeeds: [...capabilities.platterSpeeds], tempoRanges: [...capabilities.tempoRanges] };
    if (!capabilities.reverse && state.reverse) {
      state.reverse = false;
      postIfConnected(deck, { type: 'setReverse', enabled: false });
    }
    if (!capabilities.slip && state.slip) {
      state.slip = false;
      postIfConnected(deck, { type: 'setSlip', enabled: false });
    }
    if (!capabilities.keyLock && state.keyLock) {
      state.keyLock = false;
      postIfConnected(deck, { type: 'setKeyLock', enabled: false });
    }
    if (capabilities.vinylMode === 'always') state.vinylMode = true;
    if (!capabilities.platterSpeeds.includes(state.platterSpeed)) state.platterSpeed = capabilities.platterSpeeds[0]!;
    if (!capabilities.tempoRanges.includes(state.tempoRange)) state.tempoRange = nearestRange(state.tempoRange, capabilities.tempoRanges);
    postIfConnected(deck, { type: 'setTempoRate', rate: deckRate(state) });
  }

  /** Why a Deck command is beyond the Deck Model's capabilities, or null if it isn't. */
  function beyondCapabilities(command: DeckCommandOf): string | null {
    const { capabilities } = decks[command.deck];
    switch (command.type) {
      case 'deck.setReverse':
        return command.enabled && !capabilities.reverse ? "This Deck Model can't play in reverse" : null;
      case 'deck.setSlip':
        return command.enabled && !capabilities.slip ? 'This Deck Model has no slip mode' : null;
      case 'deck.setKeyLock':
        return command.enabled && !capabilities.keyLock ? 'This Deck Model has no key lock' : null;
      case 'deck.setVinylMode':
        return !command.enabled && capabilities.vinylMode === 'always' ? "A turntable's record always scratches" : null;
      case 'deck.setPlatterSpeed':
        return capabilities.platterSpeeds.includes(command.speed) ? null : `This Deck Model can't play at ${command.speed} RPM`;
      case 'deck.setTempoRange':
        return capabilities.tempoRanges.includes(command.range) ? null : `This Deck Model has no ${command.range === 'wide' ? 'wide' : `±${command.range}%`} tempo range`;
      default:
        return null;
    }
  }

  function receive(deck: DeckId, message: FromPlayhead): void {
    const state = decks[deck];
    version += 1;
    switch (message.type) {
      case 'report':
        state.report = message;
        return;
      case 'loaded': {
        state.trackId = state.pendingTrackId;
        state.track = {
          fileName: state.pendingFileName ?? 'Untitled',
          durationSeconds: message.durationSeconds,
          tags: state.pendingTags,
          ...(state.trackId ? { trackId: state.trackId } : {}),
        };
        const cachedAnalysis = state.pendingAnalysis;
        state.pendingFileName = null;
        state.pendingTags = NO_TAGS;
        state.pendingTrackId = null;
        state.pendingAnalysis = null;
        state.loading = null;
        state.hotCues = emptyHotCues();
        emit({ type: 'TrackLoaded', deck, ...state.track });
        // A Track loaded before comes back with its saved analysis, without analysing it again.
        if (cachedAnalysis) applyAnalysis(deck, cachedAnalysis, true);
        return;
      }
      case 'started':
        emit({ type: 'PlaybackStarted', deck, positionSeconds: message.seconds });
        return;
      case 'paused':
        emit({ type: 'PlaybackPaused', deck, positionSeconds: message.seconds });
        return;
      case 'ended':
        emit({ type: 'TrackEnded', deck });
        return;
      case 'cueSet':
        emit({ type: 'CueSet', deck, positionSeconds: message.seconds });
        return;
      case 'cueReturned':
        emit({ type: 'CueReturned', deck, positionSeconds: message.seconds });
        return;
      case 'captured': {
        const [kind, index, serial] = message.tag.split(':');
        if (kind === 'hotCue' && Number(serial) === state.loadSerial) {
          state.hotCues[Number(index)] = message.seconds;
          emit({ type: 'HotCueSet', deck, index: Number(index), positionSeconds: message.seconds });
        }
        return;
      }
      case 'loopInSet':
        emit({ type: 'LoopInSet', deck, positionSeconds: message.seconds });
        return;
      case 'loopSet':
        emit({ type: 'LoopSet', deck, startSeconds: message.startSeconds, endSeconds: message.endSeconds });
        return;
      case 'loopExited':
        emit({ type: 'LoopExited', deck });
        return;
      case 'loopRejected':
        reject(state.lastLoopCommand, message.reason);
        return;
      case 'dropCrossed':
        emit({ type: 'DropCrossed', deck, index: message.index, seconds: message.seconds });
        return;
      case 'keyLockReady':
        state.keyLockAvailable = true;
        emit({ type: 'KeyLockAvailable', deck });
        return;
      case 'keyLockFailed':
        state.keyLockAvailable = false;
        emit({ type: 'KeyLockUnavailable', deck, message: message.message });
        return;
      default:
        return;
    }
  }

  async function load(deck: DeckId, file: Blob, fileName: string, authored: readonly AuthoredMoment[] | null): Promise<void> {
    const state = decks[deck];
    const serial = ++state.loadSerial;
    state.pendingAuthoredMoments = authored;
    state.loading = fileName;
    emit({ type: 'TrackLoading', deck, fileName });
    const fail = (error: ReturnType<typeof describeLoadError>) => {
      if (serial !== state.loadSerial) return;
      state.loading = null;
      emit({ type: 'TrackLoadFailed', deck, fileName, ...error });
    };
    try {
      // Everything happens in this tab: the file is read and decoded locally and never uploaded (ADR-0017).
      const bytes = await file.arrayBuffer();
      if (bytes.byteLength === 0) {
        fail(describeLoadError('empty', fileName));
        return;
      }
      // Tags are read first: decoding may detach the buffer. Genre and Key come only from tags (ADR-0021).
      const tags = readTags(new Uint8Array(bytes));
      // The TrackId is the hash of a copy of the bytes, worked out while the file decodes (ADR-0018).
      const hashing = identify(bytes.slice(0));
      const decoded = await backend.decode(bytes).catch(() => null);
      if (!decoded) {
        fail(describeLoadError(null, fileName, file.type));
        return;
      }
      if (serial !== state.loadSerial) return;
      if (decoded.channels.length === 0 || decoded.channels[0]!.length === 0) {
        fail(describeLoadError('empty', fileName));
        return;
      }
      const trackId = await hashing;
      const cachedAnalysis = trackId && cache ? await cache.get(trackId).catch(() => null) : null;
      if (serial !== state.loadSerial) return;
      state.pendingFileName = fileName;
      state.pendingTags = tags;
      state.pendingTrackId = trackId;
      state.pendingAnalysis = cachedAnalysis;
      Object.assign(state, { analysis: 'analysing', beatGrid: null, drops: [], moments: [], analysedMoments: [], authoredMoments: state.pendingAuthoredMoments, editedMoments: null, waveform: null, taps: [] } satisfies Partial<DeckState>);
      // The analysis copy is made before the channels are transferred to the playhead.
      const input = cachedAnalysis ? null : analysisInput(decoded.channels, decoded.sampleRate);
      state.voice!.post({ type: 'load', channels: decoded.channels, sampleRate: decoded.sampleRate }, decoded.channels.map((channel) => channel.buffer));
      emit({ type: 'TrackAnalysing', deck });
      if (!input) return;
      analysisRunner.analyse(input).then(
        (analysis) => {
          if (serial !== state.loadSerial) return;
          applyAnalysis(deck, analysis, false);
          saveAnalysis(deck);
        },
        (error: unknown) => {
          if (serial !== state.loadSerial) return;
          state.analysis = 'failed';
          emit({ type: 'TrackAnalysisFailed', deck, message: error instanceof Error ? error.message : String(error) });
        },
      );
    } catch {
      fail(describeLoadError('corrupt', fileName));
    }
  }

  /** The TrackId of a file's bytes, from the analysis Worker where there is one. Null if it can't be worked out. */
  async function identify(bytes: ArrayBuffer): Promise<TrackId | null> {
    try {
      return await (analysisRunner.trackId ? analysisRunner.trackId(bytes) : computeTrackId(bytes));
    } catch {
      return null;
    }
  }

  function applyAnalysis(deck: DeckId, analysis: TrackAnalysis, fromCache: boolean): void {
    const state = decks[deck];
    state.analysis = 'ready';
    state.waveform = analysis.waveform;
    // A grid tapped in while the analysis ran is the player's, so it stays.
    if (!state.beatGrid?.edited) state.beatGrid = analysis.beatGrid;
    state.drops = Object.freeze([...analysis.drops].toSorted((a, b) => a - b));
    // A cache written before Music Moments has none (ADR-0060).
    state.analysedMoments = Object.freeze([...(analysis.moments ?? [])]);
    // The player's edited moments, saved with the analysis, win over detected and authored ones (#221).
    state.editedMoments = analysis.editedMoments ? Object.freeze(analysis.editedMoments.map((moment) => ({ ...moment }))) : null;
    placeMoments(state);
    sendGrid(deck);
    resyncEffects();
    post(deck, { type: 'setDrops', seconds: [...state.drops] });
    emit({ type: 'TrackAnalysed', deck, beatGrid: state.beatGrid, drops: state.drops, cached: fromCache });
  }

  /** Saves the Deck's analysis, with the player's corrections, under its TrackId (ADR-0018). */
  function saveAnalysis(deck: DeckId): void {
    const state = decks[deck];
    // Analysis can finish before the Playhead has the Track, while its TrackId is still pending.
    const trackId = state.trackId ?? state.pendingTrackId;
    if (!cache || !trackId || state.analysis !== 'ready' || !state.waveform) return;
    try {
      void Promise.resolve(cache.put(trackId, { beatGrid: state.beatGrid, drops: [...state.drops], moments: [...state.analysedMoments], editedMoments: state.editedMoments ? state.editedMoments.map((moment) => ({ ...moment })) : null, waveform: state.waveform })).catch(() => {});
    } catch {
      // A cache that can't save only means the Track is analysed again next time.
    }
  }

  /** Tells the playhead about the Deck's Beat Grid, for quantised loops. */
  function sendGrid(deck: DeckId): void {
    const grid = decks[deck].beatGrid;
    post(deck, { type: 'setBeatGrid', grid: grid ? { firstBeatSeconds: grid.firstDownbeatSeconds, beatSeconds: beatSeconds(grid) } : null });
  }

  /**
   * Places the Deck's Music Moments on its Beat Grid: the player's edited
   * ones (#221), else the authored ones a bundled Track came with, else the
   * detected ones, snapped to bar lines, with the Drop markers as their Drops
   * (ADR-0060).
   */
  function placeMoments(state: DeckState): void {
    state.moments = Object.freeze(placeTimeline(state.beatGrid, state.drops, { edited: state.editedMoments, authored: state.authoredMoments, analysed: state.analysedMoments }));
  }

  /**
   * Replaces the Deck's timeline with one the player edited (#221): its Drops
   * become the Drop markers, and every other moment snaps to a bar line and is
   * saved with the analysis. Visual only: nothing here reaches the game but
   * the Drop markers, which it already reads (ADR-0060).
   */
  function setMoments(deck: DeckId, moments: readonly MusicMoment[]): void {
    const state = decks[deck];
    const checked = checkEditedTimeline(moments, state.beatGrid, state.track!.durationSeconds);
    if ('problem' in checked) {
      reject('deck.setMoments', checked.problem);
      return;
    }
    state.editedMoments = Object.freeze(checked.edited);
    commitTimeline(deck, checked.drops);
  }

  /** Forgets the player's edited moments, going back to the authored or detected ones. The Drop markers stay. */
  function resetMoments(deck: DeckId): void {
    decks[deck].editedMoments = null;
    commitTimeline(deck, [...decks[deck].drops]);
  }

  function commitTimeline(deck: DeckId, drops: number[]): void {
    const state = decks[deck];
    const dropsChanged = drops.length !== state.drops.length || drops.some((drop, index) => drop !== state.drops[index]);
    if (dropsChanged) {
      state.drops = Object.freeze(drops.toSorted((a, b) => a - b));
      post(deck, { type: 'setDrops', seconds: [...state.drops] });
    }
    placeMoments(state);
    if (dropsChanged) emit({ type: 'DropsChanged', deck, drops: state.drops });
    emit({ type: 'MomentsChanged', deck, moments: state.moments, edited: state.editedMoments !== null });
    saveAnalysis(deck);
  }

  function changeGrid(deck: DeckId, grid: BeatGrid): void {
    decks[deck].beatGrid = grid;
    placeMoments(decks[deck]);
    sendGrid(deck);
    resyncEffects();
    emit({ type: 'BeatGridChanged', deck, beatGrid: grid });
    saveAnalysis(deck);
  }

  function changeDrops(deck: DeckId, drops: number[]): void {
    const state = decks[deck];
    state.drops = Object.freeze(drops.toSorted((a, b) => a - b));
    placeMoments(state);
    post(deck, { type: 'setDrops', seconds: [...state.drops] });
    emit({ type: 'DropsChanged', deck, drops: state.drops });
    saveAnalysis(deck);
  }

  /** The playhead position now, estimated between reports (ADR-0003). */
  function positionNow(state: DeckState, now = backend.currentTime()): number {
    return state.report && state.track ? estimatePosition(state.report, now, state.track.durationSeconds) : 0;
  }

  function sync(deck: DeckId): void {
    const state = decks[deck];
    const to = otherDeck(deck);
    const other = decks[to];
    if (!other.track || !other.beatGrid) {
      reject('deck.sync', `There's no Beat Grid on the ${to} Deck to sync to`);
      return;
    }
    const grid = state.beatGrid!;
    const otherBpm = other.beatGrid.bpm * deckRate(other);
    // The tempo fader's share of the rate: the platter speed does the rest.
    const rate = otherBpm / grid.bpm / platterSpeedFactor(state.platterSpeed);
    const range = rangeFor(rate, state.tempoRange, state.capabilities.tempoRanges);
    if (range === null) {
      reject('deck.sync', `${otherBpm.toFixed(1)} BPM is out of this Deck's tempo range`);
      return;
    }
    state.tempoRange = range;
    state.tempoFader = Math.max(-1, Math.min(1, (rate - 1) / tempoRangeFraction(range)));
    post(deck, { type: 'setTempoRate', rate: deckRate(state) });
    // Both positions are estimated for the same instant, then the playhead moves by the difference.
    const now = backend.currentTime();
    const beats = phaseDifference(beatPhase(grid, positionNow(state, now)), beatPhase(other.beatGrid, positionNow(other, now)));
    if (beats !== 0) post(deck, { type: 'shift', seconds: beats * beatSeconds(grid) });
    emit({ type: 'DeckSynced', deck, to, bpm: otherBpm });
  }

  function beatJump(deck: DeckId, beats: number): void {
    const state = decks[deck];
    const seconds = beats * beatSeconds(state.beatGrid!);
    const target = positionNow(state) + seconds;
    if (target < 0 || target > state.track!.durationSeconds) {
      reject('deck.beatJump', `Jumping ${beats > 0 ? 'forward' : 'back'} ${Math.abs(beats)} beats would leave the Track`);
      return;
    }
    post(deck, { type: 'shift', seconds });
    emit({ type: 'BeatJumped', deck, beats });
  }

  function tapTempo(deck: DeckId): void {
    const state = decks[deck];
    const now = backend.currentTime();
    const last = state.taps.at(-1);
    if (last === undefined || now - last > TAP_RESET_SECONDS || now <= last) state.taps = [];
    state.taps.push(now);
    if (state.taps.length < MIN_TAPS) return;
    const bpm = tapTempoBpm(state.taps, deckRate(state));
    if (bpm === null) return;
    const position = positionNow(state, now);
    const grid = state.beatGrid
      ? retempoBeatGrid(state.beatGrid, bpm, position)
      : createBeatGrid({ bpm, firstDownbeatSeconds: position, confidence: 1 }, true);
    changeGrid(deck, { ...grid, confidence: 1 });
  }

  /** A corrected grid counts as confident: the player has checked it. */
  function correctGrid(deck: DeckId, command: string, grid: BeatGrid | null, reason = 'That would put the BPM out of range'): void {
    if (!grid) {
      reject(command, reason);
      return;
    }
    changeGrid(deck, { ...grid, confidence: 1 });
  }

  function addDrop(deck: DeckId, seconds: number, replacing: number | null): void {
    const state = decks[deck];
    const command = replacing === null ? 'deck.addDrop' : 'deck.moveDrop';
    if (seconds > state.track!.durationSeconds) {
      reject(command, 'The Drop marker must lie within the Track');
      return;
    }
    const others = state.drops.filter((_, index) => index !== replacing);
    if (others.some((other) => Math.abs(other - seconds) < MIN_DROP_SPACING_SECONDS)) {
      reject(command, "There's already a Drop marker there");
      return;
    }
    changeDrops(deck, [...others, seconds]);
  }

  function post(deck: DeckId, message: ToPlayhead): void {
    decks[deck].voice!.post(message);
  }

  function handleMixerCommand(command: MixerCommand): void {
    const result = applyMixerCommand(mixer, command);
    if ('reason' in result) {
      reject(command.type, result.reason);
      return;
    }
    mixer = result.state;
    version += 1;
    applyMixer();
  }

  function applyMixer(): void {
    if (mixerVoice && info) mixerVoice.apply(mixerParams(mixer, info.sampleRate, effectBpm()));
  }

  /**
   * The tempo the effects section syncs to: the target Channel's Deck, or for
   * the master the Deck heard loudest. Null (the effects fall back to 120 BPM)
   * when that Deck has no Beat Grid.
   */
  function effectBpm(): number | null {
    const { target } = mixer.effects;
    if (target !== 'master') return playingBpm(decks[target]);
    const heard = mixerSnapshot(mixer).channels;
    const [loud, quiet] = heard.left.audibleGain >= heard.right.audibleGain ? (['left', 'right'] as const) : (['right', 'left'] as const);
    return playingBpm(decks[loud]) ?? playingBpm(decks[quiet]);
  }

  /**
   * The Deck the sampler locks to (ADR-0049): of the Decks playing forwards
   * with a Beat Grid, the one heard loudest on the master. While a record is
   * scratched its motor's speed stands in for its jumpy playback rate. With
   * `only`, a Sampler Model's unit synced to one Deck (ADR-0056), that Deck
   * if it's playing forwards with a Beat Grid.
   */
  function syncSource(now: number, only?: DeckId): SyncSource | null {
    const heard = mixerSnapshot(mixer).channels;
    let best: SyncSource | null = null;
    for (const deck of only ? [only] : DECK_IDS) {
      const { report, track, beatGrid } = decks[deck];
      if (!report?.playing || !track || !beatGrid) continue;
      const rate = report.jogMode === 'scratch' ? report.motorRate : report.rate;
      if (rate < SYNC_MIN_RATE) continue;
      if (best && heard[deck].audibleGain <= heard[best.deck].audibleGain) continue;
      best = { deck, grid: beatGrid, positionSeconds: estimatePosition(report, now, track.durationSeconds), rate };
    }
    return best;
  }

  /** The latest load on each unit's pad, so an older one finishing late is ignored. */
  const sampleLoads = new Map<string, number>();
  /** Samples to load once the night starts: decoding needs the audio context. */
  const waitingSamples: Extract<SamplerCommand, { type: 'sampler.loadSample' }>[] = [];
  const forgetWaiting = (unit: string, pad: number) => {
    const index = waitingSamples.findIndex((waiting) => waiting.sampler === unit && waiting.pad === pad);
    if (index >= 0) waitingSamples.splice(index, 1);
  };
  let sampleLoadSerial = 0;

  /** Decodes the player's own sample, locally (ADR-0017), and puts it on the pad (#184). A file that can't be decoded leaves the pad as it was. */
  async function loadSample(command: Extract<SamplerCommand, { type: 'sampler.loadSample' }>): Promise<void> {
    const key = `${command.sampler}:${command.pad}`;
    const serial = ++sampleLoadSerial;
    sampleLoads.set(key, serial);
    const fail = (error: ReturnType<typeof describeLoadError>) => {
      if (sampleLoads.get(key) !== serial) return;
      emit({ type: 'SampleLoadFailed', sampler: command.sampler, pad: command.pad, fileName: command.fileName, message: error.message });
    };
    try {
      const bytes = await command.file.arrayBuffer();
      if (bytes.byteLength === 0) {
        fail(describeLoadError('empty', command.fileName));
        return;
      }
      const decoded = await backend.decode(bytes).catch(() => null);
      if (sampleLoads.get(key) !== serial) return;
      if (!decoded) {
        fail(describeLoadError(null, command.fileName, command.file.type));
        return;
      }
      if (decoded.channels.length === 0 || decoded.channels[0]!.length === 0) {
        fail(describeLoadError('empty', command.fileName));
        return;
      }
      const event = sampler.setSample(command.sampler, command.pad, { name: command.fileName, audio: { sampleRate: decoded.sampleRate, channels: decoded.channels as Float32Array<ArrayBuffer>[] } });
      version += 1;
      emit(event);
    } catch {
      fail(describeLoadError(null, command.fileName, command.file.type));
    }
  }

  function handleSamplerCommand(command: SamplerCommand): void {
    if (command.type === 'sampler.loadSample') {
      forgetWaiting(command.sampler, command.pad);
      if (info) void loadSample(command);
      else waitingSamples.push(command);
      return;
    }
    // Clearing a pad also forgets a load still on its way, or waiting for the night to start.
    if (command.type === 'sampler.clearSample') {
      sampleLoads.delete(`${command.sampler}:${command.pad}`);
      forgetWaiting(command.sampler, command.pad);
    }
    const result = sampler.handle(command);
    if ('reason' in result) {
      reject(command.type, result.reason);
      return;
    }
    version += 1;
    emit(result.event);
  }

  /** Re-syncs the effects after a Deck's tempo or Beat Grid changes, while they're on. */
  function resyncEffects(): void {
    if (mixer.effects.on) applyMixer();
  }

  function handleDeckCommand(command: DeckCommandOf): void {
    const { deck } = command;
    const state = decks[deck];
    if (command.type === 'deck.setCapabilities') {
      // The Booth can change before the night starts, so this needs no playhead.
      version += 1;
      setCapabilities(deck, command.capabilities);
      return;
    }
    const beyond = beyondCapabilities(command);
    if (beyond) {
      reject(command.type, beyond);
      return;
    }
    if (!state.voice) {
      reject(command.type, 'Start the night first');
      return;
    }
    if (TRANSPORT_COMMANDS.has(command.type) && !state.track) {
      reject(command.type, `No Track is loaded on the ${deck} Deck`);
      return;
    }
    if (GRID_COMMANDS.has(command.type) && !state.beatGrid) {
      reject(command.type, state.analysis === 'analysing' ? 'The Track is still being analysed' : `The ${deck} Deck's Track has no Beat Grid yet. Tap the tempo to make one`);
      return;
    }
    version += 1;
    handleDeckCommandNow(command);
    if (TEMPO_COMMANDS.has(command.type)) resyncEffects();
  }

  function handleDeckCommandNow(command: DeckCommandOf): void {
    const { deck } = command;
    const state = decks[deck];
    switch (command.type) {
      case 'deck.load':
        void load(deck, command.file, command.fileName, command.moments ? Object.freeze(command.moments.map((moment) => ({ ...moment }))) : null);
        return;
      case 'deck.play':
        post(deck, command.motorRampSeconds ? { type: 'play', rampSeconds: command.motorRampSeconds } : { type: 'play' });
        return;
      case 'deck.pause':
        post(deck, command.motorRampSeconds ? { type: 'pause', rampSeconds: command.motorRampSeconds } : { type: 'pause' });
        return;
      case 'deck.cue':
        post(deck, { type: 'cue', pressed: command.pressed });
        return;
      case 'deck.seek':
        post(deck, { type: 'seek', seconds: command.seconds });
        return;
      case 'deck.setTempo':
        state.tempoFader = command.fader;
        post(deck, { type: 'setTempoRate', rate: deckRate(state) });
        return;
      case 'deck.setTempoRange':
        state.tempoRange = command.range;
        post(deck, { type: 'setTempoRate', rate: deckRate(state) });
        return;
      case 'deck.setPlatterSpeed':
        state.platterSpeed = command.speed;
        post(deck, { type: 'setTempoRate', rate: deckRate(state) });
        return;
      case 'deck.setReverse':
        state.reverse = command.enabled;
        post(deck, { type: 'setReverse', enabled: command.enabled });
        return;
      case 'deck.setSlip':
        state.slip = command.enabled;
        post(deck, { type: 'setSlip', enabled: command.enabled });
        return;
      case 'deck.pitchBend':
        state.pitchBend = command.amount;
        post(deck, { type: 'setBend', offset: pitchBendOffset(command.amount) });
        return;
      case 'deck.setKeyLock':
        state.keyLock = command.enabled;
        post(deck, { type: 'setKeyLock', enabled: command.enabled });
        return;
      case 'deck.setVinylMode':
        state.vinylMode = command.enabled;
        return;
      case 'deck.jog':
        post(deck, jogMessage(command, state.vinylMode));
        return;
      case 'deck.loopIn':
      case 'deck.loopOut':
      case 'deck.loopExit':
      case 'deck.reloop':
      case 'deck.loopHalve':
      case 'deck.loopDouble':
      case 'deck.setLoop':
        state.lastLoopCommand = command.type;
        post(deck, loopMessage(command));
        return;
      case 'deck.setHotCue':
        post(deck, { type: 'capture', tag: `hotCue:${command.index}:${state.loadSerial}` });
        return;
      case 'deck.triggerHotCue': {
        const seconds = state.hotCues[command.index];
        if (seconds === null || seconds === undefined) {
          reject(command.type, `Hot cue ${command.index + 1} is empty`);
          return;
        }
        post(deck, { type: 'jump', seconds, play: true });
        emit({ type: 'HotCueTriggered', deck, index: command.index, positionSeconds: seconds });
        return;
      }
      case 'deck.clearHotCue':
        if (state.hotCues[command.index] !== null) {
          state.hotCues[command.index] = null;
          emit({ type: 'HotCueCleared', deck, index: command.index });
        }
        return;
      case 'deck.sync':
        sync(deck);
        return;
      case 'deck.beatJump':
        beatJump(deck, command.beats);
        return;
      case 'deck.beatLoop': {
        const grid = state.beatGrid!;
        const loopStart = Math.max(0, beatAtOrBefore(grid, positionNow(state)));
        state.lastLoopCommand = command.type;
        post(deck, { type: 'setLoop', startSeconds: loopStart, endSeconds: loopStart + command.beats * beatSeconds(grid) });
        return;
      }
      case 'deck.setQuantize':
        state.quantize = command.enabled;
        post(deck, { type: 'setQuantize', enabled: command.enabled });
        return;
      case 'deck.tapTempo':
        tapTempo(deck);
        return;
      case 'deck.shiftBeatGrid':
        correctGrid(deck, command.type, shiftBeatGrid(state.beatGrid!, command.seconds));
        return;
      case 'deck.setDownbeat':
        correctGrid(deck, command.type, setDownbeat(state.beatGrid!, positionNow(state)));
        return;
      case 'deck.halveBpm':
        correctGrid(deck, command.type, scaleBpm(state.beatGrid!, 0.5), 'The BPM is as low as it can go');
        return;
      case 'deck.doubleBpm':
        correctGrid(deck, command.type, scaleBpm(state.beatGrid!, 2), 'The BPM is as high as it can go');
        return;
      case 'deck.addDrop':
        addDrop(deck, command.seconds, null);
        return;
      case 'deck.moveDrop':
        if (command.index >= state.drops.length) {
          reject(command.type, `There's no Drop marker ${command.index + 1}`);
          return;
        }
        addDrop(deck, command.seconds, command.index);
        return;
      case 'deck.deleteDrop':
        if (command.index >= state.drops.length) {
          reject(command.type, `There's no Drop marker ${command.index + 1}`);
          return;
        }
        changeDrops(
          deck,
          state.drops.filter((_, index) => index !== command.index),
        );
        return;
      case 'deck.setMoments':
        setMoments(deck, command.moments);
        return;
      case 'deck.resetMoments':
        resetMoments(deck);
        return;
      default:
        return;
    }
  }

  function deckSnapshot(state: DeckState, now: number): DeckSnapshot {
    const report = state.report;
    const hasTrack = state.track !== null;
    return {
      track: state.track,
      loading: state.loading,
      playing: hasTrack && (report?.playing ?? false),
      positionSeconds: hasTrack && report ? estimatePosition(report, now, state.track!.durationSeconds) : 0,
      rate: hasTrack ? (report?.rate ?? 0) : 0,
      tempo: { fader: state.tempoFader, range: state.tempoRange, rate: deckRate(state) },
      pitchBend: state.pitchBend,
      platterSpeed: state.platterSpeed,
      motorRate: hasTrack ? (report?.motorRate ?? 0) : 0,
      reverse: state.reverse,
      slip: { enabled: state.slip, positionSeconds: hasTrack && report?.slipSeconds != null ? slipEstimate(report, now, state.track!.durationSeconds) : null },
      capabilities: state.capabilities,
      keyLock: { enabled: state.keyLock, active: hasTrack && (report?.keyLockActive ?? false), available: state.keyLockAvailable },
      vinylMode: state.vinylMode,
      jog: (report?.jogMode ?? null) as JogMode | null,
      cueSeconds: hasTrack ? (report?.cueSeconds ?? 0) : 0,
      hotCues: [...state.hotCues],
      loop: hasTrack && report?.loop ? { ...report.loop } : null,
      analysis: state.analysis,
      beatGrid: state.beatGrid,
      bpm: state.beatGrid ? state.beatGrid.bpm * deckRate(state) : null,
      drops: state.drops,
      moments: state.moments,
      momentsEdited: state.editedMoments !== null,
      waveform: state.waveform,
      quantize: state.quantize,
      tapCount: state.taps.length > 0 && now - state.taps.at(-1)! <= TAP_RESET_SECONDS ? state.taps.length : 0,
    };
  }

  return {
    send(command) {
      const validation = validateCommand(command);
      if (!validation.ok) {
        reject(typeof (command as { type?: unknown })?.type === 'string' ? (command as { type: string }).type : 'unknown', validation.reason);
        return;
      }
      if (command.type === 'engine.start') {
        start();
        return;
      }
      if (isMixerCommand(command)) {
        handleMixerCommand(command);
        return;
      }
      if (isSamplerCommand(command)) {
        handleSamplerCommand(command);
        return;
      }
      handleDeckCommand(command);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      const now = info ? backend.currentTime() : 0;
      if (cached && cached.version === version && cached.time === now) return cached.snapshot;
      const snapshot: EngineSnapshot = {
        audio,
        contextTime: now,
        sampleRate: info?.sampleRate ?? null,
        outputLatency: info ? backend.outputLatency() : null,
        baseLatency: info?.baseLatency ?? null,
        decks: { left: deckSnapshot(decks.left, now), right: deckSnapshot(decks.right, now) },
        mixer: mixerSnapshot(mixer, mixerVoice?.levels()),
        sampler: sampler.snapshot(now),
      };
      cached = { version, time: now, snapshot };
      return snapshot;
    },
  };
}

function isMixerCommand(command: EngineCommand): command is MixerCommand {
  return isMixerCommandType(command.type);
}

function isSamplerCommand(command: EngineCommand): command is SamplerCommand {
  return isSamplerCommandType(command.type);
}

function newDeckState(): DeckState {
  return {
    voice: null,
    track: null,
    loading: null,
    loadSerial: 0,
    pendingFileName: null,
    pendingTags: NO_TAGS,
    pendingTrackId: null,
    pendingAnalysis: null,
    trackId: null,
    report: null,
    tempoFader: 0,
    tempoRange: DEFAULT_TEMPO_RANGE,
    pitchBend: 0,
    keyLock: false,
    keyLockAvailable: false,
    vinylMode: true,
    reverse: false,
    slip: false,
    platterSpeed: DEFAULT_PLATTER_SPEED,
    capabilities: ANY_DECK_MODEL,
    hotCues: emptyHotCues(),
    lastLoopCommand: 'deck.loopOut',
    analysis: 'none',
    beatGrid: null,
    drops: Object.freeze([]),
    moments: Object.freeze([]),
    analysedMoments: Object.freeze([]),
    authoredMoments: null,
    pendingAuthoredMoments: null,
    editedMoments: null,
    waveform: null,
    quantize: false,
    taps: [],
  };
}

function otherDeck(deck: DeckId): DeckId {
  return deck === 'left' ? 'right' : 'left';
}

/** The tempo range to reach `rate` with: the current one if it can, else the narrowest of the Deck Model's ranges that can. */
function rangeFor(rate: number, current: TempoRange, ranges: readonly TempoRange[]): TempoRange | null {
  const fits = (range: TempoRange) => Math.abs(rate - 1) <= tempoRangeFraction(range) + 1e-12;
  if (fits(current)) return current;
  return ranges.toSorted((a, b) => tempoRangeFraction(a) - tempoRangeFraction(b)).find(fits) ?? null;
}

/** The range in `ranges` closest to `range`, for a Deck Model that doesn't have the one in use. */
function nearestRange(range: TempoRange, ranges: readonly TempoRange[]): TempoRange {
  const size = tempoRangeFraction(range);
  return ranges.reduce((best, candidate) => (Math.abs(tempoRangeFraction(candidate) - size) < Math.abs(tempoRangeFraction(best) - size) ? candidate : best));
}

/** The rate a Deck's motor runs at: the tempo fader's rate at the platter speed. */
/** A Deck's BPM at its tempo and platter speed, or null without a Beat Grid. */
function playingBpm(state: DeckState): number | null {
  return state.beatGrid ? state.beatGrid.bpm * deckRate(state) : null;
}

function deckRate(state: Pick<DeckState, 'tempoFader' | 'tempoRange' | 'platterSpeed'>): number {
  return tempoRate(state.tempoFader, state.tempoRange) * platterSpeedFactor(state.platterSpeed);
}

/** The silent slip playhead now, estimated from the last report: it runs forwards at the motor's speed. */
function slipEstimate(report: PlayheadReport, now: number, durationSeconds: number): number {
  const position = report.slipSeconds! + Math.max(0, now - report.contextTime) * Math.abs(report.motorRate);
  return Math.min(durationSeconds, Math.max(0, position));
}

function emptyHotCues(): (number | null)[] {
  return Array.from({ length: HOT_CUE_COUNT }, () => null);
}

function jogMessage(command: Extract<EngineCommand, { type: 'deck.jog' }>, vinylMode: boolean): ToPlayhead {
  switch (command.action) {
    case 'touch':
      return { type: 'jogTouch', mode: jogModeFor(command.zone, vinylMode) };
    case 'move':
      return { type: 'jogMove', revolutions: command.revolutions };
    default:
      return { type: 'jogRelease' };
  }
}

function loopMessage(
  command: Extract<EngineCommand, { type: 'deck.loopIn' | 'deck.loopOut' | 'deck.loopExit' | 'deck.reloop' | 'deck.loopHalve' | 'deck.loopDouble' | 'deck.setLoop' }>,
): ToPlayhead {
  switch (command.type) {
    case 'deck.loopIn':
      return { type: 'loopIn' };
    case 'deck.loopOut':
      return { type: 'loopOut' };
    case 'deck.loopExit':
      return { type: 'loopExit' };
    case 'deck.reloop':
      return { type: 'reloop' };
    case 'deck.loopHalve':
      return { type: 'loopResize', factor: 0.5 };
    case 'deck.loopDouble':
      return { type: 'loopResize', factor: 2 };
    default:
      return { type: 'setLoop', startSeconds: command.startSeconds, endSeconds: command.endSeconds };
  }
}
