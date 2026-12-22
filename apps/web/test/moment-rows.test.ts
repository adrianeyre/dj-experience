import type { BeatGrid } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { checkMomentRows, momentKindOptions, momentRowBar, momentRowNames, momentRows, type MomentRow } from '../src/app/library/moment-rows.ts';

/** The Track editor's Drops and Music Moments (#221). */

// 120 BPM from 0.25 s: bar n (from 0) starts at 0.25 + 2n.
const grid: BeatGrid = { bpm: 120, firstDownbeatSeconds: 0.25, beatsPerBar: 4, confidence: 0.9, edited: false };

describe('the Track editor’s Drops and Music Moments', () => {
  const original: MomentRow[] = momentRows(
    [16.25],
    [
      { kind: 'lead-in', seconds: 2.25 },
      { kind: 'build', seconds: 12.25 },
      { kind: 'drop', seconds: 16.25 },
    ],
  );

  it('lists Drop markers and the other moments in Track order, each Drop once', () => {
    expect(original).toEqual([
      { kind: 'lead-in', seconds: '2.25', exact: 2.25 },
      { kind: 'build', seconds: '12.25', exact: 12.25 },
      { kind: 'drop', seconds: '16.25', exact: 16.25 },
    ]);
    expect(momentRowNames(original)).toEqual(['Music Moment 1', 'Music Moment 2', 'Drop 1']);
  });

  it('offers every kind with a Beat Grid, and only a Drop without one', () => {
    expect(momentKindOptions(grid).map((option) => option.label)).toEqual(['Breakdown', 'Build', 'Drop', 'Lead In', 'Bass Back']);
    expect(momentKindOptions(null).map((option) => option.value)).toEqual(['drop']);
  });

  it('shows the bar a moment snaps to, counted from 1', () => {
    expect(momentRowBar({ kind: 'build', seconds: '12.9' }, grid)).toBe('bar 7');
    expect(momentRowBar({ kind: 'drop', seconds: '12.9' }, grid)).toBeNull();
    expect(momentRowBar({ kind: 'build', seconds: '' }, grid)).toBeNull();
    expect(momentRowBar({ kind: 'build', seconds: '12' }, null)).toBeNull();
  });

  it('saves nothing when nothing changed, even typed off the bar line', () => {
    const nudged = original.map((row) => (row.kind === 'build' ? { ...row, seconds: '12.4' } : row));
    expect(checkMomentRows(nudged, original, grid, 60)).toEqual({ change: 'none' });
  });

  it('moves only the Drop markers when only a Drop changed, leaving the Track’s moments in charge', () => {
    const moved = original.map((row) => (row.kind === 'drop' ? { ...row, seconds: '20.25' } : row));
    expect(checkMomentRows(moved, original, grid, 60)).toEqual({ change: 'drops', drops: [20.25] });
  });

  it('saves the whole timeline as the player’s when a moment is added, moved, changed or removed', () => {
    const edits: MomentRow[][] = [
      [...original, { kind: 'bass-back', seconds: '30' }],
      original.map((row) => (row.kind === 'lead-in' ? { ...row, seconds: '4.25' } : row)),
      original.map((row) => (row.kind === 'build' ? { ...row, kind: 'breakdown' } : row)),
      original.filter((row) => row.kind !== 'build'),
      // A Drop changed into another kind is no longer a Drop marker.
      original.map((row) => (row.kind === 'drop' ? { ...row, kind: 'bass-back' } : row)),
    ];
    for (const rows of edits) expect(checkMomentRows(rows, original, grid, 60)).toMatchObject({ change: 'moments' });
    expect(checkMomentRows(edits[4]!, original, grid, 60)).toMatchObject({ drops: [] });
  });

  it('keeps an untouched Drop marker exactly where it was, not rounded to the hundredth', () => {
    const rows = momentRows([16.254321], [{ kind: 'build', seconds: 12.25 }]);
    expect(rows[1]).toMatchObject({ kind: 'drop', seconds: '16.25' });
    const changed = checkMomentRows([{ ...rows[0]!, kind: 'breakdown' }, rows[1]!], rows, grid, 60);
    expect(changed).toMatchObject({ change: 'moments', drops: [16.254321], moments: [{ kind: 'breakdown', seconds: 12.25 }, { kind: 'drop', seconds: 16.254321 }] });
    // Typed afresh, it's where it's typed.
    expect(checkMomentRows([rows[0]!, { ...rows[1]!, seconds: '18' }], rows, grid, 60)).toEqual({ change: 'drops', drops: [18] });
    expect(checkMomentRows(rows, rows, grid, 60)).toEqual({ change: 'none' });
  });

  it('says why rows can’t be saved', () => {
    expect(checkMomentRows([{ kind: 'build', seconds: '' }], original, grid, 60)).toEqual({ problem: 'Music Moment 1 must be a number of seconds from the start.' });
    expect(checkMomentRows([{ kind: 'drop', seconds: '90' }], original, grid, 60)).toMatchObject({ problem: expect.stringMatching(/after the end/) });
    expect(checkMomentRows([{ kind: 'build', seconds: '12.25' }, { kind: 'lead-in', seconds: '12.5' }], original, grid, 60)).toMatchObject({ problem: expect.stringMatching(/Bar 7/) });
    expect(checkMomentRows([{ kind: 'build', seconds: '12' }], [], null, 60)).toMatchObject({ problem: expect.stringMatching(/Beat Grid/) });
  });
});
