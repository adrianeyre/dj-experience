import { describe, expect, it } from 'vitest';
import { describeEnergy, energyGraphPoints, thinSamples } from '../src/app/hud/energy-graph.ts';

const samples = (energies: number[]) => energies.map((energy, seconds) => ({ seconds, energy }));

describe('the Set Summary Crowd Energy graph', () => {
  it('draws time across and Crowd Energy up', () => {
    expect(energyGraphPoints(samples([0, 50, 100]), 300, 100)).toBe('0,100 150,50 300,0');
  });

  it('draws a single sample as a flat line, and nothing with no samples', () => {
    expect(energyGraphPoints(samples([40]), 300, 100)).toBe('0,60 300,60');
    expect(energyGraphPoints([], 300, 100)).toBe('');
  });

  it('thins a long Set to at most 300 points, keeping the first and last', () => {
    const long = samples(Array.from({ length: 3601 }, (_, i) => i % 100));
    const thinned = thinSamples(long);
    expect(thinned).toHaveLength(300);
    expect(thinned[0]).toBe(long[0]);
    expect(thinned.at(-1)).toBe(long.at(-1));
    expect(energyGraphPoints(long).split(' ')).toHaveLength(300);
  });

  it('describes the graph in words', () => {
    expect(describeEnergy(samples([50, 72.4, 31, 64]))).toBe('Crowd Energy started at 50, peaked at 72, fell as low as 31 and ended at 64.');
    expect(describeEnergy([])).toBe('No Crowd Energy recorded.');
  });
});
