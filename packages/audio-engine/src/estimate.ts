/**
 * Estimates a playhead position between reports (ADR-0003). The playhead
 * reports about 60 times a second; in between, readers extrapolate from the
 * last report using the audio clock.
 */
import type { PlayheadReport } from './playhead/messages.ts';

export function estimatePosition(
  report: Pick<PlayheadReport, 'contextTime' | 'positionSeconds' | 'rate' | 'loop'>,
  contextTime: number,
  durationSeconds: number,
): number {
  let position = report.positionSeconds + (contextTime - report.contextTime) * report.rate;
  const loop = report.loop;
  if (loop?.active && loop.endSeconds !== null && report.rate > 0 && position >= loop.endSeconds && report.positionSeconds < loop.endSeconds) {
    const length = loop.endSeconds - loop.startSeconds;
    position = loop.startSeconds + ((position - loop.startSeconds) % length);
  }
  return Math.min(durationSeconds, Math.max(0, position));
}
