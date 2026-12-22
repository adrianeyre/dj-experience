/**
 * Our own constant-tempo Beat Grid detector (ADR-0009): an onset envelope, the
 * tempo by autocorrelation, then a phase fit. It is a pure function over mono
 * samples, behind the `Analyser` interface.
 *
 * 1. Onset envelope: the rise in log energy every 5 ms, in a low band (kick
 *    and bass) and a high band (everything else), each normalised.
 * 2. Tempo: the autocorrelation of the envelope, scored equally at one, two
 *    and four beats, over 90–180 BPM. That range holds no tempo and its double
 *    or half, so the detector never has to guess between them (174 never reads
 *    as 87), and the bar term stops 3:2 errors such as drum & bass reading as
 *    116.
 * 3. Phase fit: the envelope folded at candidate periods around that tempo;
 *    the sharpest fold gives the BPM to a few hundredths, and its peak the
 *    phase.
 * 4. Each beat's attack is then found to the sample in the low band, and the
 *    BPM and phase that line up the most attacks within 12 ms are refined on
 *    just those, so stray attacks can't drag the grid. A BPM within 0.05 of a
 *    whole number snaps to it when that fits nearly as well, since dance
 *    music is almost always produced at whole BPMs.
 * 5. The downbeat is the beat in each bar with the strongest accent and the
 *    biggest changes in bass energy; with no clear winner it's the first beat
 *    of the music, where most dance Tracks start a bar.
 * 6. Confidence is the share of 16-beat segments whose attacks sit on the
 *    grid, scaled down when much of the high band (hats, claps) falls off the
 *    straight 16th-note grid (swing), so drifting tempos, swing and live
 *    drums score low.
 */
import { lowPass, quantile } from './filters.ts';
import type { Analyser, BeatGridEstimate } from './types.ts';

/** The envelope's hop. */
const HOP_SECONDS = 0.005;
/** The tempo range searched. It holds no tempo and its double, so there are no octave errors. */
export const DETECT_MIN_BPM = 90;
/** Exclusive: 180 would be double the minimum. */
export const DETECT_MAX_BPM = 180;
/** Low band cutoff, for kicks and bass. */
const LOW_BAND_HZ = 200;
/** The high band (hats, claps, snares) starts here, above the body of a kick. */
const HIGH_BAND_HZ = 1500;
/** Low-band energy is measured over a whole cycle of a 50 Hz kick, so it doesn't ripple. */
const LOW_WINDOW_HOPS = 4;
/** Folding resolution: 96 bins a beat divides into both 16ths and triplets. */
const FOLD_BINS = 96;
/** An attack within this of its beat counts as on the grid. */
const ON_GRID_SECONDS = 0.012;
/** Beats in a segment when checking the grid holds across the Track. */
const SEGMENT_BEATS = 16;
/** Fewer beats than this found means low confidence. */
const MIN_BEATS = 8;
/** How long the rise of an attack is measured over. */
const RISE_SECONDS = 0.004;
/** How far before the steepest rise an attack can start. */
const ATTACK_LOOK_BACK_SECONDS = 0.04;
/** An attack starts where the envelope has climbed this share of the way out of its trough. */
const ATTACK_START = 0.1;
/** How quickly the attack envelope falls after a peak. */
const RELEASE_SECONDS = 0.02;

export const onsetAutocorrelationAnalyser: Analyser = {
  name: 'onset-autocorrelation',
  detect: detectBeatGrid,
};

interface Envelope {
  /** Onset strength per hop, low and high bands combined. */
  values: Float32Array;
  /** Each band's onset strength on its own, for judging swing. */
  bands: Float32Array[];
  hopSeconds: number;
}

interface BeatAttack {
  /** Index of the beat from the grid's phase. */
  index: number;
  /** Attack position in seconds. */
  seconds: number;
  /** How much the attack rose: its loudness. */
  strength: number;
}

/** What went into a detection, for the accuracy spike. */
export interface DetectionDetails extends BeatGridEstimate {
  coarseBpm: number;
  /** Share of attacks in 16-beat segments that agree with the grid. */
  fit: number;
  /** Share of the rhythm on straight 16ths, in the low and high bands. */
  straightness: number[];
  /** Beats with a strong attack. */
  beats: number;
}

export function detectBeatGrid(samples: Float32Array, sampleRate: number): BeatGridEstimate | null {
  const details = detectBeatGridDetails(samples, sampleRate);
  return details && { bpm: details.bpm, firstDownbeatSeconds: details.firstDownbeatSeconds, confidence: details.confidence };
}

export function detectBeatGridDetails(samples: Float32Array, sampleRate: number): DetectionDetails | null {
  const durationSeconds = samples.length / sampleRate;
  if (durationSeconds < 2) return null;
  const low = lowPass(samples, sampleRate, LOW_BAND_HZ);
  const envelope = onsetEnvelope(samples, low, lowPass(samples, sampleRate, HIGH_BAND_HZ), sampleRate);
  if (!envelope) return null;

  const coarseBpm = coarseTempo(envelope);
  const folded = refineTempo(envelope, coarseBpm);

  const attackEnvelope = followAttacks(low, sampleRate);
  const attacks = findAttacks(attackEnvelope, sampleRate, 60 / folded.bpm, folded.phaseSeconds, durationSeconds);
  const strong = strongAttacks(attacks);
  const { period, phase } = strong.length >= MIN_BEATS ? consensusFit(strong, folded.bpm) : { period: 60 / folded.bpm, phase: folded.phaseSeconds };

  // Re-measure against the final grid, so confidence and the downbeat use it.
  const finalAttacks = strongAttacks(findAttacks(attackEnvelope, sampleRate, period, phase, durationSeconds));
  const fit = gridConsistency(finalAttacks, period, phase);
  const bandStraightness = envelope.bands.map((band) => straightRhythm({ ...envelope, values: band }, period, phase));
  // The high band carries the hats and claps, where swing shows. (The low band's energy window blurs its timing.)
  const straightness = bandStraightness.at(-1) ?? 1;
  const coverage = Math.min(1, finalAttacks.length / MIN_BEATS);
  const confidence = fit * straightnessFactor(straightness) * coverage;

  const downbeatSeconds = chooseDownbeat(low, sampleRate, period, phase, finalAttacks);
  return {
    bpm: 60 / period,
    firstDownbeatSeconds: downbeatSeconds,
    confidence,
    coarseBpm,
    fit,
    straightness: bandStraightness,
    beats: finalAttacks.length,
  };
}

/** The rise in log energy every hop, in the low and high bands, each normalised to a mean of 1. */
function onsetEnvelope(samples: Float32Array, low: Float32Array, belowHigh: Float32Array, sampleRate: number): Envelope | null {
  const hop = Math.max(1, Math.round(HOP_SECONDS * sampleRate));
  const frames = Math.floor(samples.length / hop);
  if (frames < 4) return null;
  const lowHop = new Float64Array(frames);
  const highEnergy = new Float64Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let lowSum = 0;
    let highSum = 0;
    for (let i = frame * hop, end = i + hop; i < end; i += 1) {
      const l = low[i]!;
      const h = samples[i]! - belowHigh[i]!;
      lowSum += l * l;
      highSum += h * h;
    }
    lowHop[frame] = lowSum / hop;
    highEnergy[frame] = highSum / hop;
  }
  const lowEnergy = new Float64Array(frames);
  let running = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    running += lowHop[frame]! - (frame >= LOW_WINDOW_HOPS ? lowHop[frame - LOW_WINDOW_HOPS]! : 0);
    lowEnergy[frame] = Math.max(0, running) / LOW_WINDOW_HOPS;
  }
  const lowOnsets = rises(lowEnergy);
  const highOnsets = rises(highEnergy);
  if (!lowOnsets && !highOnsets) return null;
  const values = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) values[frame] = (lowOnsets?.[frame] ?? 0) + (highOnsets?.[frame] ?? 0);
  const bands = [lowOnsets, highOnsets].filter((band) => band !== null).map((band) => Float32Array.from(band));
  return { values, bands, hopSeconds: hop / sampleRate };
}

/** Half-wave rectified rise in log energy, normalised to a mean of 1, or null if there's none. */
function rises(energy: Float64Array): Float64Array | null {
  let mean = 0;
  for (const value of energy) mean += value;
  mean /= energy.length;
  if (!(mean > 1e-12)) return null;
  const reference = 0.05 * mean;
  const result = new Float64Array(energy.length);
  let previous = Math.log1p(energy[0]! / reference);
  let total = 0;
  for (let i = 1; i < energy.length; i += 1) {
    const current = Math.log1p(energy[i]! / reference);
    const rise = Math.max(0, current - previous);
    result[i] = rise;
    total += rise;
    previous = current;
  }
  if (!(total > 0)) return null;
  const scale = energy.length / total;
  for (let i = 0; i < result.length; i += 1) result[i]! *= scale;
  return result;
}

/** The tempo whose beat, two beats and bar line up best with the envelope. */
function coarseTempo({ values, hopSeconds }: Envelope): number {
  const maxLag = Math.ceil((4 * 60) / DETECT_MIN_BPM / hopSeconds) + 2;
  const length = values.length;
  let mean = 0;
  for (const value of values) mean += value;
  mean /= length;
  const centred = Float64Array.from(values, (value) => value - mean);
  const correlation = new Float64Array(maxLag + 2);
  for (let lag = 1; lag <= maxLag + 1 && lag < length; lag += 1) {
    let sum = 0;
    for (let i = 0; i + lag < length; i += 1) sum += centred[i]! * centred[i + lag]!;
    correlation[lag] = sum / (length - lag);
  }
  const at = (lag: number) => {
    const whole = Math.floor(lag);
    if (whole + 1 >= correlation.length) return 0;
    const fraction = lag - whole;
    return correlation[whole]! * (1 - fraction) + correlation[whole + 1]! * fraction;
  };
  let best = DETECT_MIN_BPM;
  let bestScore = -Infinity;
  for (let bpm = DETECT_MIN_BPM; bpm < DETECT_MAX_BPM; bpm += 0.25) {
    const lag = 60 / bpm / hopSeconds;
    // The bar counts as much as the beat: drum & bass kicks 1.5 beats apart would otherwise read as 2/3 of the tempo.
    const score = at(lag) + at(2 * lag) + at(4 * lag);
    if (score > bestScore) {
      bestScore = score;
      best = bpm;
    }
  }
  return best;
}

/** Folds the envelope at candidate periods near `bpm` and keeps the sharpest. */
function refineTempo(envelope: Envelope, bpm: number): { bpm: number; phaseSeconds: number } {
  let best = { bpm, score: -Infinity, phase: 0 };
  const search = (from: number, to: number, step: number) => {
    for (let candidate = from; candidate <= to + 1e-9; candidate += step) {
      const { score, phase } = foldPeak(fold(envelope, 60 / candidate));
      if (score > best.score) best = { bpm: candidate, score, phase };
    }
  };
  search(bpm * 0.985, bpm * 1.015, 0.02);
  const coarse = best.bpm;
  search(coarse - 0.03, coarse + 0.03, 0.002);
  const period = 60 / best.bpm;
  // The envelope marks each attack about half a hop late; the attack search absorbs that.
  return { bpm: best.bpm, phaseSeconds: best.phase * period };
}

/** The envelope summed by position within the beat, in `FOLD_BINS` bins. */
function fold({ values, hopSeconds }: Envelope, period: number, phaseSeconds = 0): Float64Array {
  const histogram = new Float64Array(FOLD_BINS);
  const step = hopSeconds / period;
  let position = (0.5 * hopSeconds - phaseSeconds) / period;
  for (let i = 0; i < values.length; i += 1, position += step) {
    const value = values[i]!;
    if (value === 0) continue;
    const bin = (position - Math.floor(position)) * FOLD_BINS;
    const whole = Math.floor(bin);
    const fraction = bin - whole;
    histogram[whole % FOLD_BINS]! += value * (1 - fraction);
    histogram[(whole + 1) % FOLD_BINS]! += value * fraction;
  }
  return histogram;
}

/** The fold's peak (smoothed over three bins) and where it is, as a fraction of the beat. */
function foldPeak(histogram: Float64Array): { score: number; phase: number } {
  const bins = histogram.length;
  const smoothed = (bin: number) => histogram[(bin - 1 + bins) % bins]! + 2 * histogram[bin]! + histogram[(bin + 1) % bins]!;
  let bestBin = 0;
  let bestScore = -Infinity;
  for (let bin = 0; bin < bins; bin += 1) {
    const score = smoothed(bin);
    if (score > bestScore) {
      bestScore = score;
      bestBin = bin;
    }
  }
  const before = smoothed((bestBin - 1 + bins) % bins);
  const after = smoothed((bestBin + 1) % bins);
  const curvature = before - 2 * bestScore + after;
  const offset = curvature < 0 ? (0.5 * (before - after)) / curvature : 0;
  const phase = (((bestBin + offset) / bins) % 1 + 1) % 1;
  return { score: bestScore, phase };
}

/** A peak follower over the low band: instant attack, `RELEASE_SECONDS` release. */
function followAttacks(low: Float32Array, sampleRate: number): Float32Array {
  const release = Math.exp(-1 / (RELEASE_SECONDS * sampleRate));
  const envelope = new Float32Array(low.length);
  let state = 0;
  for (let i = 0; i < low.length; i += 1) {
    const level = Math.abs(low[i]!);
    state = level > state ? level : state * release;
    envelope[i] = state;
  }
  return envelope;
}

/**
 * Finds the attack nearest each beat of a grid: the steepest rise of the
 * attack envelope within a fifth of a beat, located where that rise starts.
 */
function findAttacks(envelope: Float32Array, sampleRate: number, period: number, phase: number, durationSeconds: number): BeatAttack[] {
  const attacks: BeatAttack[] = [];
  const window = 0.2 * period;
  const rise = Math.max(1, Math.round(RISE_SECONDS * sampleRate));
  const lookBack = Math.round(ATTACK_LOOK_BACK_SECONDS * sampleRate);
  const firstIndex = Math.ceil((window - phase) / period);
  for (let index = firstIndex; phase + index * period + window < durationSeconds; index += 1) {
    const centre = phase + index * period;
    const from = Math.max(rise, Math.floor((centre - window) * sampleRate));
    const to = Math.min(envelope.length - 1, Math.ceil((centre + window) * sampleRate));
    let steepest = from;
    let steepestRise = -Infinity;
    for (let i = from; i <= to; i += 1) {
      const step = envelope[i]! - envelope[i - rise]!;
      if (step > steepestRise) {
        steepestRise = step;
        steepest = i;
      }
    }
    if (!(steepestRise > 0)) continue;
    // A real kick's body builds over a cycle or two, so the steepest rise comes late: the attack
    // starts where the envelope first climbs out of the trough before it.
    let trough = steepest;
    for (let i = Math.max(0, steepest - lookBack); i <= steepest; i += 1) if (envelope[i]! <= envelope[trough]!) trough = i;
    const start = envelope[trough]! + ATTACK_START * (envelope[steepest]! - envelope[trough]!);
    let onset = trough;
    while (onset < steepest && envelope[onset]! < start) onset += 1;
    attacks.push({ index, seconds: onset / sampleRate, strength: steepestRise });
  }
  return attacks;
}

/** Drops weak attacks: anything under a third of the typical strong one. */
function strongAttacks(attacks: BeatAttack[]): BeatAttack[] {
  if (attacks.length === 0) return attacks;
  const typical = quantile(
    attacks.map((attack) => attack.strength),
    0.75,
  );
  return attacks.filter((attack) => attack.strength >= typical / 3);
}

/**
 * The grid that puts the most attacks within `ON_GRID_SECONDS`, searched over
 * BPMs close to the folded one, then refined by least squares on just those
 * attacks. Unlike a plain line fit, attacks that aren't beats (a snare, a bass
 * note, a section that has shifted) can't drag it, and when a Track's halves
 * disagree it follows the larger one. A whole BPM within 0.05 wins when it
 * fits nearly as many attacks.
 */
function consensusFit(attacks: BeatAttack[], bpm: number): { period: number; phase: number } {
  let best = { count: -1, bpm, phase: 0 };
  for (let candidate = bpm - 0.06; candidate <= bpm + 0.06 + 1e-9; candidate += 0.002) {
    const { count, phase } = bestPhase(attacks, 60 / candidate);
    if (count > best.count || (count === best.count && Math.abs(candidate - bpm) < Math.abs(best.bpm - bpm))) best = { count, bpm: candidate, phase };
  }
  const whole = Math.round(best.bpm);
  if (Math.abs(best.bpm - whole) <= 0.05) {
    const snapped = bestPhase(attacks, 60 / whole);
    if (snapped.count >= 0.98 * best.count) return { period: 60 / whole, phase: refinePhase(attacks, 60 / whole, snapped.phase) };
  }
  const period = 60 / best.bpm;
  const inliers = attacks.filter((attack) => Math.abs(attack.seconds - (best.phase + attack.index * period)) <= ON_GRID_SECONDS);
  if (inliers.length < MIN_BEATS) return { period, phase: best.phase };
  const line = leastSquares(inliers);
  return { period: line.period, phase: line.intercept };
}

/** The phase that puts the most attacks within `ON_GRID_SECONDS` of a grid with this period. */
function bestPhase(attacks: BeatAttack[], period: number): { count: number; phase: number } {
  const offsets = attacks.map((attack) => attack.seconds - attack.index * period).toSorted((a, b) => a - b);
  let count = 0;
  let phase = offsets[0] ?? 0;
  for (let start = 0, end = 0; start < offsets.length; start += 1) {
    while (end < offsets.length && offsets[end]! - offsets[start]! <= 2 * ON_GRID_SECONDS) end += 1;
    if (end - start > count) {
      count = end - start;
      phase = offsets[start + Math.floor((end - start) / 2)]!;
    }
  }
  return { count, phase };
}

/** The mean offset of the attacks near `phase`, for a fixed period. */
function refinePhase(attacks: BeatAttack[], period: number, phase: number): number {
  const near = attacks.map((attack) => attack.seconds - attack.index * period).filter((offset) => Math.abs(offset - phase) <= ON_GRID_SECONDS);
  return near.length > 0 ? near.reduce((sum, offset) => sum + offset, 0) / near.length : phase;
}

function leastSquares(attacks: BeatAttack[]): { period: number; intercept: number } {
  const count = attacks.length;
  const meanIndex = attacks.reduce((sum, attack) => sum + attack.index, 0) / count;
  const meanTime = attacks.reduce((sum, attack) => sum + attack.seconds, 0) / count;
  let numerator = 0;
  let denominator = 0;
  for (const attack of attacks) {
    numerator += (attack.index - meanIndex) * (attack.seconds - meanTime);
    denominator += (attack.index - meanIndex) ** 2;
  }
  const period = numerator / denominator;
  return { period, intercept: meanTime - period * meanIndex };
}

/**
 * How much of the Track the grid holds for: the Track is cut into 16-beat
 * segments, and a segment agrees when its own densest cluster of attacks
 * (at least a third of them) sits within `ON_GRID_SECONDS` of the grid. It
 * returns the share of attacks in agreeing segments, so a drifting tempo, or
 * a section that has shifted, counts against it, but stray attacks (a snare
 * or bass note picked up near a beat) don't.
 */
function gridConsistency(attacks: BeatAttack[], period: number, phase: number): number {
  const segments = new Map<number, BeatAttack[]>();
  for (const attack of attacks) {
    const segment = Math.floor(attack.index / SEGMENT_BEATS);
    segments.set(segment, [...(segments.get(segment) ?? []), attack]);
  }
  let agreeing = 0;
  let total = 0;
  for (const segment of segments.values()) {
    if (segment.length < MIN_BEATS) continue;
    total += segment.length;
    const mode = bestPhase(segment, period);
    if (mode.count * 3 >= segment.length && Math.abs(mode.phase - phase) <= ON_GRID_SECONDS) agreeing += segment.length;
  }
  return total > 0 ? agreeing / total : 0;
}

/**
 * The share of the rhythm (onset strength above the background) that lands on
 * straight 16ths of the grid. Swung or loose rhythms put much of it elsewhere.
 */
function straightRhythm(envelope: Envelope, period: number, phase: number): number {
  const histogram = fold(envelope, period, phase);
  const floor = quantile(histogram, 0.5);
  const tolerance = FOLD_BINS / 32;
  let onGrid = 0;
  let total = 0;
  histogram.forEach((value, bin) => {
    const above = Math.max(0, value - floor);
    total += above;
    const sixteenth = FOLD_BINS / 4;
    const distance = Math.abs(bin - Math.round(bin / sixteenth) * sixteenth);
    if (distance <= tolerance) onGrid += above;
  });
  return total > 0 ? onGrid / total : 1;
}

/** Maps straightness to a confidence factor: half the rhythm off the 16ths is a swing. */
function straightnessFactor(straightness: number): number {
  return Math.min(1, Math.max(0, (straightness - 0.4) / 0.45));
}

/**
 * Picks which beat of the bar is the downbeat: the one with the strongest
 * accents and the biggest changes in bass energy. Unless one clearly wins, it's
 * the first strong beat of the music. Returns its position in seconds.
 */
function chooseDownbeat(low: Float32Array, sampleRate: number, period: number, phase: number, attacks: BeatAttack[]): number {
  const firstBeat = Math.ceil(-phase / period);
  const lastBeat = Math.floor((low.length / sampleRate - phase) / period) - 1;
  const energy: number[] = [];
  for (let index = firstBeat; index <= lastBeat; index += 1) {
    const from = Math.max(0, Math.round((phase + index * period) * sampleRate));
    const to = Math.min(low.length, Math.round((phase + (index + 1) * period) * sampleRate));
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += low[i]! * low[i]!;
    energy.push(to > from ? sum / (to - from) : 0);
  }
  const meanEnergy = energy.reduce((sum, value) => sum + value, 0) / Math.max(1, energy.length);
  const floor = 0.01 * meanEnergy + 1e-12;

  const accent = [0, 0, 0, 0];
  const accentCount = [0, 0, 0, 0];
  for (const attack of attacks) {
    const slot = mod(attack.index, 4);
    accent[slot]! += attack.strength;
    accentCount[slot]! += 1;
  }
  const novelty = [0, 0, 0, 0];
  const noveltyCount = [0, 0, 0, 0];
  for (let i = 1; i < energy.length; i += 1) {
    const slot = mod(firstBeat + i, 4);
    novelty[slot]! += Math.abs(Math.log(energy[i]! + floor) - Math.log(energy[i - 1]! + floor));
    noveltyCount[slot]! += 1;
  }
  const accentAverage = averages(accent, accentCount);
  const noveltyAverage = averages(novelty, noveltyCount);
  const accentMean = meanOf(accentAverage);
  const noveltyMean = meanOf(noveltyAverage);
  const scores = accentAverage.map((value, slot) => value / accentMean + noveltyAverage[slot]! / noveltyMean);

  const firstStrong = attacks[0]?.index ?? firstBeat;
  const defaultSlot = mod(firstStrong, 4);
  let bestSlot = defaultSlot;
  for (let slot = 0; slot < 4; slot += 1) if (scores[slot]! > scores[bestSlot]!) bestSlot = slot;
  const slot = scores[bestSlot]! > scores[defaultSlot]! * 1.1 ? bestSlot : defaultSlot;
  // The first beat of the music in that slot; the grid keeps it within the first bar.
  const index = firstStrong + mod(slot - firstStrong, 4);
  return phase + index * period;
}

function averages(sums: number[], counts: number[]): number[] {
  return sums.map((sum, slot) => (counts[slot]! > 0 ? sum / counts[slot]! : 0));
}

/** The mean of some values, or 1 if it's zero, so dividing by it is safe. */
function meanOf(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length || 1;
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}
