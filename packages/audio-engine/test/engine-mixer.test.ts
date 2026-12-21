import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine.ts';
import type { EngineEvent } from '../src/protocol.ts';
import { createFakeBackend } from '../src/testing/fake-backend.ts';
import { decodeWavBytes, loadFixtureOnto, SAMPLE_RATE, settle, startTestEngine } from './helpers.ts';

describe('the Mixer through the command API', () => {
  it('fails typechecking for bad Mixer commands', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    const typeOnly = () => {
      // @ts-expect-error: no such EQ band
      engine.send({ type: 'mixer.setEq', deck: 'left', band: 'bass', value: 0 });
      // @ts-expect-error: the crossfader belongs to no Deck and has a position
      engine.send({ type: 'mixer.setCrossfader', value: 0 });
      // @ts-expect-error: no such curve
      engine.send({ type: 'mixer.setCrossfaderCurve', curve: 'scratch' });
    };
    expect(typeOnly).toBeTypeOf('function');
  });

  it('has a Mixer in the snapshot from the start, with both Channels open', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: decodeWavBytes }) });
    expect(engine.getSnapshot().mixer).toEqual({
      eqBands: ['low', 'mid', 'high'],
      channels: {
        left: { fader: 1, trim: 0, eq: [0, 0, 0], filter: 0, audibleGain: expect.closeTo(Math.SQRT1_2, 9), cue: false },
        right: { fader: 1, trim: 0, eq: [0, 0, 0], filter: 0, audibleGain: expect.closeTo(Math.SQRT1_2, 9), cue: false },
      },
      crossfader: { position: 0, curve: 'blend', shape: null },
      effects: { type: 'echo', beats: 0.75, target: 'master', level: 0.5, on: false, available: true },
      master: { level: 1 },
      headphones: { cueMix: 0, splitCue: false },
      room: { reverb: 0, decaySeconds: 1, preDelaySeconds: 0, damping: 0.5 },
      levels: { left: 0, right: 0, master: 0 },
    });
  });

  it('accepts Mixer moves before the night starts and builds the Mixer with them when it does', async () => {
    const backend = createFakeBackend({ decode: decodeWavBytes, sampleRate: SAMPLE_RATE });
    const engine = createEngine({ backend });
    const events: EngineEvent[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'mixer.setFader', deck: 'right', position: 0 });
    expect(events).toEqual([]);
    expect(engine.getSnapshot().mixer.channels.right.audibleGain).toBe(0);
    expect(backend.mixerParams).toBeNull();

    engine.send({ type: 'engine.start' });
    await settle();
    expect(backend.mixerEqBands).toBe(3);
    expect(backend.mixerParams?.channels.right.faderGain).toBe(0);
    expect(backend.mixerParams?.channels.left.faderGain).toBe(1);
  });

  it('passes every control on to the audio graph', async () => {
    const { engine, backend } = await startTestEngine();
    engine.send({ type: 'mixer.setTrim', deck: 'left', value: 1 });
    engine.send({ type: 'mixer.setEq', deck: 'left', band: 'low', value: -1 });
    engine.send({ type: 'mixer.setFilter', deck: 'right', value: -1 });
    engine.send({ type: 'mixer.setCrossfaderCurve', curve: 'cut' });
    engine.send({ type: 'mixer.setCrossfader', position: 0.5 });
    engine.send({ type: 'mixer.setMasterLevel', level: 0.5 });
    const params = backend.mixerParams!;
    expect(params.channels.left.trimGain).toBeCloseTo(10 ** (12 / 20), 9);
    expect(params.channels.left.bandGains).toEqual([0, 1, 1]);
    expect(params.channels.right.lowpassHz).toBeCloseTo(80, 6);
    expect(params.channels.left.crossfaderGain).toBe(1);
    expect(params.channels.right.crossfaderGain).toBe(1);
    expect(params.masterGain).toBe(0.25);
  });

  it('rejects bad values with a reason and leaves the Mixer alone', async () => {
    const { engine, events } = await startTestEngine();
    const before = engine.getSnapshot().mixer;
    engine.send({ type: 'mixer.setFader', deck: 'left', position: 2 });
    engine.send(JSON.parse('{"type":"mixer.setCrossfaderCurve","curve":"scratch"}'));
    expect(events.filter((event) => event.type === 'CommandRejected')).toEqual([
      { type: 'CommandRejected', command: 'mixer.setFader', reason: 'position must be between 0 and 1' },
      { type: 'CommandRejected', command: 'mixer.setCrossfaderCurve', reason: 'curve must be "blend" or "cut"' },
    ]);
    expect(engine.getSnapshot().mixer).toEqual(before);
  });

  it('supports a 4-band EQ by configuration and rejects bands the Mixer lacks', async () => {
    const backend = createFakeBackend({ decode: decodeWavBytes });
    const engine = createEngine({ backend, mixer: { eqBands: 4 } });
    const events: EngineEvent[] = [];
    engine.subscribe((event) => events.push(event));
    engine.send({ type: 'engine.start' });
    await settle();
    expect(backend.mixerEqBands).toBe(4);
    expect(engine.getSnapshot().mixer.eqBands).toEqual(['low', 'lowMid', 'highMid', 'high']);

    engine.send({ type: 'mixer.setEq', deck: 'left', band: 'highMid', value: -1 });
    expect(engine.getSnapshot().mixer.channels.left.eq).toEqual([0, 0, -1, 0]);
    expect(backend.mixerParams?.channels.left.bandGains).toEqual([1, 1, 0, 1]);

    engine.send({ type: 'mixer.setEq', deck: 'left', band: 'mid', value: -1 });
    expect(events.at(-1)).toEqual({ type: 'CommandRejected', command: 'mixer.setEq', reason: expect.stringContaining('no "mid" band') });
  });

  it('shows the Mixer meters in the snapshot', async () => {
    const { engine, backend } = await startTestEngine();
    backend.setLevels({ left: 0.5, right: 0.25, master: 0.6 });
    backend.advance(0.01);
    expect(engine.getSnapshot().mixer.levels).toEqual({ left: 0.5, right: 0.25, master: 0.6 });
  });

  it('blends both playing Decks: the crossfader and faders set each one’s Audible Gain on the master', async () => {
    const test = await startTestEngine();
    const { engine } = test;
    await loadFixtureOnto(test, 'left', 'constant-124');
    await loadFixtureOnto(test, 'right', 'constant-128');
    engine.send({ type: 'deck.play', deck: 'left' });
    engine.send({ type: 'deck.play', deck: 'right' });
    test.backend.advance(0.1);
    const gains = () => {
      const { left, right } = engine.getSnapshot().mixer.channels;
      return [left.audibleGain, right.audibleGain];
    };

    // Both Decks are heard on the master: a Transition.
    engine.send({ type: 'mixer.setCrossfader', position: 0 });
    expect(gains()[0]).toBeGreaterThan(0.5);
    expect(gains()[1]).toBeGreaterThan(0.5);

    // Sweeping the crossfader hands the master over from left to right.
    engine.send({ type: 'mixer.setCrossfader', position: -1 });
    expect(gains()).toEqual([1, 0]);
    engine.send({ type: 'mixer.setCrossfader', position: 1 });
    expect(gains()).toEqual([0, 1]);

    // With the crossfader centred, the channel faders do the same job.
    engine.send({ type: 'mixer.setCrossfader', position: 0 });
    engine.send({ type: 'mixer.setFader', deck: 'right', position: 0 });
    expect(gains()[1]).toBe(0);
    engine.send({ type: 'mixer.setFader', deck: 'right', position: 1 });
    engine.send({ type: 'mixer.setFader', deck: 'left', position: 0.5 });
    expect(gains()[0]).toBeCloseTo(0.25 * Math.SQRT1_2, 9);
    expect(engine.getSnapshot().decks.left.playing).toBe(true);
    expect(engine.getSnapshot().decks.right.playing).toBe(true);
  });
});
