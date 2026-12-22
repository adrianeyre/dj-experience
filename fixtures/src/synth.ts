/**
 * Deterministic synthetic audio with exact ground truth, for testing the Beat
 * Grid detector, Clash detection, Drop detection and the browser suite.
 *
 * Every sound is a short burst (at most 100 ms) that starts at full level on
 * its exact sample and ends in true silence, and sounds never overlap. That
 * makes every onset unambiguous to locate in tests.
 */

export const FIXTURE_SCHEMA_VERSION = 1;

export type TempoSpec =
  | { kind: 'constant'; bpm: number }
  /** Tempo moves linearly beat by beat from `startBpm` (first beat) to `endBpm` (last beat). */
  | { kind: 'drift'; startBpm: number; endBpm: number };

/** How a run of beats sounds. `breakdown` is quiet; `drop` is loud with offbeat bass. */
export type SectionKind = 'main' | 'breakdown' | 'drop';

export interface SectionSpec {
  kind: SectionKind;
  /** First beat index of the section (0-based, inclusive). */
  fromBeat: number;
  /** Beat index where the section ends (exclusive). */
  toBeat: number;
}

export interface FixtureSpec {
  name: string;
  description: string;
  sampleRate: number;
  tempo: TempoSpec;
  /** Time of the first beat, which is a downbeat. */
  firstDownbeatSeconds: number;
  lengthBeats: number;
  beatsPerBar: number;
  /**
   * Adds a hi-hat on every offbeat, placed at this fraction of the way to the
   * next beat: 0.5 is straight, 2/3 is a triplet swing.
   */
  swing?: number;
  /** Defaults to one `main` section covering every beat. */
  sections?: SectionSpec[];
  /** Silence after the last beat. */
  tailSeconds: number;
}

export interface FixtureDrop {
  time: number;
  beat: number;
}

export interface FixtureSection extends SectionSpec {
  startTime: number;
}

/** The sidecar JSON written next to each fixture. All times are in seconds. */
export interface FixtureTruth {
  schemaVersion: number;
  name: string;
  description: string;
  /** The committed audio file: 16-bit mono PCM WAV, gzipped. */
  file: string;
  sampleRate: number;
  channels: 1;
  durationSeconds: number;
  /** The tempo of a constant fixture, or the starting tempo of a drifting one. */
  bpm: number;
  tempo: TempoSpec;
  firstDownbeatSeconds: number;
  beatsPerBar: number;
  swing: number | null;
  beatTimes: number[];
  downbeatTimes: number[];
  /** Every sound that is not on a beat (swung hi-hats, offbeat bass in a Drop). */
  offbeatTimes: number[];
  sections: FixtureSection[];
  drops: FixtureDrop[];
}

export interface RenderedFixture {
  truth: FixtureTruth;
  samples: Float32Array;
}

type Voice = 'kick' | 'click' | 'hat' | 'bass';

interface SoundEvent {
  time: number;
  voice: Voice;
  gain: number;
}

const VOICE_SECONDS: Record<Voice, number> = { kick: 0.1, click: 0.03, hat: 0.04, bass: 0.1 };
const FADE_SECONDS = 0.01;

/** Round to a fixed precision so the JSON is stable and readable. */
const r9 = (value: number) => Number(value.toFixed(9));

function bpmAtBeat(tempo: TempoSpec, beat: number, lengthBeats: number): number {
  if (tempo.kind === 'constant') return tempo.bpm;
  const progress = lengthBeats > 1 ? beat / (lengthBeats - 1) : 0;
  return tempo.startBpm + (tempo.endBpm - tempo.startBpm) * progress;
}

export function beatTimesFor(spec: FixtureSpec): number[] {
  const times: number[] = [];
  let time = spec.firstDownbeatSeconds;
  for (let beat = 0; beat < spec.lengthBeats; beat++) {
    times.push(time);
    time += 60 / bpmAtBeat(spec.tempo, beat, spec.lengthBeats);
  }
  return times;
}

function sectionsFor(spec: FixtureSpec): SectionSpec[] {
  const sections = spec.sections ?? [{ kind: 'main', fromBeat: 0, toBeat: spec.lengthBeats }];
  let expected = 0;
  for (const section of sections) {
    if (section.fromBeat !== expected || section.toBeat <= section.fromBeat) {
      throw new Error(`${spec.name}: sections must be contiguous and non-empty`);
    }
    expected = section.toBeat;
  }
  if (expected !== spec.lengthBeats) throw new Error(`${spec.name}: sections must cover every beat`);
  return sections;
}

function voiceSample(voice: Voice, t: number): number {
  switch (voice) {
    case 'kick': {
      // Pitch falls from 160 Hz to 50 Hz; phase is the integral of frequency.
      const phase = 2 * Math.PI * (50 * t + 110 * 0.03 * (1 - Math.exp(-t / 0.03)));
      return Math.cos(phase) * Math.exp(-t / 0.025);
    }
    case 'click':
      return Math.cos(2 * Math.PI * 3000 * t) * Math.exp(-t / 0.004);
    case 'hat':
      return Math.cos(2 * Math.PI * 6000 * t) * Math.exp(-t / 0.006);
    case 'bass':
      return Math.cos(2 * Math.PI * 55 * t) * Math.exp(-t / 0.03);
  }
}

export function renderFixture(spec: FixtureSpec): RenderedFixture {
  const beatTimes = beatTimesFor(spec);
  const sections = sectionsFor(spec);
  const lastBeat = beatTimes[beatTimes.length - 1]!;
  const durationSeconds = r9(lastBeat + spec.tailSeconds);
  const length = Math.round(durationSeconds * spec.sampleRate);

  const events: SoundEvent[] = [];
  const offbeatTimes: number[] = [];
  const sectionOf = (beat: number) => sections.find((s) => beat >= s.fromBeat && beat < s.toBeat)!;

  beatTimes.forEach((time, beat) => {
    const kind = sectionOf(beat).kind;
    const downbeat = beat % spec.beatsPerBar === 0;
    if (kind === 'breakdown') {
      events.push({ time, voice: 'click', gain: downbeat ? 0.08 : 0.05 });
    } else {
      const loud = kind === 'drop' ? 0.95 : 0.6;
      events.push({ time, voice: 'kick', gain: downbeat ? loud : loud * 0.85 });
    }

    const next = beatTimes[beat + 1];
    if (next === undefined) return;
    if (spec.swing !== undefined && kind !== 'breakdown') {
      const offbeat = time + (next - time) * spec.swing;
      events.push({ time: offbeat, voice: 'hat', gain: 0.25 });
      offbeatTimes.push(offbeat);
    } else if (kind === 'drop') {
      const offbeat = time + (next - time) / 2;
      events.push({ time: offbeat, voice: 'bass', gain: 0.7 });
      offbeatTimes.push(offbeat);
    }
  });

  events.sort((a, b) => a.time - b.time);
  const samples = new Float32Array(length);
  let busyUntil = -1;
  for (const event of events) {
    const start = Math.round(event.time * spec.sampleRate);
    const voiceLength = Math.round(VOICE_SECONDS[event.voice] * spec.sampleRate);
    const fadeLength = Math.round(FADE_SECONDS * spec.sampleRate);
    if (start <= busyUntil) throw new Error(`${spec.name}: sounds overlap at ${event.time.toFixed(3)} s`);
    if (start + voiceLength > length) throw new Error(`${spec.name}: a sound runs past the end of the file`);
    for (let i = 0; i < voiceLength; i++) {
      const fade = Math.min(1, (voiceLength - i) / fadeLength);
      samples[start + i] = event.gain * fade * voiceSample(event.voice, i / spec.sampleRate);
    }
    busyUntil = start + voiceLength;
  }

  const drops: FixtureDrop[] = [];
  sections.forEach((section, index) => {
    const previous = sections[index - 1];
    if (section.kind === 'drop' && previous && previous.kind !== 'drop') {
      drops.push({ time: r9(beatTimes[section.fromBeat]!), beat: section.fromBeat });
    }
  });

  const truth: FixtureTruth = {
    schemaVersion: FIXTURE_SCHEMA_VERSION,
    name: spec.name,
    description: spec.description,
    file: `${spec.name}.wav.gz`,
    sampleRate: spec.sampleRate,
    channels: 1,
    durationSeconds,
    bpm: spec.tempo.kind === 'constant' ? spec.tempo.bpm : spec.tempo.startBpm,
    tempo: spec.tempo,
    firstDownbeatSeconds: spec.firstDownbeatSeconds,
    beatsPerBar: spec.beatsPerBar,
    swing: spec.swing ?? null,
    beatTimes: beatTimes.map(r9),
    downbeatTimes: beatTimes.filter((_, beat) => beat % spec.beatsPerBar === 0).map(r9),
    offbeatTimes: offbeatTimes.map(r9),
    sections: sections.map((section) => ({ ...section, startTime: r9(beatTimes[section.fromBeat]!) })),
    drops,
  };

  return { truth, samples };
}
