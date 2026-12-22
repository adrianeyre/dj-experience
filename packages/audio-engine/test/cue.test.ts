import { describe, expect, it } from 'vitest';
import { cueMixGains, headphoneMatrix, mixHeadphones } from '../src/mixer/cue.ts';
import { applyMixerCommand, createMixerState, isMixerCommandType, mixerParams, mixerSnapshot, validateMixerCommand, type MixerCommand, type MixerState } from '../src/mixer/state.ts';
import { createEngine } from '../src/engine.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, startTestEngine } from './helpers.ts';

const SAMPLE_RATE = 48_000;

function apply(state: MixerState, command: MixerCommand): MixerState {
  const result = applyMixerCommand(state, command);
  if ('reason' in result) throw new Error(result.reason);
  return result.state;
}

/** Everything the master bus gets from the Mixer: all graph parameters except the cue path. */
const masterPath = (params: ReturnType<typeof mixerParams>) => ({
  masterGain: params.masterGain,
  channels: Object.fromEntries(Object.entries(params.channels).map(([deck, { cueSend: _cueSend, ...rest }]) => [deck, rest])),
});
const audible = (state: MixerState) => Object.values(mixerSnapshot(state).channels).map((channel) => channel.audibleGain);

const check = (command: Record<string, unknown>) => {
  const type = command['type'] as string;
  return isMixerCommandType(type) ? validateMixerCommand({ ...command, type }) : 'not a Mixer command';
};

describe('Cue Mix maths (ADR-0012)', () => {
  it('runs from cue only through an equal-power blend to master only', () => {
    expect(cueMixGains(-1)).toEqual({ cue: 1, master: 0 });
    expect(cueMixGains(1)).toEqual({ cue: 0, master: 1 });
    const centre = cueMixGains(0);
    expect(centre.cue).toBeCloseTo(Math.SQRT1_2, 12);
    expect(centre.master).toBeCloseTo(Math.SQRT1_2, 12);
    for (const knob of [-0.8, -0.3, 0.2, 0.9]) {
      const { cue, master } = cueMixGains(knob);
      expect(cue ** 2 + master ** 2).toBeCloseTo(1, 12);
    }
    expect(cueMixGains(-0.5).cue).toBeGreaterThan(cueMixGains(-0.5).master);
  });

  it('sends the master straight through when nothing is cued, whatever the knob and Split Cue say', () => {
    for (const splitCue of [false, true]) {
      const matrix = headphoneMatrix({ cueing: false, cueMix: -1, splitCue });
      expect(mixHeadphones(matrix, [0.9, -0.9], [0.25, -0.5])).toEqual([0.25, -0.5]);
    }
  });

  it('blends cue and master in stereo with the Cue Mix', () => {
    const cueOnly = headphoneMatrix({ cueing: true, cueMix: -1, splitCue: false });
    expect(mixHeadphones(cueOnly, [0.3, -0.2], [0.5, 0.5])).toEqual([0.3, -0.2]);
    const blend = mixHeadphones(headphoneMatrix({ cueing: true, cueMix: 0, splitCue: false }), [1, 0], [0, 1]);
    expect(blend[0]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(blend[1]).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it('Split Cue puts cue (mono) in the left ear and master (mono) in the right', () => {
    const split = headphoneMatrix({ cueing: true, cueMix: 1, splitCue: true });
    const [left, right] = mixHeadphones(split, [0.4, 0.2], [0.6, -0.2]);
    expect(left).toBeCloseTo(0.3, 12);
    expect(right).toBeCloseTo(0.2, 12);
    // Hard-panned sources still reach their ear.
    expect(mixHeadphones(split, [0, 1], [1, 0])).toEqual([0.5, 0.5]);
  });
});

describe('headphone cue state and commands', () => {
  it('validates the cue commands', () => {
    expect(check({ type: 'mixer.setCue', deck: 'left', enabled: true })).toBeNull();
    expect(check({ type: 'mixer.setCue', deck: 'middle', enabled: true })).toBe('deck must be "left" or "right"');
    expect(check({ type: 'mixer.setCue', deck: 'left', enabled: 'yes' })).toBe('enabled must be true or false');
    expect(check({ type: 'mixer.setCueMix', value: -1 })).toBeNull();
    expect(check({ type: 'mixer.setCueMix', value: 2 })).toBe('value must be between -1 and 1');
    expect(check({ type: 'mixer.setSplitCue', enabled: false })).toBeNull();
  });

  it('gives each Channel a cue button that sends it, before the fader, to the cue bus', () => {
    let state = apply(createMixerState(), { type: 'mixer.setCue', deck: 'right', enabled: true });
    state = apply(state, { type: 'mixer.setFader', deck: 'right', position: 0 });
    const params = mixerParams(state, SAMPLE_RATE);
    expect(params.channels.right.cueSend).toBe(1);
    expect(params.channels.left.cueSend).toBe(0);
    // A closed fader doesn't stop the Channel being heard in the headphones.
    expect(params.channels.right.faderGain).toBe(0);
    expect(mixerSnapshot(state).channels.right.cue).toBe(true);
    expect(mixerSnapshot(state).headphones).toEqual({ cueMix: 0, splitCue: false });
  });

  it('never changes what is audible on the master', () => {
    const base = apply(apply(createMixerState(), { type: 'mixer.setFader', deck: 'left', position: 0.7 }), { type: 'mixer.setCrossfader', position: 0.3 });
    let cued = apply(base, { type: 'mixer.setCue', deck: 'left', enabled: true });
    cued = apply(cued, { type: 'mixer.setCue', deck: 'right', enabled: true });
    cued = apply(cued, { type: 'mixer.setCueMix', value: -1 });
    cued = apply(cued, { type: 'mixer.setSplitCue', enabled: true });
    expect(masterPath(mixerParams(cued, SAMPLE_RATE))).toEqual(masterPath(mixerParams(base, SAMPLE_RATE)));
    expect(audible(cued)).toEqual(audible(base));
  });

  it('passes the cue settings through the engine to the audio graph', async () => {
    const { engine, backend } = await startTestEngine();
    expect(backend.mixerParams!.headphones).toEqual(headphoneMatrix({ cueing: false, cueMix: 0, splitCue: false }));
    engine.send({ type: 'mixer.setCue', deck: 'left', enabled: true });
    engine.send({ type: 'mixer.setCueMix', value: -0.5 });
    expect(backend.mixerParams!.channels.left.cueSend).toBe(1);
    expect(backend.mixerParams!.headphones).toEqual(headphoneMatrix({ cueing: true, cueMix: -0.5, splitCue: false }));
    engine.send({ type: 'mixer.setSplitCue', enabled: true });
    expect(backend.mixerParams!.headphones).toEqual(headphoneMatrix({ cueing: true, cueMix: -0.5, splitCue: true }));
    expect(engine.getSnapshot().mixer.headphones).toEqual({ cueMix: -0.5, splitCue: true });
  });

  it('rejects bad cue commands with a reason', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const events: unknown[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'mixer.setCueMix', value: 3 });
    expect(events).toEqual([{ type: 'CommandRejected', command: 'mixer.setCueMix', reason: 'value must be between -1 and 1' }]);
  });
});
