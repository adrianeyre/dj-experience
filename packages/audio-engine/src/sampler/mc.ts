/**
 * The MC button (PRD §4.4): a hype man's shout to the crowd through the
 * mic. Synthesised like a voice: a buzzing glottal source with a pitch
 * contour, shaped into vowels by three formant resonances, with a breathy
 * "h" in front, doubled and driven like a shout through a PA. There are no
 * recordings, so there's nothing to license.
 */
import { fadeEdges, normalise, seededNoise, blepSaw, StateVariableFilter, stereo, type RenderedSound } from './synth.ts';

export const MC_SHOUTS = ['hey', 'yeah', 'hoHo'] as const;
export type McShout = (typeof MC_SHOUTS)[number];

/** What each shout says, for the HUD. */
export const MC_SHOUT_WORDS: Readonly<Record<McShout, string>> = { hey: 'Hey!', yeah: 'Yeah!', hoHo: 'Ho! Ho!' };

/** A shouted vowel's first three formants, in Hz. */
export const VOWELS = {
  ee: [300, 2300, 3000],
  eh: [580, 1800, 2500],
  ah: [800, 1250, 2500],
  oh: [600, 950, 2400],
} as const satisfies Record<string, readonly [number, number, number]>;
export type Vowel = keyof typeof VOWELS;

export interface Syllable {
  /** When it starts, from the start of the shout. */
  start: number;
  /** The breathy "h" before the vowel, or 0. */
  breathSeconds: number;
  voicedSeconds: number;
  /** The vowels it glides through, evenly. */
  vowels: readonly Vowel[];
  /** The pitch at the start, the top (a third of the way through) and the end. */
  pitch: readonly [number, number, number];
}

const SHOUTS: Readonly<Record<McShout, readonly Syllable[]>> = {
  hey: [{ start: 0, breathSeconds: 0.06, voicedSeconds: 0.48, vowels: ['eh', 'eh', 'ee'], pitch: [200, 255, 185] }],
  yeah: [{ start: 0, breathSeconds: 0, voicedSeconds: 0.6, vowels: ['ee', 'eh', 'ah', 'ah'], pitch: [190, 265, 200] }],
  hoHo: [
    { start: 0, breathSeconds: 0.05, voicedSeconds: 0.26, vowels: ['oh'], pitch: [190, 235, 200] },
    { start: 0.4, breathSeconds: 0.05, voicedSeconds: 0.36, vowels: ['oh'], pitch: [195, 245, 175] },
  ],
};

/** How loud a shout peaks, before the MC's level. */
export const MC_PEAK = 0.75;

/** The shout's length in seconds. */
export function shoutSeconds(shout: McShout): number {
  return Math.max(...SHOUTS[shout].map((syllable) => syllable.start + syllable.breathSeconds + syllable.voicedSeconds));
}

/** The vowel's formants `t` of the way (0 to 1) through a glide over `vowels`. */
function formantsAt(vowels: readonly Vowel[], t: number): [number, number, number] {
  if (vowels.length === 1) return [...VOWELS[vowels[0]!]];
  const position = Math.min(0.9999, Math.max(0, t)) * (vowels.length - 1);
  const index = Math.floor(position);
  const mix = position - index;
  const from = VOWELS[vowels[index]!];
  const to = VOWELS[vowels[index + 1]!];
  return [0, 1, 2].map((n) => from[n]! + (to[n]! - from[n]!) * mix) as [number, number, number];
}

/** The pitch `t` of the way through a syllable: up to the top a third of the way in, then down. */
function pitchAt([start, top, end]: Syllable['pitch'], t: number): number {
  return t < 1 / 3 ? start + (top - start) * (t * 3) : top + (end - top) * ((t - 1 / 3) * 1.5);
}

/** One voice saying the shout, mono. `detune` shifts its pitch a little, for the doubled voice. */
function renderVoice(shout: McShout, sampleRate: number, length: number, detune: number, seed: number): Float32Array {
  return voiceSyllables(SHOUTS[shout], sampleRate, length, detune, seed);
}

/**
 * A voice singing or shouting syllables, mono: the glottal buzz through three
 * vowel formants, with a breathy "h" before each. The vocal chops (#174) use it
 * as well as the shouts.
 */
export function voiceSyllables(syllables: readonly Syllable[], sampleRate: number, length: number, detune = 1, seed = 1): Float32Array {
  const samples = new Float32Array(length);
  const random = seededNoise(seed);
  for (const syllable of syllables) {
    const filters = [0, 1, 2].map(() => new StateVariableFilter(sampleRate));
    const from = Math.round(syllable.start * sampleRate);
    const breath = Math.round(syllable.breathSeconds * sampleRate);
    const voiced = Math.round(syllable.voicedSeconds * sampleRate);
    let phase = 0;
    for (let i = 0; i < breath + voiced && from + i < length; i += 1) {
      const isBreath = i < breath;
      const t = isBreath ? 0 : (i - breath) / voiced;
      const formants = formantsAt(syllable.vowels, t);
      let source: number;
      let envelope: number;
      if (isBreath) {
        source = random() * 0.6;
        envelope = (i / breath) ** 2;
      } else {
        // A little vibrato and jitter, so it sounds like a throat rather than an oscillator.
        const vibrato = 1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * (i / sampleRate)) + 0.004 * random();
        const increment = (pitchAt(syllable.pitch, t) * vibrato * detune) / sampleRate;
        phase = (phase + increment) % 1;
        source = blepSaw(phase, increment) + 0.08 * random();
        envelope = Math.min(1, (i - breath) / (0.015 * sampleRate)) * Math.min(1, (voiced - (i - breath)) / (0.08 * sampleRate));
      }
      let voice = 0;
      formants.forEach((frequency, n) => {
        voice += filters[n]!.process(source, frequency, frequency / (70 + 40 * n)).band * [1, 0.55, 0.3][n]!;
      });
      samples[from + i] = samples[from + i]! + voice * envelope;
    }
  }
  return samples;
}

/** Renders a shout, stereo: two voices, one a touch sharper and later, driven hard like a mic through a PA. */
export function renderShout(shout: McShout, sampleRate: number, seed = 1): RenderedSound {
  const ears = stereo(shoutSeconds(shout) + 0.05, sampleRate);
  const length = ears[0].length;
  const lead = renderVoice(shout, sampleRate, length, 1, seed);
  const double = renderVoice(shout, sampleRate, length, 1.012, seed + 1);
  const lag = Math.round(0.018 * sampleRate);
  normalise([lead, double], 1);
  ears.forEach((samples, ear) => {
    // The PA cuts the lows, and the shout drives it into gentle distortion.
    const pa = new StateVariableFilter(sampleRate);
    for (let i = 0; i < length; i += 1) {
      const doubled = i >= lag ? double[i - lag]! : 0;
      const mixed = ear === 0 ? lead[i]! + 0.6 * doubled : 0.6 * lead[i]! + doubled;
      samples[i] = Math.tanh(2.5 * pa.process(mixed, 220, 0.7).high);
    }
    fadeEdges(samples, sampleRate, 0.002, 0.02);
  });
  normalise(ears, MC_PEAK);
  return { sampleRate, channels: ears };
}
