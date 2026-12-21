import { describe, expect, it } from 'vitest';
import { readOutputLatency } from '../src/web-audio-backend.ts';

describe('the output latency', () => {
  it('is what the browser reports', () => {
    expect(readOutputLatency({ outputLatency: 0.03 }, { firefox: false, platform: 'Linux x86_64' })).toBe(0.03);
    expect(readOutputLatency({ outputLatency: 0.03 }, { firefox: true, platform: 'MacIntel' })).toBe(0.03);
  });

  it('is never read in Firefox on Linux, where reading it can freeze the page', () => {
    let reads = 0;
    const context = {
      get outputLatency() {
        reads += 1;
        return 0.03;
      },
    };
    expect(readOutputLatency(context, { firefox: true, platform: 'Linux x86_64' })).toBe(0);
    expect(reads).toBe(0);
  });
});
