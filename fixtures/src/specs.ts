import type { FixtureSpec } from './synth.ts';

const SAMPLE_RATE = 22050;
const base = { sampleRate: SAMPLE_RATE, beatsPerBar: 4, tailSeconds: 0.75 } as const;

const constant = (bpm: number, firstDownbeatSeconds: number, lengthBeats = 32): FixtureSpec => ({
  ...base,
  name: `constant-${bpm}`,
  description: `Kick on every beat at a constant ${bpm} BPM; the first downbeat is at ${firstDownbeatSeconds} s.`,
  tempo: { kind: 'constant', bpm },
  firstDownbeatSeconds,
  lengthBeats,
});

/** Every committed fixture. Change these and run `pnpm fixtures:generate`. */
export const FIXTURE_SPECS: readonly FixtureSpec[] = [
  constant(120, 0.25),
  constant(124, 0.5),
  constant(128, 0.1),
  constant(140, 0.37),
  constant(174, 0.73, 48),
  {
    ...base,
    name: 'drift-120-to-126',
    description: 'Kick on every beat, with the tempo drifting linearly from 120 BPM to 126 BPM.',
    tempo: { kind: 'drift', startBpm: 120, endBpm: 126 },
    firstDownbeatSeconds: 0.2,
    lengthBeats: 64,
  },
  {
    ...base,
    name: 'swing-124',
    description: 'Kick on every beat at 124 BPM with a hi-hat on each offbeat, swung to two thirds of the beat.',
    tempo: { kind: 'constant', bpm: 124 },
    firstDownbeatSeconds: 0.31,
    lengthBeats: 32,
    swing: 2 / 3,
  },
  {
    ...base,
    name: 'drop-128',
    description:
      'At 128 BPM: 4 bars of kicks, a quiet 4-bar breakdown of soft clicks, then a Drop into 8 loud bars of kicks with offbeat bass.',
    tempo: { kind: 'constant', bpm: 128 },
    firstDownbeatSeconds: 0.42,
    lengthBeats: 64,
    sections: [
      { kind: 'main', fromBeat: 0, toBeat: 16 },
      { kind: 'breakdown', fromBeat: 16, toBeat: 32 },
      { kind: 'drop', fromBeat: 32, toBeat: 64 },
    ],
  },
];
