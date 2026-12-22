/**
 * The Drum Machine (PRD §4.4): a few synthesised drum voices playing a
 * one-bar pattern of sixteenth-note steps, locked to a Deck's Beat Grid. The
 * timing is pure maths over the audio clock, so Vitest checks that every hit
 * lands on the grid (ADR-0025); the engine only schedules what it returns.
 */
import { beatSeconds } from '../analysis/beat-grid.ts';
import type { BeatGrid } from '../analysis/types.ts';
import { expGlide, fadeEdges, normalise, seededNoise, StateVariableFilter, type RenderedSound } from './synth.ts';

export const DRUM_VOICES = ['kick', 'clap', 'closedHat', 'openHat'] as const;
export type DrumVoice = (typeof DRUM_VOICES)[number];

/** Steps per beat, and per pattern: one bar of sixteenth notes. */
export const DRUM_STEPS_PER_BEAT = 4;
export const DRUM_STEPS = 16;

/**
 * The patterns, one row per voice: `x` plays the step, `.` rests. Each row is
 * one bar, from the downbeat.
 */
export const DRUM_PATTERNS = {
  fourToTheFloor: {
    kick: 'x...x...x...x...',
    clap: '................',
    closedHat: '..x...x...x...x.',
    openHat: '................',
  },
  house: {
    kick: 'x...x...x...x...',
    clap: '....x.......x...',
    closedHat: 'x.x.x.x.x.x.x.x.',
    openHat: '..x...x...x...x.',
  },
  techno: {
    kick: 'x...x...x...x...',
    clap: '....x.......x...',
    closedHat: 'xxxxxxxxxxxxxxxx',
    openHat: '..x...x...x...x.',
  },
  breakbeat: {
    kick: 'x.........x.....',
    clap: '....x..x.x..x...',
    closedHat: 'x.x.x.x.x.x.x.x.',
    openHat: '..............x.',
  },
} as const satisfies Record<string, Record<DrumVoice, string>>;
export type DrumPattern = keyof typeof DRUM_PATTERNS;
export const DRUM_PATTERN_NAMES = Object.keys(DRUM_PATTERNS) as DrumPattern[];

export const isDrumPattern = (value: unknown): value is DrumPattern => typeof value === 'string' && Object.hasOwn(DRUM_PATTERNS, value);

/** The tempo the Drum Machine runs at when it has never had a Beat Grid to lock to. */
export const FREE_DRUM_BPM = 120;

/** The voices a pattern plays on a step (any whole number: it wraps every bar). */
export function voicesOnStep(pattern: DrumPattern, step: number): DrumVoice[] {
  const index = ((step % DRUM_STEPS) + DRUM_STEPS) % DRUM_STEPS;
  return DRUM_VOICES.filter((voice) => DRUM_PATTERNS[pattern][voice][index] === 'x');
}

/**
 * The Drum Machine's clock: step 0 at `originTime` on the audio clock, at
 * `bpm`. Step 0, and every 16th step after it, is a downbeat.
 */
export interface DrumClock {
  bpm: number;
  originTime: number;
}

export const drumStepSeconds = (clock: Pick<DrumClock, 'bpm'>) => 60 / clock.bpm / DRUM_STEPS_PER_BEAT;

/** Where the clock is at a time on the audio clock, in steps (fractional). */
export function drumStepAt(clock: DrumClock, time: number): number {
  return (time - clock.originTime) / drumStepSeconds(clock);
}

/**
 * A clock locked to a Deck's Beat Grid: the playhead is at `positionSeconds`
 * at audio time `now`, playing at `rate` seconds of Track per second. Step 0
 * is the grid's first downbeat, so the steps fall on the grid's beats and
 * every bar starts on one of its downbeats.
 */
export function lockedDrumClock(grid: BeatGrid, positionSeconds: number, rate: number, now: number): DrumClock {
  const trackBeat = beatSeconds(grid);
  const beats = (positionSeconds - grid.firstDownbeatSeconds) / trackBeat;
  return { bpm: grid.bpm * rate, originTime: now - (beats * trackBeat) / rate };
}

/** One step to play: its time on the audio clock, its step number and the voices on it. */
export interface DrumHit {
  step: number;
  time: number;
  voices: DrumVoice[];
}

/** One step of a pattern of rows (one per voice or pad): its time on the audio clock, its step number and the rows that play on it. */
export interface StepHit {
  step: number;
  time: number;
  rows: number[];
}

/**
 * The steps of a pattern to schedule after `afterTime` and up to `untilTime`.
 * Each row is one bar of steps (`x` plays, anything else rests). A step must
 * be at least half a step after `afterTime`, so a clock that moves a little
 * between calls (a new playhead estimate) never plays a step twice. Steps
 * already in the past (before `now`) are skipped, not played late. `lastTime`
 * is the time of the last step looked at, for the next call's `afterTime`.
 * The Drum Machine and every Sampler Model's Step Sequencer use it.
 */
export function stepHits(rows: readonly string[], clock: DrumClock, afterTime: number, untilTime: number, now: number): { hits: StepHit[]; lastTime: number } {
  const step = drumStepSeconds(clock);
  const first = Math.ceil(drumStepAt(clock, afterTime + step / 2) - 1e-9);
  const last = Math.floor(drumStepAt(clock, untilTime) + 1e-9);
  const hits: StepHit[] = [];
  for (let index = first; index <= last; index += 1) {
    const time = clock.originTime + index * step;
    if (time < now - 1e-6) continue;
    const within = ((index % DRUM_STEPS) + DRUM_STEPS) % DRUM_STEPS;
    const playing = rows.flatMap((row, n) => (row[within] === 'x' ? [n] : []));
    if (playing.length > 0) hits.push({ step: index, time, rows: playing });
  }
  return { hits, lastTime: last >= first ? clock.originTime + last * step : afterTime };
}

/** The Drum Machine's steps to schedule: `stepHits` over a pattern's rows, one per voice. */
export function drumHits(pattern: DrumPattern, clock: DrumClock, afterTime: number, untilTime: number, now: number): { hits: DrumHit[]; lastTime: number } {
  const { hits, lastTime } = stepHits(
    DRUM_VOICES.map((voice) => DRUM_PATTERNS[pattern][voice]),
    clock,
    afterTime,
    untilTime,
    now,
  );
  return { hits: hits.map(({ step, time, rows }) => ({ step, time, voices: rows.map((row) => DRUM_VOICES[row]!) })), lastTime };
}

/** The step a clock is on at a time, 0 to 15 from the bar's downbeat. */
export function stepInBar(clock: DrumClock, time: number): number {
  return ((Math.floor(drumStepAt(clock, time) + 1e-9) % DRUM_STEPS) + DRUM_STEPS) % DRUM_STEPS;
}

/** How loud each voice peaks, before the Drum Machine's level, so the kick leads. */
const VOICE_PEAKS: Record<DrumVoice, number> = { kick: 0.8, clap: 0.45, closedHat: 0.22, openHat: 0.2 };

/** Renders one drum voice, mono. */
export function renderDrum(voice: DrumVoice, sampleRate: number): RenderedSound {
  const seconds = { kick: 0.45, clap: 0.3, closedHat: 0.06, openHat: 0.35 }[voice];
  const samples = new Float32Array(Math.round(seconds * sampleRate));
  const random = seededNoise(401 + DRUM_VOICES.indexOf(voice));
  const filter = new StateVariableFilter(sampleRate);
  let phase = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / sampleRate;
    switch (voice) {
      case 'kick':
        // A sine dropping fast from a click to a low thump.
        phase = (phase + expGlide(160, 48, t / 0.08) / sampleRate) % 1;
        samples[i] = Math.tanh(2 * Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.18));
        break;
      case 'clap': {
        // Three quick bursts of band-passed noise, then a short tail.
        const burst = [0, 0.011, 0.022].reduce((sum, at) => sum + (t >= at ? Math.exp(-(t - at) / 0.006) : 0), 0);
        const envelope = Math.min(1, burst) + 0.6 * Math.exp(-t / 0.09) * (t > 0.022 ? 1 : 0);
        samples[i] = filter.process(random(), 1200, 1.4).band * envelope;
        break;
      }
      default:
        // Bright noise: a short tick, or a longer open hiss.
        samples[i] = filter.process(random(), 7000, 0.8).high * Math.exp(-t / (voice === 'closedHat' ? 0.015 : 0.12));
    }
  }
  fadeEdges(samples, sampleRate, 0.0005, 0.005);
  normalise([samples], VOICE_PEAKS[voice]);
  return { sampleRate, channels: [samples] };
}
