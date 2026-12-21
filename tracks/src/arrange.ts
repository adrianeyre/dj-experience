/**
 * Turns a `Style` (drum patterns, bass line, chords, arp and lead, each
 * playing in chosen sections) into hits and notes on a Composition's stems.
 */
import {
  chordOn,
  degreeNote,
  steps,
  voice,
  writeMelody,
  type BarContext,
  type Chord,
  type Composition,
  type MelodyNote,
  type SectionKind,
  type StemName,
} from './compose.ts';
import { clap, crash, hat, kick, KICKS, boom, play, ride, rim, riser, shaker, snare, tom, type KickPatch, type Patch } from './instruments.ts';

export type DrumSound = 'kick' | 'boom' | 'snare' | 'clap' | 'hat' | 'open-hat' | 'ride' | 'shaker' | 'rim' | 'conga' | 'tom';

export interface DrumLayer {
  sound: DrumSound;
  /** Steps as text (see `steps`); 16 characters per bar, repeating. */
  pattern: string;
  /** Played instead on the last bar of each 8-bar phrase. */
  fill?: string;
  in: readonly SectionKind[];
  velocity?: number;
  pan?: number;
  /** Hat brightness, or the drum's pitch in Hz for snares, congas and toms. */
  tone?: number;
  decay?: number;
  /** How much of a snare's drum shell is heard against its wires. */
  body?: number;
}

/**
 * A line written in steps, 16 characters per bar: `r` the chord root, `3`,
 * `5` and `7` its third, fifth and seventh, `o` the root an octave up, `l` an
 * octave down, `-` holds the previous note, `.` rests. Upper case is accented.
 */
export interface BassLayer {
  patch: Patch;
  pattern: string;
  in: readonly SectionKind[];
  octave: number;
  velocity?: number;
  /** Bass notes become 808 booms of this length (hip-hop). */
  boom?: boolean;
}

export interface ChordLayer {
  patch: Patch | ((context: BarContext) => Patch);
  /** Hits and holds in the same notation as the bass (`X`/`x` hit, `-` hold). */
  rhythm: string;
  in: readonly SectionKind[];
  centre: number;
  size: 3 | 4;
  velocity?: number;
  stem?: StemName;
  pan?: number;
}

export interface ArpLayer {
  patch: Patch | ((context: BarContext) => Patch);
  /** Steps between notes: 1 is 16ths, 2 is 8ths. */
  rate: number;
  /** Fraction of the step each note is held. */
  gate: number;
  octaves: number;
  centre: number;
  in: readonly SectionKind[];
  velocity?: number;
  order: 'up' | 'up-down' | 'pattern';
  /** For `pattern`: indexes into the chord tones (spread over the octaves), one per note. */
  sequence?: readonly number[];
  stem?: StemName;
  pan?: number;
}

export interface LeadLayer {
  patch: Patch | ((context: BarContext) => Patch);
  /** Note starts within the motif, in steps. */
  rhythm: readonly number[];
  motifSteps: number;
  /** The octave the melody's tonic sits in. */
  octave: number;
  in: readonly SectionKind[];
  velocity?: number;
  /** Hold every note for this many steps instead of up to the next note. */
  length?: number;
  stem?: StemName;
  pan?: number;
}

export interface Style {
  /** Chord roots as scale degrees, each lasting `barsPerChord` bars. */
  progression: readonly number[];
  barsPerChord: number;
  /** Per-section chord progressions that differ from the main one. */
  sectionProgressions?: Partial<Record<SectionKind, readonly number[]>>;
  kick: KickPatch;
  drums: readonly DrumLayer[];
  bass: readonly BassLayer[];
  chords: readonly ChordLayer[];
  arps: readonly ArpLayer[];
  leads: readonly LeadLayer[];
  /** A crash on the first beat of these sections. */
  crashes: readonly SectionKind[];
  /** Risers build through the last `bars` of these sections. */
  risers: { endOf: readonly SectionKind[]; bars: number };
}

const BASS_DEGREES: Record<string, number> = { r: 0, '3': 2, '5': 4, '7': 6, o: 7, l: -7 };

/** Parses a line pattern into notes: step, length in steps, the scale-degree offset from the chord root, and velocity. */
export function parseLine(pattern: string): { step: number; length: number; offset: number; velocity: number }[] {
  const chars = [...pattern.replaceAll(' ', '')];
  const notes: { step: number; length: number; offset: number; velocity: number }[] = [];
  for (let step = 0; step < chars.length; step += 1) {
    const char = chars[step]!;
    const lower = char.toLowerCase();
    if (char === 'X' || char === 'x' || lower in BASS_DEGREES) {
      let length = 1;
      while (chars[step + length] === '-') length += 1;
      const accent = char === 'X' || (char !== lower && lower in BASS_DEGREES);
      notes.push({ step, length, offset: BASS_DEGREES[lower] ?? 0, velocity: accent ? 1 : 0.8 });
    }
  }
  return notes;
}

function patchFor(patch: Patch | ((context: BarContext) => Patch), context: BarContext): Patch {
  return typeof patch === 'function' ? patch(context) : patch;
}

export function arrange(c: Composition, style: Style): void {
  const { random } = c;
  const stem = (name: StemName | undefined, fallback: StemName) => c.stems[name ?? fallback];

  const chordAt = (bar: number, sectionKind: SectionKind, sectionStart: number): Chord => {
    const progression = style.sectionProgressions?.[sectionKind] ?? style.progression;
    const fromStart = style.sectionProgressions?.[sectionKind] ? bar - sectionStart : bar;
    const index = Math.floor(fromStart / style.barsPerChord) % progression.length;
    return chordOn(c.key, progression[index]!, 4);
  };

  // Melodies are written once per layer and replayed each 8-bar phrase, so the hook repeats.
  const melodies = style.leads.map((lead) =>
    writeMelody(random, {
      rhythm: lead.rhythm,
      motifSteps: lead.motifSteps,
      phraseSteps: 8 * 16,
      chordDegreeAt: (step) => style.progression[Math.floor(step / 16 / style.barsPerChord) % style.progression.length]!,
    }),
  );

  const voicings = style.chords.map(() => null as number[] | null);

  for (const context of c.eachBar()) {
    const { bar, section } = context;
    const chord = chordAt(bar, section.kind, section.start);
    const playing = (layer: { in: readonly SectionKind[] }) => layer.in.includes(section.kind);

    // Drums.
    for (const layer of style.drums) {
      if (!playing(layer)) continue;
      const pattern = context.phraseEnd && layer.fill ? layer.fill : layer.pattern;
      const cycle = Math.max(1, Math.round(pattern.replaceAll(' ', '').length / 16));
      const offset = (bar % cycle) * 16;
      for (const hit of steps(pattern)) {
        if (hit.step < offset || hit.step >= offset + 16) continue;
        const time = c.at(bar, hit.step - offset);
        const velocity = hit.velocity * (layer.velocity ?? 1) * (0.94 + random() * 0.06);
        const pan = layer.pan;
        switch (layer.sound) {
          case 'kick':
            kick(c.stems.kick, time, velocity, style.kick, c.beatSeconds * 0.92);
            c.kickTimes.push(time);
            break;
          case 'boom':
            boom(c.stems.kick, time, chord.root + 12 * Math.round((33 - chord.root) / 12), velocity, layer.decay ?? 0.6);
            c.kickTimes.push(time);
            break;
          case 'snare':
            snare(c.stems.drums, time, velocity, random, { pan: pan ?? 0, decay: layer.decay ?? 0.16, tone: layer.tone ?? 185, body: layer.body ?? 0.7 });
            break;
          case 'clap':
            clap(c.stems.drums, time, velocity, random, { pan: pan ?? 0, decay: layer.decay ?? 0.13 });
            break;
          case 'hat':
            hat(c.stems.drums, time, velocity, random, { pan: pan ?? 0.15, tone: layer.tone ?? 1, ...(layer.decay === undefined ? {} : { decay: layer.decay }) });
            break;
          case 'open-hat':
            hat(c.stems.drums, time, velocity, random, { open: true, pan: pan ?? -0.1, tone: layer.tone ?? 1, ...(layer.decay === undefined ? {} : { decay: layer.decay }) });
            break;
          case 'ride':
            ride(c.stems.drums, time, velocity, random, { pan: pan ?? -0.25 });
            break;
          case 'shaker':
            shaker(c.stems.drums, time, velocity, random, { pan: pan ?? 0.35 });
            break;
          case 'rim':
            rim(c.stems.drums, time, velocity, random, { pan: pan ?? -0.3 });
            break;
          case 'conga':
          case 'tom':
            tom(c.stems.drums, time, velocity, layer.tone ?? 220, { pan: pan ?? 0.3, decay: layer.decay ?? 0.16 });
            break;
        }
      }
    }

    // Bass.
    for (const layer of style.bass) {
      if (!playing(layer)) continue;
      const cycle = Math.max(1, Math.round(layer.pattern.replaceAll(' ', '').length / 16));
      const offset = (bar % cycle) * 16;
      for (const note of parseLine(layer.pattern)) {
        if (note.step < offset || note.step >= offset + 16) continue;
        const root = chord.root + 12 * (layer.octave - 2);
        const pitch = note.offset === 0 ? root : note.offset === 7 ? root + 12 : note.offset === -7 ? root - 12 : degreeNote(c.key, chord.degree + note.offset, layer.octave);
        const velocity = note.velocity * (layer.velocity ?? 1);
        if (layer.boom) {
          boom(c.stems.bass, c.at(bar, note.step - offset), pitch, velocity, c.stepsToSeconds(note.length) * 0.95);
        } else {
          play(c.stems.bass, { time: c.at(bar, note.step - offset), duration: c.stepsToSeconds(note.length) * 0.92, note: pitch, velocity }, layer.patch, random);
        }
      }
    }

    // Chords.
    for (const [index, layer] of style.chords.entries()) {
      if (!playing(layer)) continue;
      const notes = voice(chord, layer.centre, voicings[index] ?? null).slice(0, layer.size);
      voicings[index] = notes;
      const cycle = Math.max(1, Math.round(layer.rhythm.replaceAll(' ', '').length / 16));
      const offset = (bar % cycle) * 16;
      const patch = patchFor(layer.patch, context);
      for (const hit of parseLine(layer.rhythm)) {
        if (hit.step < offset || hit.step >= offset + 16) continue;
        for (const note of notes) {
          play(stem(layer.stem, 'music'), { time: c.at(bar, hit.step - offset), duration: c.stepsToSeconds(hit.length) * 0.9, note, velocity: hit.velocity * (layer.velocity ?? 1) * 0.6 }, patch, random, layer.pan ?? 0);
        }
      }
    }

    // Arps.
    for (const layer of style.arps) {
      if (!playing(layer)) continue;
      const base = voice(chord, layer.centre, null).slice(0, 3);
      const tones = Array.from({ length: layer.octaves }, (_, octave) => base.map((note) => note + 12 * octave)).flat();
      const ordered = layer.order === 'up-down' ? [...tones, ...tones.slice(1, -1).toReversed()] : tones;
      const patch = patchFor(layer.patch, context);
      for (let step = 0, k = bar * (16 / layer.rate); step < 16; step += layer.rate, k += 1) {
        const note = layer.order === 'pattern' ? tones[(layer.sequence![k % layer.sequence!.length]!) % tones.length]! : ordered[k % ordered.length]!;
        const accent = step % 4 === 0 ? 1 : 0.75;
        play(stem(layer.stem, 'music'), { time: c.at(bar, step), duration: c.stepsToSeconds(layer.rate) * layer.gate, note, velocity: accent * (layer.velocity ?? 1) }, patch, random, layer.pan ?? 0);
      }
    }

    // Leads, replaying each layer's phrase.
    for (const [index, layer] of style.leads.entries()) {
      if (!playing(layer)) continue;
      const phraseBar = context.barInSection % 8;
      const patch = patchFor(layer.patch, context);
      const melody: MelodyNote[] = melodies[index]!;
      for (const note of melody) {
        if (Math.floor(note.step / 16) !== phraseBar) continue;
        const pitch = degreeNote(c.key, note.degree, layer.octave);
        play(
          stem(layer.stem, 'lead'),
          { time: c.at(bar, note.step % 16), duration: c.stepsToSeconds(layer.length ?? note.length) * 0.9, note: pitch, velocity: note.velocity * (layer.velocity ?? 1) },
          patch,
          random,
          layer.pan ?? 0,
        );
      }
    }

    // Effects.
    if (context.barInSection === 0 && style.crashes.includes(section.kind) && bar > 0) {
      crash(c.stems.fx, c.at(bar), 0.8, random);
    }
    if (style.risers.endOf.includes(section.kind) && context.barInSection === section.bars - style.risers.bars) {
      riser(c.stems.fx, c.at(bar), c.stepsToSeconds(16 * style.risers.bars), 0.5, random, degreeNote(c.key, 0, 3));
    }
  }
}

export { KICKS };
