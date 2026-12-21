import { describe, expect, it } from 'vitest';
import {
  echoRepeatGain,
  effectBeatSeconds,
  effectParams,
  DEFAULT_EFFECTS,
  EFFECT_TYPES,
  FALLBACK_EFFECT_BPM,
  MAX_ECHO_SECONDS,
  REVERB_DECAY_RANGE,
  reverbDecaySeconds,
  SWEEP_HIGH_HZ,
  SWEEP_LOW_HZ,
  sweepCutoffHz,
} from '../src/mixer/effects.ts';
import { crossfaderFadeWidth, crossfaderGains, CRISP_CUT_FADE, shapedCrossfaderGains } from '../src/mixer/levels.ts';
import { applyMixerCommand, createMixerState, mixerParams, mixerSnapshot, type MixerCommand, type MixerState } from '../src/mixer/state.ts';
import { validateCommand } from '../src/protocol.ts';
import { loadFixtureOnto, SAMPLE_RATE, startTestEngine } from './helpers.ts';

function apply(state: MixerState, command: MixerCommand): MixerState {
  const result = applyMixerCommand(state, command);
  if ('reason' in result) throw new Error(result.reason);
  return result.state;
}

describe('the battle Mixer Model’s curve-shape knob', () => {
  it('is exactly the smooth blend curve at 0', () => {
    for (const position of [-1, -0.6, -0.1, 0, 0.3, 0.9, 1]) {
      const shaped = shapedCrossfaderGains(position, 0);
      const blend = crossfaderGains(position, 'blend');
      expect(shaped.left).toBeCloseTo(blend.left, 12);
      expect(shaped.right).toBeCloseTo(blend.right, 12);
    }
  });

  it('cuts in crisply at 1: both Channels at full level until the last 1.2% of travel', () => {
    expect(crossfaderFadeWidth(1)).toBeCloseTo(CRISP_CUT_FADE, 12);
    expect(shapedCrossfaderGains(0, 1)).toEqual({ left: 1, right: 1 });
    // 1% of the travel (0.02 of the -1..1 position) from fully left: the right Channel is cutting in.
    const nearLeft = shapedCrossfaderGains(-1 + 0.02, 1);
    expect(nearLeft.left).toBe(1);
    expect(nearLeft.right).toBeGreaterThan(0.9);
    expect(shapedCrossfaderGains(-1 + 0.03, 1).right).toBe(1);
    expect(shapedCrossfaderGains(-1, 1)).toEqual({ left: 1, right: 0 });
    expect(shapedCrossfaderGains(1, 1)).toEqual({ left: 0, right: 1 });
  });

  it('narrows the fade evenly in between', () => {
    const widths = [0, 0.25, 0.5, 0.75, 1].map(crossfaderFadeWidth);
    for (let i = 1; i < widths.length; i += 1) expect(widths[i]! / widths[i - 1]!).toBeCloseTo(widths[1]! / widths[0]!, 10);
  });

  it('takes over from the named curve until a named curve is picked again', () => {
    let state = apply(createMixerState(), { type: 'mixer.setCrossfaderShape', shape: 0.8 });
    state = apply(state, { type: 'mixer.setCrossfader', position: 0.97 });
    expect(mixerSnapshot(state).crossfader).toEqual({ position: 0.97, curve: 'cut', shape: 0.8 });
    expect(mixerParams(state, SAMPLE_RATE).channels.left.crossfaderGain).toBeCloseTo(shapedCrossfaderGains(0.97, 0.8).left, 12);
    state = apply(state, { type: 'mixer.setCrossfaderCurve', curve: 'blend' });
    expect(mixerSnapshot(state).crossfader.shape).toBeNull();
  });
});

describe('Mixer Model capabilities', () => {
  it('switches the EQ between 3 and 4 bands, starting flat', () => {
    let state = apply(createMixerState(3), { type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 });
    state = apply(state, { type: 'mixer.setCapabilities', capabilities: { eqBands: 4, effects: true } });
    expect(mixerSnapshot(state).eqBands).toEqual(['low', 'lowMid', 'highMid', 'high']);
    expect(state.channels.left.eq).toEqual([0, 0, 0, 0]);
    expect(mixerParams(state, SAMPLE_RATE).eqBands).toBe(4);
    state = apply(state, { type: 'mixer.setEq', deck: 'left', band: 'highMid', value: 0.5 });
    // The same EQ again keeps the knobs where they are.
    state = apply(state, { type: 'mixer.setCapabilities', capabilities: { eqBands: 4, effects: false } });
    expect(state.channels.left.eq).toEqual([0, 0, 0.5, 0]);
  });

  it('refuses effects on a Mixer Model without an effects section, and turns a running effect off', () => {
    let state = apply(createMixerState(), { type: 'mixer.setEffectOn', enabled: true });
    state = apply(state, { type: 'mixer.setCapabilities', capabilities: { eqBands: 3, effects: false } });
    expect(mixerSnapshot(state).effects).toMatchObject({ on: false, available: false });
    expect(applyMixerCommand(state, { type: 'mixer.setEffectOn', enabled: true })).toEqual({ reason: 'This Mixer Model has no effects section' });
    expect(mixerParams(state, SAMPLE_RATE).effects.sends).toEqual({ left: 0, right: 0, master: 0 });
  });

  it('validates the new Mixer commands', () => {
    expect(validateCommand({ type: 'mixer.setCrossfaderShape', shape: 2 })).toEqual({ ok: false, reason: 'shape must be between 0 and 1' });
    expect(validateCommand({ type: 'mixer.setCapabilities', capabilities: { eqBands: 5, effects: true } })).toEqual({ ok: false, reason: 'capabilities.eqBands must be 3 or 4' });
    expect(validateCommand({ type: 'mixer.setEffect', effect: 'phaser' })).toEqual({ ok: false, reason: 'effect must be "echo", "reverb", "flanger" or "sweep"' });
    expect(validateCommand({ type: 'mixer.setEffectBeats', beats: 3 })).toMatchObject({ ok: false });
    expect(validateCommand({ type: 'mixer.setEffectTarget', target: 'mic' })).toMatchObject({ ok: false });
    expect(validateCommand({ type: 'mixer.setEffectLevel', level: 0.4 })).toMatchObject({ ok: true });
  });
});

describe('the effects section', () => {
  it('sends only the target to the effect, and only while it is on', () => {
    expect(effectParams(DEFAULT_EFFECTS, 120).sends).toEqual({ left: 0, right: 0, master: 0 });
    expect(effectParams({ ...DEFAULT_EFFECTS, on: true, target: 'right' }, 120).sends).toEqual({ left: 0, right: 1, master: 0 });
    expect(effectParams({ ...DEFAULT_EFFECTS, on: true }, 120, false).sends).toEqual({ left: 0, right: 0, master: 0 });
  });

  it('spaces echoes by the beat at the tempo, falling back to 120 BPM', () => {
    expect(effectParams({ ...DEFAULT_EFFECTS, beats: 0.75 }, 128).echo.delaySeconds).toBeCloseTo(0.75 * (60 / 128), 12);
    expect(effectParams({ ...DEFAULT_EFFECTS, beats: 1 }, null).echo.delaySeconds).toBeCloseTo(60 / FALLBACK_EFFECT_BPM, 12);
    expect(effectBeatSeconds(Number.NaN)).toBe(0.5);
    expect(effectParams({ ...DEFAULT_EFFECTS, beats: 16 }, 60).echo.delaySeconds).toBe(MAX_ECHO_SECONDS);
  });

  it('lets echoes die away: each repeat quieter than the last, and longer tails at higher levels', () => {
    const low = effectParams({ ...DEFAULT_EFFECTS, level: 0.2 }, 120).echo;
    const high = effectParams({ ...DEFAULT_EFFECTS, level: 1 }, 120).echo;
    expect(high.feedback).toBeLessThan(1);
    expect(high.feedback).toBeGreaterThan(low.feedback);
    for (let n = 2; n < 10; n += 1) expect(echoRepeatGain(high, n)).toBeLessThan(echoRepeatGain(high, n - 1));
  });

  it('sweeps the flanger once every so many beats, and keeps only the chosen effect wet', () => {
    const flanger = effectParams({ ...DEFAULT_EFFECTS, type: 'flanger', beats: 8, level: 0.6 }, 120);
    expect(flanger.flanger.lfoHz).toBeCloseTo(1 / 4, 12);
    expect(flanger.flanger.wet).toBe(0.6);
    expect(flanger.echo.wet).toBe(0);
    expect(flanger.flanger.delaySeconds - flanger.flanger.depthSeconds).toBeGreaterThan(0);
  });

  it('decays the reverb over the beat length at the tempo, in eighth-of-an-octave steps', () => {
    // 4 beats at 120 BPM: 2 seconds, exactly a step.
    expect(effectParams({ ...DEFAULT_EFFECTS, type: 'reverb', beats: 4 }, 120).reverb.decaySeconds).toBeCloseTo(2, 12);
    // 2 beats at 128 BPM is 0.9375 s; the step nearest it is within 1/16 of an octave.
    const decay = effectParams({ ...DEFAULT_EFFECTS, type: 'reverb', beats: 2 }, 128).reverb.decaySeconds;
    expect(Math.abs(Math.log2(decay / 0.9375))).toBeLessThanOrEqual(1 / 16 + 1e-12);
    // A small tempo change leaves the decay, and so the impulse response, alone.
    expect(effectParams({ ...DEFAULT_EFFECTS, type: 'reverb', beats: 4 }, 120.5).reverb.decaySeconds).toBe(2);
    expect(reverbDecaySeconds(0.01)).toBe(REVERB_DECAY_RANGE[0]);
    expect(reverbDecaySeconds(60)).toBe(REVERB_DECAY_RANGE[1]);
  });

  it('sweeps the filter once every so many beats, from its lowest to its highest cutoff', () => {
    const { sweep } = effectParams({ ...DEFAULT_EFFECTS, type: 'sweep', beats: 16, level: 0.7 }, 128);
    expect(sweep.lfoHz).toBeCloseTo(1 / (16 * (60 / 128)), 12);
    expect(sweepCutoffHz(sweep, 0.25)).toBeCloseTo(SWEEP_HIGH_HZ, 6);
    expect(sweepCutoffHz(sweep, 0.75)).toBeCloseTo(SWEEP_LOW_HZ, 6);
    expect(sweep.wet).toBe(0.7);
  });

  it('keeps every dry signal whole, except the target under the sweep filter, which it replaces by its level', () => {
    for (const type of EFFECT_TYPES.filter((effect) => effect !== 'sweep')) {
      expect(effectParams({ ...DEFAULT_EFFECTS, type, on: true, target: 'left' }, 120).dry).toEqual({ left: 1, right: 1, master: 1 });
    }
    expect(effectParams({ ...DEFAULT_EFFECTS, type: 'sweep', on: true, target: 'left', level: 0.75 }, 120).dry).toEqual({ left: 0.25, right: 1, master: 1 });
    expect(effectParams({ ...DEFAULT_EFFECTS, type: 'sweep', on: false, target: 'master', level: 0.75 }, 120).dry).toEqual({ left: 1, right: 1, master: 1 });
    expect(effectParams({ ...DEFAULT_EFFECTS, type: 'sweep', on: true, target: 'master', level: 1 }, 120, false).dry.master).toBe(1);
  });

  it('keeps only the chosen effect wet', () => {
    for (const type of EFFECT_TYPES) {
      const params = effectParams({ ...DEFAULT_EFFECTS, type, level: 0.4 }, 120);
      for (const other of EFFECT_TYPES) expect(params[other].wet).toBe(other === type ? 0.4 : 0);
    }
  });

  it('syncs to the target Deck’s BPM through the engine, and follows its tempo fader', async () => {
    const test = await startTestEngine();
    await loadFixtureOnto(test, 'left', 'constant-120');
    await test.settle();
    test.engine.send({ type: 'mixer.setEffectTarget', target: 'left' });
    test.engine.send({ type: 'mixer.setEffectBeats', beats: 1 });
    test.engine.send({ type: 'mixer.setEffectOn', enabled: true });
    expect(test.backend.mixerParams!.effects.echo.delaySeconds).toBeCloseTo(0.5, 2);
    expect(test.backend.mixerParams!.effects.sends.left).toBe(1);
    test.engine.send({ type: 'deck.setTempoRange', deck: 'left', range: 16 });
    test.engine.send({ type: 'deck.setTempo', deck: 'left', fader: 0.5 });
    expect(test.backend.mixerParams!.effects.echo.delaySeconds).toBeCloseTo(60 / (120 * 1.08), 2);
    expect(test.engine.getSnapshot().mixer.effects).toMatchObject({ on: true, target: 'left', beats: 1, available: true });
  });
});
