import { describe, expect, it } from 'vitest';
import { analyseTrack } from '../src/analysis/analyse.ts';
import { barSeconds } from '../src/analysis/beat-grid.ts';
import { detectMoments, MOMENT_MIN_CONFIDENCE } from '../src/analysis/moment-detector.ts';
import { authoredToSeconds, checkEditedTimeline, isAuthoredMoment, momentAt, MUSIC_MOMENT_KINDS, normaliseMoments, placeTimeline, snapToBar, type MusicMoment } from '../src/analysis/moments.ts';
import type { BeatGrid, Waveform, WaveformLevel } from '../src/analysis/types.ts';
import { validateCommand } from '../src/protocol.ts';
import { loadFixture } from '#fixtures';
import { fixtureFile, startTestEngine } from './helpers.ts';

const grid = (bpm = 120, firstDownbeatSeconds = 0.25, confidence = 0.9): BeatGrid => ({ bpm, firstDownbeatSeconds, beatsPerBar: 4, confidence, edited: false });
// At 120 BPM a bar is 2 s, so bar n starts at 0.25 + 2n.
const at = (bar: number) => 0.25 + 2 * bar;

describe('Music Moments (ADR-0060)', () => {
  it('has the five kinds the glossary names', () => {
    expect(MUSIC_MOMENT_KINDS).toEqual(['breakdown', 'build', 'drop', 'lead-in', 'bass-back']);
  });

  it('checks authored moments: a known kind on a whole bar', () => {
    expect(isAuthoredMoment({ kind: 'lead-in', bar: 16 })).toBe(true);
    for (const bad of [{ kind: 'vocal', bar: 16 }, { kind: 'drop', bar: 1.5 }, { kind: 'drop', bar: -1 }, { kind: 'drop' }, null, 'drop']) expect(isAuthoredMoment(bad)).toBe(false);
  });

  it('places authored bars on the Beat Grid', () => {
    expect(authoredToSeconds(grid(), [{ kind: 'breakdown', bar: 32 }])).toEqual([{ kind: 'breakdown', seconds: at(32) }]);
    expect(snapToBar(grid(), at(9) + 0.7)).toBe(at(9));
    expect(snapToBar(grid(), at(9) + 1.2)).toBe(at(10));
  });

  it('sorts a timeline, snaps it to bar lines and keeps one moment a bar', () => {
    const moments: MusicMoment[] = [
      { kind: 'build', seconds: at(36) + 0.3 },
      { kind: 'lead-in', seconds: at(16) - 0.2 },
      { kind: 'breakdown', seconds: at(32) },
      { kind: 'lead-in', seconds: at(32) + 0.1 },
    ];
    expect(normaliseMoments(moments, grid())).toEqual([
      { kind: 'lead-in', seconds: at(16) },
      { kind: 'breakdown', seconds: at(32) },
      { kind: 'build', seconds: at(36) },
    ]);
  });

  it('makes its Drops the Drop markers, so they always agree', () => {
    const moments: MusicMoment[] = [
      { kind: 'drop', seconds: at(40) },
      { kind: 'drop', seconds: at(56) },
      { kind: 'bass-back', seconds: at(48) },
    ];
    // The player moved the first Drop to bar 41 and deleted the second; a Drop beats Bass Back on the same bar.
    expect(normaliseMoments(moments, grid(), [at(41) + 0.05, at(48)])).toEqual([
      { kind: 'drop', seconds: at(41) },
      { kind: 'drop', seconds: at(48) },
    ]);
  });

  it('has no moments without a Beat Grid', () => {
    expect(normaliseMoments([{ kind: 'drop', seconds: 10 }], null, [10])).toEqual([]);
    expect(momentAt([{ kind: 'drop', seconds: 10 }], null, 10)).toEqual({ current: null, next: null });
  });

  describe('the query the crowd uses to see a moment coming', () => {
    const timeline: MusicMoment[] = [
      { kind: 'lead-in', seconds: at(16) },
      { kind: 'breakdown', seconds: at(32) },
      { kind: 'build', seconds: at(36) },
      { kind: 'drop', seconds: at(40) },
    ];

    it('gives nothing current before the first moment, and the beats until it', () => {
      const position = momentAt(timeline, grid(), at(15));
      expect(position.current).toBeNull();
      expect(position.next).toEqual({ kind: 'lead-in', seconds: at(16), beatsUntil: 4 });
    });

    it('gives the current moment from its downbeat, with the beats since, and the next', () => {
      const onIt = momentAt(timeline, grid(), at(36));
      expect(onIt.current).toEqual({ kind: 'build', seconds: at(36), beatsSince: 0 });
      expect(onIt.next).toEqual({ kind: 'drop', seconds: at(40), beatsUntil: 16 });
      const later = momentAt(timeline, grid(), at(39) + 1.5);
      expect(later.current?.kind).toBe('build');
      expect(later.current?.beatsSince).toBeCloseTo(15, 9);
      expect(later.next?.beatsUntil).toBeCloseTo(1, 9);
    });

    it('counts a hair before a downbeat as on it, as the Beat Grid does', () => {
      expect(momentAt(timeline, grid(), at(40) - 1e-9).current?.kind).toBe('drop');
    });

    it('keeps the last moment current to the end of the Track', () => {
      const end = momentAt(timeline, grid(), at(60));
      expect(end.current?.kind).toBe('drop');
      expect(end.next).toBeNull();
    });
  });
});

/** A Waveform whose bars have these low, mid and high levels, each the same through the bar unless `pattern` varies it. */
function barsWaveform(g: BeatGrid, bars: readonly { low: number; mid: number; high: number; pattern?: (step: number) => number }[]): Waveform {
  const pointsPerSecond = 120;
  const bar = barSeconds(g);
  const points = Math.ceil((g.firstDownbeatSeconds + bars.length * bar) * pointsPerSecond);
  const level: WaveformLevel = { pointsPerSecond, peak: new Uint8Array(points), low: new Uint8Array(points), mid: new Uint8Array(points), high: new Uint8Array(points) };
  for (let point = 0; point < points; point += 1) {
    const position = (point / pointsPerSecond - g.firstDownbeatSeconds) / bar;
    const b = bars[Math.floor(position)];
    if (!b) continue;
    const step = Math.floor((position % 1) * 16);
    const shape = b.pattern?.(step) ?? 1;
    // The kick on every beat in the low band.
    level.low[point] = step % 4 === 0 ? b.low : b.low * 0.6;
    level.mid[point] = b.mid * shape;
    level.high[point] = b.high * shape;
  }
  return { durationSeconds: points / pointsPerSecond, levels: [level], overview: level };
}

/** A Breakdown bar: no kick, the upper bands `rise` above their level. */
const breakdown = (rise: number) => ({ low: 15, mid: 70 + rise, high: 30 + rise });

describe('detecting Music Moments (#209)', () => {
  const g = grid(120, 0.25, 0.9);
  const groove = { low: 200, mid: 80, high: 30 };
  const hook = { low: 200, mid: 120, high: 50, pattern: (step: number) => (step % 2 === 0 ? 1.4 : 0.6) };
  // 8 bars of groove, a hook coming in for 16 bars, an 8-bar Breakdown rising through its second half, then 8 loud bars.
  const arrangement = [
    ...Array.from({ length: 8 }, () => groove),
    ...Array.from({ length: 16 }, () => hook),
    ...Array.from({ length: 8 }, (_, k) => breakdown(k < 4 ? 0 : 10 * (k - 3))),
    ...Array.from({ length: 8 }, () => hook),
  ];
  const waveform = barsWaveform(g, arrangement);

  it('finds a Lead In, a Breakdown, a Build, and a Drop where the Drop detector marked one, each on its bar', () => {
    expect(detectMoments(waveform, g, [at(32)])).toEqual([
      { kind: 'lead-in', seconds: at(8) },
      { kind: 'breakdown', seconds: at(24) },
      { kind: 'build', seconds: at(28) },
      { kind: 'drop', seconds: at(32) },
    ]);
  });

  it('calls the kick coming back Bass Back where no Drop is marked', () => {
    expect(detectMoments(waveform, g, []).find((moment) => moment.seconds === at(32))?.kind).toBe('bass-back');
  });

  it('finds no Build in a Breakdown that never rises', () => {
    const flat = barsWaveform(g, [...arrangement.slice(0, 24), ...Array.from({ length: 8 }, () => breakdown(0)), ...arrangement.slice(32)]);
    expect(detectMoments(flat, g, [at(32)]).map((moment) => moment.kind)).not.toContain('build');
  });

  it("doesn't call bass coming in under the kick a Lead In", () => {
    const bassIn = barsWaveform(g, [...Array.from({ length: 8 }, () => ({ ...groove, low: 120 })), ...Array.from({ length: 8 }, () => ({ ...groove, low: 220, mid: 95, pattern: (step: number) => (step % 4 === 2 ? 1.6 : 0.8) }))]);
    expect(detectMoments(bassIn, g, []).map((moment) => moment.kind)).not.toContain('lead-in');
  });

  it('gives no moments, rather than wrong ones, with no Beat Grid or a low-confidence one', () => {
    expect(detectMoments(waveform, null, [at(32)])).toEqual([]);
    expect(detectMoments(waveform, grid(120, 0.25, MOMENT_MIN_CONFIDENCE - 0.01), [at(32)])).toEqual([]);
  });

  it("is part of Track analysis, its Drops the Drop detector's", async () => {
    const { samples, sampleRate, truth } = await loadFixture('drop-128');
    const analysis = analyseTrack({ samples, sampleRate });
    expect(analysis.drops.length).toBeGreaterThan(0);
    const drops = analysis.moments.filter((moment) => moment.kind === 'drop').map((moment) => moment.seconds);
    expect(drops).toEqual(analysis.drops.map((drop) => snapToBar(analysis.beatGrid!, drop)));
    expect(drops[0]).toBeCloseTo(truth.drops![0]!.time, 1);
  });
});

describe('Music Moments in the engine', () => {
  it('rejects a load with malformed moments', () => {
    const file = new Blob([]);
    expect(validateCommand({ type: 'deck.load', deck: 'left', file, fileName: 'a.wav', moments: [{ kind: 'drop', bar: 2 }] }).ok).toBe(true);
    expect(validateCommand({ type: 'deck.load', deck: 'left', file, fileName: 'a.wav', moments: [{ kind: 'chorus', bar: 2 }] })).toMatchObject({ ok: false, reason: expect.stringMatching(/moments/) });
  });

  it('places a bundled Track’s authored moments on its Beat Grid, with the Drop markers as its Drops', async () => {
    const test = await startTestEngine();
    const fixture = await fixtureFile('drop-128');
    test.engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName, moments: [{ kind: 'lead-in', bar: 1 }, { kind: 'breakdown', bar: 4 }, { kind: 'build', bar: 6 }] });
    await test.settle();
    test.backend.advance(0.01);
    const deck = test.engine.getSnapshot().decks.left;
    const g = deck.beatGrid!;
    const bar = barSeconds(g);
    expect(deck.moments.map((moment) => moment.kind)).toEqual(['lead-in', 'breakdown', 'build', ...deck.drops.map(() => 'drop')]);
    expect(deck.moments[0]!.seconds).toBeCloseTo(g.firstDownbeatSeconds + bar, 6);
    expect(deck.moments.filter((moment) => moment.kind === 'drop').map((moment) => moment.seconds)).toEqual(deck.drops.map((drop) => snapToBar(g, drop)));

    // Moving the Beat Grid moves the authored moments with it, and editing the Drops changes the timeline's Drops.
    test.engine.send({ type: 'deck.shiftBeatGrid', deck: 'left', seconds: 0.05 });
    const shifted = test.engine.getSnapshot().decks.left;
    expect(shifted.moments[0]!.seconds).toBeCloseTo(shifted.beatGrid!.firstDownbeatSeconds + barSeconds(shifted.beatGrid!), 6);
    test.engine.send({ type: 'deck.deleteDrop', deck: 'left', index: 0 });
    expect(test.engine.getSnapshot().decks.left.moments.some((moment) => moment.kind === 'drop')).toBe(false);
  });

  it('detects moments for a Track without authored ones, and clears them for the next Track', async () => {
    const test = await startTestEngine();
    const fixture = await fixtureFile('drop-128');
    test.engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName });
    await test.settle();
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.moments.map((moment) => moment.kind)).toContain('drop');
    const next = await fixtureFile('constant-120');
    test.engine.send({ type: 'deck.load', deck: 'left', file: next.file, fileName: next.fileName });
    await test.settle();
    test.backend.advance(0.01);
    expect(test.engine.getSnapshot().decks.left.moments.some((moment) => moment.kind === 'drop')).toBe(false);
  });
});

describe('editing Music Moments (#221)', () => {
  it('places the player’s moments over authored and detected ones, with the Drop markers as Drops', () => {
    const analysed: MusicMoment[] = [{ kind: 'breakdown', seconds: at(4) }];
    const authored = [{ kind: 'lead-in' as const, bar: 2 }];
    expect(placeTimeline(grid(), [at(8)], { analysed })).toEqual([{ kind: 'breakdown', seconds: at(4) }, { kind: 'drop', seconds: at(8) }]);
    expect(placeTimeline(grid(), [at(8)], { analysed, authored })).toEqual([{ kind: 'lead-in', seconds: at(2) }, { kind: 'drop', seconds: at(8) }]);
    expect(placeTimeline(grid(), [at(8)], { analysed, authored, edited: [{ kind: 'build', bar: 6 }] })).toEqual([{ kind: 'build', seconds: at(6) }, { kind: 'drop', seconds: at(8) }]);
    // Removing every moment is an edit too: only the Drops are left.
    expect(placeTimeline(grid(), [at(8)], { analysed, authored, edited: [] })).toEqual([{ kind: 'drop', seconds: at(8) }]);
    expect(placeTimeline(null, [at(8)], { edited: [{ kind: 'build', bar: 6 }] })).toEqual([]);
  });

  it('snaps moments to bar lines, keeps Drops where they are, and allows one moment a bar', () => {
    expect(checkEditedTimeline([{ kind: 'drop', seconds: at(8) + 0.3 }, { kind: 'build', seconds: at(6) + 0.9 }, { kind: 'lead-in', seconds: at(1) - 0.6 }], grid(), 60)).toEqual({
      drops: [at(8) + 0.3],
      edited: [{ kind: 'lead-in', bar: 1 }, { kind: 'build', bar: 6 }],
    });
    expect(checkEditedTimeline([{ kind: 'build', seconds: at(6) }, { kind: 'drop', seconds: at(6) + 0.2 }], grid(), 60)).toEqual({ problem: expect.stringMatching(/Bar 7 has a Build and a Drop/) });
    expect(checkEditedTimeline([{ kind: 'build', seconds: 70 }], grid(), 60)).toEqual({ problem: 'A Build is after the end of the Track.' });
    expect(checkEditedTimeline([{ kind: 'build', seconds: -1 }], grid(), 60)).toMatchObject({ problem: expect.stringMatching(/seconds from the start/) });
    // Without a Beat Grid there are no bar lines, so only Drops.
    expect(checkEditedTimeline([{ kind: 'drop', seconds: 5 }], null, 60)).toEqual({ drops: [5], edited: [] });
    expect(checkEditedTimeline([{ kind: 'build', seconds: 5 }], null, 60)).toMatchObject({ problem: expect.stringMatching(/Beat Grid/) });
  });

  it('checks the commands', () => {
    expect(validateCommand({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'build', seconds: 12 }] }).ok).toBe(true);
    expect(validateCommand({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'chorus', seconds: 12 }] })).toMatchObject({ ok: false, reason: expect.stringMatching(/moments/) });
    expect(validateCommand({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'build', seconds: -1 }] }).ok).toBe(false);
    expect(validateCommand({ type: 'deck.resetMoments', deck: 'left' }).ok).toBe(true);
  });

  it('adds, moves, changes the kind of and removes moments on a Deck, a Drop staying a Drop marker', async () => {
    const test = await startTestEngine();
    const fixture = await fixtureFile('drop-128');
    test.engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName, moments: [{ kind: 'lead-in', bar: 1 }, { kind: 'breakdown', bar: 4 }] });
    await test.settle();
    test.backend.advance(0.01);
    const before = test.engine.getSnapshot().decks.left;
    const g = before.beatGrid!;
    const bar = (n: number) => g.firstDownbeatSeconds + n * barSeconds(g);
    expect(before.momentsEdited).toBe(false);
    expect(before.drops.length).toBeGreaterThan(0);
    const [drop] = before.drops;

    // Move the Lead In to bar 2 (typed off the bar line), make the Breakdown a Build, add a Bass Back, keep the Drop.
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'lead-in', seconds: bar(2) + 0.2 }, { kind: 'build', seconds: bar(4) }, { kind: 'bass-back', seconds: bar(3) }, { kind: 'drop', seconds: drop! }] });
    const after = test.engine.getSnapshot().decks.left;
    expect(after.momentsEdited).toBe(true);
    expect(after.drops).toEqual([drop]);
    expect(after.moments.filter((moment) => moment.kind !== 'drop')).toEqual([
      { kind: 'lead-in', seconds: bar(2) },
      { kind: 'bass-back', seconds: bar(3) },
      { kind: 'build', seconds: bar(4) },
    ]);
    expect(test.events.filter((event) => event.type === 'DropsChanged')).toEqual([]);
    expect(test.events.findLast((event) => event.type === 'MomentsChanged')).toMatchObject({ deck: 'left', edited: true, moments: after.moments });

    // Editing a Drop edits the Drop marker: turn it into a Breakdown and add a Drop elsewhere.
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'breakdown', seconds: drop! }, { kind: 'drop', seconds: bar(5) }] });
    const dropped = test.engine.getSnapshot().decks.left;
    expect(dropped.drops).toEqual([bar(5)]);
    expect(dropped.moments.map((moment) => moment.kind)).toEqual(expect.arrayContaining(['breakdown', 'drop']));
    expect(test.events.findLast((event) => event.type === 'DropsChanged')).toMatchObject({ drops: [bar(5)] });

    // Removing them all leaves no moments, then going back brings the authored ones.
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [] });
    expect(test.engine.getSnapshot().decks.left).toMatchObject({ moments: [], drops: [], momentsEdited: true });
    test.engine.send({ type: 'deck.resetMoments', deck: 'left' });
    expect(test.engine.getSnapshot().decks.left.moments.map((moment) => moment.kind)).toEqual(['lead-in', 'breakdown']);
    expect(test.engine.getSnapshot().decks.left.momentsEdited).toBe(false);
  });

  it('refuses moments that share a bar, or a Deck without a Beat Grid', async () => {
    const test = await startTestEngine();
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [] });
    expect(test.events.findLast((event) => event.type === 'CommandRejected')).toMatchObject({ command: 'deck.setMoments' });
    const fixture = await fixtureFile('drop-128');
    test.engine.send({ type: 'deck.load', deck: 'left', file: fixture.file, fileName: fixture.fileName });
    await test.settle();
    test.backend.advance(0.01);
    const g = test.engine.getSnapshot().decks.left.beatGrid!;
    const first = g.firstDownbeatSeconds + 4 * barSeconds(g);
    test.engine.send({ type: 'deck.setMoments', deck: 'left', moments: [{ kind: 'build', seconds: first }, { kind: 'lead-in', seconds: first + 0.1 }] });
    expect(test.events.at(-1)).toMatchObject({ type: 'CommandRejected', command: 'deck.setMoments', reason: expect.stringMatching(/only one Music Moment/) });
    expect(test.engine.getSnapshot().decks.left.momentsEdited).toBe(false);
  });
});
