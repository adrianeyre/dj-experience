import { DEFAULT_UNIT_EFFECT, NO_SAMPLES, type SamplerUnitSnapshot } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { unitStateLine } from '../src/app/dev/debug-panel/sampler-unit-state.ts';

/** The Engine Debug Panel's line for a Sampler Model's unit (#180): kit, level, Step Sequencer and Sync Source. */

const EMPTY = '.'.repeat(16);
const unit = (overrides: Partial<SamplerUnitSnapshot> = {}): SamplerUnitSnapshot => ({
  kit: 'drums',
  pads: [],
  level: 0.8,
  sync: 'auto',
  bpm: 120,
  syncDeck: null,
  playing: false,
  step: null,
  steps: Array.from({ length: 16 }, () => EMPTY),
  roll: null,
  effect: DEFAULT_UNIT_EFFECT,
  samples: NO_SAMPLES,
  ...overrides,
});

describe('a Sampler unit’s state line', () => {
  it('says the kit, level, a stopped Step Sequencer and the Sync Source', () => {
    expect(unitStateLine(unit())).toBe('Drums kit, level 80%, Step Sequencer stopped (0 steps set), Sync Source Auto');
  });

  it('counts the steps set across every pad, and says which step is playing', () => {
    const steps = [`x...x...x...x...`, `....x.......x...`, ...Array.from({ length: 14 }, () => EMPTY)];
    expect(unitStateLine(unit({ kit: 'fx', level: 0.404, sync: 'right', playing: true, step: 6, steps }))).toBe(
      'FX kit, level 40%, Step Sequencer playing step 7 of 16 (6 steps set), Sync Source Right Deck',
    );
  });

  it('adds a Pad Roll, the effect when it’s on, and the own samples, only when there are any', () => {
    const samples = NO_SAMPLES.map((name, pad) => (pad === 2 || pad === 9 ? `pad${pad}.wav` : name));
    expect(unitStateLine(unit({ roll: { pad: 3, division: 32 }, effect: { type: 'pingPong', beats: 0.75, depth: 0.25, on: true }, samples }))).toBe(
      'Drums kit, level 80%, Step Sequencer stopped (0 steps set), Sync Source Auto, Pad Roll on pad 4 at 1/32, Ping Pong on (3/4 beat, depth 25%), 2 own samples',
    );
    expect(unitStateLine(unit({ effect: { type: 'trans', beats: 0.25, depth: 1, on: false } }))).not.toContain('Trans');
  });

  it('says it’s playing before its first step lands', () => {
    expect(unitStateLine(unit({ kit: 'hype', sync: 'free', playing: true }))).toContain('Step Sequencer playing (0 steps set), Sync Source Free');
  });
});
