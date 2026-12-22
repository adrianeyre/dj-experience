import { describe, expect, it } from 'vitest';
import { loadFixture } from '#fixtures';
import { beatLengthSeconds, DECK_IDS } from '../src/index.ts';

describe('audio-engine', () => {
  it('has a left and a right Deck', () => {
    expect(DECK_IDS).toEqual(['left', 'right']);
  });

  it('computes beat length from BPM', () => {
    expect(beatLengthSeconds(120)).toBe(0.5);
    expect(() => beatLengthSeconds(0)).toThrow(RangeError);
  });

  it('can read the synthetic audio fixtures', async () => {
    const fixture = await loadFixture('constant-120');
    const beatInterval = fixture.truth.beatTimes[1]! - fixture.truth.beatTimes[0]!;
    expect(beatInterval).toBeCloseTo(beatLengthSeconds(fixture.truth.bpm), 9);
    expect(fixture.samples.length).toBe(Math.round(fixture.truth.durationSeconds * fixture.sampleRate));
  });
});
