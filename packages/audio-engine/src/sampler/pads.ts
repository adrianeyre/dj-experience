/**
 * The sample pads (PRD §4.4): an airhorn, a riser and two transition effects
 * (a downlifter and an impact), synthesised so there's nothing to license.
 * The riser and the downlifter last a whole number of beats at the tempo the
 * sampler syncs to, so a riser started on a downbeat peaks on the downbeat
 * two bars later.
 */
import { expGlide, fadeEdges, normalise, seededNoise, blepSaw, StateVariableFilter, stereo, type RenderedSound } from './synth.ts';

export const SAMPLE_PADS = ['airhorn', 'riser', 'downlifter', 'impact'] as const;
export type SamplePad = (typeof SAMPLE_PADS)[number];

export const isSamplePad = (value: unknown): value is SamplePad => SAMPLE_PADS.some((pad) => pad === value);

/**
 * Each pad's length in beats, for the ones synced to the tempo, and how many
 * beats after it's pressed its moment lands: the riser peaks at its end, the
 * others hit at once.
 */
export const PAD_TIMING: Readonly<Record<SamplePad, { lengthBeats: number | null; landsInBeats: number }>> = {
  airhorn: { lengthBeats: null, landsInBeats: 0 },
  riser: { lengthBeats: 8, landsInBeats: 8 },
  downlifter: { lengthBeats: 4, landsInBeats: 0 },
  impact: { lengthBeats: null, landsInBeats: 0 },
};

/** How loud every pad peaks, before the sampler's level. */
export const PAD_PEAK = 0.7;

/** Renders a pad. `beatSeconds` is one beat at the tempo the sampler syncs to. */
export function renderPad(pad: SamplePad, sampleRate: number, beatSeconds: number, seed = 1): RenderedSound {
  const lengthBeats = PAD_TIMING[pad].lengthBeats;
  const seconds = lengthBeats === null ? 0 : lengthBeats * beatSeconds;
  const channels = RENDERERS[pad](sampleRate, seconds, seed);
  for (const samples of channels) fadeEdges(samples, sampleRate, 0.002, pad === 'riser' ? 0.004 : 0.02);
  normalise(channels, PAD_PEAK);
  return { sampleRate, channels };
}

type Renderer = (sampleRate: number, seconds: number, seed: number) => [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** The airhorn's three blasts: start and length in seconds. */
const AIRHORN_BLASTS = [
  { start: 0, length: 0.16 },
  { start: 0.22, length: 0.16 },
  { start: 0.44, length: 0.75 },
];
/** The airhorn's pitch, about B♭4, and its reeds' tuning relative to it: slightly out, as a real horn is. */
export const AIRHORN_HZ = 466;
const AIRHORN_REEDS = [1, 1.012, 0.994, 1.5];

const RENDERERS: Record<SamplePad, Renderer> = {
  airhorn(sampleRate, _seconds, seed) {
    const ears = stereo(1.25, sampleRate);
    const random = seededNoise(seed);
    ears.forEach((samples, ear) => {
      const filter = new StateVariableFilter(sampleRate);
      const phases = AIRHORN_REEDS.map(() => (random() + 1) / 2);
      for (const blast of AIRHORN_BLASTS) {
        const from = Math.round(blast.start * sampleRate);
        const length = Math.round(blast.length * sampleRate);
        for (let i = 0; i < length && from + i < samples.length; i += 1) {
          const t = i / sampleRate;
          // A quick scoop up to pitch at the start of each blast, and a sag as the air runs out.
          const scoop = 1 - 0.06 * Math.exp(-t / 0.025) - 0.03 * (i / length) ** 3;
          // The reed's rattle.
          const rattle = 1 + 0.25 * Math.sin(2 * Math.PI * 32 * t);
          let sum = 0;
          AIRHORN_REEDS.forEach((ratio, reed) => {
            const increment = (AIRHORN_HZ * ratio * scoop * (ear === 0 ? 1 : 1.003)) / sampleRate;
            phases[reed] = (phases[reed]! + increment) % 1;
            sum += blepSaw(phases[reed]!, increment) * (reed === 3 ? 0.45 : 1);
          });
          const envelope = Math.min(1, t / 0.008) * Math.min(1, (length - i) / (0.03 * sampleRate));
          // The horn's bell: a broad resonance around 1.6 kHz, then hard driving.
          const shaped = filter.process(sum, 1600, 0.9);
          samples[from + i] = Math.tanh(2.2 * (0.6 * shaped.band + 0.4 * shaped.low) * rattle) * envelope;
        }
      }
    });
    return ears;
  },

  riser(sampleRate, seconds) {
    const ears = stereo(seconds, sampleRate);
    ears.forEach((samples, ear) => {
      const random = seededNoise(101 + ear);
      const filter = new StateVariableFilter(sampleRate);
      let phase = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / samples.length;
        const increment = expGlide(110, 880, t) / sampleRate;
        phase = (phase + increment) % 1;
        const noise = filter.process(random(), expGlide(300, 9000, t), 2.5).band;
        // It builds slowly, then fast, and stops dead on the beat it lands on.
        samples[i] = (0.8 * noise + 0.3 * blepSaw(phase, increment)) * t ** 2;
      }
    });
    return ears;
  },

  downlifter(sampleRate, seconds) {
    const ears = stereo(seconds, sampleRate);
    ears.forEach((samples, ear) => {
      const random = seededNoise(201 + ear);
      const filter = new StateVariableFilter(sampleRate);
      let phase = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / samples.length;
        phase = (phase + expGlide(1000, 70, t) / sampleRate) % 1;
        const noise = filter.process(random(), expGlide(9000, 200, t), 2).band;
        samples[i] = (0.8 * noise + 0.35 * Math.sin(2 * Math.PI * phase)) * Math.min(1, (i / sampleRate) * 200) * (1 - t) ** 1.5;
      }
    });
    return ears;
  },

  impact(sampleRate) {
    const ears = stereo(2.5, sampleRate);
    ears.forEach((samples, ear) => {
      const random = seededNoise(301 + ear);
      const filter = new StateVariableFilter(sampleRate);
      let phase = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const t = i / sampleRate;
        // A low boom that falls in pitch, and a crash of bright noise over it.
        phase = (phase + expGlide(70, 32, t / 0.8) / sampleRate) % 1;
        const boom = Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.7);
        const crash = filter.process(random(), 3500, 0.7).high * Math.exp(-t / 0.6);
        samples[i] = Math.tanh(1.5 * boom) + 0.45 * crash;
      }
    });
    return ears;
  },
};
