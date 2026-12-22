/**
 * The sampler as the engine runs it (ADR-0049, ADR-0056, ADR-0057): it
 * renders the sounds (once each, and again for a sound synced to a new
 * tempo), plays them through the backend's sampler voice into the master, and
 * keeps the HUD Sampler's Drum Machine, each Sampler Model's Step Sequencer
 * and each unit's Pad Roll locked to their sync source by scheduling their
 * steps a little ahead on the audio clock. Each unit has its own clock, so two
 * can follow different Decks.
 *
 * A unit's pad plays the player's own sample if one is loaded on it, else its
 * kit sound, and the unit's on-board effect, when on, is applied to each hit
 * as it's rendered (the effects are linear, so that's the same as applying it
 * to the unit's output).
 */
import type { BeatGrid } from '../analysis/types.ts';
import type { SamplerVoice } from '../backend.ts';
import type { DeckId, EngineEvent } from '../protocol.ts';
import { DRUM_PATTERNS, DRUM_STEPS, DRUM_VOICES, FREE_DRUM_BPM, lockedDrumClock, stepHits, stepInBar, type DrumClock } from './drums.ts';
import { renderSamplerSound, SAMPLER_KITS, SOUND_TIMING, soundKey, type SamplerSound } from './kits.ts';
import { MC_SHOUTS } from './mc.ts';
import {
  applySamplerSetting,
  commandSampler,
  DEFAULT_SAMPLER,
  SAMPLER_IDS,
  type RollDivision,
  type SamplerCommand,
  type SamplerId,
  type SamplerSnapshot,
  type SamplerState,
  type SamplerSync,
  type SamplerUnitSnapshot,
} from './state.ts';
import type { RenderedSound } from './synth.ts';
import { applyUnitEffect, quantiseDepth, type UnitEffectState } from './unit-effects.ts';

/** The longest sample of the player's own a pad keeps; anything longer is cut short with a fade (#184). */
export const MAX_PAD_SAMPLE_SECONDS = 30;
/** How many sounds with an effect applied are kept for reuse before the oldest is dropped. */
const EFFECTED_CACHE_SIZE = 96;

/** The one-bar row a Pad Roll plays at each division: thirty-second notes run on a clock twice as fast. */
function rollRow(division: RollDivision): string {
  if (division >= 16) return 'x'.repeat(DRUM_STEPS);
  return Array.from({ length: DRUM_STEPS }, (_, step) => (step % (DRUM_STEPS / division) === 0 ? 'x' : '.')).join('');
}

/** What the sampler locks to: a playing Deck with a Beat Grid, where its playhead is now and how fast it's going. */
export interface SyncSource {
  deck: DeckId;
  grid: BeatGrid;
  positionSeconds: number;
  rate: number;
}

/** Starts calling `tick` every few tens of milliseconds, and returns a function that stops it. */
export type Repeater = (tick: () => void) => () => void;

/** How often the Drum Machine looks ahead, and how far: a step is scheduled well before it plays, so a slow frame can't delay it. */
export const DRUM_TICK_MS = 25;
export const DRUM_LOOKAHEAD_SECONDS = 0.15;

export const intervalRepeater: Repeater = (tick) => {
  const id = setInterval(tick, DRUM_TICK_MS);
  return () => clearInterval(id);
};

export interface SamplerRuntimeOptions {
  /** The audio clock, in seconds. */
  currentTime(): number;
  /** The Deck to lock to now: with `deck`, that Deck if it can be locked to; without, the playing Deck heard loudest. Null when there is none. */
  sync(now: number, deck?: DeckId): SyncSource | null;
  repeat?: Repeater;
}

export interface SamplerRuntime {
  /** Gives the sampler somewhere to play, once the night has started. */
  connect(voice: SamplerVoice, sampleRate: number): void;
  /** Handles a sampler command: the event to emit, or why it was refused. Loading a sample is the engine's to decode first: see `setSample`. */
  handle(command: SamplerCommand): { event: EngineEvent } | { reason: string };
  /** Puts the player's own decoded sample on a unit's pad, or the kit sound back with null. */
  setSample(sampler: SamplerId, pad: number, sample: { name: string; audio: RenderedSound } | null): EngineEvent;
  snapshot(now: number): SamplerSnapshot;
}

/** A clock that follows a sync source, and carries on at its last tempo and phase when the source goes away. */
interface Follower {
  lastClock: DrumClock | null;
}

/** A pattern player: the Drum Machine, one unit's Step Sequencer or one unit's Pad Roll. */
interface Sequencer {
  running(): boolean;
  /** The rows of steps. */
  rows(): readonly string[];
  /** Plays a row's sound at a time, on this clock. */
  play(row: number, time: number, clock: DrumClock): void;
  /** The clock its steps run on, from the source's: a Pad Roll of thirty-second notes runs twice as fast. */
  stepClock?(clock: DrumClock): DrumClock;
  follower: Follower;
  source(): SamplerSync;
  scheduledUntil: number;
  stop: (() => void) | null;
}

/** Cuts a sample longer than a pad keeps down to size, fading out its last 50 ms. */
function trimmed(audio: RenderedSound): RenderedSound {
  const limit = Math.round(MAX_PAD_SAMPLE_SECONDS * audio.sampleRate);
  if ((audio.channels[0]?.length ?? 0) <= limit) return audio;
  const fade = Math.round(0.05 * audio.sampleRate);
  const channels = audio.channels.map((samples) => {
    const cut = samples.slice(0, limit);
    for (let i = 0; i < fade; i += 1) cut[limit - 1 - i]! *= i / fade;
    return cut;
  });
  return { sampleRate: audio.sampleRate, channels };
}

export function createSamplerRuntime({ currentTime, sync, repeat = intervalRepeater }: SamplerRuntimeOptions): SamplerRuntime {
  let state: SamplerState = { ...DEFAULT_SAMPLER, drumMachine: { ...DEFAULT_SAMPLER.drumMachine }, units: { ...DEFAULT_SAMPLER.units } };
  let voice: SamplerVoice | null = null;
  let sampleRate = 48_000;
  const sounds = new Map<string, RenderedSound>();
  /** Sounds with a unit's effect applied, oldest first. */
  const effected = new Map<string, RenderedSound>();
  /** The player's own samples, by unit and pad, each with a serial so its effected renders are kept apart from an earlier sample's. */
  const ownSamples = Object.fromEntries(SAMPLER_IDS.map((id) => [id, new Map<number, { audio: RenderedSound; serial: number }>()])) as Record<
    SamplerId,
    Map<number, { audio: RenderedSound; serial: number }>
  >;
  let sampleSerial = 0;

  const drumMachine: Sequencer = {
    running: () => state.drumMachine.on,
    rows: () => DRUM_VOICES.map((drum) => DRUM_PATTERNS[state.drumMachine.pattern][drum]),
    play: (row, time, clock) => voice!.play(sound(DRUM_VOICES[row]!, 60 / clock.bpm), time, state.drumMachine.level),
    follower: { lastClock: null },
    source: () => 'auto',
    scheduledUntil: 0,
    stop: null,
  };
  // A unit's Pad Roll shares its Step Sequencer's clock, so a roll lands on the same sixteenths as the pattern.
  const followers = Object.fromEntries(SAMPLER_IDS.map((id) => [id, { lastClock: null }])) as Record<SamplerId, Follower>;
  const units = Object.fromEntries(
    SAMPLER_IDS.map((id): [SamplerId, Sequencer] => [
      id,
      {
        running: () => state.units[id].playing,
        rows: () => state.units[id].steps,
        play: (row, time, clock) => playUnitPad(id, row, time, clock),
        follower: followers[id],
        source: () => state.units[id].sync,
        scheduledUntil: 0,
        stop: null,
      },
    ]),
  ) as Record<SamplerId, Sequencer>;
  const rolls = Object.fromEntries(
    SAMPLER_IDS.map((id): [SamplerId, Sequencer] => [
      id,
      {
        running: () => state.units[id].roll !== null,
        rows: () => {
          const roll = state.units[id].roll;
          return roll ? [rollRow(roll.division)] : [];
        },
        play: (_row, time, clock) => {
          const roll = state.units[id].roll;
          // The roll's own clock may run twice as fast; the pad's sound and effect follow the unit's tempo.
          if (roll) playUnitPad(id, roll.pad, time, roll.division === 32 ? { ...clock, bpm: clock.bpm / 2 } : clock);
        },
        stepClock: (clock) => (state.units[id].roll?.division === 32 ? { ...clock, bpm: clock.bpm * 2 } : clock),
        follower: followers[id],
        source: () => state.units[id].sync,
        scheduledUntil: 0,
        stop: null,
      },
    ]),
  ) as Record<SamplerId, Sequencer>;
  const sequencers = [drumMachine, ...SAMPLER_IDS.map((id) => units[id]), ...SAMPLER_IDS.map((id) => rolls[id])];

  /** A sound, rendered at a tempo if it's synced to one, and kept for next time. */
  function sound(name: SamplerSound, beat: number): RenderedSound {
    const key = soundKey(name, beat);
    let rendered = sounds.get(key);
    if (!rendered) {
      rendered = renderSamplerSound(name, sampleRate, beat);
      sounds.set(key, rendered);
    }
    return rendered;
  }

  /** Keeps an effected render, dropping the oldest once there are too many. */
  function keepEffected(key: string, rendered: RenderedSound): RenderedSound {
    effected.set(key, rendered);
    if (effected.size > EFFECTED_CACHE_SIZE) effected.delete(effected.keys().next().value!);
    return rendered;
  }

  /**
   * What a unit's pad sounds like when it plays at `time` on `clock`: the
   * player's own sample or the kit sound, with the unit's effect when it's on.
   */
  function unitPadSound(id: SamplerId, pad: number, time: number, clock: DrumClock): { rendered: RenderedSound; name: SamplerSound; own: boolean } {
    const unit = state.units[id];
    const name = SAMPLER_KITS[unit.kit][pad]!;
    const beat = 60 / clock.bpm;
    const own = ownSamples[id].get(pad);
    const base = own ? own.audio : sound(name, beat);
    const effect: UnitEffectState = unit.effect;
    if (!effect.on) return { rendered: base, name, own: own !== undefined };
    const depth = quantiseDepth(effect.depth);
    const period = effect.beats * beat;
    // Only the trans needs to know where on the clock the hit starts, to the nearest millisecond.
    const offset = effect.type === 'trans' ? Math.round(((((time - clock.originTime) % period) + period) % period) * 1000) / 1000 : 0;
    const baseKey = own ? `own:${own.serial}` : soundKey(name, beat);
    const key = `${baseKey}|${effect.type}|${effect.beats}|${depth.toFixed(2)}|${beat.toFixed(4)}|${offset.toFixed(3)}`;
    const rendered = effected.get(key) ?? keepEffected(key, applyUnitEffect(base, { type: effect.type, beats: effect.beats, depth }, beat, offset));
    return { rendered, name, own: own !== undefined };
  }

  function playUnitPad(id: SamplerId, pad: number, time: number, clock: DrumClock): void {
    voice!.play(unitPadSound(id, pad, time, clock).rendered, time, state.units[id].level);
  }

  /**
   * The clock now for a sync source: locked to its Deck, or carrying on from
   * the last one (when the Deck stops, or the source is Free), or free at 120
   * BPM if there has never been one.
   */
  function clockAt(follower: Follower, source: SamplerSync, now: number): { clock: DrumClock; deck: DeckId | null } {
    const found = source === 'free' ? null : source === 'auto' ? sync(now) : sync(now, source);
    if (found) {
      follower.lastClock = lockedDrumClock(found.grid, found.positionSeconds, found.rate, now);
      return { clock: follower.lastClock, deck: found.deck };
    }
    follower.lastClock ??= { bpm: FREE_DRUM_BPM, originTime: now };
    return { clock: follower.lastClock, deck: null };
  }

  function pump(sequencer: Sequencer): void {
    if (!voice || !sequencer.running()) return;
    const now = currentTime();
    const { clock: sourceClock } = clockAt(sequencer.follower, sequencer.source(), now);
    const clock = sequencer.stepClock ? sequencer.stepClock(sourceClock) : sourceClock;
    const { hits, lastTime } = stepHits(sequencer.rows(), clock, sequencer.scheduledUntil, now + DRUM_LOOKAHEAD_SECONDS, now);
    for (const hit of hits) for (const row of hit.rows) sequencer.play(row, hit.time, clock);
    sequencer.scheduledUntil = lastTime;
  }

  /** Runs each pattern's scheduler while it's on and there's somewhere to play. */
  function updateSchedulers(): void {
    for (const sequencer of sequencers) {
      const running = voice !== null && sequencer.running();
      if (running && !sequencer.stop) {
        sequencer.scheduledUntil = currentTime();
        sequencer.stop = repeat(() => pump(sequencer));
        pump(sequencer);
      } else if (!running && sequencer.stop) {
        sequencer.stop();
        sequencer.stop = null;
      }
    }
  }

  /** Plays a sound now at the tempo of a clock, and says when its moment lands. */
  function play(name: SamplerSound, follower: Follower, source: SamplerSync, level: number): { landsInBeats: number; seconds: number } {
    const now = currentTime();
    const { clock } = clockAt(follower, source, now);
    const rendered = sound(name, 60 / clock.bpm);
    voice!.play(rendered, now, level);
    return { landsInBeats: SOUND_TIMING[name].landsInBeats, seconds: rendered.channels[0]!.length / sampleRate };
  }

  function trigger(command: Extract<SamplerCommand, { type: 'sampler.trigger' }>): EngineEvent {
    if ('sampler' in command) {
      const id = command.sampler;
      const unit = state.units[id];
      const now = currentTime();
      const { clock } = clockAt(followers[id], unit.sync, now);
      const { rendered, name, own } = unitPadSound(id, command.pad, now, clock);
      voice!.play(rendered, now, unit.level);
      const seconds = rendered.channels[0]!.length / rendered.sampleRate;
      // The player's own sample lands when it's pressed: its moment is unknown, so it's judged like a one-shot.
      if (own) return { type: 'SamplePadTriggered', pad: name, sampler: id, sample: unit.samples[command.pad] ?? name, landsInBeats: 0, seconds };
      return { type: 'SamplePadTriggered', pad: name, sampler: id, landsInBeats: SOUND_TIMING[name].landsInBeats, seconds };
    }
    return { type: 'SamplePadTriggered', pad: command.pad, ...play(command.pad, drumMachine.follower, 'auto', state.padLevel) };
  }

  function shout(): EngineEvent {
    const next = MC_SHOUTS[state.shouts % MC_SHOUTS.length]!;
    state = { ...state, shouts: state.shouts + 1 };
    voice!.play(sound(next, 0.5), currentTime(), state.mcLevel);
    return { type: 'McShouted', shout: next };
  }

  function unitSnapshot(id: SamplerId, now: number): SamplerUnitSnapshot {
    const unit = state.units[id];
    const { clock, deck } = clockAt(units[id].follower, unit.sync, now);
    return {
      kit: unit.kit,
      pads: SAMPLER_KITS[unit.kit],
      level: unit.level,
      sync: unit.sync,
      bpm: clock.bpm,
      syncDeck: deck,
      playing: unit.playing,
      step: unit.playing && voice ? stepInBar(clock, now) : null,
      steps: unit.steps,
      roll: unit.roll,
      effect: unit.effect,
      samples: unit.samples,
    };
  }

  return {
    connect(next, rate) {
      voice = next;
      sampleRate = rate;
      sounds.clear();
      updateSchedulers();
    },
    handle(command) {
      if (command.type === 'sampler.trigger' || command.type === 'mc.shout') {
        if (!voice) return { reason: 'Start the night first' };
        return { event: command.type === 'mc.shout' ? shout() : trigger(command) };
      }
      if (command.type === 'sampler.loadSample') return { reason: 'A sample is decoded by the engine first' };
      if (command.type === 'sampler.clearSample') ownSamples[command.sampler].delete(command.pad);
      const id = commandSampler(command);
      state = applySamplerSetting(state, command);
      updateSchedulers();
      return { event: id ? { type: 'SamplerChanged', sampler: id } : { type: 'SamplerChanged' } };
    },
    setSample(id, pad, sample) {
      if (sample) {
        sampleSerial += 1;
        ownSamples[id].set(pad, { audio: trimmed(sample.audio), serial: sampleSerial });
      } else {
        ownSamples[id].delete(pad);
      }
      const unit = state.units[id];
      state = { ...state, units: { ...state.units, [id]: { ...unit, samples: unit.samples.map((name, index) => (index === pad ? (sample?.name ?? null) : name)) } } };
      return { type: 'SamplerChanged', sampler: id };
    },
    snapshot(now) {
      const { clock, deck } = clockAt(drumMachine.follower, 'auto', now);
      const { on, pattern, level } = state.drumMachine;
      return {
        padLevel: state.padLevel,
        bpm: clock.bpm,
        syncDeck: deck,
        drumMachine: { on, pattern, level, step: on && voice ? stepInBar(clock, now) : null },
        mc: { level: state.mcLevel, lastShout: state.shouts > 0 ? MC_SHOUTS[(state.shouts - 1) % MC_SHOUTS.length]! : null },
        units: { left: unitSnapshot('left', now), right: unitSnapshot('right', now) },
      };
    },
  };
}
