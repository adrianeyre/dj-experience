/**
 * The Mixer as Web Audio nodes. It only applies numbers that the pure maths in
 * `state.ts`, `levels.ts` and `eq.ts` has already worked out (ADR-0025).
 *
 * Per channel: trim → isolator EQ (one filter chain and gain per band, summed)
 * → filter (low-pass then high-pass, crossfaded with the unfiltered signal) →
 * channel fader → crossfader → the master
 * bus. The master bus goes through the master level, a limiter and a ceiling
 * that never lets a sample past full scale. Meters read each Channel's
 * contribution to the master bus and the final output.
 *
 * Headphone cue (ADR-0012): each Channel also feeds a cue send, taken after
 * the filter and before the fader, into the cue bus. The headphone output
 * mixes the cue bus and the finished master through a matrix of gains (the
 * Cue Mix or Split Cue). The master itself never passes through the cue path,
 * so cueing can't change it.
 *
 * The effects section (PRD §3.4, §4.4): each Channel's post-crossfader
 * signal and the master bus each have a send into one effect unit (an echo, a
 * reverb, a flanger and a sweep filter, side by side). Its wet output joins
 * the master after the master bus, so it can never feed back into itself.
 * Each Channel and the master bus also pass through a dry gain, which stays at
 * 1 except under the sweep filter, which replaces part of its target's dry
 * signal with the filtered one (ADR-0049). The Mixer Model's EQ can change from 3 to 4 bands while it runs:
 * each Channel's band filters are rebuilt between its trim and its sum.
 *
 * The Venue's room (ADR-0035): the finished master reaches the headphone
 * matrix through the room effect (dry plus a convolution reverb), so the
 * player hears the master as the room does. The cue bus joins after it and
 * stays dry. The room's own sounds (crowd and ambience) go through a second
 * copy of the same effect, straight to the speakers. `output`, which meters
 * and recordings take, stays the dry master.
 */
import { DECK_IDS, type DeckId } from '../protocol.ts';
import { EQ_LAYOUTS, eqBandStages, type EqBandCount } from './eq.ts';
import { dbToGain, FILTER_HIGHPASS_OPEN_HZ, FILTER_RESONANCE_DB, lowpassOpenHz } from './levels.ts';
import type { HeadphoneMatrix } from './cue.ts';
import { MAX_ECHO_SECONDS, SWEEP_Q } from './effects.ts';
import { roomImpulse, sameRoomShape, type RoomShape } from './room.ts';
import type { ChannelParams, MixerLevels, MixerParams } from './state.ts';

/**
 * Every gain and frequency moves towards its new value with this time constant
 * instead of jumping, so moving a control never clicks.
 */
export const MIXER_SMOOTHING_SECONDS = 0.01;

/** The crossfader moves faster than the other controls, so cuts and scratches are crisp. */
export const CROSSFADER_SMOOTHING_SECONDS = 0.002;

/**
 * Filter cutoffs glide exponentially (evenly in octaves) to a new value over
 * this long. Moving a cutoff linearly in Hz would leap octaves in the first
 * few milliseconds of a sweep up, and browsers that update biquad
 * coefficients once per block turn that leap into a click.
 */
export const FILTER_GLIDE_SECONDS = 0.03;

/** A cutoff gliding from one frequency to another. */
export interface Glide {
  from: number;
  to: number;
  start: number;
  end: number;
}

/** Where a glide is at a given time: exponential between its ends, held before and after. */
export function glideValue({ from, to, start, end }: Glide, time: number): number {
  if (time <= start) return from;
  if (time >= end || end <= start) return to;
  return from * (to / from) ** ((time - start) / (end - start));
}

/** The limiter's threshold, in dBFS. */
export const LIMITER_THRESHOLD_DB = -3;
export const LIMITER_RATIO = 20;

/**
 * A DynamicsCompressorNode always adds makeup gain, even to quiet audio. Per
 * the Web Audio specification it is the compressor curve's gain at full scale,
 * inverted, to the power 0.6. The graph takes it off again so that a Channel at
 * unity reaches the output at unity.
 */
export function limiterMakeupDb(thresholdDb = LIMITER_THRESHOLD_DB, ratio = LIMITER_RATIO): number {
  const fullScaleOutputDb = thresholdDb + (0 - thresholdDb) / ratio;
  return -fullScaleOutputDb * 0.6;
}

/** The effects section's reverb: a short gap before the tail, and a little damping, so it sits behind the music. */
const REVERB_PRE_DELAY_SECONDS = 0.02;
const REVERB_DAMPING = 0.35;

/** Above this level the ceiling starts to round peaks off; it never reaches 1. */
export const CEILING_KNEE = 0.9;

export interface MixerGraph {
  /** Where a Deck's audio enters its channel. */
  input(deck: DeckId): AudioNode;
  /** The limited master output: what the room hears, and what meters and recordings take. */
  readonly output: AudioNode;
  /** The headphone output: the master (through the room), or the Cue Mix while a Channel is cued. Connect it to the speakers. */
  readonly headphones: AudioNode;
  /** Where the sampler (sample pads, Drum Machine, MC) joins the master bus, so it's in the master and recordings and the master effects reach it. */
  readonly sampler: AudioNode;
  /** Where the room's own sounds (crowd, ambience) go in, to pick up the room effect. */
  readonly roomSounds: AudioNode;
  /** The room's sounds after the room effect. Connect it to the speakers too. */
  readonly roomSoundsOutput: AudioNode;
  /** Moves every control to the given values, smoothly after the first call. */
  apply(params: MixerParams): void;
  /** Peak levels over the last few tens of milliseconds, for meters. */
  levels(): MixerLevels;
}

interface ChannelNodes {
  trim: GainNode;
  /** Where the band filters sum. */
  sum: GainNode;
  bands: GainNode[];
  /** Every node in the band filters, so a change of EQ can take them out. */
  bandNodes: AudioNode[];
  /** The Channel's send into the effects section, after the crossfader. */
  effectSend: GainNode;
  /** The Channel's own signal on its way to the master bus: turned down only by the sweep filter. */
  effectDry: GainNode;
  lowpass: BiquadFilterNode;
  highpass: BiquadFilterNode;
  dry: GainNode;
  wet: GainNode;
  fader: GainNode;
  crossfader: GainNode;
  cueSend: GainNode;
  meter: AnalyserNode;
}

type Ear = keyof HeadphoneMatrix;
type Source = keyof HeadphoneMatrix['left'];

/** Samples each meter looks at: about 43 ms at 48 kHz. */
const METER_WINDOW = 2048;

/** The ceiling's transfer curve: unchanged below the knee, then rounding towards (but never reaching) full scale. */
export function ceilingCurve(points = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  const headroom = 1 - CEILING_KNEE;
  for (let index = 0; index < points; index += 1) {
    const x = (index / (points - 1)) * 2 - 1;
    const size = Math.abs(x);
    curve[index] = size <= CEILING_KNEE ? x : Math.sign(x) * (CEILING_KNEE + headroom * Math.tanh((size - CEILING_KNEE) / headroom));
  }
  return curve;
}

export function createMixerGraph(context: BaseAudioContext, initialEqBands: EqBandCount): MixerGraph {
  let eqBands = initialEqBands;
  // The Channels sum on the master bus; the master level comes after the effects return.
  const masterBus = context.createGain();
  const master = context.createGain();
  const masterDry = context.createGain();
  masterBus.connect(masterDry).connect(master);
  const sampler = context.createGain();
  sampler.connect(masterBus);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = LIMITER_THRESHOLD_DB;
  limiter.knee.value = 0;
  limiter.ratio.value = LIMITER_RATIO;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const makeup = context.createGain();
  makeup.gain.value = dbToGain(-limiterMakeupDb());
  const ceiling = context.createWaveShaper();
  ceiling.curve = ceilingCurve();
  ceiling.oversample = '2x';
  master.connect(limiter).connect(makeup).connect(ceiling);
  const masterMeter = createMeter();
  ceiling.connect(masterMeter);
  const meterBuffer = new Float32Array(METER_WINDOW);

  // The headphones: cue bus and master, split into left and right, through a gain per (ear, source).
  const cueBus = context.createGain();
  const cueSplit = context.createChannelSplitter(2);
  const masterSplit = context.createChannelSplitter(2);
  cueBus.connect(cueSplit);
  // The master as the room hears it: dry plus reverb, before the headphone matrix.
  const masterRoom = createRoom(ceiling);
  masterRoom.output.connect(masterSplit);
  // The crowd and ambience through the same room.
  const roomSounds = context.createGain();
  const soundsRoom = createRoom(roomSounds);
  let roomShape: RoomShape | null = null;
  const headphoneMerge = context.createChannelMerger(2);
  const headphoneCeiling = context.createWaveShaper();
  headphoneCeiling.curve = ceilingCurve();
  headphoneMerge.connect(headphoneCeiling);
  const sources: Record<Source, [ChannelSplitterNode, number]> = {
    cueLeft: [cueSplit, 0],
    cueRight: [cueSplit, 1],
    masterLeft: [masterSplit, 0],
    masterRight: [masterSplit, 1],
  };
  const matrix = Object.fromEntries(
    (['left', 'right'] as const).map((ear, earIndex) => [
      ear,
      Object.fromEntries(
        (Object.keys(sources) as Source[]).map((source) => {
          const [splitter, output] = sources[source];
          const gain = context.createGain();
          // Until the first apply, the headphones hear the master straight through.
          gain.gain.value = source === (ear === 'left' ? 'masterLeft' : 'masterRight') ? 1 : 0;
          splitter.connect(gain, output);
          gain.connect(headphoneMerge, 0, earIndex);
          return [source, gain];
        }),
      ),
    ]),
  ) as Record<Ear, Record<Source, GainNode>>;

  // The effects section: a send from each Channel and the master bus into an echo and a flanger.
  const effectIn = context.createGain();
  const masterEffectSend = context.createGain();
  masterEffectSend.gain.value = 0;
  masterBus.connect(masterEffectSend).connect(effectIn);
  const effectOut = context.createGain();
  effectOut.connect(master);
  const echoDelay = context.createDelay(MAX_ECHO_SECONDS);
  const echoFeedback = context.createGain();
  echoFeedback.gain.value = 0;
  const echoWet = context.createGain();
  echoWet.gain.value = 0;
  effectIn.connect(echoDelay).connect(echoWet).connect(effectOut);
  echoDelay.connect(echoFeedback).connect(echoDelay);
  const flangerDelay = context.createDelay(0.05);
  const flangerFeedback = context.createGain();
  flangerFeedback.gain.value = 0;
  const flangerWet = context.createGain();
  flangerWet.gain.value = 0;
  const flangerLfo = context.createOscillator();
  const flangerDepth = context.createGain();
  flangerDepth.gain.value = 0;
  flangerLfo.connect(flangerDepth).connect(flangerDelay.delayTime);
  flangerLfo.start();
  effectIn.connect(flangerDelay).connect(flangerWet).connect(effectOut);
  flangerDelay.connect(flangerFeedback).connect(flangerDelay);
  // The reverb's impulse response is built the first time it's heard, and again when its decay changes.
  const reverb = context.createConvolver();
  reverb.normalize = false;
  let reverbDecay: number | null = null;
  const reverbWet = context.createGain();
  reverbWet.gain.value = 0;
  effectIn.connect(reverb).connect(reverbWet).connect(effectOut);
  // The sweep filter: a resonant low-pass whose detune an LFO sweeps, so the cutoff moves evenly in octaves.
  const sweepFilter = context.createBiquadFilter();
  sweepFilter.type = 'lowpass';
  sweepFilter.Q.value = SWEEP_Q;
  const sweepWet = context.createGain();
  sweepWet.gain.value = 0;
  const sweepDepth = context.createGain();
  sweepDepth.gain.value = 0;
  sweepDepth.connect(sweepFilter.detune);
  // The LFO starts afresh each time the sweep filter is switched on, so every sweep begins at the centre and rises.
  let sweepLfo: OscillatorNode | null = null;
  effectIn.connect(sweepFilter).connect(sweepWet).connect(effectOut);

  let bandStages = eqBandStages(EQ_LAYOUTS[eqBands]);
  const channels = Object.fromEntries(DECK_IDS.map((deck) => [deck, buildChannel()])) as Record<DeckId, ChannelNodes>;
  let applied = false;
  let lastContextTime = -1;
  let lastSeenAt = 0;
  const realtime = typeof OfflineAudioContext === 'undefined' || !(context instanceof OfflineAudioContext);

  /**
   * Where the audio thread has really got to. The main thread's `currentTime`
   * only moves once per audio callback, and some browsers (Firefox) render
   * several milliseconds ahead of it. A change scheduled at a time already
   * rendered would start part-way through, which is a step. So the time is
   * carried forward by the wall clock since `currentTime` last moved, up to
   * one long callback (50 ms).
   */
  function renderTime(): number {
    const now = performance.now();
    if (context.currentTime !== lastContextTime) {
      lastContextTime = context.currentTime;
      lastSeenAt = now;
      return lastContextTime;
    }
    if (!realtime || context.state !== 'running') return lastContextTime;
    return lastContextTime + Math.min(0.05, (now - lastSeenAt) / 1000);
  }
  const glides = new Map<AudioParam, Glide>();

  /** A dry path and a convolution reverb, summed. It starts dry. */
  function createRoom(input: AudioNode): { output: GainNode; dry: GainNode; wet: GainNode; convolver: ConvolverNode } {
    const dry = context.createGain();
    const wet = context.createGain();
    wet.gain.value = 0;
    const convolver = context.createConvolver();
    // The impulse response is already normalised to unit energy.
    convolver.normalize = false;
    const output = context.createGain();
    input.connect(dry).connect(output);
    input.connect(convolver).connect(wet).connect(output);
    return { output, dry, wet, convolver };
  }

  function applyRoom(room: MixerParams['room']): void {
    if (room.shape && !(roomShape && sameRoomShape(roomShape, room.shape))) {
      roomShape = { ...room.shape };
      const ears = roomImpulse(room.shape, context.sampleRate);
      const buffer = context.createBuffer(2, ears[0].length, context.sampleRate);
      ears.forEach((samples, ear) => buffer.copyToChannel(samples, ear));
      masterRoom.convolver.buffer = buffer;
      soundsRoom.convolver.buffer = buffer;
    }
    for (const path of [masterRoom, soundsRoom]) {
      set(path.dry.gain, room.dryGain);
      set(path.wet.gain, room.wetGain);
    }
  }

  function createMeter(): AnalyserNode {
    const meter = context.createAnalyser();
    meter.fftSize = METER_WINDOW;
    return meter;
  }

  function peak(meter: AnalyserNode): number {
    meter.getFloatTimeDomainData(meterBuffer);
    let max = 0;
    for (const sample of meterBuffer) max = Math.max(max, Math.abs(sample));
    return max;
  }

  /** The band filters from `trim` to `sum`, one chain and gain per band of the current EQ. */
  function buildBands(trim: AudioNode, sum: AudioNode): { bands: GainNode[]; bandNodes: AudioNode[] } {
    const bandNodes: AudioNode[] = [];
    const bands = bandStages.map((stages) => {
      let previous: AudioNode = trim;
      for (const stage of stages) {
        const filter = context.createBiquadFilter();
        filter.type = stage.type;
        filter.frequency.value = stage.frequency;
        filter.Q.value = stage.Q;
        bandNodes.push(filter);
        previous = previous.connect(filter);
      }
      const gain = context.createGain();
      bandNodes.push(gain);
      previous.connect(gain).connect(sum);
      return gain;
    });
    return { bands, bandNodes };
  }

  /** Swaps every Channel's band filters for a new EQ layout. The rest of the Channel is untouched. */
  function rebuildEq(next: EqBandCount): void {
    eqBands = next;
    bandStages = eqBandStages(EQ_LAYOUTS[next]);
    for (const deck of DECK_IDS) {
      const nodes = channels[deck];
      nodes.trim.disconnect();
      for (const node of nodes.bandNodes) node.disconnect();
      const { bands, bandNodes } = buildBands(nodes.trim, nodes.sum);
      nodes.bands = bands;
      nodes.bandNodes = bandNodes;
    }
  }

  function buildChannel(): ChannelNodes {
    const trim = context.createGain();
    const sum = context.createGain();
    const { bands, bandNodes } = buildBands(trim, sum);
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.Q.value = FILTER_RESONANCE_DB;
    lowpass.frequency.value = lowpassOpenHz(context.sampleRate);
    const highpass = context.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.Q.value = FILTER_RESONANCE_DB;
    highpass.frequency.value = FILTER_HIGHPASS_OPEN_HZ;
    const dry = context.createGain();
    const wet = context.createGain();
    wet.gain.value = 0;
    const fader = context.createGain();
    const crossfader = context.createGain();
    const cueSend = context.createGain();
    cueSend.gain.value = 0;
    const meter = createMeter();
    const preFader = context.createGain();
    const effectSend = context.createGain();
    effectSend.gain.value = 0;
    const effectDry = context.createGain();
    sum.connect(dry).connect(preFader);
    sum.connect(lowpass).connect(highpass).connect(wet).connect(preFader);
    preFader.connect(fader).connect(crossfader).connect(effectDry).connect(masterBus);
    preFader.connect(cueSend).connect(cueBus);
    crossfader.connect(effectSend).connect(effectIn);
    // The Channel meter reads what the Channel sends to the master bus, before the master level.
    crossfader.connect(meter);
    return { trim, sum, bands, bandNodes, effectSend, effectDry, lowpass, highpass, dry, wet, fader, crossfader, cueSend, meter };
  }

  function set(param: AudioParam, value: number, smoothing = MIXER_SMOOTHING_SECONDS): void {
    const target = Math.min(param.maxValue, Math.max(param.minValue, value));
    if (applied) param.setTargetAtTime(target, renderTime(), smoothing);
    else param.value = target;
  }

  function applyEffects(effects: MixerParams['effects']): void {
    for (const deck of DECK_IDS) {
      set(channels[deck].effectSend.gain, effects.sends[deck]);
      set(channels[deck].effectDry.gain, effects.dry[deck]);
    }
    set(masterEffectSend.gain, effects.sends.master);
    set(masterDry.gain, effects.dry.master);
    set(echoDelay.delayTime, effects.echo.delaySeconds, 0.05);
    set(echoFeedback.gain, effects.echo.feedback);
    set(echoWet.gain, effects.echo.wet);
    set(flangerDelay.delayTime, effects.flanger.delaySeconds);
    set(flangerDepth.gain, effects.flanger.depthSeconds);
    set(flangerLfo.frequency, effects.flanger.lfoHz);
    set(flangerFeedback.gain, effects.flanger.feedback);
    set(flangerWet.gain, effects.flanger.wet);
    if (effects.reverb.wet > 0 && effects.reverb.decaySeconds !== reverbDecay) {
      reverbDecay = effects.reverb.decaySeconds;
      const ears = roomImpulse({ decaySeconds: reverbDecay, preDelaySeconds: REVERB_PRE_DELAY_SECONDS, damping: REVERB_DAMPING }, context.sampleRate, 7);
      const buffer = context.createBuffer(2, ears[0].length, context.sampleRate);
      ears.forEach((samples, ear) => buffer.copyToChannel(samples, ear));
      reverb.buffer = buffer;
    }
    set(reverbWet.gain, effects.reverb.wet);
    set(sweepFilter.frequency, effects.sweep.centreHz);
    set(sweepFilter.Q, effects.sweep.q);
    set(sweepDepth.gain, effects.sweep.depthCents);
    const sweeping = effects.sweep.wet > 0 && Object.values(effects.sends).some((send) => send > 0);
    if (sweeping && !sweepLfo) {
      sweepLfo = context.createOscillator();
      sweepLfo.frequency.value = effects.sweep.lfoHz;
      sweepLfo.connect(sweepDepth);
      sweepLfo.start(renderTime());
    } else if (!sweeping && sweepLfo) {
      // Stopped after the wet level has faded, so the sweep never jumps while it's heard.
      sweepLfo.stop(renderTime() + 0.1);
      sweepLfo = null;
    }
    if (sweepLfo) set(sweepLfo.frequency, effects.sweep.lfoHz);
    set(sweepWet.gain, effects.sweep.wet);
  }

  /** Glides a cutoff to `value` from wherever its current glide has got to. Cutoffs are always above 0 Hz. */
  function glide(param: AudioParam, value: number): void {
    const target = Math.min(param.maxValue, Math.max(1, value));
    const now = renderTime();
    if (!applied) {
      param.value = target;
      glides.set(param, { from: target, to: target, start: now, end: now });
      return;
    }
    const from = glideValue(glides.get(param)!, now);
    const next = { from, to: target, start: now, end: now + FILTER_GLIDE_SECONDS };
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    param.exponentialRampToValueAtTime(target, next.end);
    glides.set(param, next);
  }

  function applyChannel(nodes: ChannelNodes, params: ChannelParams): void {
    set(nodes.trim.gain, params.trimGain);
    nodes.bands.forEach((band, index) => set(band.gain, params.bandGains[index] ?? 1));
    glide(nodes.lowpass.frequency, params.lowpassHz);
    glide(nodes.highpass.frequency, params.highpassHz);
    set(nodes.dry.gain, 1 - params.filterWet);
    set(nodes.wet.gain, params.filterWet);
    set(nodes.fader.gain, params.faderGain);
    set(nodes.crossfader.gain, params.crossfaderGain, CROSSFADER_SMOOTHING_SECONDS);
    set(nodes.cueSend.gain, params.cueSend);
  }

  return {
    input: (deck) => channels[deck].trim,
    output: ceiling,
    headphones: headphoneCeiling,
    sampler,
    roomSounds,
    roomSoundsOutput: soundsRoom.output,
    apply(params) {
      if (params.eqBands !== eqBands) rebuildEq(params.eqBands);
      for (const deck of DECK_IDS) applyChannel(channels[deck], params.channels[deck]);
      applyEffects(params.effects);
      set(master.gain, params.masterGain);
      for (const ear of ['left', 'right'] as const) {
        for (const source of Object.keys(sources) as Source[]) set(matrix[ear][source].gain, params.headphones[ear][source]);
      }
      applyRoom(params.room);
      applied = true;
    },
    levels: () => ({ left: peak(channels.left.meter), right: peak(channels.right.meter), master: peak(masterMeter) }),
  };
}
