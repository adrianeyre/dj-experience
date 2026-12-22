/**
 * Renders a bundled Track from its spec into stereo samples at `SAMPLE_RATE`.
 */
import { arrange } from './arrange.ts';
import { createComposition } from './compose.ts';
import type { Bus } from './dsp.ts';
import { mixdown } from './mixdown.ts';
import type { TrackSpec } from './specs.ts';

export function renderTrack(spec: TrackSpec): Bus {
  const composition = createComposition({ bpm: spec.bpm, key: spec.key, seed: spec.seed, sections: spec.sections, tailSeconds: 1 });
  arrange(composition, spec.style);
  return mixdown(composition, spec.mix);
}
