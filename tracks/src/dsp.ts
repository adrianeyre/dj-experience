/**
 * The small set of DSP building blocks the bundled Tracks are rendered with:
 * band-limited oscillators, a state-variable filter, envelopes, a stereo
 * reverb and delay, and a look-ahead limiter. Everything is deterministic:
 * randomness comes only from seeded generators, so a render is repeatable.
 */

export const SAMPLE_RATE = 44_100;

/** A stereo buffer. */
export interface Bus {
  l: Float32Array;
  r: Float32Array;
}

export function createBus(length: number): Bus {
  return { l: new Float32Array(length), r: new Float32Array(length) };
}

/** A seeded random number generator (mulberry32) returning [0, 1). */
export type Random = () => number;

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Picks one item, uniformly. */
export function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

export function midiToHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/** Equal-power pan: -1 is hard left, 1 hard right. */
export function panGains(pan: number): [number, number] {
  const angle = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(angle), Math.sin(angle)];
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

/** PolyBLEP residual, which takes most of the aliasing out of a hard edge. */
function polyBlep(phase: number, increment: number): number {
  if (phase < increment) {
    const t = phase / increment;
    return t + t - t * t - 1;
  }
  if (phase > 1 - increment) {
    const t = (phase - 1) / increment;
    return t * t + t + t + 1;
  }
  return 0;
}

/** A band-limited sawtooth from -1 to 1. Keep `phase` in [0, 1). */
export function saw(phase: number, increment: number): number {
  return 2 * phase - 1 - polyBlep(phase, increment);
}

/** A band-limited pulse wave from -1 to 1. */
export function pulse(phase: number, increment: number, width = 0.5): number {
  let value = phase < width ? 1 : -1;
  value += polyBlep(phase, increment);
  value -= polyBlep((phase - width + 1) % 1, increment);
  return value;
}

export function sine(phase: number): number {
  return Math.sin(2 * Math.PI * phase);
}

/** A triangle wave from -1 to 1 (its corners alias too little to matter here). */
export function triangle(phase: number): number {
  return 1 - 4 * Math.abs(phase - 0.5);
}

/**
 * A topology-preserving state-variable filter (Zavalishin). One instance per
 * voice; call `set` whenever the cutoff or resonance moves.
 */
export class Svf {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  low = 0;
  band = 0;
  high = 0;

  constructor(cutoff = 1000, resonance = 0) {
    this.set(cutoff, resonance);
  }

  /** `resonance` runs from 0 (none) to just under 1 (self-oscillating). */
  set(cutoff: number, resonance = 0): void {
    const clamped = Math.min(Math.max(cutoff, 20), SAMPLE_RATE * 0.45);
    const g = Math.tan((Math.PI * clamped) / SAMPLE_RATE);
    this.k = 2 - 2 * Math.min(resonance, 0.98);
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  process(input: number): void {
    const v3 = input - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1;
    this.high = input - this.k * v1 - v2;
  }

  lowPass(input: number): number {
    this.process(input);
    return this.low;
  }

  highPass(input: number): number {
    this.process(input);
    return this.high;
  }

  bandPass(input: number): number {
    this.process(input);
    return this.band;
  }
}

/** A one-pole low-pass, for smoothing and gentle tone shaping. */
export class OnePole {
  private z = 0;
  private a: number;

  constructor(cutoff: number) {
    this.a = Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE);
  }

  process(input: number): number {
    this.z = input * (1 - this.a) + this.z * this.a;
    return this.z;
  }
}

/**
 * An attack–decay–sustain–release envelope at time `t` (seconds) for a note
 * held for `hold` seconds. Attack is linear, decay and release exponential.
 */
export function adsr(t: number, hold: number, attack: number, decay: number, sustain: number, release: number): number {
  const level = (time: number) => {
    if (time < attack) return time / attack;
    return sustain + (1 - sustain) * Math.exp(-(time - attack) / Math.max(decay, 1e-4));
  };
  if (t < hold) return level(t);
  return level(hold) * Math.exp(-(t - hold) / Math.max(release, 1e-4));
}

/** How long after the note's end its release has died away to silence. */
export function releaseTail(release: number): number {
  return release * 7;
}

/** A soft saturator: unity gain for small signals, rounding off towards ±1. */
export function saturate(value: number, drive = 1): number {
  return Math.tanh(value * drive) / Math.tanh(drive);
}

/** Adds `source` into `target` at `gain`, starting at sample `offset`. */
export function mixInto(target: Bus, source: Bus, gain = 1, offset = 0): void {
  const length = Math.min(source.l.length, target.l.length - offset);
  for (let i = 0; i < length; i += 1) {
    target.l[offset + i]! += source.l[i]! * gain;
    target.r[offset + i]! += source.r[i]! * gain;
  }
}

/**
 * A stereo Freeverb (Jezar's public-domain design): eight damped combs and
 * four all-passes per side, the right side's delays spread a little longer.
 */
export function reverb(input: Bus, { size = 0.8, damping = 0.4, width = 1 } = {}): Bus {
  const scale = SAMPLE_RATE / 44_100;
  const combTunings = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const allPassTunings = [556, 441, 341, 225];
  const spread = 23;
  const feedback = 0.7 + 0.28 * size;
  const output = createBus(input.l.length);

  const side = (source: Float32Array, offset: number): Float32Array => {
    const combs = combTunings.map((tuning) => ({ buffer: new Float32Array(Math.round((tuning + offset) * scale)), index: 0, store: 0 }));
    const allPasses = allPassTunings.map((tuning) => ({ buffer: new Float32Array(Math.round((tuning + offset) * scale)), index: 0 }));
    const out = new Float32Array(source.length);
    for (let i = 0; i < source.length; i += 1) {
      const x = source[i]! * 0.015;
      let sum = 0;
      for (const comb of combs) {
        const y = comb.buffer[comb.index]!;
        comb.store = y * (1 - damping) + comb.store * damping;
        comb.buffer[comb.index] = x + comb.store * feedback;
        comb.index = (comb.index + 1) % comb.buffer.length;
        sum += y;
      }
      for (const allPass of allPasses) {
        const buffered = allPass.buffer[allPass.index]!;
        allPass.buffer[allPass.index] = sum + buffered * 0.5;
        allPass.index = (allPass.index + 1) % allPass.buffer.length;
        sum = buffered - sum;
      }
      out[i] = sum;
    }
    return out;
  };

  const left = side(input.l, 0);
  const right = side(input.r, spread);
  const wet1 = (1 + width) / 2;
  const wet2 = (1 - width) / 2;
  for (let i = 0; i < left.length; i += 1) {
    output.l[i] = left[i]! * wet1 + right[i]! * wet2;
    output.r[i] = right[i]! * wet1 + left[i]! * wet2;
  }
  return output;
}

/** A ping-pong delay with a darkening feedback path. Returns only the echoes. */
export function pingPongDelay(input: Bus, delaySeconds: number, { feedback = 0.4, tone = 3500 } = {}): Bus {
  const length = Math.round(delaySeconds * SAMPLE_RATE);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const toneL = new OnePole(tone);
  const toneR = new OnePole(tone);
  const output = createBus(input.l.length);
  let index = 0;
  for (let i = 0; i < input.l.length; i += 1) {
    const echoL = left[index]!;
    const echoR = right[index]!;
    output.l[i] = echoL;
    output.r[i] = echoR;
    // Mono in, bouncing between the sides.
    left[index] = toneL.process((input.l[i]! + input.r[i]!) * 0.5 + echoR * feedback);
    right[index] = toneR.process(echoL * feedback);
    index = (index + 1) % length;
  }
  return output;
}

/**
 * A look-ahead peak limiter: the gain falls ahead of each peak so nothing
 * passes `ceiling`, and recovers over `release` seconds.
 */
export function limit(bus: Bus, ceiling: number, release = 0.08): void {
  const lookAhead = Math.round(0.004 * SAMPLE_RATE);
  const length = bus.l.length;
  const required = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const peak = Math.max(Math.abs(bus.l[i]!), Math.abs(bus.r[i]!));
    required[i] = peak > ceiling ? ceiling / peak : 1;
  }
  // The gain each sample needs is the lowest the next `lookAhead` samples need,
  // reached by a straight ramp so it never clicks.
  const target = new Float32Array(length);
  const window: number[] = [];
  for (let i = length - 1; i >= 0; i -= 1) {
    while (window.length > 0 && required[window.at(-1)!]! >= required[i]!) window.pop();
    window.push(i);
    while (window[0]! > i + lookAhead) window.shift();
    target[i] = required[window[0]!]!;
  }
  const recover = Math.exp(-1 / (release * SAMPLE_RATE));
  let gain = 1;
  for (let i = 0; i < length; i += 1) {
    const wanted = target[i]!;
    gain = wanted < gain ? Math.max(wanted, gain - (gain - wanted) / Math.max(1, lookAhead / 4)) : wanted - (wanted - gain) * recover;
    gain = Math.min(gain, required[i]!);
    bus.l[i]! *= gain;
    bus.r[i]! *= gain;
  }
}

/** The loudest sample in a bus. */
export function peakOf(bus: Bus): number {
  let peak = 0;
  for (let i = 0; i < bus.l.length; i += 1) peak = Math.max(peak, Math.abs(bus.l[i]!), Math.abs(bus.r[i]!));
  return peak;
}

/** Root mean square over both channels. */
export function rmsOf(bus: Bus, from = 0, to = bus.l.length): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += bus.l[i]! ** 2 + bus.r[i]! ** 2;
  return Math.sqrt(sum / Math.max(1, 2 * (to - from)));
}
