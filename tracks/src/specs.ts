/**
 * The bundled Tracks (ADR-0022, ADR-0035): about 12 original two-minute
 * Tracks spread across the fixed Genre list, each with a Key. Every one is
 * composed by these specs and rendered by `pnpm tracks:render`.
 *
 * Patterns are written in 16th-note steps, 16 characters per bar (see
 * `steps` in compose.ts and `parseLine` in arrange.ts).
 */
import type { Genre } from '../../packages/game/src/genre.ts';
import type { ChordLayer, DrumLayer, Style } from './arrange.ts';
import type { Key, MixSettings, SectionKind, StemMix, StemName } from './compose.ts';
import { KICKS, type Patch } from './instruments.ts';

export interface TrackSpec {
  /** Stable file name stem, such as `last-train-home`. */
  id: string;
  title: string;
  genre: Genre;
  bpm: number;
  key: Key;
  seed: number;
  sections: { kind: SectionKind; bars: number }[];
  style: Style;
  mix: MixSettings;
}

/** Every bundled Track is credited to the project; they're written for it. */
export const ARTIST = 'DJ Experience';

const BEATS: readonly SectionKind[] = ['intro', 'groove', 'main', 'drop', 'outro'];
const FULL: readonly SectionKind[] = ['groove', 'main', 'drop', 'outro'];
const BODY: readonly SectionKind[] = ['groove', 'main', 'drop'];
const MUSIC: readonly SectionKind[] = ['main', 'drop'];
const PEAK: readonly SectionKind[] = ['drop'];

/** The standard dance arrangement: 16 bars to mix in, a breakdown, a Drop and 8 bars to mix out. */
function danceSections(bars: number, breakdown = 8): { kind: SectionKind; bars: number }[] {
  const drop = 16;
  const main = bars - 8 - 8 - breakdown - drop - 8;
  return [
    { kind: 'intro', bars: 8 },
    { kind: 'groove', bars: 8 },
    { kind: 'main', bars: main },
    { kind: 'breakdown', bars: breakdown },
    { kind: 'drop', bars: drop },
    { kind: 'outro', bars: 8 },
  ];
}

function mix(stems: Partial<Record<StemName, StemMix>>, settings: Partial<Omit<MixSettings, 'stems'>> = {}): MixSettings {
  return {
    stems: {
      kick: { level: 0 },
      drums: { level: -7, reverb: 0.06 },
      bass: { level: -4 },
      music: { level: -6, reverb: 0.3, delay: 0.08 },
      lead: { level: -6, reverb: 0.3, delay: 0.22 },
      fx: { level: -12, reverb: 0.4 },
      ...stems,
    },
    sidechain: 0.55,
    sidechainRelease: 0.13,
    bassLowPass: 550,
    reverb: { size: 0.78, damping: 0.45 },
    delaySteps: 3,
    delayFeedback: 0.38,
    ...settings,
  };
}

const drum = (sound: DrumLayer['sound'], pattern: string, layerIn: readonly SectionKind[], options: Partial<DrumLayer> = {}): DrumLayer => ({ sound, pattern, in: layerIn, ...options });

const FOUR = 'X...X...X...X...';
const OFFBEAT_HATS = '..x...x...x...x.';
const SIXTEENTHS = 'oxoxoxoxoxoxoxox';
const BACKBEAT = '....X.......X...';
const SNARE_FILL = '....X.......XoXX';
const CLAP_FILL = '....X.......X.xX';

// Patches shared by several Tracks.
const RHODES: Patch = { kind: 'rhodes', brightness: 2.2, decay: 0.6 };
const WARM_PAD: Patch = { kind: 'pad', cutoff: 1800, voices: 5, detune: 14, attack: 0.6, release: 1.2 };
const DARK_PAD: Patch = { kind: 'pad', cutoff: 900, voices: 5, detune: 18, attack: 1, release: 1.5 };
const SUB: Patch = { kind: 'sub', release: 0.05 };

const pad = (patch: Patch, layerIn: readonly SectionKind[], centre = 60, velocity = 0.7): ChordLayer => ({ patch, rhythm: 'X---------------', in: layerIn, centre, size: 4, velocity });

export const TRACK_SPECS: readonly TrackSpec[] = [
  {
    id: 'last-train-home',
    title: 'Last Train Home',
    genre: 'House',
    bpm: 124,
    key: { tonic: 'A', mode: 'minor' },
    seed: 101,
    sections: danceSections(64),
    style: {
      progression: [0, 5, 2, 6],
      barsPerChord: 2,
      kick: KICKS.house,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('clap', BACKBEAT, FULL, { fill: CLAP_FILL, velocity: 0.8 }),
        drum('hat', OFFBEAT_HATS, BEATS, { velocity: 0.7 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.55 }),
        drum('open-hat', '..X...X...X...X.', PEAK, { velocity: 0.45 }),
        drum('conga', '...x..x.......x.', MUSIC, { tone: 240, velocity: 0.5 }),
      ],
      bass: [{ patch: { kind: 'saw-bass', cutoff: 380, envelope: 900, decay: 0.08, resonance: 0.3, sub: 0.5 }, pattern: '..r-..r-..r-.oR.', in: FULL, octave: 2 }],
      chords: [
        { patch: RHODES, rhythm: 'X-x...x-..x-..x.', in: MUSIC, centre: 64, size: 4, velocity: 0.85, pan: -0.1 },
        pad(WARM_PAD, ['breakdown', 'drop'], 62, 0.55),
      ],
      arps: [],
      leads: [{ patch: { kind: 'pluck', cutoff: 900, envelope: 3200, decay: 0.12 }, rhythm: [0, 3, 6, 8, 10, 14, 16, 19, 22, 24, 28], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], pan: 0.15 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({}),
  },
  {
    id: 'sunday-organ',
    title: 'Sunday Organ',
    genre: 'House',
    bpm: 122,
    key: { tonic: 'E♭', mode: 'major' },
    seed: 202,
    sections: danceSections(64),
    style: {
      progression: [0, 4, 5, 3],
      barsPerChord: 2,
      kick: KICKS.house,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('clap', BACKBEAT, FULL, { fill: CLAP_FILL, velocity: 0.75 }),
        drum('snare', BACKBEAT, MUSIC, { velocity: 0.45, decay: 0.12 }),
        drum('hat', OFFBEAT_HATS, BEATS, { velocity: 0.75 }),
        drum('hat', 'x.o.x.o.x.o.x.o.', ['main', 'drop'], { velocity: 0.35, pan: -0.3 }),
        drum('ride', 'x.x.x.x.x.x.x.x.', PEAK, { velocity: 0.35 }),
        drum('shaker', SIXTEENTHS, ['groove', 'main', 'drop'], { velocity: 0.45 }),
      ],
      bass: [{ patch: { kind: 'organ', drawbars: [0.9, 0.7, 0.2, 0.15], click: 0.6 }, pattern: 'r-..r-o...r-.5r.', in: FULL, octave: 2, velocity: 1.2 }],
      chords: [
        { patch: { kind: 'organ', drawbars: [0, 0.8, 0.5, 0.7, 0.3, 0.3, 0, 0.2], click: 0.5 }, rhythm: '..X-..x-..X-.x-.', in: MUSIC, centre: 66, size: 4, velocity: 0.7 },
        pad({ kind: 'strings', cutoff: 2600, attack: 0.4, release: 0.9 }, ['breakdown', 'drop'], 67, 0.5),
      ],
      arps: [],
      leads: [{ patch: { kind: 'square-lead', cutoff: 2400, width: 0.35, vibrato: 0.004, attack: 0.01, release: 0.1 }, rhythm: [0, 2, 4, 7, 10, 12, 16, 18, 20, 24], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'] }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ bass: { level: -5 } }),
  },
  {
    id: 'warehouse-steps',
    title: 'Warehouse Steps',
    genre: 'Tech House',
    bpm: 126,
    key: { tonic: 'G', mode: 'minor' },
    seed: 303,
    sections: danceSections(64),
    style: {
      progression: [0, 0, 3, 4],
      barsPerChord: 2,
      kick: KICKS.punchy,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('clap', BACKBEAT, FULL, { fill: CLAP_FILL, velocity: 0.85 }),
        drum('hat', OFFBEAT_HATS, BEATS, { velocity: 0.8, tone: 1.1 }),
        drum('hat', 'xoxoxoxoxoxoxoxo', ['groove', 'main', 'drop'], { velocity: 0.4, pan: -0.35, decay: 0.02 }),
        drum('rim', '...x..x....x.x..', BODY, { velocity: 0.55 }),
        drum('conga', '..x....x..x.x...', MUSIC, { tone: 190, velocity: 0.55, pan: -0.4 }),
        drum('tom', '.......x.......x', PEAK, { tone: 120, velocity: 0.45 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.5 }),
      ],
      bass: [{ patch: { kind: 'saw-bass', cutoff: 260, envelope: 1400, decay: 0.06, resonance: 0.45, sub: 0.6 }, pattern: '.rr..rr..rr..r5.', in: FULL, octave: 2 }],
      chords: [
        { patch: { kind: 'stab', cutoff: 700, envelope: 2600, decay: 0.07, resonance: 0.4 }, rhythm: '......X.........', in: ['main', 'breakdown', 'drop'], centre: 62, size: 3, velocity: 0.9 },
        pad(DARK_PAD, ['breakdown'], 60, 0.5),
      ],
      arps: [],
      leads: [{ patch: { kind: 'bell', ratio: 3.5, index: 2.2, decay: 0.5 }, rhythm: [0, 6, 10, 16, 22, 26], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.8 }],
      crashes: ['main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ music: { level: -7, reverb: 0.25, delay: 0.35 } }, { delaySteps: 3, delayFeedback: 0.45 }),
  },
  {
    id: 'acid-rain-check',
    title: 'Acid Rain Check',
    genre: 'Techno',
    bpm: 130,
    key: { tonic: 'F', mode: 'minor' },
    seed: 404,
    sections: danceSections(64),
    style: {
      progression: [0, 0, 0, 5],
      barsPerChord: 2,
      kick: KICKS.techno,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('clap', BACKBEAT, ['main', 'drop'], { velocity: 0.7, fill: CLAP_FILL }),
        drum('open-hat', OFFBEAT_HATS, BEATS, { velocity: 0.55, decay: 0.12 }),
        drum('hat', 'xxoxxxoxxxoxxxox', ['groove', 'main', 'drop', 'outro'], { velocity: 0.45, decay: 0.018, tone: 1.2 }),
        drum('ride', 'x.x.x.x.x.x.x.x.', PEAK, { velocity: 0.4 }),
        drum('rim', '.......x.......x', BODY, { velocity: 0.5 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.5 }),
      ],
      bass: [{ patch: SUB, pattern: '..r-..r-..r-..r-', in: FULL, octave: 1, velocity: 0.9 }],
      chords: [pad(DARK_PAD, ['breakdown'], 58, 0.6)],
      arps: [
        {
          // The acid line: 16ths through a resonant filter that opens as the Track builds.
          patch: ({ section }) => ({ kind: 'acid', cutoff: section.kind === 'drop' ? 700 : section.kind === 'main' ? 450 : 320, envelope: section.kind === 'drop' ? 2800 : 1600, resonance: 0.86, decay: 0.09 }),
          rate: 1,
          gate: 0.7,
          octaves: 2,
          centre: 55,
          order: 'pattern',
          sequence: [0, 0, 3, 0, 1, 0, 5, 2, 0, 3, 0, 4, 1, 0, 2, 5],
          in: ['groove', 'main', 'drop'],
          stem: 'lead',
          velocity: 0.9,
        },
      ],
      leads: [],
      crashes: ['main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ lead: { level: -6, reverb: 0.15, delay: 0.2 } }, { sidechain: 0.45 }),
  },
  {
    id: 'concrete-pulse',
    title: 'Concrete Pulse',
    genre: 'Techno',
    bpm: 134,
    key: { tonic: 'D', mode: 'minor' },
    seed: 505,
    sections: danceSections(64),
    style: {
      progression: [0, 0, 6, 5],
      barsPerChord: 2,
      kick: KICKS.techno,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('open-hat', OFFBEAT_HATS, BEATS, { velocity: 0.6, decay: 0.09, tone: 0.9 }),
        drum('hat', 'xoXoxoXoxoXoxoXo', ['groove', 'main', 'drop'], { velocity: 0.7, decay: 0.03 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.5 }),
        drum('clap', '....x.......x...', ['main', 'drop'], { velocity: 0.55, decay: 0.2 }),
        drum('tom', '..x.....x.x.....', BODY, { tone: 95, velocity: 0.5, decay: 0.12 }),
        drum('ride', 'x.x.x.x.x.x.x.x.', PEAK, { velocity: 0.4 }),
      ],
      bass: [{ patch: { kind: 'saw-bass', cutoff: 180, envelope: 700, decay: 0.05, resonance: 0.5, sub: 0.7 }, pattern: '..r...r...r...r.', in: FULL, octave: 1 }],
      chords: [
        { patch: { kind: 'stab', cutoff: 500, envelope: 1800, decay: 0.05, resonance: 0.55 }, rhythm: 'x.....x.....x...', in: ['main', 'drop'], centre: 57, size: 3, velocity: 0.8 },
        pad(DARK_PAD, ['breakdown', 'drop'], 57, 0.5),
      ],
      arps: [],
      leads: [{ patch: { kind: 'bell', ratio: 1.41, index: 3, decay: 0.35 }, rhythm: [0, 4, 6, 12, 16, 20, 22, 28], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.7 }],
      crashes: ['main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ drums: { level: -4, reverb: 0.06 }, music: { level: -7, reverb: 0.35, delay: 0.3 } }, { delaySteps: 3, delayFeedback: 0.5, reverb: { size: 0.85, damping: 0.5 } }),
  },
  {
    id: 'glasswing',
    title: 'Glasswing',
    genre: 'Trance',
    bpm: 138,
    key: { tonic: 'E', mode: 'minor' },
    seed: 606,
    sections: danceSections(72, 16),
    style: {
      progression: [0, 5, 2, 6],
      barsPerChord: 2,
      kick: KICKS.trance,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('clap', BACKBEAT, FULL, { velocity: 0.7, fill: CLAP_FILL }),
        drum('open-hat', OFFBEAT_HATS, BEATS, { velocity: 0.6, decay: 0.08 }),
        drum('hat', SIXTEENTHS, ['groove', 'main', 'drop'], { velocity: 0.55 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.45 }),
        drum('ride', 'x.x.x.x.x.x.x.x.', PEAK, { velocity: 0.3 }),
      ],
      bass: [{ patch: { kind: 'saw-bass', cutoff: 320, envelope: 900, decay: 0.05, resonance: 0.3, sub: 0.45 }, pattern: '.rr..rr..rr..rr.', in: FULL, octave: 2, velocity: 0.85 }],
      chords: [
        pad({ kind: 'supersaw', cutoff: 5200, voices: 7, detune: 22, attack: 0.02, release: 0.4 }, PEAK, 64, 0.5),
        pad({ kind: 'pad', cutoff: 2600, voices: 7, detune: 20, attack: 1.2, release: 1.8 }, ['breakdown'], 64, 0.7),
      ],
      arps: [{ patch: { kind: 'pluck', cutoff: 700, envelope: 3800, decay: 0.07 }, rate: 1, gate: 0.6, octaves: 2, centre: 64, order: 'up-down', in: ['main', 'breakdown', 'drop'], velocity: 0.55, pan: 0.2 }],
      leads: [{ patch: { kind: 'supersaw', cutoff: 6500, voices: 7, detune: 18, attack: 0.01, release: 0.2 }, rhythm: [0, 3, 6, 10, 12, 16, 19, 22, 24, 26, 28], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.85 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 8 },
    },
    mix: mix({ lead: { level: -5, reverb: 0.4, delay: 0.3 }, music: { level: -6, reverb: 0.35, delay: 0.15 } }, { reverb: { size: 0.88, damping: 0.35 } }),
  },
  {
    id: 'tunnel-vision',
    title: 'Tunnel Vision',
    genre: 'Drum & Bass',
    bpm: 174,
    key: { tonic: 'C', mode: 'minor' },
    seed: 707,
    sections: [
      { kind: 'intro', bars: 16 },
      { kind: 'groove', bars: 8 },
      { kind: 'main', bars: 16 },
      { kind: 'breakdown', bars: 8 },
      { kind: 'drop', bars: 24 },
      { kind: 'outro', bars: 16 },
    ],
    style: {
      progression: [0, 3, 5, 4],
      barsPerChord: 2,
      kick: KICKS.punchy,
      drums: [
        drum('kick', 'X.........X.....', BEATS),
        drum('snare', '....X.......X...', BEATS, { fill: '....X.......X.XX', decay: 0.14, tone: 180, body: 1.3 }),
        drum('hat', 'x.x.x.x.x.x.x.x.', BEATS, { velocity: 0.6 }),
        drum('shaker', SIXTEENTHS, ['main', 'drop'], { velocity: 0.4 }),
        drum('ride', 'x...x...x...x...', PEAK, { velocity: 0.35 }),
        drum('snare', '.......o.o......', ['main', 'drop'], { velocity: 0.5, decay: 0.06 }),
      ],
      bass: [{ patch: { kind: 'reese', cutoff: 900, detune: 9 }, pattern: 'r--.....r-r.....r--.....o-r.....', in: ['groove', 'main', 'drop'], octave: 2, velocity: 0.8 }],
      chords: [pad(WARM_PAD, ['intro', 'breakdown', 'drop'], 62, 0.5)],
      arps: [],
      leads: [{ patch: { kind: 'bell', ratio: 3.5, index: 1.6, decay: 0.7 }, rhythm: [0, 6, 12, 16, 22, 28], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.75 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ drums: { level: -5, reverb: 0.1 }, bass: { level: -4 } }, { sidechain: 0 }),
  },
  {
    id: 'broken-neon',
    title: 'Broken Neon',
    genre: 'Breakbeat',
    bpm: 128,
    key: { tonic: 'B♭', mode: 'minor' },
    seed: 808,
    sections: danceSections(64),
    style: {
      progression: [0, 0, 5, 6],
      barsPerChord: 2,
      kick: KICKS.punchy,
      drums: [
        drum('kick', 'X.........X.....', BEATS, { fill: 'X.........X.X...' }),
        drum('snare', '....X.......X...', BEATS, { fill: '....X.......XoXX', decay: 0.15, tone: 175, body: 1.2 }),
        drum('hat', 'x.x.x.x.x.x.x.x.', BEATS, { velocity: 0.65 }),
        drum('hat', '.o.o.o.o.o.o.o.o', ['main', 'drop'], { velocity: 0.5, pan: -0.3 }),
        drum('open-hat', '..............x.', ['main', 'drop'], { velocity: 0.45 }),
        drum('ride', 'x.x.x.x.x.x.x.x.', PEAK, { velocity: 0.3 }),
      ],
      bass: [{ patch: { kind: 'acid', cutoff: 280, envelope: 1500, resonance: 0.7, decay: 0.1 }, pattern: 'r.r...r.r.o...r.', in: FULL, octave: 2, velocity: 0.9 }],
      chords: [
        { patch: { kind: 'stab', cutoff: 900, envelope: 2200, decay: 0.09, resonance: 0.3 }, rhythm: 'X.....x.........', in: ['main', 'drop'], centre: 62, size: 3, velocity: 0.8 },
        pad(DARK_PAD, ['breakdown'], 60, 0.55),
      ],
      arps: [],
      leads: [{ patch: { kind: 'square-lead', cutoff: 3000, width: 0.25, vibrato: 0.005, attack: 0.005, release: 0.08 }, rhythm: [0, 3, 6, 10, 14, 16, 18, 22, 26], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.75 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({}, { sidechain: 0.4 }),
  },
  {
    id: 'southbound-shuffle',
    title: 'Southbound Shuffle',
    genre: 'UK Garage',
    bpm: 132,
    key: { tonic: 'F♯', mode: 'minor' },
    seed: 909,
    sections: danceSections(64),
    style: {
      progression: [0, 3, 5, 4],
      barsPerChord: 2,
      kick: KICKS.punchy,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('snare', BACKBEAT, FULL, { fill: SNARE_FILL, velocity: 0.8, decay: 0.12, tone: 210 }),
        drum('rim', '...x..x....x.x..', BEATS, { velocity: 0.55 }),
        drum('hat', 'x.x.x.x.x.x.x.x.', BEATS, { velocity: 0.55 }),
        drum('shaker', SIXTEENTHS, BODY, { velocity: 0.5 }),
        drum('open-hat', '..x...x...x...x.', PEAK, { velocity: 0.35 }),
      ],
      bass: [{ patch: { kind: 'organ', drawbars: [1, 0.6, 0.25], click: 0.3 }, pattern: 'r-..R-r...r-.o-.', in: FULL, octave: 1, velocity: 1.3 }],
      chords: [
        { patch: { kind: 'rhodes', brightness: 1.6, decay: 0.4 }, rhythm: '..x-..x-....x-..', in: MUSIC, centre: 66, size: 4, velocity: 0.85 },
        pad(WARM_PAD, ['breakdown'], 64, 0.55),
      ],
      arps: [],
      leads: [{ patch: { kind: 'pluck', cutoff: 1200, envelope: 2800, decay: 0.1, square: true }, rhythm: [0, 2, 6, 10, 11, 14, 16, 20, 22, 26], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.8 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ bass: { level: -5 } }),
  },
  {
    id: 'mirrorball-sunrise',
    title: 'Mirrorball Sunrise',
    genre: 'Disco',
    bpm: 118,
    key: { tonic: 'G', mode: 'major' },
    seed: 1010,
    sections: danceSections(56),
    style: {
      progression: [0, 5, 1, 4],
      barsPerChord: 1,
      kick: KICKS.disco,
      drums: [
        drum('kick', FOUR, BEATS),
        drum('snare', BACKBEAT, FULL, { fill: SNARE_FILL, velocity: 0.75, decay: 0.14 }),
        drum('clap', BACKBEAT, MUSIC, { velocity: 0.5 }),
        drum('open-hat', '..X...X...X...X.', BEATS, { velocity: 0.55, decay: 0.1 }),
        drum('hat', SIXTEENTHS, FULL, { velocity: 0.45 }),
        drum('conga', '..x..x....x..x.x', MUSIC, { tone: 260, velocity: 0.45 }),
      ],
      bass: [{ patch: { kind: 'saw-bass', cutoff: 500, envelope: 1600, decay: 0.07, resonance: 0.25, sub: 0.4 }, pattern: 'r.o.r.o.r.o.r.o.', in: FULL, octave: 2, velocity: 0.85 }],
      chords: [
        pad({ kind: 'strings', cutoff: 3400, attack: 0.12, release: 0.5 }, ['main', 'breakdown', 'drop'], 67, 0.55),
        { patch: { kind: 'pluck', cutoff: 1600, envelope: 2400, decay: 0.05, square: true }, rhythm: '..x...x...x...x.', in: MUSIC, centre: 70, size: 3, velocity: 0.5, pan: 0.35 },
      ],
      arps: [],
      leads: [{ patch: { kind: 'square-lead', cutoff: 3600, width: 0.4, vibrato: 0.006, attack: 0.02, release: 0.15 }, rhythm: [0, 4, 6, 8, 12, 16, 20, 24], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.8 }],
      crashes: ['groove', 'main', 'drop', 'outro'],
      risers: { endOf: ['breakdown'], bars: 4 },
    },
    mix: mix({ music: { level: -6, reverb: 0.35, delay: 0.05 } }, { sidechain: 0.3 }),
  },
  {
    id: 'dusty-crates',
    title: 'Dusty Crates',
    genre: 'Hip-Hop',
    bpm: 92,
    key: { tonic: 'B', mode: 'minor' },
    seed: 1111,
    sections: [
      { kind: 'intro', bars: 4 },
      { kind: 'groove', bars: 8 },
      { kind: 'main', bars: 8 },
      { kind: 'drop', bars: 8 },
      { kind: 'main', bars: 8 },
      { kind: 'drop', bars: 8 },
      { kind: 'outro', bars: 4 },
    ],
    style: {
      progression: [0, 3, 5, 4],
      barsPerChord: 1,
      kick: KICKS.soft,
      drums: [
        drum('kick', 'X.........x.....', BEATS),
        drum('snare', BACKBEAT, BEATS, { velocity: 0.95, decay: 0.18, tone: 165, body: 1.3 }),
        drum('hat', 'x.x.x.x.x.x.x.x.', BEATS, { velocity: 0.55 }),
        drum('hat', '.o.o.o.o.o.o.o.o', MUSIC, { velocity: 0.35, pan: -0.25 }),
        drum('rim', '..............x.', BODY, { velocity: 0.45 }),
      ],
      bass: [{ patch: SUB, pattern: 'R--.......r-....', in: FULL, octave: 1, boom: true, velocity: 0.95 }],
      chords: [
        { patch: { kind: 'rhodes', brightness: 1.4, decay: 0.9 }, rhythm: 'X-------x-------', in: ['intro', 'groove', 'main', 'drop', 'outro'], centre: 62, size: 4, velocity: 0.8 },
        pad({ kind: 'strings', cutoff: 2200, attack: 0.3, release: 0.8 }, PEAK, 66, 0.45),
      ],
      arps: [],
      leads: [{ patch: { kind: 'flute', vibrato: 0.006, breath: 0.15 }, rhythm: [0, 4, 6, 10, 16, 20, 24], motifSteps: 32, octave: 5, in: PEAK, velocity: 0.8 }],
      crashes: ['drop'],
      risers: { endOf: [], bars: 0 },
    },
    mix: mix({ bass: { level: -2 }, drums: { level: -2, reverb: 0.06 }, music: { level: -5, reverb: 0.25, delay: 0.05 } }, { sidechain: 0.15 }),
  },
  {
    id: 'slow-tide',
    title: 'Slow Tide',
    genre: 'Downtempo',
    bpm: 100,
    key: { tonic: 'D', mode: 'major' },
    seed: 1212,
    sections: [
      { kind: 'intro', bars: 8 },
      { kind: 'groove', bars: 8 },
      { kind: 'main', bars: 8 },
      { kind: 'breakdown', bars: 8 },
      { kind: 'drop', bars: 12 },
      { kind: 'outro', bars: 8 },
    ],
    style: {
      progression: [0, 2, 5, 3],
      barsPerChord: 2,
      kick: KICKS.soft,
      drums: [
        drum('kick', 'X.......x.......', BEATS),
        drum('rim', BACKBEAT, BEATS, { velocity: 0.65 }),
        drum('snare', BACKBEAT, BEATS, { velocity: 0.55, decay: 0.2, tone: 170, body: 1.2 }),
        drum('shaker', SIXTEENTHS, FULL, { velocity: 0.45 }),
        drum('hat', 'x.x.x.x.x.x.x.x.', BEATS, { velocity: 0.45 }),
        drum('conga', '......x....x..x.', MUSIC, { tone: 210, velocity: 0.4 }),
      ],
      bass: [{ patch: SUB, pattern: 'R--...r...r..5-.', in: FULL, octave: 1, velocity: 0.9 }],
      chords: [
        { patch: { kind: 'rhodes', brightness: 1.2, decay: 1.2 }, rhythm: 'X-------..x-----', in: ['groove', 'main', 'breakdown', 'drop', 'outro'], centre: 64, size: 4, velocity: 0.75 },
        pad(WARM_PAD, ['intro', 'breakdown', 'drop'], 62, 0.5),
      ],
      arps: [{ patch: { kind: 'bell', ratio: 2, index: 1.2, decay: 0.4 }, rate: 2, gate: 0.8, octaves: 2, centre: 72, order: 'up', in: ['main', 'drop'], velocity: 0.4, pan: -0.25 }],
      leads: [{ patch: { kind: 'flute', vibrato: 0.005, breath: 0.12 }, rhythm: [0, 6, 8, 12, 16, 22, 24], motifSteps: 32, octave: 5, in: ['breakdown', 'drop'], velocity: 0.75 }],
      crashes: ['main', 'drop'],
      risers: { endOf: ['breakdown'], bars: 2 },
    },
    mix: mix({ bass: { level: -3 }, drums: { level: -5, reverb: 0.06 }, music: { level: -4, reverb: 0.35, delay: 0.12 }, lead: { level: -5, reverb: 0.4, delay: 0.25 } }, { sidechain: 0.2, reverb: { size: 0.86, damping: 0.4 } }),
  },
];

