/**
 * The Sampler Models' extra sounds (#174, ADR-0049): more drums, FX and
 * hype stabs and vocal chops, so each Sampler Kit fills 16 pads. Like the
 * first pads and drum voices they are synthesised by pure kernels from
 * oscillators, seeded noise and state-variable filters, so there's nothing to
 * license (`docs/sound-sources.md`) and Vitest can check what each contains
 * (ADR-0025). The vocal chops use the MC's formant voice.
 */
import { voiceSyllables, type Syllable } from './mc.ts';
import { blepSaw, expGlide, fadeEdges, normalise, seededNoise, StateVariableFilter, stereo, type RenderedSound } from './synth.ts';

export const EXTRA_DRUMS = ['snare', 'rim', 'lowTom', 'midTom', 'highTom', 'shaker', 'crash', 'ride', 'cowbell', 'clave', 'subKick', 'conga'] as const;
export const EXTRA_FX = ['siren', 'laser', 'sweepUp', 'sweepDown', 'reverseCymbal', 'subDrop', 'zap', 'whoosh', 'scratch', 'snareRoll', 'alarm', 'bleep'] as const;
export const HYPE_SOUNDS = ['chopAh', 'chopOh', 'chopEe', 'chopWoo', 'stabMinor', 'stabMajor', 'stabSeventh', 'organStab', 'brassStab', 'hoover', 'bassStab', 'pluck'] as const;
export const EXTRA_SOUNDS = [...EXTRA_DRUMS, ...EXTRA_FX, ...HYPE_SOUNDS] as const;
export type ExtraSound = (typeof EXTRA_SOUNDS)[number];

/**
 * Each extra sound's length in beats, for the ones synced to the tempo, and
 * how many beats after it's pressed its moment lands (as `PAD_TIMING`): a
 * build-up lands at its end, everything else at once.
 */
export const EXTRA_TIMING: Readonly<Record<ExtraSound, { lengthBeats: number | null; landsInBeats: number }>> = Object.fromEntries(
  EXTRA_SOUNDS.map((sound) => [sound, { lengthBeats: null, landsInBeats: 0 }]),
) as Record<ExtraSound, { lengthBeats: number | null; landsInBeats: number }>;
Object.assign(EXTRA_TIMING, {
  sweepUp: { lengthBeats: 4, landsInBeats: 4 },
  sweepDown: { lengthBeats: 2, landsInBeats: 0 },
  reverseCymbal: { lengthBeats: 4, landsInBeats: 4 },
  whoosh: { lengthBeats: 2, landsInBeats: 2 },
  snareRoll: { lengthBeats: 4, landsInBeats: 4 },
});

/** The pitches the tests check, in Hz. */
export const TOM_HZ = { lowTom: 90, midTom: 130, highTom: 185 } as const;
export const COWBELL_HZ = [540, 800] as const;
export const CLAVE_HZ = 2500;
export const CONGA_HZ = 330;
export const SNARE_HZ = 185;
export const SIREN_HZ = [600, 1200] as const;
export const ALARM_HZ = [880, 660] as const;
export const BLEEP_HZ = 1760;
export const CHOP_HZ = 220;
/** Each stab's notes, in Hz. */
export const STAB_NOTES = {
  // A minor: A3, C4, E4.
  stabMinor: [220, 261.63, 329.63],
  // C major: C4, E4, G4.
  stabMajor: [261.63, 329.63, 392],
  // G7: G3, B3, D4, F4.
  stabSeventh: [196, 246.94, 293.66, 349.23],
  // A minor seventh: A3, C4, E4, G4.
  organStab: [220, 261.63, 329.63, 392],
  // F major: F3, A3, C4.
  brassStab: [174.61, 220, 261.63],
  // A2 and an octave up.
  hoover: [110, 220],
  // A1 and A2.
  bassStab: [55, 110],
  // D minor: D4, F4, A4.
  pluck: [293.66, 349.23, 440],
} as const satisfies Partial<Record<ExtraSound, readonly number[]>>;

/** How loud each extra sound peaks, before the Sampler Model's level: drums as the Drum Machine's voices, FX as the Sample Pads. */
const PEAKS: Record<ExtraSound, number> = {
  snare: 0.5,
  rim: 0.35,
  lowTom: 0.6,
  midTom: 0.55,
  highTom: 0.5,
  shaker: 0.2,
  crash: 0.3,
  ride: 0.25,
  cowbell: 0.35,
  clave: 0.35,
  subKick: 0.8,
  conga: 0.45,
  siren: 0.55,
  laser: 0.55,
  sweepUp: 0.6,
  sweepDown: 0.6,
  reverseCymbal: 0.5,
  subDrop: 0.75,
  zap: 0.55,
  whoosh: 0.55,
  scratch: 0.6,
  snareRoll: 0.55,
  alarm: 0.45,
  bleep: 0.4,
  chopAh: 0.65,
  chopOh: 0.65,
  chopEe: 0.65,
  chopWoo: 0.65,
  stabMinor: 0.6,
  stabMajor: 0.6,
  stabSeventh: 0.6,
  organStab: 0.55,
  brassStab: 0.6,
  hoover: 0.6,
  bassStab: 0.7,
  pluck: 0.55,
};

const TWO_PI = 2 * Math.PI;
const SEEDS = Object.fromEntries(EXTRA_SOUNDS.map((sound, index) => [sound, 601 + index * 7])) as Record<ExtraSound, number>;

type Channels = Float32Array<ArrayBuffer>[];
type Renderer = (sampleRate: number, seconds: number, seed: number) => Channels;

const mono = (seconds: number, sampleRate: number): Channels => [new Float32Array(Math.max(1, Math.round(seconds * sampleRate)))];

/** Fills a mono sound sample by sample: `at(t, i)` gives the sample at `t` seconds. */
function monoOf(seconds: number, sampleRate: number, at: (t: number, i: number) => number): Channels {
  const channels = mono(seconds, sampleRate);
  const samples = channels[0]!;
  for (let i = 0; i < samples.length; i += 1) samples[i] = at(i / sampleRate, i);
  return channels;
}

/** A pitched drum: a sine gliding down from `from` to `to` Hz over `glide` seconds, decaying over `decay`, with a little noise for the stick. */
function pitchedDrum(sampleRate: number, seconds: number, seed: number, from: number, to: number, glide: number, decay: number, stick = 0.15): Channels {
  const random = seededNoise(seed);
  const filter = new StateVariableFilter(sampleRate);
  let phase = 0;
  return monoOf(seconds, sampleRate, (t) => {
    phase = (phase + expGlide(from, to, t / glide) / sampleRate) % 1;
    const tone = Math.sin(TWO_PI * phase) * Math.exp(-t / decay);
    return tone + stick * filter.process(random(), 3000, 0.8).band * Math.exp(-t / 0.008);
  });
}

/** The snare, mono: a short tone and a longer rattle of bright noise. Also the snare roll's hit. */
function snare(sampleRate: number, seed: number): Float32Array<ArrayBuffer> {
  const random = seededNoise(seed);
  const filter = new StateVariableFilter(sampleRate);
  let phase = 0;
  return monoOf(0.3, sampleRate, (t) => {
    phase = (phase + expGlide(SNARE_HZ * 1.4, SNARE_HZ, t / 0.02) / sampleRate) % 1;
    const tone = Math.sin(TWO_PI * phase) * Math.exp(-t / 0.05);
    const rattle = filter.process(random(), 4500, 0.6).high * Math.exp(-t / 0.09);
    return 0.7 * tone + rattle;
  })[0]!;
}

/** Metal: six square waves at inharmonic ratios, as an analogue drum machine makes its cymbals. */
function metal(sampleRate: number, seconds: number, seed: number, cutoff: number, decay: (t: number) => number): Channels {
  const random = seededNoise(seed);
  const filter = new StateVariableFilter(sampleRate);
  const ratios = [205.3, 304.4, 369.6, 522.7, 540, 800];
  const phases = ratios.map(() => (random() + 1) / 2);
  return monoOf(seconds, sampleRate, (t) => {
    let sum = 0;
    ratios.forEach((hz, n) => {
      phases[n] = (phases[n]! + (hz * 1.7) / sampleRate) % 1;
      sum += phases[n]! < 0.5 ? 1 : -1;
    });
    return filter.process(sum / 6 + 0.6 * random(), cutoff, 0.7).high * decay(t);
  });
}

/** A noise sweep, stereo: band-passed noise whose centre glides from `from` to `to` Hz, shaped by `level(t)` with `t` from 0 to 1. */
function noiseSweep(sampleRate: number, seconds: number, seed: number, from: number, to: number, q: number, level: (t: number) => number): Channels {
  const ears = stereo(seconds, sampleRate);
  ears.forEach((samples, ear) => {
    const random = seededNoise(seed + ear);
    const filter = new StateVariableFilter(sampleRate);
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / samples.length;
      samples[i] = filter.process(random(), expGlide(from, to, t), q).band * level(t);
    }
  });
  return ears;
}

/** A tone that alternates between two pitches every `seconds` (a square wave, softened), for the alarm. */
function twoTone(sampleRate: number, seconds: number, pitches: readonly [number, number], every: number): Channels {
  const filter = new StateVariableFilter(sampleRate);
  let phase = 0;
  return monoOf(seconds, sampleRate, (t) => {
    const hz = pitches[Math.floor(t / every) % 2]!;
    const increment = hz / sampleRate;
    phase = (phase + increment) % 1;
    const square = blepSaw(phase, increment) - blepSaw((phase + 0.5) % 1, increment);
    return filter.process(square, 3000, 0.7).low;
  });
}

/** A vocal chop: the formant voice singing one short syllable, cut off sharply as a chopped sample is. */
function chop(sampleRate: number, seed: number, syllable: Syllable): Channels {
  const length = Math.round((syllable.start + syllable.breathSeconds + syllable.voicedSeconds + 0.02) * sampleRate);
  const lead = voiceSyllables([syllable], sampleRate, length, 1, seed);
  const double = voiceSyllables([syllable], sampleRate, length, 1.006, seed + 1);
  const ears = stereo(length / sampleRate, sampleRate);
  ears.forEach((samples, ear) => {
    const pa = new StateVariableFilter(sampleRate);
    for (let i = 0; i < length; i += 1) samples[i] = Math.tanh(1.8 * pa.process(ear === 0 ? lead[i]! + 0.5 * double[i]! : 0.5 * lead[i]! + double[i]!, 150, 0.7).high);
  });
  return ears;
}

type StabVoice = 'saw' | 'organ' | 'brass' | 'hoover' | 'bass' | 'pluck';

/**
 * A chord stab, stereo: each note a few detuned oscillators through a
 * low-pass whose cutoff follows an envelope, so it starts bright and closes.
 */
function stab(sampleRate: number, seed: number, notes: readonly number[], voice: StabVoice): Channels {
  const seconds = { saw: 0.6, organ: 0.7, brass: 0.8, hoover: 1.1, bass: 0.6, pluck: 0.7 }[voice];
  const ears = stereo(seconds, sampleRate);
  const random = seededNoise(seed);
  ears.forEach((samples, ear) => {
    const filter = new StateVariableFilter(sampleRate);
    const detunes = voice === 'organ' ? [1] : voice === 'hoover' ? [0.985, 0.995, 1.005, 1.015] : [0.996, 1.004];
    const phases = notes.flatMap(() => detunes.map(() => (random() + 1) / 2));
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / sampleRate;
      // The hoover dives into each note and wobbles: a rave classic.
      const bend = voice === 'hoover' ? (1 - 0.25 * Math.exp(-t / 0.06)) * (1 + 0.01 * Math.sin(TWO_PI * 6 * t)) : 1;
      let sum = 0;
      notes.forEach((hz, n) => {
        detunes.forEach((detune, d) => {
          const k = n * detunes.length + d;
          const increment = (hz * detune * bend * (ear === 0 ? 1 : 1.002)) / sampleRate;
          phases[k] = (phases[k]! + increment) % 1;
          // The organ's drawbars: the note, an octave and a twelfth, as pure sines.
          sum +=
            voice === 'organ' ? Math.sin(TWO_PI * phases[k]!) + 0.6 * Math.sin(TWO_PI * 2 * phases[k]!) + 0.35 * Math.sin(TWO_PI * 3 * phases[k]!) : blepSaw(phases[k]!, increment);
        });
      });
      const cutoff =
        voice === 'brass'
          ? 400 + 3200 * Math.min(1, t / 0.06) * Math.exp(-t / 0.5)
          : voice === 'pluck'
            ? 300 + 5000 * Math.exp(-t / 0.08)
            : voice === 'bass'
              ? 150 + 1400 * Math.exp(-t / 0.09)
              : voice === 'organ'
                ? 6000
                : 500 + 4500 * Math.exp(-t / (voice === 'hoover' ? 0.4 : 0.15));
      const decay = voice === 'pluck' ? Math.exp(-t / 0.16) : voice === 'organ' ? 1 : Math.exp(-t / (voice === 'hoover' ? 0.6 : 0.3));
      const release = Math.min(1, (seconds - t) / 0.08);
      samples[i] = filter.process(sum / (notes.length * detunes.length), cutoff, voice === 'bass' ? 1.4 : 0.9).low * decay * release * Math.min(1, t / 0.003);
    }
  });
  return ears;
}

const RENDERERS: Record<ExtraSound, Renderer> = {
  snare: (sampleRate, _seconds, seed) => [snare(sampleRate, seed)],
  rim(sampleRate, _seconds, seed) {
    const random = seededNoise(seed);
    const filter = new StateVariableFilter(sampleRate);
    return monoOf(0.08, sampleRate, (t) => (Math.sin(TWO_PI * 1700 * t) + filter.process(random(), 500, 2).band) * Math.exp(-t / 0.01));
  },
  lowTom: (sampleRate, _seconds, seed) => pitchedDrum(sampleRate, 0.55, seed, TOM_HZ.lowTom * 1.3, TOM_HZ.lowTom, 0.06, 0.25),
  midTom: (sampleRate, _seconds, seed) => pitchedDrum(sampleRate, 0.5, seed, TOM_HZ.midTom * 1.3, TOM_HZ.midTom, 0.05, 0.2),
  highTom: (sampleRate, _seconds, seed) => pitchedDrum(sampleRate, 0.45, seed, TOM_HZ.highTom * 1.3, TOM_HZ.highTom, 0.04, 0.16),
  shaker(sampleRate, _seconds, seed) {
    const random = seededNoise(seed);
    const filter = new StateVariableFilter(sampleRate);
    // Swells in as the beads hit the far side, then dies away.
    return monoOf(0.16, sampleRate, (t) => filter.process(random(), 7000, 0.7).high * Math.min(1, t / 0.025) * Math.exp(-Math.max(0, t - 0.025) / 0.03));
  },
  crash: (sampleRate, _seconds, seed) => metal(sampleRate, 1.8, seed, 5000, (t) => Math.exp(-t / 0.55)),
  ride(sampleRate, _seconds, seed) {
    // The bell's ping over a long wash of metal.
    const wash = metal(sampleRate, 1.2, seed, 7000, (t) => 0.5 * Math.exp(-t / 0.5));
    const samples = wash[0]!;
    for (let i = 0; i < samples.length; i += 1) samples[i] = samples[i]! + 0.25 * Math.sin(TWO_PI * 3400 * (i / sampleRate)) * Math.exp(-i / sampleRate / 0.3);
    return wash;
  },
  cowbell(sampleRate) {
    // Two square waves a fifth-and-a-bit apart through a band-pass, as the classic drum machine does.
    const filter = new StateVariableFilter(sampleRate);
    const phases = [0, 0];
    return monoOf(0.4, sampleRate, (t) => {
      let sum = 0;
      COWBELL_HZ.forEach((hz, n) => {
        const increment = hz / sampleRate;
        phases[n] = (phases[n]! + increment) % 1;
        sum += blepSaw(phases[n]!, increment) - blepSaw((phases[n]! + 0.5) % 1, increment);
      });
      return filter.process(sum, 700, 1.2).band * (0.6 * Math.exp(-t / 0.015) + 0.4 * Math.exp(-t / 0.12));
    });
  },
  clave: (sampleRate) => monoOf(0.12, sampleRate, (t) => Math.sin(TWO_PI * CLAVE_HZ * t) * Math.exp(-t / 0.025)),
  subKick(sampleRate) {
    // The long boom of an analogue bass drum, driven a little.
    let phase = 0;
    return monoOf(1, sampleRate, (t) => {
      phase = (phase + expGlide(90, 45, t / 0.05) / sampleRate) % 1;
      return Math.tanh(1.5 * Math.sin(TWO_PI * phase) * Math.exp(-t / 0.45));
    });
  },
  conga: (sampleRate, _seconds, seed) => pitchedDrum(sampleRate, 0.32, seed, CONGA_HZ * 1.08, CONGA_HZ, 0.015, 0.11, 0.35),

  siren(sampleRate) {
    // A dub siren: a softened square wave whose pitch swings between two notes twice a second.
    const ears = stereo(1.6, sampleRate);
    ears.forEach((samples, ear) => {
      const filter = new StateVariableFilter(sampleRate);
      let phase = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / sampleRate;
        const swing = (1 - Math.cos(TWO_PI * 1.25 * t)) / 2;
        const increment = (expGlide(SIREN_HZ[0], SIREN_HZ[1], swing) * (ear === 0 ? 1 : 1.003)) / sampleRate;
        phase = (phase + increment) % 1;
        const square = blepSaw(phase, increment) - blepSaw((phase + 0.5) % 1, increment);
        samples[i] = filter.process(square, 2500, 0.7).low;
      }
    });
    return ears;
  },
  laser(sampleRate) {
    // "Pew": a sine diving from high to low, with a little ring.
    let phase = 0;
    return monoOf(0.35, sampleRate, (t) => {
      phase = (phase + expGlide(3000, 180, t / 0.25) / sampleRate) % 1;
      return Math.sin(TWO_PI * phase + 1.5 * Math.sin(TWO_PI * 2 * phase)) * Math.exp(-t / 0.12);
    });
  },
  sweepUp: (sampleRate, seconds, seed) => noiseSweep(sampleRate, seconds, seed, 200, 12_000, 4, (t) => t ** 1.5),
  sweepDown: (sampleRate, seconds, seed) => noiseSweep(sampleRate, seconds, seed, 12_000, 200, 3, (t) => Math.min(1, t * 40) * (1 - t) ** 1.2),
  reverseCymbal(sampleRate, seconds, seed) {
    // A crash played backwards: it swells from nothing and stops dead on the beat it lands on.
    const crash = metal(sampleRate, seconds, seed, 5000, (t) => Math.exp(-t / (seconds * 0.3)))[0]!;
    crash.reverse();
    return [crash, crash.slice()];
  },
  subDrop(sampleRate) {
    let phase = 0;
    return monoOf(2, sampleRate, (t) => {
      phase = (phase + expGlide(90, 30, t / 1.6) / sampleRate) % 1;
      return Math.tanh(1.3 * Math.sin(TWO_PI * phase)) * Math.min(1, t / 0.005) * Math.exp(-t / 0.9);
    });
  },
  zap(sampleRate) {
    let phase = 0;
    return monoOf(0.16, sampleRate, (t) => {
      const increment = expGlide(1500, 90, t / 0.1) / sampleRate;
      phase = (phase + increment) % 1;
      return blepSaw(phase, increment) * Math.exp(-t / 0.05);
    });
  },
  whoosh(sampleRate, seconds, seed) {
    // Air rushing past, left to right, building to the beat it lands on.
    const ears = noiseSweep(sampleRate, seconds, seed, 400, 3500, 1.5, (t) => t ** 2);
    ears.forEach((samples, ear) => {
      for (let i = 0; i < samples.length; i += 1) {
        const pan = i / samples.length;
        samples[i] = samples[i]! * (ear === 0 ? 1 - 0.7 * pan : 0.3 + 0.7 * pan);
      }
    });
    return ears;
  },
  scratch(sampleRate, _seconds, seed) {
    // A record pushed forward and pulled back twice: a buzzy tone whose speed follows the hand.
    const random = seededNoise(seed);
    const filter = new StateVariableFilter(sampleRate);
    let phase = 0;
    return monoOf(0.5, sampleRate, (t) => {
      const hand = Math.abs(Math.sin(TWO_PI * 4 * t));
      const increment = (60 + 900 * hand) / sampleRate;
      phase = (phase + increment) % 1;
      const tone = blepSaw(phase, increment) + 0.3 * random();
      return filter.process(tone, 400 + 3000 * hand, 1.5).band * hand;
    });
  },
  snareRoll(sampleRate, seconds, seed) {
    // A snare on every sixteenth, then every thirty-second for the last beat, getting louder into the beat it lands on.
    const hit = snare(sampleRate, seed);
    const ears = stereo(seconds, sampleRate);
    const beat = seconds / 4;
    const times: number[] = [];
    for (let at = 0; at < beat * 3 - 1e-9; at += beat / 4) times.push(at);
    for (let at = beat * 3; at < seconds - 1e-9; at += beat / 8) times.push(at);
    for (const at of times) {
      const from = Math.round(at * sampleRate);
      const level = 0.2 + 0.8 * (at / seconds) ** 1.5;
      for (let i = 0; i < hit.length && from + i < ears[0].length; i += 1) {
        ears[0][from + i] = ears[0][from + i]! + hit[i]! * level;
        ears[1][from + i] = ears[1][from + i]! + hit[i]! * level;
      }
    }
    return ears;
  },
  alarm: (sampleRate) => twoTone(sampleRate, 1, ALARM_HZ, 0.125),
  bleep(sampleRate) {
    // Three short beeps, like a sci-fi console.
    return monoOf(0.36, sampleRate, (t) => {
      const beep = Math.floor(t / 0.12);
      const within = t - beep * 0.12;
      return within < 0.07 ? Math.sin(TWO_PI * BLEEP_HZ * t) * Math.min(1, within / 0.003, (0.07 - within) / 0.003) : 0;
    });
  },

  chopAh: (sampleRate, _seconds, seed) => chop(sampleRate, seed, { start: 0, breathSeconds: 0, voicedSeconds: 0.24, vowels: ['ah'], pitch: [CHOP_HZ, CHOP_HZ, CHOP_HZ] }),
  chopOh: (sampleRate, _seconds, seed) => chop(sampleRate, seed, { start: 0, breathSeconds: 0, voicedSeconds: 0.24, vowels: ['oh'], pitch: [CHOP_HZ, CHOP_HZ, CHOP_HZ] }),
  chopEe: (sampleRate, _seconds, seed) => chop(sampleRate, seed, { start: 0, breathSeconds: 0, voicedSeconds: 0.24, vowels: ['ee'], pitch: [CHOP_HZ, CHOP_HZ, CHOP_HZ] }),
  // "Woo!": rising through the vowels, an octave up.
  chopWoo: (sampleRate, _seconds, seed) =>
    chop(sampleRate, seed, { start: 0, breathSeconds: 0, voicedSeconds: 0.45, vowels: ['oh', 'oh', 'ee'], pitch: [CHOP_HZ, CHOP_HZ * 2, CHOP_HZ * 2] }),
  stabMinor: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.stabMinor, 'saw'),
  stabMajor: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.stabMajor, 'saw'),
  stabSeventh: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.stabSeventh, 'saw'),
  organStab: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.organStab, 'organ'),
  brassStab: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.brassStab, 'brass'),
  hoover: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.hoover, 'hoover'),
  bassStab: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.bassStab, 'bass'),
  pluck: (sampleRate, _seconds, seed) => stab(sampleRate, seed, STAB_NOTES.pluck, 'pluck'),
};

/** Renders an extra sound. `beatSeconds` is one beat at the tempo its Sampler Model syncs to. */
export function renderExtraSound(sound: ExtraSound, sampleRate: number, beatSeconds: number): RenderedSound {
  const lengthBeats = EXTRA_TIMING[sound].lengthBeats;
  const channels = RENDERERS[sound](sampleRate, lengthBeats === null ? 0 : lengthBeats * beatSeconds, SEEDS[sound]);
  // A build-up stops dead on its beat; everything else fades out a little more gently.
  const landsAtEnd = EXTRA_TIMING[sound].landsInBeats > 0;
  for (const samples of channels) fadeEdges(samples, sampleRate, 0.0005, landsAtEnd ? 0.004 : 0.01);
  normalise(channels, PEAKS[sound]);
  return { sampleRate, channels };
}
