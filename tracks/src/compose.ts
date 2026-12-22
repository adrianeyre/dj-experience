/**
 * The shared toolkit every Genre's arrangement is written with: keys and
 * chords, step patterns, melodies, sections and the stems a Track is mixed
 * from. A Genre's arrangement (genres.ts) places hits and notes through a
 * `Composition`; `mixdown` turns its stems into the finished stereo Track.
 */
import { createBus, createRandom, SAMPLE_RATE, type Bus, type Random } from './dsp.ts';

// ---------------------------------------------------------------------------
// Keys and chords
// ---------------------------------------------------------------------------

export const PITCH_CLASSES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const;
export type PitchClass = (typeof PITCH_CLASSES)[number];

export interface Key {
  tonic: PitchClass;
  mode: 'major' | 'minor';
}

/** How a Key is shown to the player, such as "A minor". */
export function keyName(key: Key): string {
  return `${key.tonic} ${key.mode}`;
}

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] } as const;

/** The MIDI note of a scale degree (0 is the tonic; any integer, negative goes down) in the octave starting at `octaveRoot`. */
export function degreeNote(key: Key, degree: number, octave = 4): number {
  const scale = SCALES[key.mode];
  const octaves = Math.floor(degree / 7);
  const step = ((degree % 7) + 7) % 7;
  return 12 * (octave + 1 + octaves) + PITCH_CLASSES.indexOf(key.tonic) + scale[step]!;
}

export interface Chord {
  /** The scale degree of the root. */
  degree: number;
  /** The root in the bass octave (MIDI). */
  root: number;
  /** Pitch classes (0–11) of the chord's notes, root first. */
  pitchClasses: number[];
}

/** A chord built in thirds on a scale degree: a triad, or a seventh chord with `size` 4. */
export function chordOn(key: Key, degree: number, size: 3 | 4 = 3): Chord {
  const notes = Array.from({ length: size }, (_, k) => degreeNote(key, degree + 2 * k, 2));
  return { degree, root: notes[0]!, pitchClasses: notes.map((note) => note % 12) };
}

/**
 * Places a chord's notes near `centre`, choosing the inversion closest to the
 * previous voicing (or to `centre` for the first chord), so chords move smoothly.
 */
export function voice(chord: Chord, centre: number, previous: readonly number[] | null): number[] {
  const candidates: number[][] = [];
  for (let base = centre - 9; base <= centre + 3; base += 1) {
    if (!chord.pitchClasses.includes(((base % 12) + 12) % 12)) continue;
    const notes = [base];
    let note = base;
    for (let k = 1; k < chord.pitchClasses.length; k += 1) {
      note += 1;
      while (!chord.pitchClasses.includes(note % 12) || notes.some((n) => n % 12 === note % 12)) note += 1;
      notes.push(note);
    }
    candidates.push(notes);
  }
  const cost = (notes: number[]) =>
    previous
      ? notes.reduce((sum, note, k) => sum + Math.abs(note - (previous[k] ?? previous.at(-1)!)), 0)
      : Math.abs(notes.reduce((a, b) => a + b, 0) / notes.length - centre);
  return candidates.reduce((best, notes) => (cost(notes) < cost(best) ? notes : best));
}

// ---------------------------------------------------------------------------
// Step patterns
// ---------------------------------------------------------------------------

/**
 * A 16-step (one bar of 16ths) pattern written as text: `X` accent, `x` hit,
 * `o` ghost, `.` rest. Longer strings cover several bars.
 */
export function steps(pattern: string): { step: number; velocity: number }[] {
  const velocities: Record<string, number> = { X: 1, x: 0.78, o: 0.42 };
  return [...pattern.replaceAll(' ', '')].flatMap((char, step) => (velocities[char] === undefined ? [] : [{ step, velocity: velocities[char]! }]));
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

/**
 * The parts of an arrangement. `intro` and `outro` are drums-led so a DJ can
 * mix in and out; `breakdown` drops the kick before the `drop`.
 */
export type SectionKind = 'intro' | 'groove' | 'main' | 'breakdown' | 'drop' | 'outro';

export interface Section {
  kind: SectionKind;
  /** First bar (0-based). */
  start: number;
  bars: number;
}

export interface BarContext {
  bar: number;
  section: Section;
  /** Bar number within the section. */
  barInSection: number;
  /** True on the last bar of a section: the place for fills and risers. */
  lastBar: boolean;
  /** True on the last bar of each 8-bar phrase. */
  phraseEnd: boolean;
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

/** The stems a Track is mixed from. `bass` is ducked by the kick. */
export interface Stems {
  kick: Bus;
  drums: Bus;
  bass: Bus;
  music: Bus;
  lead: Bus;
  fx: Bus;
}

export type StemName = keyof Stems;

export interface Composition {
  readonly bpm: number;
  readonly key: Key;
  readonly random: Random;
  readonly sections: readonly Section[];
  readonly bars: number;
  readonly stems: Stems;
  /** Kick times, in seconds, for the sidechain duck. */
  readonly kickTimes: number[];
  readonly beatSeconds: number;
  readonly lengthSeconds: number;
  /** The time of a 16th-note step in a bar, in seconds. */
  at(bar: number, step?: number): number;
  /** Seconds in `count` 16th-note steps. */
  stepsToSeconds(count: number): number;
  /** Every bar, with where it sits in the arrangement. */
  eachBar(): BarContext[];
}

export function createComposition({ bpm, key, seed, sections, tailSeconds = 0 }: { bpm: number; key: Key; seed: number; sections: { kind: SectionKind; bars: number }[]; tailSeconds?: number }): Composition {
  const placed: Section[] = [];
  let start = 0;
  for (const section of sections) {
    placed.push({ ...section, start });
    start += section.bars;
  }
  const bars = start;
  const beatSeconds = 60 / bpm;
  const lengthSeconds = bars * 4 * beatSeconds + tailSeconds;
  const length = Math.round(lengthSeconds * SAMPLE_RATE);
  const stems: Stems = { kick: createBus(length), drums: createBus(length), bass: createBus(length), music: createBus(length), lead: createBus(length), fx: createBus(length) };
  return {
    bpm,
    key,
    random: createRandom(seed),
    sections: placed,
    bars,
    stems,
    kickTimes: [],
    beatSeconds,
    lengthSeconds,
    at: (bar, step = 0) => (bar * 16 + step) * (beatSeconds / 4),
    stepsToSeconds: (count) => count * (beatSeconds / 4),
    eachBar: () =>
      placed.flatMap((section) =>
        Array.from({ length: section.bars }, (_, barInSection) => ({
          bar: section.start + barInSection,
          section,
          barInSection,
          lastBar: barInSection === section.bars - 1,
          phraseEnd: barInSection % 8 === 7,
        })),
      ),
  };
}

// ---------------------------------------------------------------------------
// Melody
// ---------------------------------------------------------------------------

export interface MelodyNote {
  /** Step within the phrase (16ths). */
  step: number;
  /** Length in steps. */
  length: number;
  /** Scale degree relative to the tonic. */
  degree: number;
  velocity: number;
}

/**
 * Writes a melodic phrase: a motif of `motifSteps` over the given rhythm,
 * repeated as call, variation, call and answer. Notes on strong steps land on
 * chord tones of the chord sounding at that step (`chordDegreeAt`).
 */
export function writeMelody(
  random: Random,
  { rhythm, motifSteps, phraseSteps, chordDegreeAt, range = [0, 9] }: { rhythm: readonly number[]; motifSteps: number; phraseSteps: number; chordDegreeAt: (step: number) => number; range?: [number, number] },
): MelodyNote[] {
  const chordTones = (step: number) => {
    const root = chordDegreeAt(step);
    return [root, root + 2, root + 4].map((degree) => ((degree % 7) + 7) % 7);
  };
  const motif: { offset: number; length: number; contour: number }[] = [];
  let contour = Math.floor(random() * 3) + 2;
  for (let k = 0; k < rhythm.length; k += 1) {
    const offset = rhythm[k]!;
    const next = rhythm[k + 1] ?? motifSteps;
    contour += Math.round((random() - 0.5) * 3.2);
    contour = Math.min(Math.max(contour, range[0]), range[1]);
    motif.push({ offset, length: Math.max(1, Math.min(next - offset, 4)), contour });
  }
  const notes: MelodyNote[] = [];
  const repeats = Math.floor(phraseSteps / motifSteps);
  for (let r = 0; r < repeats; r += 1) {
    const variation = r % 4 === 1 ? 1 : r % 4 === 3 ? -2 : 0;
    for (const [index, item] of motif.entries()) {
      const step = r * motifSteps + item.offset;
      let degree = item.contour + (index >= motif.length - 2 ? variation : 0);
      const strong = item.offset % 4 === 0;
      if (strong) {
        // Move to the nearest chord tone.
        const tones = chordTones(step);
        let best = degree;
        for (let delta = 0; delta <= 3; delta += 1) {
          if (tones.includes((((degree + delta) % 7) + 7) % 7)) {
            best = degree + delta;
            break;
          }
          if (tones.includes((((degree - delta) % 7) + 7) % 7)) {
            best = degree - delta;
            break;
          }
        }
        degree = best;
      }
      // The answer ends the phrase on the tonic or the fifth.
      if (r === repeats - 1 && index === motif.length - 1) degree = degree >= 4 ? 4 : 0;
      notes.push({ step, length: item.length, degree, velocity: strong ? 0.95 : 0.78 });
    }
  }
  return notes;
}

// ---------------------------------------------------------------------------
// Mixdown
// ---------------------------------------------------------------------------

export interface StemMix {
  /**
   * The stem's loudness against the kick's, in dB (both measured as BS.1770
   * integrated loudness), so a balance holds whatever the patches' levels.
   */
  level: number;
  reverb?: number;
  delay?: number;
}

export interface MixSettings {
  stems: Record<StemName, StemMix>;
  /** How far the kick ducks the bass (0 to 1). */
  sidechain: number;
  /** How long the duck takes to recover, in seconds. */
  sidechainRelease: number;
  reverb: { size: number; damping: number };
  /**
   * The bass stem is low-passed steeply here. Above it a bass line only adds
   * buzz, and that buzz flickers in the Beat Grid detector's high band
   * (ADR-0034), lowering its confidence.
   */
  bassLowPass: number;
  /** Ping-pong delay time in 16th-note steps. */
  delaySteps: number;
  delayFeedback: number;
}

/**
 * Only the bass is ducked. Ducking the brighter stems too would make their
 * level rise after every kick, and those rises land off the 16th-note grid,
 * lowering the Beat Grid detector's confidence (ADR-0034).
 */
export const SIDECHAINED: readonly StemName[] = ['bass'];

/** The duck the kick puts on the sidechained stems, as a gain per sample. */
export function sidechainCurve(length: number, kickTimes: readonly number[], depth: number, release: number): Float32Array {
  const curve = new Float32Array(length).fill(1);
  if (depth <= 0) return curve;
  const attack = Math.round(0.004 * SAMPLE_RATE);
  const sorted = [...kickTimes].toSorted((a, b) => a - b);
  for (const [index, time] of sorted.entries()) {
    const start = Math.round(time * SAMPLE_RATE);
    const end = Math.min(length, index + 1 < sorted.length ? Math.round(sorted[index + 1]! * SAMPLE_RATE) : length);
    for (let i = start; i < end; i += 1) {
      const t = (i - start) / SAMPLE_RATE;
      const duck = i - start < attack ? (i - start) / attack : Math.exp(-(t - attack / SAMPLE_RATE) / release);
      curve[i] = Math.min(curve[i]!, 1 - depth * duck);
    }
  }
  return curve;
}
