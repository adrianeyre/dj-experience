/**
 * The Crowd Energy graph on the Set Summary (#78): pure, so it's unit-tested.
 * A long Set has thousands of samples, more than the graph has pixels, so they
 * are thinned to at most `maxPoints`, keeping the first and the last.
 */
import { CROWD_ENERGY_MAX, type EnergySample } from '@dj-experience/game';

export const GRAPH_WIDTH = 300;
export const GRAPH_HEIGHT = 100;
const MAX_POINTS = 300;

/** Evenly spaced samples, at most `maxPoints` of them, always including the first and last. */
export function thinSamples(samples: readonly EnergySample[], maxPoints = MAX_POINTS): EnergySample[] {
  if (samples.length <= maxPoints) return [...samples];
  const step = (samples.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, index) => samples[Math.round(index * step)]!);
}

/** The SVG polyline points for the samples: time across, Crowd Energy up. */
export function energyGraphPoints(samples: readonly EnergySample[], width = GRAPH_WIDTH, height = GRAPH_HEIGHT): string {
  const thinned = thinSamples(samples);
  if (thinned.length === 0) return '';
  const start = thinned[0]!.seconds;
  const span = thinned.at(-1)!.seconds - start;
  const x = (seconds: number) => (span > 0 ? ((seconds - start) / span) * width : thinned.length === 1 ? width : 0);
  const y = (energy: number) => height - (Math.min(CROWD_ENERGY_MAX, Math.max(0, energy)) / CROWD_ENERGY_MAX) * height;
  const points = thinned.map((sample) => `${round(x(sample.seconds))},${round(y(sample.energy))}`);
  // A single sample is drawn as a flat line across the graph.
  return thinned.length === 1 ? `0,${round(y(thinned[0]!.energy))} ${points[0]}` : points.join(' ');
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The graph in words, for screen readers: where Crowd Energy started, peaked and ended. */
export function describeEnergy(samples: readonly EnergySample[]): string {
  if (samples.length === 0) return 'No Crowd Energy recorded.';
  const values = samples.map((sample) => Math.round(sample.energy));
  const peak = Math.max(...values);
  const low = Math.min(...values);
  return `Crowd Energy started at ${values[0]}, peaked at ${peak}, fell as low as ${low} and ended at ${values.at(-1)}.`;
}
