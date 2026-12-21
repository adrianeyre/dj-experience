import { describe, expect, it } from 'vitest';
import { loadFixture } from '#fixtures';
import { clampCrowdEnergy, trackedDecks } from '../src/index.ts';

describe('game', () => {
  it('keeps Crowd Energy between 0 and 100', () => {
    expect(clampCrowdEnergy(-5)).toBe(0);
    expect(clampCrowdEnergy(42)).toBe(42);
    expect(clampCrowdEnergy(120)).toBe(100);
  });

  it('tracks both Decks from the audio engine', () => {
    expect(trackedDecks()).toEqual(['left', 'right']);
  });

  it('can read the synthetic audio fixture ground truth', async () => {
    const fixture = await loadFixture('drop-128');
    expect(fixture.truth.drops).toHaveLength(1);
  });
});
