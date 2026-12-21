import { describe, expect, it } from 'vitest';
import { loadFixture } from '#fixtures';
import { PlayheadKernel, REPORTS_PER_SECOND } from '../src/playhead/kernel.ts';
import type { FromPlayhead, PlayheadReport } from '../src/playhead/messages.ts';
import { tempoRate } from '../src/dsp/rate.ts';
import { largestStep, onsets, SAMPLE_RATE, sine } from './helpers.ts';

const BLOCK = 128;

function render(kernel: PlayheadKernel, seconds: number, clock = { time: 0 }) {
  const blocks = Math.ceil((seconds * kernel.sampleRate) / BLOCK);
  const left = new Float32Array(blocks * BLOCK);
  const messages: FromPlayhead[] = [];
  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  for (let b = 0; b < blocks; b += 1) {
    messages.push(...kernel.process(out, BLOCK, clock.time));
    left.set(out[0]!, b * BLOCK);
    clock.time += BLOCK / kernel.sampleRate;
  }
  return { left, messages, reports: messages.filter((m): m is PlayheadReport => m.type === 'report') };
}

async function kernelWith(name: string) {
  const fixture = await loadFixture(name);
  const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
  kernel.handle({ type: 'load', channels: [fixture.samples], sampleRate: fixture.sampleRate });
  return { kernel, fixture };
}

describe('playhead resampling kernel', () => {
  it('plays a fixture at rate 1 with every click on its exact sample', async () => {
    const { kernel, fixture } = await kernelWith('constant-120');
    kernel.handle({ type: 'play' });
    const { left } = render(kernel, 4);
    const expected = fixture.truth.beatTimes.filter((t) => t < 3.9).map((t) => Math.round(t * SAMPLE_RATE));
    const found = onsets(left, SAMPLE_RATE);
    expect(found.length).toBe(expected.length);
    found.forEach((onset, i) => expect(Math.abs(onset - expected[i]!)).toBeLessThanOrEqual(2));
  });

  it.each([1.08, 0.92, 1.16])('plays at rate %s with clicks spaced by beat length / rate', async (rate) => {
    const { kernel, fixture } = await kernelWith('constant-128');
    kernel.handle({ type: 'setTempoRate', rate });
    kernel.handle({ type: 'play' });
    const { left } = render(kernel, 5);
    const found = onsets(left, SAMPLE_RATE);
    const expected = fixture.truth.beatTimes.map((t) => Math.round((t / rate) * SAMPLE_RATE)).filter((n) => n < left.length - 2000);
    expect(found.length).toBe(expected.length);
    found.forEach((onset, i) => expect(Math.abs(onset - expected[i]!)).toBeLessThanOrEqual(2));
  });

  it('reports about 60 times a second, and each report matches the audio it rendered', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'setTempoRate', rate: 1.1 });
    kernel.handle({ type: 'play' });
    const { reports } = render(kernel, 2);
    expect(reports.length).toBeGreaterThanOrEqual(2 * REPORTS_PER_SECOND - 2);
    expect(reports.length).toBeLessThanOrEqual(2 * REPORTS_PER_SECOND + 4);
    for (const report of reports.slice(1)) {
      expect(report.positionSeconds).toBeCloseTo(report.contextTime * 1.1, 6);
      expect(report.rate).toBeCloseTo(1.1, 9);
    }
  });

  it('pauses and resumes without moving the playhead', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'play' });
    render(kernel, 1);
    kernel.handle({ type: 'pause' });
    const paused = kernel.positionSeconds;
    const { left } = render(kernel, 0.5);
    expect(kernel.positionSeconds).toBe(paused);
    expect(largestStep(left, 400)).toBe(0);
  });

  it('sets the cue when paused, previews while held and returns to it on release', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'seek', seconds: 2 });
    kernel.handle({ type: 'cue', pressed: true });
    const { messages } = render(kernel, 0.5);
    expect(messages).toContainEqual({ type: 'cueSet', seconds: 2 });
    expect(kernel.positionSeconds).toBeGreaterThan(2.4);
    kernel.handle({ type: 'cue', pressed: false });
    render(kernel, 0.1);
    expect(kernel.positionSeconds).toBe(2);
  });

  it('returns to the cue and pauses when cue is pressed during playback', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'seek', seconds: 1 });
    kernel.handle({ type: 'cue', pressed: true });
    kernel.handle({ type: 'cue', pressed: false });
    kernel.handle({ type: 'play' });
    render(kernel, 1);
    kernel.handle({ type: 'cue', pressed: true });
    const { reports } = render(kernel, 0.2);
    expect(kernel.positionSeconds).toBe(1);
    expect(reports.at(-1)!.playing).toBe(false);
  });

  it('keeps playing past a cue preview when play is pressed while cue is held', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'cue', pressed: true });
    kernel.handle({ type: 'play' });
    kernel.handle({ type: 'cue', pressed: false });
    render(kernel, 0.5);
    expect(kernel.positionSeconds).toBeGreaterThan(0.45);
  });

  it('stops at the end of the Track', async () => {
    const { kernel, fixture } = await kernelWith('constant-120');
    kernel.handle({ type: 'seek', seconds: fixture.truth.durationSeconds - 0.1 });
    kernel.handle({ type: 'play' });
    const { messages } = render(kernel, 0.3);
    expect(messages).toContainEqual({ type: 'ended' });
    expect(kernel.positionSeconds).toBeCloseTo(fixture.truth.durationSeconds, 9);
  });

  it('declicks jumps with a short crossfade', () => {
    const kernel = new PlayheadKernel({ sampleRate: SAMPLE_RATE });
    kernel.handle({ type: 'load', channels: [sine(220, 4, SAMPLE_RATE)], sampleRate: SAMPLE_RATE });
    kernel.handle({ type: 'play' });
    render(kernel, 0.2);
    // A jump to a quarter of a cycle away would be a step of the full amplitude without the crossfade.
    kernel.handle({ type: 'seek', seconds: 1 + 1 / (4 * 220) });
    const { left } = render(kernel, 0.05);
    const smoothStep = (2 * Math.PI * 220 * 0.5) / SAMPLE_RATE;
    expect(largestStep(left)).toBeLessThan(smoothStep * 4);
  });

  it('changes rate smoothly when the tempo fader moves', async () => {
    const { kernel } = await kernelWith('constant-120');
    kernel.handle({ type: 'play' });
    render(kernel, 0.1);
    kernel.handle({ type: 'setTempoRate', rate: tempoRate(1, 16) });
    const { reports } = render(kernel, 0.2);
    expect(reports[0]!.rate).toBeGreaterThan(1);
    expect(reports[0]!.rate).toBeLessThan(1.16);
    expect(reports.at(-1)!.rate).toBeCloseTo(1.16, 6);
  });
});
