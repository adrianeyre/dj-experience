import { loadFixtureTruth, type FixtureTruth } from '#fixtures';
import { BEATS_PER_BAR, type BeatGrid, type DeckSnapshot, type EngineSnapshot } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import bundled from '../src/app/tracks/bundled-tracks.json' with { type: 'json' };
import { BEATS_PER_PHRASE, createCueScheduler, type Cue, type CueFrame, type CueInput } from '../src/app/lighting/cues.ts';
import {
  createLightingOutput,
  FLASH_THRESHOLD,
  LARGE_AREA_MAX_CHANGE_PER_SECOND,
  maxFlashesPerSecond,
  REDUCED_FLASH_MAX_PER_SECOND,
} from '../src/app/lighting/output.ts';
import { createLightShow, cycleBeats, patternAim, showLevels, type LightShow } from '../src/app/lighting/program.ts';
import { spectrumBands, SPECTRUM_BANDS } from '../src/app/lighting/spectrum.ts';
import { createLightingSystem, followedDeck } from '../src/app/lighting/system.ts';
import { parseVenueConfig, type VenueLightShow } from '../src/app/venue/config.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };

/** The lighting system (#50): its scheduler (#55), flash limiter (#56) and light show (#58–#61). */

const clubShow = (): VenueLightShow => {
  const result = parseVenueConfig(club);
  if (!result.ok) throw new Error(result.message);
  return result.venue.lightShow;
};

/** The Club's configuration with one change, and what the parser says is wrong with it. */
const broken = (change: (json: typeof club) => void) => {
  const json = structuredClone(club);
  change(json);
  const result = parseVenueConfig(json);
  return result.ok ? null : result.message;
};

const gridOf = (bpm: number, firstDownbeatSeconds: number): BeatGrid => ({ bpm, firstDownbeatSeconds, beatsPerBar: BEATS_PER_BAR, confidence: 1, edited: false });

/** A small seeded random number generator, so frame jitter is the same every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

interface Playback {
  grid: BeatGrid;
  durationSeconds: number;
  drops?: readonly number[];
  /** Seconds of Track per second. */
  rate?: number;
  /** Audio output latency, in seconds. */
  latency?: number;
  /** The audio-clock time the Track starts playing from 0. */
  startTime?: number;
  /** Frames per second, with jitter of up to ±10% per frame (browsers draw locked to the display, so frames are steady). */
  fps?: number;
  /** Up to this much error (seconds) in the engine's estimate of the position, per frame. */
  positionNoise?: number;
  seed?: number;
}

/**
 * Plays a Track through the scheduler at a jittery frame rate, as the engine
 * would report it, and returns every frame's cues with the frame's on-screen time.
 */
function play({ grid, durationSeconds, drops = [], rate = 1, latency = 0.03, startTime = 5, fps = 60, positionNoise = 0.002, seed = 1 }: Playback): { cue: Cue; shownAt: number }[] {
  const scheduler = createCueScheduler();
  const next = random(seed);
  const seen: { cue: Cue; shownAt: number }[] = [];
  let contextTime = startTime;
  let frame = 1 / fps;
  while ((contextTime - startTime) * rate < durationSeconds) {
    const positionSeconds = (contextTime - startTime) * rate + (next() * 2 - 1) * positionNoise;
    // A frame drawn now reaches the screen at the next frame. The app can only guess how long that is
    // from the last frame, so the scheduler is given the last frame's length.
    const nextFrame = (1 / fps) * (0.9 + next() * 0.2);
    const result = scheduler.update({
      contextTime,
      latencySeconds: latency,
      displaySeconds: frame,
      lead: { deck: 'left', grid, positionSeconds, rate, playing: true, drops },
    });
    for (const cue of result.cues) seen.push({ cue, shownAt: contextTime + nextFrame });
    frame = nextFrame;
    contextTime += frame;
  }
  return seen;
}

/** When the player hears a Track position, on the audio clock. */
const heardAt = (trackSeconds: number, { rate = 1, latency = 0.03, startTime = 5 }: Pick<Playback, 'rate' | 'latency' | 'startTime'> = {}) => startTime + trackSeconds / rate + latency;

describe('lighting scheduler (#55)', () => {
  it.each(['constant-120', 'constant-124', 'constant-128', 'constant-140', 'constant-174', 'drop-128'])(
    'cues every beat, bar, phrase and Drop of %s in time with the audio',
    async (name) => {
      const truth: FixtureTruth = await loadFixtureTruth(name);
      const grid = gridOf(truth.bpm, truth.firstDownbeatSeconds);
      const drops = truth.drops.map((drop) => drop.time);
      // Played to just past the last beat, so every beat in the fixture is heard.
      const seen = play({ grid, durationSeconds: truth.beatTimes.at(-1)! + 0.1, drops });
      // Every beat from the first downbeat (the grid also places beats before it), once each, in order.
      const beats = seen.filter(({ cue }) => cue.type === 'beat' && cue.beat >= 0);
      const expected = truth.beatTimes;
      expect(beats.map(({ cue }) => cue.beat)).toEqual(expected.map((_, index) => index));
      beats.forEach(({ cue, shownAt }, index) => {
        // The cue is stamped with the moment the beat is heard (to within the engine's position estimate)…
        expect(Math.abs(cue.at - heardAt(expected[index]!))).toBeLessThan(0.003);
        // …and shown on the frame nearest to it, so it lights within 20 ms of the sound.
        expect(Math.abs(shownAt - heardAt(expected[index]!))).toBeLessThan(0.02);
      });
      const bars = seen.filter(({ cue }) => cue.type === 'bar').map(({ cue }) => cue.beat);
      expect(bars.length).toBeGreaterThan(0);
      for (const beat of bars) expect(beat % BEATS_PER_BAR).toBe(0);
      const phrases = seen.filter(({ cue }) => cue.type === 'phrase').map(({ cue }) => cue.beat);
      for (const beat of phrases) expect(beat % BEATS_PER_PHRASE).toBe(0);
      const dropCues = seen.filter(({ cue }) => cue.type === 'drop');
      expect(dropCues.map(({ cue }) => cue.beat)).toEqual(truth.drops.map((drop) => drop.beat));
      dropCues.forEach(({ cue, shownAt }, index) => {
        expect(Math.abs(cue.at - heardAt(drops[index]!))).toBeLessThan(0.003);
        expect(Math.abs(shownAt - heardAt(drops[index]!))).toBeLessThan(0.02);
      });
    },
  );

  it('stays within 20 ms over every bundled Track from start to end, at its own tempo and pitched up', () => {
    for (const track of bundled.tracks) {
      const { bpm, firstDownbeatSeconds } = track.analysis.opus;
      const grid = gridOf(bpm, firstDownbeatSeconds);
      for (const rate of [1, 1.06]) {
        const seen = play({ grid, durationSeconds: track.durationSeconds, rate, latency: 0.045, fps: 50, seed: bpm });
        const beats = seen.filter(({ cue }) => cue.type === 'beat');
        // No beat is lost or doubled however long the Track: one cue per beat, each beat once, in order.
        beats.forEach(({ cue }, index) => index > 0 && expect(cue.beat).toBe(beats[index - 1]!.cue.beat + 1));
        const lastBeat = Math.floor((track.durationSeconds - firstDownbeatSeconds) / (60 / bpm));
        // (The last few tens of milliseconds aren't heard yet when the Track runs out under the latency.)
        expect(lastBeat - beats.at(-1)!.cue.beat).toBeLessThanOrEqual(1);
        expect(beats[0]!.cue.beat).toBeLessThanOrEqual(0);
        // …and the last beat is as close to the sound as the first: nothing drifts.
        for (const { cue, shownAt } of [beats[0]!, beats.at(-1)!]) {
          const trackSeconds = grid.firstDownbeatSeconds + (cue.beat * 60) / bpm;
          expect(Math.abs(shownAt - heardAt(trackSeconds, { rate, latency: 0.045 }))).toBeLessThan(0.02);
        }
      }
    }
  });

  it('fires nothing for a jump (seek, Hot Cue or Loop), scratching back, or a stopped Deck', () => {
    const scheduler = createCueScheduler();
    const grid = gridOf(120, 0);
    const input = (contextTime: number, positionSeconds: number, extra: Partial<NonNullable<CueInput['lead']>> = {}): CueInput => ({
      contextTime,
      latencySeconds: 0,
      displaySeconds: 0,
      lead: { deck: 'left', grid, positionSeconds, rate: 1, playing: true, drops: [5], ...extra },
    });
    scheduler.update(input(10, 0));
    expect(scheduler.update(input(10.6, 0.6)).cues.map((cue) => cue.type)).toEqual(['beat']);
    // A seek 20 seconds on: 40 beats and a Drop skipped, not fired.
    expect(scheduler.update(input(10.62, 20.6)).cues).toEqual([]);
    expect(scheduler.update(input(11.02, 21)).cues.map((cue) => cue.type)).toEqual(['beat']);
    // A Loop jumping back.
    expect(scheduler.update(input(11.04, 19)).cues).toEqual([]);
    // Scratching backwards.
    expect(scheduler.update(input(11.5, 18.4, { rate: -1 })).cues).toEqual([]);
    // Paused: no clock, no cues.
    expect(scheduler.update(input(12, 18.4, { playing: false }))).toEqual({ time: 12, clock: null, cues: [] });
    // No Lead Deck.
    expect(scheduler.update({ contextTime: 13, latencySeconds: 0, displaySeconds: 0, lead: null })).toEqual({ time: 13, clock: null, cues: [] });
  });

  it('gives the beat, bar and phrase position for effects that move with the music', () => {
    const scheduler = createCueScheduler();
    const frame = scheduler.update({ contextTime: 0, latencySeconds: 0, displaySeconds: 0, lead: { deck: 'right', grid: gridOf(120, 0.5), positionSeconds: 0.5 + 33.25 * 0.5, rate: 1, playing: true, drops: [] } });
    expect(frame.clock).toMatchObject({ beatSeconds: 0.5, bar: 8, phrase: 1 });
    expect(frame.clock!.position).toBeCloseTo(33.25, 9);
    expect(frame.clock!.beatPhase).toBeCloseTo(0.25, 9);
    expect(frame.clock!.barPhase).toBeCloseTo(1.25 / 4, 9);
    expect(frame.clock!.phrasePhase).toBeCloseTo(1.25 / 32, 9);
  });
});

/** Feeds a brightness pattern through one channel at a frame rate, returning what the fixture would show. */
function throughLimiter(pattern: (seconds: number) => number, options: { reducedFlash: boolean; fps?: number; seconds?: number; area?: 'small' | 'large' }) {
  const output = createLightingOutput();
  const channel = output.addChannels(1, { area: options.area ?? 'small' }).start;
  const samples: { seconds: number; brightness: number }[] = [];
  const fps = options.fps ?? 60;
  for (let frame = 0; frame < (options.seconds ?? 5) * fps; frame += 1) {
    const seconds = frame / fps;
    const level = pattern(seconds);
    output.requests.request(channel, level, level, level);
    output.commit(seconds, { reducedFlash: options.reducedFlash });
    samples.push({ seconds, brightness: output.reader.brightness(channel) });
  }
  return samples;
}

const strobe = (hz: number) => (seconds: number) => ((seconds * hz) % 1 < 0.5 ? 1 : 0);
/** A smooth 2 Hz pulse: under the limit, so left alone. */
const pulse = (seconds: number) => 0.5 + 0.5 * Math.sin(seconds * Math.PI * 2 * 2);
/** A fast flicker too small to count as flashing. */
const flicker = (seconds: number) => 0.5 + (FLASH_THRESHOLD / 2.5) * Math.sign(Math.sin(seconds * Math.PI * 2 * 15));
/** Dark, then full on at 1 s. */
const step = (seconds: number) => (seconds >= 1 ? 1 : 0);

describe('flash limiter (#56)', () => {
  it.each([60, 120, 144, 240])('lets a 10 Hz strobe flash at most 3 times a second in reduced-flash mode, at %i fps', (fps) => {
    const limited = throughLimiter(strobe(10), { reducedFlash: true, fps });
    expect(maxFlashesPerSecond(limited)).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
    // It still flashes: the lights are kept, only slowed.
    expect(maxFlashesPerSecond(limited)).toBeGreaterThanOrEqual(1);
    // Without reduced-flash, the strobe is left alone.
    expect(maxFlashesPerSecond(throughLimiter(strobe(10), { reducedFlash: false, fps }))).toBeGreaterThanOrEqual(9);
  });

  it('caps a strobe at any rate, and leaves slow pulses and small flickers alone', () => {
    for (const hz of [3.5, 4, 6, 7.5, 12.5, 20, 30]) expect(maxFlashesPerSecond(throughLimiter(strobe(hz), { reducedFlash: true }))).toBeLessThanOrEqual(3);
    expect(throughLimiter(pulse, { reducedFlash: true }).map((sample) => sample.brightness)).toEqual(throughLimiter(pulse, { reducedFlash: false }).map((sample) => sample.brightness));
    expect(throughLimiter(flicker, { reducedFlash: true }).map((sample) => sample.brightness)).toEqual(throughLimiter(flicker, { reducedFlash: false }).map((sample) => sample.brightness));
  });

  it('stops lights in one group adding up to a faster flicker when they flash out of step', () => {
    const output = createLightingOutput();
    const block = output.addChannels(4, { area: 'small', group: 'room flash' });
    const together: { seconds: number; brightness: number }[] = [];
    for (let frame = 0; frame < 300; frame += 1) {
      const seconds = frame / 60;
      // Four strobes at 3 Hz each, a quarter of a cycle apart: 12 Hz together.
      for (let index = 0; index < 4; index += 1) {
        const level = (seconds * 3 + index / 4) % 1 < 0.5 ? 1 : 0;
        output.requests.request(block.start + index, level, level, level);
      }
      output.commit(seconds, { reducedFlash: true });
      together.push({ seconds, brightness: Math.max(...[0, 1, 2, 3].map((index) => output.reader.brightness(block.start + index))) });
    }
    expect(maxFlashesPerSecond(together)).toBeLessThanOrEqual(3);
  });

  it('limits how fast large areas change brightness in reduced-flash mode', () => {
    const large = throughLimiter(step, { reducedFlash: true, area: 'large', seconds: 2 });
    for (let index = 1; index < large.length; index += 1) {
      expect(large[index]!.brightness - large[index - 1]!.brightness).toBeLessThanOrEqual(LARGE_AREA_MAX_CHANGE_PER_SECOND / 60 + 1e-6);
    }
    expect(large.at(-1)!.brightness).toBe(1);
    // A small light, or reduced-flash off, can switch at once.
    expect(throughLimiter(step, { reducedFlash: true, area: 'small', seconds: 2 })[60]!.brightness).toBe(1);
    expect(throughLimiter(step, { reducedFlash: false, area: 'large', seconds: 2 })[60]!.brightness).toBe(1);
  });

  it('is the only way to light a fixture: requests change nothing until committed through the limiter', () => {
    const output = createLightingOutput();
    const channel = output.addChannels(1, { area: 'small' }).start;
    expect(Object.isFrozen(output.reader)).toBe(true);
    expect(Object.isFrozen(output.requests)).toBe(true);
    expect('request' in output.reader).toBe(false);
    output.requests.request(channel, 1, 0.5, 2);
    expect(output.reader.brightness(channel)).toBe(0);
    output.commit(0, { reducedFlash: true });
    expect(output.reader.colour(channel, { r: 0, g: 0, b: 0 })).toEqual({ r: 1, g: 0.5, b: 1 });
    // Requests last one frame: a light show must ask again every frame.
    output.commit(0.016, { reducedFlash: false });
    expect(output.reader.brightness(channel)).toBe(0);
    // Channels that don't exist are ignored.
    output.requests.request(99, 1, 1, 1);
    output.requests.request(-1, 1, 1, 1);
    output.commit(0.032, { reducedFlash: false });
    expect(output.reader.size).toBe(1);
  });
});

/** Plays the Club's light show for a while at a Crowd Energy, with a Beat Grid at 128 BPM and a Drop. */
function runShow({
  crowdEnergy,
  reducedFlash,
  seconds = 20,
  drops = [8],
  show = clubShow(),
  spectrum = null,
  bpm = 128,
  strobes = true,
}: {
  strobes?: boolean;
  crowdEnergy: number;
  reducedFlash: boolean;
  seconds?: number;
  drops?: number[];
  show?: VenueLightShow;
  spectrum?: Float32Array | null;
  bpm?: number;
}) {
  const output = createLightingOutput();
  const lights: LightShow = createLightShow(show, output);
  const scheduler = createCueScheduler();
  const grid = gridOf(bpm, 0);
  const frames: { seconds: number; cues: CueFrame; read: (channel: number) => number; chase: string; heads: number[] }[] = [];
  const all: number[][] = [];
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    const time = frame / 60;
    const cues = scheduler.update({ contextTime: time, latencySeconds: 0, displaySeconds: 0, lead: { deck: 'left', grid, positionSeconds: time, rate: 1, playing: true, drops } });
    lights.update({ cues, crowdEnergy, safety: { reducedFlash, strobes }, frameSeconds: 1 / 60, seconds: time, spectrum });
    output.commit(time, { reducedFlash });
    const levels = Array.from({ length: output.reader.size }, (_, channel) => output.reader.brightness(channel));
    all.push(levels);
    frames.push({ seconds: time, cues, read: (channel) => levels[channel]!, chase: lights.motion.chase, heads: [...lights.motion.heads] });
  }
  /** Every channel's most flashes in any second. */
  const flashes = (channel: number) => maxFlashesPerSecond(frames.map((frame) => ({ seconds: frame.seconds, brightness: frame.read(channel) })));
  return { lights, frames, flashes, channels: lights.channels, size: output.reader.size, all };
}

describe('light show (#55, #58–#61)', () => {
  it('reads the light show as data from the Venue, and says what is wrong with a broken one', () => {
    const show = clubShow();
    expect(show.lasers.length).toBeGreaterThan(0);
    expect(show.strobes.length).toBeGreaterThan(0);
    expect(show.blinders.length).toBeGreaterThan(0);
    expect(show.ledWalls.length).toBeGreaterThan(0);
    expect(show.pixelBars.length).toBeGreaterThan(0);
    expect(show.program.lasers.looks).toEqual(expect.arrayContaining(['fan', 'tunnel', 'pattern']));
    expect(broken((json) => ((json.lightShow.program.movingHeads.patterns as string[])[0] = 'spin'))).toBe(
      'venue.lightShow.program.movingHeads.patterns[0] must be one of sweep, fan, circle, cross, wave',
    );
    expect(broken((json) => (json.lightShow.program.fullFrom = 10))).toBe('venue.lightShow.program.fullFrom must be between 36 and 100');
    expect(broken((json) => (json.lightShow.program.strobes.flashesPerBeat = 2.5))).toBe('venue.lightShow.program.strobes.flashesPerBeat must be a whole number');
    expect(broken((json) => (json.lightShow.ledWalls[0]!.size = [1, 2, 3]))).toBe('venue.lightShow.ledWalls[0].size must be two numbers [width, height]');
    expect(broken((json) => (json.lightShow.lasers[0]!.colour = 7))).toBe('venue.lightShow.lasers[0].colour must be between 0 and 3');
  });

  it('scales intensity and chaos with Crowd Energy: slow washes when low, full show when high', () => {
    const { program } = clubShow();
    const quiet = showLevels(10, program);
    const building = showLevels(55, program);
    const full = showLevels(95, program);
    expect(quiet.chaos).toBe(0);
    expect(full.chaos).toBe(1);
    expect(building.chaos).toBeGreaterThan(0);
    expect(building.chaos).toBeLessThan(1);
    expect(quiet.intensity).toBeGreaterThan(0);
    expect(quiet.intensity).toBeLessThan(building.intensity);
    expect(building.intensity).toBeLessThan(full.intensity);
    // The heads cycle four times slower in a wash than at full chaos.
    expect(cycleBeats(program, 0)).toBe(program.movingHeads.beatsPerCycle * 4);
    expect(cycleBeats(program, 1)).toBe(program.movingHeads.beatsPerCycle);

    const low = runShow({ crowdEnergy: 10, reducedFlash: false, drops: [] });
    const high = runShow({ crowdEnergy: 95, reducedFlash: false, drops: [] });
    const head = (run: ReturnType<typeof runShow>) => Math.max(...run.frames.map((frame) => frame.read(run.channels.heads.start)));
    expect(head(low)).toBeLessThan(head(high));
    // A quiet crowd gets a wash: no lasers, and the LED walls drift rather than chase.
    expect(Math.max(...low.frames.map((frame) => frame.read(low.channels.lasers.start)))).toBe(0);
    expect(new Set(low.frames.map((frame) => frame.chase))).toEqual(new Set(['wash']));
    // How far the heads travel in the same time: further at full chaos.
    const travel = (run: ReturnType<typeof runShow>) =>
      run.frames.slice(1).reduce((sum, frame, index) => sum + Math.abs(frame.heads[0]! - run.frames[index]!.heads[0]!), 0);
    expect(travel(high)).toBeGreaterThan(travel(low) * 2);
  });

  it('sweeps the moving heads in patterns timed to the beat (#58)', () => {
    const show = clubShow();
    const { program } = show;
    // At full chaos a pattern repeats every cycle of beats, so every head is back where it was.
    const run = runShow({ crowdEnergy: 95, reducedFlash: false, drops: [], seconds: 30 });
    const beatsPerCycle = cycleBeats(program, 1);
    const framesPerCycle = Math.round((beatsPerCycle * 60 * 60) / 128);
    const settled = run.frames[600]!;
    const later = run.frames[600 + framesPerCycle]!;
    // Within the same phrase, so the same pattern.
    expect(Math.floor((settled.seconds * 128) / 60 / BEATS_PER_PHRASE)).toBe(Math.floor((later.seconds * 128) / 60 / BEATS_PER_PHRASE));
    settled.heads.forEach((value, index) => expect(Math.abs(value - later.heads[index]!)).toBeLessThan(0.05));
    // Every pattern is a cycle: phase 0 and 1 aim the same way.
    for (const pattern of program.movingHeads.patterns) {
      const start = patternAim(pattern, 0, 2, 8, -3);
      const end = patternAim(pattern, 1, 2, 8, -3);
      expect(end.pan).toBeCloseTo(start.pan, 9);
      expect(end.tilt).toBeCloseTo(start.tilt, 9);
    }
    // The heads pulse with the beat: brightest just after it, dimmer before the next.
    const onBeat = run.frames.find((frame) => frame.seconds > 10 && frame.cues.cues.some((cue) => cue.type === 'beat'))!;
    const beforeNext = run.frames[run.frames.indexOf(onBeat) + 25]!;
    expect(onBeat.read(run.channels.heads.start)).toBeGreaterThan(beforeNext.read(run.channels.heads.start));
  });

  it('fires lasers on phrase and Drop cues at high Crowd Energy only (#59)', () => {
    const show = clubShow();
    const phraseSeconds = (BEATS_PER_PHRASE * 60) / 128;
    // No Drop: the lasers come on at the first phrase (15 s at 128 BPM) when the crowd is up for it.
    const high = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [], seconds: 25 });
    const laserAt = (run: ReturnType<typeof runShow>, seconds: number) => run.frames[Math.round(seconds * 60)]!.read(run.channels.lasers.start);
    expect(laserAt(high, phraseSeconds - 1)).toBe(0);
    expect(laserAt(high, phraseSeconds + 1)).toBeGreaterThan(0.3);
    // They go off after the look's bars.
    const holdSeconds = (show.program.lasers.holdBars * BEATS_PER_BAR * 60) / 128;
    expect(laserAt(high, phraseSeconds + holdSeconds + 0.5)).toBe(0);
    // A Drop fires them with the Drop's own look.
    const drop = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [4], seconds: 6 });
    expect(laserAt(drop, 3.9)).toBe(0);
    expect(laserAt(drop, 4.5)).toBeGreaterThan(0.3);
    expect(drop.lights.motion.lasers.look[0]).toBe(['fan', 'tunnel', 'pattern'].indexOf(show.program.lasers.dropLook));
    // A quiet crowd gets no lasers, Drop or not.
    const quiet = runShow({ crowdEnergy: show.program.lasers.minEnergy - 15, reducedFlash: false, drops: [4], seconds: 20 });
    expect(Math.max(...quiet.frames.map((frame) => frame.read(quiet.channels.lasers.start)))).toBe(0);
  });

  it('fires strobes and blinders when a Drop lands, and a slower pulse in reduced-flash mode (#60)', () => {
    const full = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [8], seconds: 14 });
    const reduced = runShow({ crowdEnergy: 90, reducedFlash: true, drops: [8], seconds: 14 });
    for (const run of [full, reduced]) {
      const strobes = run.frames.map((frame) => frame.read(run.channels.strobes.start));
      // Dark until the Drop, then firing.
      expect(Math.max(...strobes.slice(0, 8 * 60 - 1))).toBe(0);
      expect(Math.max(...strobes.slice(8 * 60, 10 * 60))).toBeGreaterThan(0.4);
      expect(Math.max(...run.frames.slice(8 * 60, 10 * 60).map((frame) => frame.read(run.channels.blinders.start)))).toBeGreaterThan(0.3);
      // The crowd is lit by them.
      expect(Math.max(...run.frames.slice(8 * 60, 10 * 60).map((frame) => frame.read(run.channels.crowdFlash.start)))).toBeGreaterThan(0.4);
    }
    // Off: a real strobe, several flashes a second. On: the same moment, at most 3.
    expect(full.flashes(full.channels.strobes.start)).toBeGreaterThan(5);
    expect(reduced.flashes(reduced.channels.strobes.start)).toBeGreaterThanOrEqual(1);
    expect(reduced.flashes(reduced.channels.strobes.start)).toBeLessThanOrEqual(3);
    // With the strobe setting off, the strobes stay dark; the blinders still hit the crowd.
    const noStrobes = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [8], seconds: 12, strobes: false });
    expect(Math.max(...noStrobes.frames.map((frame) => frame.read(noStrobes.channels.strobes.start)))).toBe(0);
    expect(Math.max(...noStrobes.frames.map((frame) => frame.read(noStrobes.channels.blinders.start)))).toBeGreaterThan(0.3);
    // A quiet crowd still gets the Drop, just shorter.
    const quiet = runShow({ crowdEnergy: 10, reducedFlash: false, drops: [8], seconds: 10 });
    expect(Math.max(...quiet.frames.map((frame) => frame.read(quiet.channels.strobes.start)))).toBeGreaterThan(0.4);
  });

  it('plays colour chases on the LED walls and pixel bars timed to the Beat Grid, with optional spectrum bars (#61)', () => {
    const run = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [], seconds: 75 });
    const chases = new Set(run.frames.map((frame) => frame.chase));
    // A new chase each phrase.
    expect(chases).toEqual(new Set(['sweep', 'pulse', 'checker', 'rainbow']));
    // In the pulse chase, the wall is brightest on the beat.
    const pulseChase = run.frames.filter((frame) => frame.chase === 'pulse');
    const onBeat = pulseChase.find((frame) => frame.cues.cues.some((cue) => cue.type === 'beat'))!;
    const wall = run.channels.ledWalls[0]!.start;
    expect(onBeat.read(wall)).toBeGreaterThan(run.frames[run.frames.indexOf(onBeat) + 20]!.read(wall));
    // Pixel bars chase along each beat.
    const bar = run.channels.pixelBars[0]!;
    const brightestPixel = (frame: (typeof run.frames)[number]) => {
      let best = 0;
      for (let pixel = 1; pixel < bar.count; pixel += 1) if (frame.read(bar.start + pixel) > frame.read(bar.start + best)) best = pixel;
      return best;
    };
    expect(brightestPixel(run.frames[600]!)).not.toBe(brightestPixel(run.frames[610]!));

    // With the master's spectrum, spectrum bars join the turn; each column's height follows its band.
    const spectrum = new Float32Array(SPECTRUM_BANDS).map((_, band) => band / SPECTRUM_BANDS);
    const withSpectrum = runShow({ crowdEnergy: 90, reducedFlash: false, drops: [], seconds: 75, spectrum });
    const bars = withSpectrum.frames.find((frame) => frame.chase === 'spectrum');
    expect(bars).toBeDefined();
    const { columns, rows } = clubShow().ledWalls[0]!;
    const litRows = (column: number) => Array.from({ length: rows }, (_, row) => bars!.read(withSpectrum.channels.ledWalls[0]!.start + row * columns + column)).filter((level) => level > 0.3).length;
    expect(litRows(columns - 1)).toBeGreaterThan(litRows(0));
    // Without spectrum in the program, no FFT is used at all.
    const noSpectrumShow = clubShow();
    noSpectrumShow.program.ledWalls.spectrum = false;
    expect(new Set(runShow({ crowdEnergy: 90, reducedFlash: false, drops: [], seconds: 75, spectrum, show: noSpectrumShow }).frames.map((frame) => frame.chase)).has('spectrum')).toBe(false);
  });
});

describe('every light goes through the flash limiter (#56, #58–#61, #165)', () => {
  // The Club's Club Lights (ADR-0061) add a few hundred channels to check, frame by frame.
  it('keeps every channel of the Club, and the most extreme light show the format allows, within the reduced-flash limits', { timeout: 30_000 }, () => {
    const extreme = clubShow();
    extreme.program = {
      ...extreme.program,
      washBelow: 0,
      fullFrom: 1,
      movingHeads: { patterns: ['cross'], beatsPerCycle: 1 },
      lasers: { looks: ['pattern'], dropLook: 'tunnel', minEnergy: 0, holdBars: 1 },
      strobes: { onDrop: true, beats: 64, flashesPerBeat: 8 },
      blinders: { onDrop: true, beats: 64 },
    };
    // A blacklight on every Phrase, pulsing on the beat (#165).
    extreme.blacklight = { colour: '#6b2bff', inWash: true, everyPhrases: 1 };
    for (const show of [clubShow(), extreme]) {
      // A fast Track full of Drops.
      const run = runShow({ crowdEnergy: 100, reducedFlash: true, drops: [2, 2.5, 3, 4, 6, 6.2, 9], seconds: 12, show, bpm: 180 });
      for (let channel = 0; channel < run.size; channel += 1) expect(run.flashes(channel)).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
      // The room's flashes together (strobes, blinders, crowd light, glare, blacklight) stay within the limit too.
      const room = [run.channels.strobes, run.channels.blinders, run.channels.crowdFlash, run.channels.glare, run.channels.blacklight].flatMap((block) => Array.from({ length: block.count }, (_, index) => block.start + index));
      const together = run.frames.map((frame) => ({ seconds: frame.seconds, brightness: Math.max(...room.map((channel) => frame.read(channel))) }));
      expect(maxFlashesPerSecond(together)).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
      // Large areas never jump.
      const large = [run.channels.blinders, run.channels.glare, run.channels.crowdFlash, run.channels.blacklight, ...run.channels.ledWalls];
      for (const block of large) {
        for (let index = 0; index < block.count; index += 1) {
          for (let frame = 1; frame < run.all.length; frame += 1) {
            expect(Math.abs(run.all[frame]![block.start + index]! - run.all[frame - 1]![block.start + index]!)).toBeLessThanOrEqual(LARGE_AREA_MAX_CHANGE_PER_SECOND / 60 + 1e-5);
          }
        }
      }
    }
  });
});

const deck = (overrides: Partial<DeckSnapshot>): DeckSnapshot => ({ playing: false, positionSeconds: 0, rate: 1, beatGrid: null, drops: [], ...overrides }) as DeckSnapshot;

const engine = (time: number, playing: boolean): Pick<EngineSnapshot, 'contextTime' | 'outputLatency' | 'baseLatency' | 'decks' | 'mixer'> =>
  ({
    contextTime: time,
    outputLatency: 0.02,
    baseLatency: 0.01,
    decks: { left: deck({ playing, positionSeconds: time, beatGrid: gridOf(128, 0), drops: [3] }), right: deck({}) },
    mixer: { channels: { left: { audibleGain: 1 }, right: { audibleGain: 0 } } },
  }) as unknown as EngineSnapshot;

describe('lighting system (#55)', () => {
  it('follows the Lead Deck, cues its Drop, and respects the reduced-flash setting', () => {
    for (const reducedFlash of [true, false]) {
      let time = 0;
      let playing = true;
      const system = createLightingSystem(clubShow(), { engine: () => engine(time, playing), crowdEnergy: () => 90, safety: () => ({ reducedFlash }), spectrum: () => null });
      // The Drop at 3 s is heard (and shown) 30 ms of latency later.
      for (; time < 3.2; time += 1 / 60) system.frame(time, 1 / 60);
      expect(system.view().recentCues.some((cue) => cue.type === 'drop')).toBe(true);
      for (; time < 5; time += 1 / 60) system.frame(time, 1 / 60);
      const view = system.view();
      expect(view.following).toBe('left');
      expect(view.reducedFlash).toBe(reducedFlash);
      expect(view.peaks.strobe).toBeGreaterThan(0.4);
      if (reducedFlash) expect(view.maxFlashesPerSecond).toBeLessThanOrEqual(3);
      else expect(view.maxFlashesPerSecond).toBeGreaterThan(3);
      playing = false;
      system.frame(time, 1 / 60);
      expect(system.view().following).toBeNull();
    }
  });
});

describe('spectrum bars (#61)', () => {
  it('groups FFT bins into log-spaced bands', () => {
    const bins = new Uint8Array(1024);
    // A loud bin at about 1 kHz (bins are 44100 / 2 / 1024 ≈ 21.5 Hz wide).
    bins[Math.round(1000 / (44_100 / 2 / 1024))] = 255;
    const bands = spectrumBands(bins, 44_100);
    expect(bands.length).toBe(SPECTRUM_BANDS);
    const loud = [...bands].findIndex((level) => level === 1);
    // 1 kHz is a little over half way up 40 Hz to 16 kHz in pitch.
    expect(loud).toBe(Math.floor((Math.log(1000 / 40) / Math.log(16_000 / 40)) * SPECTRUM_BANDS));
    expect([...bands].filter((level) => level > 0)).toHaveLength(1);
  });
});

describe('which Deck the lights follow (#55)', () => {
  const grid = gridOf(124, 0);
  const snapshot = (left: { playing: boolean; gain: number }, right: { playing: boolean; gain: number }) =>
    ({
      decks: { left: deck({ playing: left.playing, beatGrid: grid }), right: deck({ playing: right.playing, beatGrid: grid }) },
      mixer: { channels: { left: { audibleGain: left.gain }, right: { audibleGain: right.gain } } },
    }) as unknown as EngineSnapshot;

  it('follows the Lead Deck, or the loudest playing Deck when they are level', () => {
    // The Lead Deck, when it plays.
    expect(followedDeck(snapshot({ playing: true, gain: 1 }, { playing: true, gain: 0.5 }), null)).toBe('left');
    expect(followedDeck(snapshot({ playing: true, gain: 0.2 }, { playing: true, gain: 0.5 }), 'left')).toBe('right');
    // A Lead Deck that's paused: nothing to follow.
    expect(followedDeck(snapshot({ playing: false, gain: 1 }, { playing: true, gain: 0.5 }), null)).toBeNull();
    // Level on the master (crossfader in the middle) with one Track playing: that one.
    expect(followedDeck(snapshot({ playing: false, gain: 0.7 }, { playing: true, gain: 0.7 }), null)).toBe('right');
    // Both playing and level: stay with the one already followed.
    expect(followedDeck(snapshot({ playing: true, gain: 0.7 }, { playing: true, gain: 0.7 }), 'right')).toBe('right');
    expect(followedDeck(snapshot({ playing: true, gain: 0.7 }, { playing: true, gain: 0.7 }), 'left')).toBe('left');
    // Silent on the master: nothing.
    expect(followedDeck(snapshot({ playing: true, gain: 0 }, { playing: true, gain: 0 }), null)).toBeNull();
  });
});
