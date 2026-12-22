/**
 * Mixes a Composition's stems into a finished stereo Track: the kick's
 * sidechain duck, reverb and delay sends, a DC-blocking high-pass, then
 * loudness normalisation (ITU-R BS.1770) into a look-ahead limiter.
 */
import { SIDECHAINED, sidechainCurve, type Composition, type MixSettings, type StemName } from './compose.ts';
import { createBus, dbToGain, limit, peakOf, pingPongDelay, reverb, SAMPLE_RATE, Svf, type Bus } from './dsp.ts';

/** Every bundled Track is normalised to this integrated loudness. */
export const TARGET_LUFS = -10;
/** Sample peak ceiling, leaving headroom for the encoders' overshoot. */
export const CEILING_DB = -1.5;

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  private readonly b: [number, number, number];
  private readonly a: [number, number];

  constructor(b: [number, number, number], a: [number, number]) {
    this.b = b;
    this.a = a;
  }

  process(x: number): number {
    const y = this.b[0] * x + this.b[1] * this.x1 + this.b[2] * this.x2 - this.a[0] * this.y1 - this.a[1] * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** The BS.1770 K-weighting filters (a high shelf then a high-pass) at our sample rate. */
function kWeighting(): (x: number) => number {
  const shelf = (() => {
    const gain = 3.999_843_853_973_347;
    const q = 0.707_175_236_955_419_6;
    const fc = 1681.974_450_955_533;
    const a = 10 ** (gain / 40);
    const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
    const alpha = Math.sin(w0) / (2 * q);
    const cos = Math.cos(w0);
    const a0 = a + 1 - (a - 1) * cos + 2 * Math.sqrt(a) * alpha;
    return new Biquad(
      [(a * (a + 1 + (a - 1) * cos + 2 * Math.sqrt(a) * alpha)) / a0, (-2 * a * (a - 1 + (a + 1) * cos)) / a0, (a * (a + 1 + (a - 1) * cos - 2 * Math.sqrt(a) * alpha)) / a0],
      [(2 * (a - 1 - (a + 1) * cos)) / a0, (a + 1 - (a - 1) * cos - 2 * Math.sqrt(a) * alpha) / a0],
    );
  })();
  const highPass = (() => {
    const q = 0.500_327_037_323_877_3;
    const fc = 38.135_470_876_024_44;
    const w0 = (2 * Math.PI * fc) / SAMPLE_RATE;
    const alpha = Math.sin(w0) / (2 * q);
    const cos = Math.cos(w0);
    const a0 = 1 + alpha;
    return new Biquad([(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0], [(-2 * cos) / a0, (1 - alpha) / a0]);
  })();
  return (x) => highPass.process(shelf.process(x));
}

const blockLoudness = (power: number) => -0.691 + 10 * Math.log10(power);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

/** Integrated loudness in LUFS (BS.1770-4: 400 ms blocks, 75% overlap, absolute and relative gates). */
export function integratedLoudness(bus: Bus): number {
  const weightL = kWeighting();
  const weightR = kWeighting();
  const block = Math.round(0.4 * SAMPLE_RATE);
  const hop = Math.round(0.1 * SAMPLE_RATE);
  // Squared K-weighted samples, summed over each 100 ms hop.
  const hops: number[] = [];
  let sum = 0;
  for (let i = 0; i < bus.l.length; i += 1) {
    sum += weightL(bus.l[i]!) ** 2 + weightR(bus.r[i]!) ** 2;
    if ((i + 1) % hop === 0) {
      hops.push(sum);
      sum = 0;
    }
  }
  const powers: number[] = [];
  for (let k = 0; k + 4 <= hops.length; k += 1) powers.push((hops[k]! + hops[k + 1]! + hops[k + 2]! + hops[k + 3]!) / block);
  const absolute = powers.filter((power) => blockLoudness(power) > -70);
  const relativeGate = blockLoudness(mean(absolute)) - 10;
  return blockLoudness(mean(absolute.filter((power) => blockLoudness(power) > relativeGate)));
}

/**
 * Where the music and lead stems are high-passed. Below it, sustained chords
 * would sit under every kick and blur where its attack starts for the Beat
 * Grid detector (ADR-0034).
 */
export const MUSIC_HIGH_PASS = 200;

function filterStem(stem: Bus, cutoff: number, mode: 'lowPass' | 'highPass'): void {
  for (const channel of [stem.l, stem.r]) {
    const first = new Svf(cutoff, 0);
    const second = new Svf(cutoff, 0);
    for (let i = 0; i < channel.length; i += 1) channel[i] = second[mode](first[mode](channel[i]!));
  }
}

export function mixdown(c: Composition, settings: MixSettings): Bus {
  const length = c.stems.kick.l.length;
  const master = createBus(length);
  const reverbSend = createBus(length);
  const delaySend = createBus(length);
  const duck = sidechainCurve(length, c.kickTimes, settings.sidechain, settings.sidechainRelease);

  // The low end belongs to the kick and bass: the bass is low-passed and the
  // other tonal stems high-passed, each at 24 dB/octave (two 12 dB/octave stages).
  filterStem(c.stems.bass, settings.bassLowPass, 'lowPass');
  filterStem(c.stems.music, MUSIC_HIGH_PASS, 'highPass');
  filterStem(c.stems.lead, MUSIC_HIGH_PASS, 'highPass');

  // Balance every stem against the kick by loudness.
  const kickLoudness = integratedLoudness(c.stems.kick);
  for (const name of Object.keys(c.stems) as StemName[]) {
    const stem = c.stems[name];
    const mix = settings.stems[name];
    const loudness = integratedLoudness(stem);
    const level = Number.isFinite(loudness) ? dbToGain(kickLoudness + mix.level - loudness) : 0;
    const ducked = SIDECHAINED.includes(name);
    for (let i = 0; i < length; i += 1) {
      const gain = level * (ducked ? duck[i]! : 1);
      const l = stem.l[i]! * gain;
      const r = stem.r[i]! * gain;
      master.l[i]! += l;
      master.r[i]! += r;
      if (mix.reverb) {
        reverbSend.l[i]! += l * mix.reverb;
        reverbSend.r[i]! += r * mix.reverb;
      }
      if (mix.delay) {
        delaySend.l[i]! += l * mix.delay;
        delaySend.r[i]! += r * mix.delay;
      }
    }
  }

  const echoes = pingPongDelay(delaySend, c.stepsToSeconds(settings.delaySteps), { feedback: settings.delayFeedback });
  for (let i = 0; i < length; i += 1) {
    reverbSend.l[i]! += echoes.l[i]! * 0.3;
    reverbSend.r[i]! += echoes.r[i]! * 0.3;
  }
  const room = reverb(reverbSend, settings.reverb);
  // Keep the reverb out of the sub-bass, where it would muddy the kick, and
  // out of the top end, where its noisy tail would blur the hats' onsets.
  const roomHighL = new Svf(180, 0);
  const roomHighR = new Svf(180, 0);
  const roomLowL = new Svf(3500, 0);
  const roomLowR = new Svf(3500, 0);
  const dcL = new Svf(22, 0);
  const dcR = new Svf(22, 0);
  for (let i = 0; i < length; i += 1) {
    master.l[i] = dcL.highPass(master.l[i]! + echoes.l[i]! + roomLowL.lowPass(roomHighL.highPass(room.l[i]!)));
    master.r[i] = dcR.highPass(master.r[i]! + echoes.r[i]! + roomLowR.lowPass(roomHighR.highPass(room.r[i]!)));
  }

  // A short fade at the very end so the last sample is silent.
  const fade = Math.round(0.05 * SAMPLE_RATE);
  for (let i = 0; i < fade; i += 1) {
    const gain = i / fade;
    master.l[length - 1 - i]! *= gain;
    master.r[length - 1 - i]! *= gain;
  }

  normalise(master);
  return master;
}

/** Brings the mix to `TARGET_LUFS` with its peaks under `CEILING_DB`. */
export function normalise(bus: Bus): void {
  const ceiling = dbToGain(CEILING_DB);
  // Limiting takes off a little loudness, so measure again and make up for it.
  for (let pass = 0; pass < 3; pass += 1) {
    const gain = dbToGain(TARGET_LUFS - integratedLoudness(bus));
    if (pass > 0 && Math.abs(gain - 1) < 0.01) break;
    for (let i = 0; i < bus.l.length; i += 1) {
      bus.l[i]! *= gain;
      bus.r[i]! *= gain;
    }
    limit(bus, ceiling);
  }
  if (peakOf(bus) > ceiling * 1.0001) throw new Error(`Limiter let a peak through: ${peakOf(bus)}`);
}
