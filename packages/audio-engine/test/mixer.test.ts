import { describe, expect, it } from 'vitest';
import {
  chainResponse,
  EQ_LAYOUTS,
  eqBandStages,
  eqLoudness,
  eqResponse,
  magnitude,
  type BiquadStage,
} from '../src/mixer/eq.ts';
import { ceilingCurve, glideValue, limiterMakeupDb } from '../src/mixer/graph.ts';
import {
  crossfaderGains,
  CUT_CURVE_FADE,
  dbToGain,
  eqBandGain,
  faderGain,
  FILTER_HIGHPASS_MAX_HZ,
  FILTER_HIGHPASS_OPEN_HZ,
  FILTER_LOWPASS_MIN_HZ,
  FILTER_RESONANCE_DB,
  filterSettings,
  gainToDb,
  lowpassOpenHz,
  trimGain,
} from '../src/mixer/levels.ts';
import {
  applyMixerCommand,
  createMixerState,
  isMixerCommandType,
  mixerParams,
  mixerSnapshot,
  validateMixerCommand,
  type MixerCommand,
  type MixerState,
} from '../src/mixer/state.ts';

const SAMPLE_RATE = 48_000;
/** Log-spaced test frequencies across the audible range. */
const FREQUENCIES = Array.from({ length: 61 }, (_, index) => 20 * 1000 ** (index / 60));

const db = (gain: number) => gainToDb(gain);
const eqDb = (bands: 3 | 4, gains: number[], frequency: number) => db(magnitude(eqResponse(EQ_LAYOUTS[bands], gains, SAMPLE_RATE, frequency)));

/** The filter's slight resonance (1 dB Q) peaks at about +2 dB near the cutoff. */
const RESONANCE_PEAK_DB = 2;

const filterResponse = (knob: number, frequency: number) => {
  const { lowpassHz, highpassHz, wet } = filterSettings(knob, SAMPLE_RATE);
  const stages: BiquadStage[] = [
    { type: 'lowpass', frequency: lowpassHz, Q: FILTER_RESONANCE_DB },
    { type: 'highpass', frequency: highpassHz, Q: FILTER_RESONANCE_DB },
  ];
  const filtered = chainResponse(stages, SAMPLE_RATE, frequency);
  // The unfiltered signal and the filtered one, crossfaded.
  return db(magnitude({ re: 1 - wet + wet * filtered.re, im: wet * filtered.im }));
};

const check = (command: Record<string, unknown>) => {
  const type = command['type'] as string;
  if (!isMixerCommandType(type)) return 'not a Mixer command';
  return validateMixerCommand({ ...command, type });
};

function apply(state: MixerState, command: MixerCommand): MixerState {
  const result = applyMixerCommand(state, command);
  if ('reason' in result) throw new Error(result.reason);
  return result.state;
}

describe('fader, trim and master levels', () => {
  it('closes the fader to silence and opens it to unity, with an audio taper', () => {
    expect(faderGain(0)).toBe(0);
    expect(faderGain(1)).toBe(1);
    expect(db(faderGain(0.5))).toBeCloseTo(-12.04, 1);
    expect(faderGain(0.25)).toBeLessThan(faderGain(0.5));
  });

  it('trims 12 dB either side of unity', () => {
    expect(trimGain(0)).toBe(1);
    expect(db(trimGain(1))).toBeCloseTo(12, 9);
    expect(db(trimGain(-1))).toBeCloseTo(-12, 9);
  });
});

describe('EQ knob', () => {
  it('is flat at the centre, boosts 6 dB fully right and kills fully left', () => {
    expect(eqBandGain(0)).toBe(1);
    expect(db(eqBandGain(1))).toBeCloseTo(6, 9);
    expect(eqBandGain(-1)).toBe(0);
  });

  it('moves continuously and in one direction', () => {
    let previous = -Infinity;
    for (let knob = -1; knob <= 1; knob += 0.01) {
      const gain = eqBandGain(knob);
      expect(gain).toBeGreaterThanOrEqual(previous);
      previous = gain;
    }
    expect(eqBandGain(-0.001)).toBeCloseTo(eqBandGain(0.001), 2);
  });
});

describe.each([3, 4] as const)('%i-band isolator EQ', (bands) => {
  const layout = EQ_LAYOUTS[bands];

  it('is flat with every band at unity', () => {
    for (const frequency of FREQUENCIES) {
      expect(Math.abs(eqDb(bands, layout.bands.map(() => 1), frequency))).toBeLessThan(0.01);
    }
  });

  it('is silent with every band killed', () => {
    expect(eqDb(bands, layout.bands.map(() => 0), 1000)).toBe(-Infinity);
  });

  it('boosts by 6 dB with every band fully up', () => {
    for (const frequency of FREQUENCIES) {
      expect(eqDb(bands, layout.bands.map(() => dbToGain(6)), frequency)).toBeCloseTo(6, 1);
    }
  });

  it('kills each band deeply at its centre and leaves the far bands alone', () => {
    const edges = [20, ...layout.crossoversHz, 20_000];
    layout.bands.forEach((_, index) => {
      const gains = layout.bands.map((__, other) => (other === index ? 0 : 1));
      const centre = Math.sqrt(edges[index]! * edges[index + 1]!);
      // The narrow middle bands of a 4-band EQ are limited by the crossover slopes.
      expect(eqDb(bands, gains, centre)).toBeLessThan(-20);
      // Two octaves beyond the band's crossovers the rest of the music is untouched.
      for (const frequency of FREQUENCIES) {
        const farBelow = index > 0 && frequency < layout.crossoversHz[index - 1]! / 4;
        const farAbove = index < layout.crossoversHz.length && frequency > layout.crossoversHz[index]! * 4;
        if (farBelow || farAbove) expect(Math.abs(eqDb(bands, gains, frequency))).toBeLessThan(0.5);
      }
    });
  });

  it('kills the lows by more than 50 dB in the sub-bass', () => {
    const gains = layout.bands.map((_, index) => (index === 0 ? 0 : 1));
    expect(eqDb(bands, gains, 40)).toBeLessThan(-50);
  });

  it('gives every band a filter chain', () => {
    expect(eqBandStages(layout)).toHaveLength(bands);
  });
});

describe('EQ loudness', () => {
  it('is 1 when flat, 0 when everything is killed, and in between otherwise', () => {
    expect(eqLoudness([1, 1, 1])).toBe(1);
    expect(eqLoudness([0, 0, 0, 0])).toBe(0);
    expect(eqLoudness([0, 1, 1])).toBeCloseTo(Math.sqrt(2 / 3), 9);
  });
});

describe('filter knob', () => {
  it('bypasses the filter at the centre and in its dead zone, so it is exactly flat', () => {
    for (const knob of [0, 0.01, -0.01]) {
      expect(filterSettings(knob, SAMPLE_RATE).wet).toBe(0);
      for (const frequency of FREQUENCIES) expect(filterResponse(knob, frequency)).toBe(0);
    }
  });

  it('fades the filter in just past the dead zone, while it barely changes the sound', () => {
    for (const knob of [-0.03, 0.03, -0.06, 0.06]) {
      expect(filterSettings(knob, SAMPLE_RATE).wet).toBeGreaterThan(0);
      for (const frequency of FREQUENCIES.filter((f) => f <= 16_000)) expect(Math.abs(filterResponse(knob, frequency))).toBeLessThan(RESONANCE_PEAK_DB);
    }
    expect(filterSettings(-0.1, SAMPLE_RATE).wet).toBe(1);
  });

  it('low-passes to the left, sweeping the cutoff down', () => {
    expect(filterSettings(-1, SAMPLE_RATE).lowpassHz).toBeCloseTo(FILTER_LOWPASS_MIN_HZ, 6);
    expect(filterSettings(-0.5, SAMPLE_RATE).lowpassHz).toBeLessThan(filterSettings(-0.25, SAMPLE_RATE).lowpassHz);
    expect(filterSettings(-0.5, SAMPLE_RATE).highpassHz).toBe(FILTER_HIGHPASS_OPEN_HZ);
    expect(filterResponse(-1, 5000)).toBeLessThan(-40);
    expect(Math.abs(filterResponse(-1, 30))).toBeLessThan(RESONANCE_PEAK_DB);
  });

  it('high-passes to the right, sweeping the cutoff up', () => {
    expect(filterSettings(1, SAMPLE_RATE).highpassHz).toBeCloseTo(FILTER_HIGHPASS_MAX_HZ, 6);
    expect(filterSettings(0.5, SAMPLE_RATE).highpassHz).toBeGreaterThan(filterSettings(0.25, SAMPLE_RATE).highpassHz);
    expect(filterSettings(0.5, SAMPLE_RATE).lowpassHz).toBe(lowpassOpenHz(SAMPLE_RATE));
    expect(filterResponse(1, 100)).toBeLessThan(-60);
    expect(Math.abs(filterResponse(1, 16_000))).toBeLessThan(RESONANCE_PEAK_DB);
  });

  it('keeps every cutoff clear of 0 Hz and Nyquist, where Web Audio biquads switch to special cases', () => {
    for (const sampleRate of [22_050, 44_100, 48_000, 96_000]) {
      for (let knob = -1; knob <= 1; knob += 0.01) {
        const { lowpassHz, highpassHz } = filterSettings(knob, sampleRate);
        expect(lowpassHz).toBeLessThan(sampleRate / 2);
        expect(highpassHz).toBeGreaterThan(0);
      }
    }
  });

  it('sweeps without jumps', () => {
    for (let knob = -1; knob < 1; knob += 0.001) {
      const here = filterSettings(knob, SAMPLE_RATE);
      const next = filterSettings(knob + 0.001, SAMPLE_RATE);
      expect(Math.abs(Math.log(next.lowpassHz / here.lowpassHz))).toBeLessThan(0.02);
      expect(Math.abs(Math.log(next.highpassHz / here.highpassHz))).toBeLessThan(0.02);
    }
  });
});

describe('crossfader curves', () => {
  it('blend is constant power across its travel', () => {
    for (let position = -1; position <= 1; position += 0.05) {
      const { left, right } = crossfaderGains(position, 'blend');
      expect(left * left + right * right).toBeCloseTo(1, 9);
    }
    expect(crossfaderGains(0, 'blend').left).toBeCloseTo(Math.SQRT1_2, 9);
  });

  it.each(['blend', 'cut'] as const)('%s fully closes the far channel at each end', (curve) => {
    expect(crossfaderGains(-1, curve)).toEqual({ left: 1, right: 0 });
    expect(crossfaderGains(1, curve)).toEqual({ left: 0, right: 1 });
  });

  it('cut keeps both channels at full level until the last few percent', () => {
    expect(crossfaderGains(0, 'cut')).toEqual({ left: 1, right: 1 });
    expect(crossfaderGains(0.9, 'cut')).toEqual({ left: 1, right: 1 });
    expect(crossfaderGains(-0.9, 'cut')).toEqual({ left: 1, right: 1 });
    // Halfway through the cut-in zone at the right end.
    const halfway = 1 - CUT_CURVE_FADE;
    expect(crossfaderGains(halfway, 'cut').left).toBeCloseTo(0.5, 9);
  });

  it('cut cuts in within a short throw while blend is still far from full', () => {
    const nearLeft = -1 + 2 * CUT_CURVE_FADE;
    expect(crossfaderGains(nearLeft, 'cut').right).toBe(1);
    expect(crossfaderGains(nearLeft, 'blend').right).toBeLessThan(0.1);
  });
});

describe('Mixer state and commands', () => {
  it('starts with both Decks audible on the master', () => {
    const snapshot = mixerSnapshot(createMixerState());
    expect(snapshot.eqBands).toEqual(['low', 'mid', 'high']);
    expect(snapshot.channels.left).toEqual({ fader: 1, trim: 0, eq: [0, 0, 0], filter: 0, audibleGain: Math.SQRT1_2, cue: false });
    expect(snapshot.headphones).toEqual({ cueMix: 0, splitCue: false });
    expect(snapshot.channels.right.audibleGain).toBeCloseTo(Math.SQRT1_2, 9);
    expect(snapshot.crossfader).toEqual({ position: 0, curve: 'blend', shape: null });
    expect(snapshot.master).toEqual({ level: 1 });
    expect(snapshot.levels).toEqual({ left: 0, right: 0, master: 0 });
  });

  it('supports a 4-band EQ by configuration', () => {
    let state = createMixerState(4);
    expect(mixerSnapshot(state).eqBands).toEqual(['low', 'lowMid', 'highMid', 'high']);
    state = apply(state, { type: 'mixer.setEq', deck: 'left', band: 'lowMid', value: -1 });
    expect(state.channels.left.eq).toEqual([0, -1, 0, 0]);
    expect(mixerParams(state, SAMPLE_RATE).channels.left.bandGains).toEqual([1, 0, 1, 1]);
  });

  it('rejects an EQ band the Mixer does not have', () => {
    expect(applyMixerCommand(createMixerState(3), { type: 'mixer.setEq', deck: 'left', band: 'lowMid', value: 0 })).toEqual({
      reason: expect.stringContaining('no "lowMid" band'),
    });
    expect(applyMixerCommand(createMixerState(4), { type: 'mixer.setEq', deck: 'left', band: 'mid', value: 0 })).toHaveProperty('reason');
  });

  it('exposes each channel’s audible gain as trim × fader × EQ × crossfader', () => {
    let state = createMixerState();
    state = apply(state, { type: 'mixer.setFader', deck: 'left', position: 0.5 });
    state = apply(state, { type: 'mixer.setTrim', deck: 'left', value: 0.5 });
    state = apply(state, { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 });
    state = apply(state, { type: 'mixer.setCrossfader', position: -1 });
    const { left, right } = mixerSnapshot(state).channels;
    expect(left.audibleGain).toBeCloseTo(dbToGain(6) * 0.25 * Math.sqrt(2 / 3) * 1, 9);
    expect(right.audibleGain).toBe(0);
  });

  it('counts a fully killed EQ or a closed fader as inaudible', () => {
    let state = createMixerState();
    for (const band of ['low', 'mid', 'high'] as const) state = apply(state, { type: 'mixer.setEq', deck: 'left', band, value: -1 });
    state = apply(state, { type: 'mixer.setFader', deck: 'right', position: 0 });
    expect(mixerSnapshot(state).channels.left.audibleGain).toBe(0);
    expect(mixerSnapshot(state).channels.right.audibleGain).toBe(0);
  });

  it('includes the crossfader curve in the audible gain', () => {
    let state = apply(createMixerState(), { type: 'mixer.setCrossfaderCurve', curve: 'cut' });
    state = apply(state, { type: 'mixer.setCrossfader', position: 0.5 });
    expect(mixerSnapshot(state).channels.left.audibleGain).toBe(1);
    expect(mixerSnapshot(state).crossfader).toEqual({ position: 0.5, curve: 'cut', shape: null });
  });

  it('leaves the filter and master level out of the audible gain', () => {
    let state = apply(createMixerState(), { type: 'mixer.setFilter', deck: 'left', value: -0.8 });
    state = apply(state, { type: 'mixer.setMasterLevel', level: 0.5 });
    expect(mixerSnapshot(state).channels.left.audibleGain).toBeCloseTo(Math.SQRT1_2, 9);
    expect(mixerParams(state, SAMPLE_RATE).masterGain).toBe(0.25);
    expect(mixerParams(state, SAMPLE_RATE).channels.left.lowpassHz).toBeLessThan(1000);
  });

  it('turns control positions into graph parameters', () => {
    let state = apply(createMixerState(), { type: 'mixer.setCrossfader', position: 1 });
    state = apply(state, { type: 'mixer.setFader', deck: 'right', position: 0.5 });
    const params = mixerParams(state, SAMPLE_RATE);
    expect(params.channels.left).toEqual({ trimGain: 1, bandGains: [1, 1, 1], lowpassHz: 20_000, highpassHz: 10, filterWet: 0, faderGain: 1, crossfaderGain: 0, cueSend: 0 });
    expect(params.channels.right.faderGain).toBe(0.25);
    expect(params.channels.right.crossfaderGain).toBe(1);
  });

  it('does not change the state it was given', () => {
    const state = createMixerState();
    apply(state, { type: 'mixer.setEq', deck: 'left', band: 'high', value: 1 });
    expect(state.channels.left.eq).toEqual([0, 0, 0]);
  });
});

describe('Mixer command validation', () => {
  it('accepts valid commands', () => {
    expect(check({ type: 'mixer.setFader', deck: 'left', position: 0.3 })).toBeNull();
    expect(check({ type: 'mixer.setEq', deck: 'right', band: 'highMid', value: -1 })).toBeNull();
    expect(check({ type: 'mixer.setCrossfaderCurve', curve: 'cut' })).toBeNull();
    expect(check({ type: 'mixer.setMasterLevel', level: 0 })).toBeNull();
  });

  it.each([
    [{ type: 'mixer.setFader', deck: 'left', position: 1.5 }, 'position must be between 0 and 1'],
    [{ type: 'mixer.setFader', deck: 'middle', position: 0.5 }, 'deck must be "left" or "right"'],
    [{ type: 'mixer.setTrim', deck: 'left', value: Number.NaN }, 'value must be between -1 and 1'],
    [{ type: 'mixer.setEq', deck: 'left', band: 'bass', value: 0 }, 'band must be'],
    [{ type: 'mixer.setFilter', deck: 'right', value: -2 }, 'value must be between -1 and 1'],
    [{ type: 'mixer.setCrossfader', position: '0' }, 'position must be between -1 and 1'],
    [{ type: 'mixer.setCrossfaderCurve', curve: 'scratch' }, 'curve must be "blend" or "cut"'],
    [{ type: 'mixer.setMasterLevel', level: -0.1 }, 'level must be between 0 and 1'],
  ])('rejects %o', (command, reason) => {
    expect(check(command)).toContain(reason);
  });
});

describe('master ceiling', () => {
  it('never lets a sample reach full scale and leaves quieter audio untouched', () => {
    const curve = ceilingCurve();
    expect(Math.max(...curve.map(Math.abs))).toBeLessThan(1);
    const middle = (curve.length - 1) / 2;
    expect(curve[middle]).toBe(0);
    // An input of 0.5 sits a quarter of the way from the centre to the end.
    expect(curve[middle + middle / 2]).toBeCloseTo(0.5, 6);
  });
});

describe('limiter makeup gain', () => {
  it('matches the Web Audio compressor’s automatic makeup gain', () => {
    // -3 dB threshold at 20:1 leaves full scale at -2.85 dB, so the compressor adds 2.85 × 0.6 dB.
    expect(limiterMakeupDb(-3, 20)).toBeCloseTo(1.71, 9);
    expect(limiterMakeupDb(0, 20)).toBeCloseTo(0, 9);
  });
});

describe('filter cutoff glide', () => {
  const glide = { from: 80, to: 20_480, start: 1, end: 1.03 };

  it('holds before it starts and lands on its target', () => {
    expect(glideValue(glide, 0.5)).toBe(80);
    expect(glideValue(glide, 1.03)).toBe(20_480);
    expect(glideValue(glide, 2)).toBe(20_480);
  });

  it('moves evenly in octaves, never leaping', () => {
    // 80 Hz to 20,480 Hz is 8 octaves: halfway through is 4 octaves up.
    expect(glideValue(glide, 1.015)).toBeCloseTo(80 * 16, 6);
    // Even across all 8 octaves, it moves less than an octave in any 128-sample block at 48 kHz.
    const block = 128 / 48_000;
    for (let time = 1; time < 1.03; time += block) {
      expect(glideValue(glide, time + block) / glideValue(glide, time)).toBeLessThan(2);
    }
  });
});
