import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine.ts';
import { DRY_ROOM, roomGains, roomImpulse, sameRoomShape, validateRoomSettings, type RoomSettings } from '../src/mixer/room.ts';
import { applyMixerCommand, createMixerState, mixerParams, mixerSnapshot, validateMixerCommand } from '../src/mixer/state.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, startTestEngine } from './helpers.ts';

/**
 * The Venue's room effect (#63, ADR-0035): pure impulse-response maths, and
 * the engine passing the Venue's room to the audio graph without touching the
 * master bus or the cue.
 */
const SAMPLE_RATE = 48_000;
const CLUB: RoomSettings = { reverb: 0.22, decaySeconds: 1.4, preDelaySeconds: 0.018, damping: 0.6 };

const energy = (samples: Float32Array, from = 0, to = samples.length) => {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += samples[i]! * samples[i]!;
  return sum;
};

describe('room impulse response', () => {
  it('is silent for the pre-delay, then starts', () => {
    const [left, right] = roomImpulse(CLUB, SAMPLE_RATE);
    const preDelay = Math.round(CLUB.preDelaySeconds * SAMPLE_RATE);
    expect(left.length).toBe(preDelay + Math.round(CLUB.decaySeconds * SAMPLE_RATE));
    expect(right.length).toBe(left.length);
    expect(energy(left, 0, preDelay)).toBe(0);
    expect(energy(left, preDelay, preDelay + 2400)).toBeGreaterThan(0);
  });

  it('falls by about 60 dB over the decay time', () => {
    const [left] = roomImpulse(CLUB, SAMPLE_RATE);
    const start = Math.round(CLUB.preDelaySeconds * SAMPLE_RATE) + 4800;
    const window = 2400;
    const early = energy(left, start, start + window);
    const late = energy(left, left.length - window, left.length);
    // RMS ratio in dB between 0.1 s in and the very end.
    const drop = 10 * Math.log10(early / late);
    expect(drop).toBeGreaterThan(40);
    expect(drop).toBeLessThan(75);
  });

  it('is normalised to unit energy per ear and differs between the ears', () => {
    const [left, right] = roomImpulse(CLUB, SAMPLE_RATE);
    expect((energy(left) + energy(right)) / 2).toBeCloseTo(1, 6);
    let correlation = 0;
    for (let i = 0; i < left.length; i += 1) correlation += left[i]! * right[i]!;
    expect(Math.abs(correlation) / Math.sqrt(energy(left) * energy(right))).toBeLessThan(0.5);
  });

  it('is the same every time for the same room', () => {
    expect(roomImpulse(CLUB, SAMPLE_RATE)[0]).toEqual(roomImpulse(CLUB, SAMPLE_RATE)[0]);
    expect(sameRoomShape(CLUB, { ...CLUB })).toBe(true);
    expect(sameRoomShape(CLUB, { ...CLUB, damping: 0.1 })).toBe(false);
  });

  it('loses its highs faster with more damping', () => {
    /** The tail's sample-to-sample differences against its energy: a rough measure of how bright it is. */
    const brightness = (samples: Float32Array) => {
      const from = Math.round((CLUB.preDelaySeconds + 0.1) * SAMPLE_RATE);
      let sum = 0;
      for (let i = from + 1; i < samples.length; i += 1) sum += (samples[i]! - samples[i - 1]!) ** 2;
      return sum / energy(samples, from);
    };
    const bright = roomImpulse({ ...CLUB, damping: 0 }, SAMPLE_RATE)[0];
    const dull = roomImpulse({ ...CLUB, damping: 1 }, SAMPLE_RATE)[0];
    expect(brightness(dull)).toBeLessThan(brightness(bright) / 2);
  });
});

describe('room settings', () => {
  it('keeps the dry and wet power at 1', () => {
    for (const reverb of [0, 0.2, 0.5, 1]) {
      const { dry, wet } = roomGains(reverb);
      expect(dry * dry + wet * wet).toBeCloseTo(1, 9);
    }
    expect(roomGains(0)).toEqual({ dry: 1, wet: 0 });
  });

  it('validates settings from a Venue configuration', () => {
    expect(validateRoomSettings(CLUB)).toBeNull();
    expect(validateRoomSettings(null)).toBe('room must be an object');
    expect(validateRoomSettings({ ...CLUB, reverb: 2 })).toBe('room.reverb must be between 0 and 1');
    expect(validateRoomSettings({ ...CLUB, decaySeconds: 20 })).toBe('room.decaySeconds must be between 0.1 and 8');
    expect(validateRoomSettings({ ...CLUB, preDelaySeconds: -1 })).toBe('room.preDelaySeconds must be between 0 and 0.25');
    expect(validateRoomSettings({ ...CLUB, damping: Number.NaN })).toBe('room.damping must be between 0 and 1');
    expect(validateMixerCommand({ type: 'mixer.setRoom', room: { ...CLUB, reverb: -1 } })).toBe('room.reverb must be between 0 and 1');
  });

  it('starts dry, with no impulse response to build', () => {
    const state = createMixerState();
    expect(mixerSnapshot(state).room).toEqual(DRY_ROOM);
    expect(mixerParams(state, SAMPLE_RATE).room).toEqual({ dryGain: 1, wetGain: 0, shape: null });
  });

  it('changes only the room, never the master bus or the cue', () => {
    const state = createMixerState();
    const result = applyMixerCommand(state, { type: 'mixer.setRoom', room: CLUB });
    if ('reason' in result) throw new Error(result.reason);
    const before = mixerParams(state, SAMPLE_RATE);
    const after = mixerParams(result.state, SAMPLE_RATE);
    expect(after.room).toEqual({ dryGain: roomGains(CLUB.reverb).dry, wetGain: CLUB.reverb, shape: { decaySeconds: 1.4, preDelaySeconds: 0.018, damping: 0.6 } });
    const { room: _before, ...beforeRest } = before;
    const { room: _after, ...afterRest } = after;
    expect(afterRest).toEqual(beforeRest);
    // Audible Gain, which the game reads, doesn't change.
    expect(mixerSnapshot(result.state).channels).toEqual(mixerSnapshot(state).channels);
  });
});

describe('the engine and the room', () => {
  it('passes the Venue room to the audio graph, before or after the night starts', async () => {
    const backend = createFakeBackend({ decode: decodeWavBytes, sampleRate: SAMPLE_RATE });
    const engine = createEngine({ backend });
    engine.send({ type: 'mixer.setRoom', room: CLUB });
    expect(engine.getSnapshot().mixer.room).toEqual(CLUB);
    engine.send({ type: 'engine.start' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(backend.mixerParams?.room.wetGain).toBe(CLUB.reverb);

    const started = await startTestEngine();
    started.engine.send({ type: 'mixer.setRoom', room: { ...CLUB, reverb: 0 } });
    expect(started.backend.mixerParams?.room).toEqual({ dryGain: 1, wetGain: 0, shape: null });
  });

  it('rejects a bad room with a reason', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const events: unknown[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'mixer.setRoom', room: { ...CLUB, decaySeconds: 0 } });
    expect(events).toEqual([{ type: 'CommandRejected', command: 'mixer.setRoom', reason: 'room.decaySeconds must be between 0.1 and 8' }]);
  });
});
