import { describe, expect, it } from 'vitest';
import { readReport, shareOut, timingKey } from './e2e-shard.ts';

const line = (title: string) => `[chromium] › booth.spec.ts:1:3 › ${title}`;

describe('sharing the browser tests out between CI shards', () => {
  const timings = { 'booth.spec.ts › long': 30, 'booth.spec.ts › middling': 20, 'booth.spec.ts › short': 10 };

  it('knows a test by its file and titles, whatever the browser or line', () => {
    expect(timingKey('  [webkit (dev tools)] › mixer.devtools.spec.ts:68:3 › Mixer › both Decks blend')).toBe('mixer.devtools.spec.ts › Mixer › both Decks blend');
  });

  it('gives each shard about as long to run', () => {
    expect(shareOut([line('short'), line('middling'), line('long')], timings, 2)).toEqual([[line('long')], [line('middling'), line('short')]]);
  });

  it('puts every test in exactly one shard, timed or not', () => {
    const tests = ['long', 'new', 'short', 'middling', 'newer', 'newest'].map(line);
    const shards = shareOut(tests, timings, 4);
    expect(shards).toHaveLength(4);
    expect(shards.flat().toSorted()).toEqual(tests.toSorted());
    expect(shareOut(tests.toReversed(), timings, 4)).toEqual(shards);
  });

  it('reads how long the passing run of each test took', () => {
    const report = {
      suites: [
        {
          title: 'booth.spec.ts',
          suites: [
            {
              title: '3D Booth',
              specs: [
                { title: 'zooms', tests: [{ results: [{ duration: 60_000, status: 'timedOut' }, { duration: 2_500, status: 'passed' }] }] },
                { title: 'fails', tests: [{ results: [{ duration: 1_000, status: 'failed' }] }] },
              ],
            },
          ],
        },
      ],
    };
    expect(readReport(report)).toEqual([['booth.spec.ts › 3D Booth › zooms', 2.5]]);
  });
});
