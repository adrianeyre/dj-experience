/**
 * Building blocks for the crowd and the Venue's ambience, synthesised in Web
 * Audio from noise and oscillators: there are no recordings, so there's
 * nothing to license (see `docs/sound-sources.md`, ADR-0001).
 */
import { createRng } from '@dj-experience/game';

/** A formant: a resonance of the voice that makes a vowel. */
export interface Formant {
  frequency: number;
  q: number;
  gain: number;
}

/** Vowels as two formants each. */
export const VOWELS = {
  oo: [
    { frequency: 320, q: 6, gain: 1 },
    { frequency: 800, q: 9, gain: 0.35 },
  ],
  ah: [
    { frequency: 750, q: 5, gain: 1 },
    { frequency: 1200, q: 7, gain: 0.6 },
  ],
  oh: [
    { frequency: 500, q: 6, gain: 1 },
    { frequency: 900, q: 8, gain: 0.45 },
  ],
  ee: [
    { frequency: 300, q: 6, gain: 0.8 },
    { frequency: 2300, q: 9, gain: 0.5 },
  ],
} as const satisfies Record<string, readonly Formant[]>;

/** White noise, `seconds` long, the same every time for a seed. */
export function noiseBuffer(context: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const buffer = context.createBuffer(1, Math.max(1, Math.round(context.sampleRate * seconds)), context.sampleRate);
  const random = createRng(seed);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = random() * 2 - 1;
  return buffer;
}

/** A filter bank that turns whatever goes into `input` into a vowel at `output`. */
export function vowelFilter(context: BaseAudioContext, formants: readonly Formant[], brightness = 1400): { input: GainNode; output: BiquadFilterNode } {
  const input = context.createGain();
  const output = context.createBiquadFilter();
  output.type = 'lowpass';
  output.frequency.value = brightness;
  for (const formant of formants) {
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = formant.frequency;
    filter.Q.value = formant.q;
    const level = context.createGain();
    level.gain.value = formant.gain * 4;
    input.connect(filter).connect(level).connect(output);
  }
  return { input, output };
}

export interface BabbleOptions {
  /** People talking at once. */
  voices: number;
  /** The lowest and highest formant the voices pick from, in Hz. */
  formants: [number, number];
  /** Syllables per second, lowest and highest. */
  syllables: [number, number];
  /** Resonance of each voice's formant. */
  q: number;
  seed: number;
}

/**
 * Many people talking, none of them clearly: each voice is looped noise
 * through one moving formant, pulsed at a syllable rate. Returns the layer's
 * level, which starts silent, and a way to stop it.
 */
export function createBabble(context: BaseAudioContext, destination: AudioNode, noise: AudioBuffer, options: BabbleOptions): { level: GainNode; stop(): void } {
  const random = createRng(options.seed);
  const level = context.createGain();
  level.gain.value = 0;
  level.connect(destination);
  const sources: AudioScheduledSourceNode[] = [];
  const [low, high] = options.formants;
  for (let i = 0; i < options.voices; i += 1) {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const formant = context.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = low * (high / low) ** random();
    formant.Q.value = options.q;
    // The formant wanders a little, as a voice moves between vowels.
    const wander = context.createOscillator();
    wander.frequency.value = 0.3 + random() * 0.7;
    const wanderDepth = context.createGain();
    wanderDepth.gain.value = formant.frequency.value * 0.25;
    wander.connect(wanderDepth).connect(formant.frequency);
    // Syllables: the voice's level pulses between near silence and full.
    const voice = context.createGain();
    voice.gain.value = 0.5;
    const syllable = context.createOscillator();
    syllable.frequency.value = options.syllables[0] + random() * (options.syllables[1] - options.syllables[0]);
    const syllableDepth = context.createGain();
    syllableDepth.gain.value = 0.5;
    syllable.connect(syllableDepth).connect(voice.gain);
    source.connect(formant).connect(voice).connect(level);
    const offset = random() * noise.duration;
    source.start(context.currentTime, offset);
    wander.start();
    syllable.start();
    sources.push(source, wander, syllable);
  }
  return {
    level,
    stop() {
      for (const source of sources) source.stop();
      level.disconnect();
    },
  };
}

export interface VoicesOptions {
  voices: number;
  /** Each voice's pitch range at the start, in Hz. */
  pitch: [number, number];
  /** How far each voice's pitch slides over its length: 0.8 falls, 1.3 rises. */
  slide: number;
  seconds: number;
  /** How long voices take to come in, in seconds, at most. */
  attack: number;
  /** The whole group's peak level. */
  level: number;
  seed: number;
}

/** A group of people shouting one vowel together, from `start` on the audio clock. */
export function shout(context: BaseAudioContext, vowel: { input: AudioNode }, start: number, options: VoicesOptions): void {
  const random = createRng(options.seed);
  const peak = options.level / options.voices;
  for (let i = 0; i < options.voices; i += 1) {
    const pitch = options.pitch[0] + random() * (options.pitch[1] - options.pitch[0]);
    const at = start + random() * 0.35;
    const length = options.seconds * (0.7 + random() * 0.3);
    const voice = context.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(pitch, at);
    voice.frequency.exponentialRampToValueAtTime(pitch * options.slide, at + length);
    const wobble = context.createOscillator();
    wobble.frequency.value = 4 + random() * 2;
    const wobbleDepth = context.createGain();
    wobbleDepth.gain.value = pitch * 0.015;
    wobble.connect(wobbleDepth).connect(voice.frequency);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + 0.05 + random() * options.attack);
    envelope.gain.setValueAtTime(peak, at + length * 0.7);
    envelope.gain.linearRampToValueAtTime(0, at + length);
    voice.connect(envelope).connect(vowel.input);
    for (const oscillator of [voice, wobble]) {
      oscillator.start(at);
      oscillator.stop(at + length + 0.05);
    }
    voice.addEventListener('ended', () => envelope.disconnect());
  }
}

/** A burst of breathy noise through a vowel, rising then falling over `seconds`. */
export function breath(context: BaseAudioContext, vowel: { input: AudioNode }, noise: AudioBuffer, start: number, seconds: number, level: number, rise = 0.4): void {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(level, start + rise);
  envelope.gain.setValueAtTime(level, start + seconds * 0.6);
  envelope.gain.linearRampToValueAtTime(0, start + seconds);
  source.connect(envelope).connect(vowel.input);
  source.start(start);
  source.stop(start + seconds + 0.05);
  source.addEventListener('ended', () => envelope.disconnect());
}

/** One whistle: a sine sliding up then down, as people whistle in a crowd. */
export function whistle(context: BaseAudioContext, destination: AudioNode, start: number, random: () => number, level: number): void {
  const pitch = 1700 + random() * 1100;
  const length = 0.35 + random() * 0.5;
  const tone = context.createOscillator();
  tone.frequency.setValueAtTime(pitch * 0.85, start);
  tone.frequency.exponentialRampToValueAtTime(pitch * 1.15, start + length * 0.4);
  tone.frequency.exponentialRampToValueAtTime(pitch * 0.9, start + length);
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(level, start + 0.04);
  envelope.gain.setValueAtTime(level, start + length * 0.8);
  envelope.gain.linearRampToValueAtTime(0, start + length);
  tone.connect(envelope).connect(destination);
  tone.start(start);
  tone.stop(start + length + 0.02);
  tone.addEventListener('ended', () => envelope.disconnect());
}
