import { describe, expect, it } from 'vitest';
import { parseCustomArgs } from '../src/custom.ts';
import { renderFixture } from '../src/synth.ts';

describe('custom fixture options', () => {
  it('returns null without --bpm, so the committed set is generated', () => {
    expect(parseCustomArgs([])).toBeNull();
    expect(parseCustomArgs(['--check'])).toBeNull();
  });

  it('renders a fixture at a given BPM, first-downbeat offset and length', () => {
    const request = parseCustomArgs(['--bpm', '132', '--offset', '0.4', '--beats', '16', '--out', '/tmp/x'])!;
    expect(request.outDir).toBe('/tmp/x');
    expect(request.spec.name).toBe('custom-132');
    const { truth } = renderFixture(request.spec);
    expect(truth.bpm).toBe(132);
    expect(truth.firstDownbeatSeconds).toBe(0.4);
    expect(truth.beatTimes).toHaveLength(16);
    expect(truth.beatTimes[1]! - truth.beatTimes[0]!).toBeCloseTo(60 / 132, 9);
  });

  it('supports drift and swing variants', () => {
    const drift = parseCustomArgs(['--bpm', '120', '--end-bpm', '130'])!;
    expect(drift.spec.tempo).toEqual({ kind: 'drift', startBpm: 120, endBpm: 130 });
    const swing = parseCustomArgs(['--bpm', '100', '--swing', '0.6', '--name', 'my-swing'])!;
    expect(swing.spec.swing).toBe(0.6);
    expect(renderFixture(swing.spec).truth.offbeatTimes.length).toBe(31);
    expect(swing.spec.name).toBe('my-swing');
  });

  it.each([
    [['--bpm', 'fast']],
    [['--bpm', '0']],
    [['--bpm', '120', '--beats', '1']],
    [['--bpm', '120', '--swing', '0.95']],
  ])('rejects invalid options %j', (argv) => {
    expect(() => parseCustomArgs(argv)).toThrow();
  });
});
