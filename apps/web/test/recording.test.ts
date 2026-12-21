import { describe, expect, it } from 'vitest';
import { createHighlightReel, type ClipRecorder } from '../src/app/recording/highlights.ts';
import { createTracklist, formatTimestamp, formatTracklist, recordingBaseName, type TracklistInput } from '../src/app/recording/tracklist.ts';

/** Recording a Set with its Tracklist (#112), and Highlight Clips of big Drops (#114). */

const snapshot = (left: { track: string | null; playing: boolean; gain: number }, right: { track: string | null; playing: boolean; gain: number }): TracklistInput => ({
  decks: {
    left: { track: left.track ? { fileName: left.track } : null, playing: left.playing },
    right: { track: right.track ? { fileName: right.track } : null, playing: right.playing },
  },
  mixer: { channels: { left: { audibleGain: left.gain }, right: { audibleGain: right.gain } } },
});

describe('the Tracklist', () => {
  it('lists each Track once it leads the master, in order, with when it took over', () => {
    const list = createTracklist();
    list.note(0, snapshot({ track: null, playing: false, gain: 1 }, { track: null, playing: false, gain: 1 }));
    list.note(1, snapshot({ track: 'one.mp3', playing: true, gain: 1 }, { track: null, playing: false, gain: 1 }));
    list.note(30, snapshot({ track: 'one.mp3', playing: true, gain: 1 }, { track: 'two.mp3', playing: true, gain: 0.4 }));
    // Blended in underneath, two.mp3 isn't played yet; once it leads, it is.
    list.note(45.6, snapshot({ track: 'one.mp3', playing: true, gain: 0.3 }, { track: 'two.mp3', playing: true, gain: 1 }));
    list.note(50, snapshot({ track: 'one.mp3', playing: false, gain: 0 }, { track: 'two.mp3', playing: true, gain: 1 }));
    // The same Track again straight after isn't a new entry; coming back later is.
    list.note(200, snapshot({ track: 'one.mp3', playing: true, gain: 1 }, { track: 'two.mp3', playing: false, gain: 0 }));
    expect(list.entries).toEqual([
      { at: 1, track: 'one.mp3' },
      { at: 45.6, track: 'two.mp3' },
      { at: 200, track: 'one.mp3' },
    ]);
  });

  it('writes the Tracklist as text, with the Venue, date and timestamps', () => {
    const date = new Date(2026, 11, 18, 21, 5);
    const text = formatTracklist(
      [
        { at: 0, track: 'Glasswing' },
        { at: 192.4, track: 'Broken Neon' },
      ],
      { venue: 'Warehouse', date, seconds: 3725 },
    );
    expect(text).toContain('DJ Experience Set at Warehouse');
    expect(text).toContain('1:02:05 long');
    expect(text).toContain('01. [0:00] Glasswing\n02. [3:12] Broken Neon\n');
    expect(formatTracklist([], { venue: null, date, seconds: 4 })).toContain('(No Tracks played while recording)');
  });

  it('formats timestamps and file names', () => {
    expect(formatTimestamp(0)).toBe('0:00');
    expect(formatTimestamp(59.9)).toBe('0:59');
    expect(formatTimestamp(61)).toBe('1:01');
    expect(formatTimestamp(3600)).toBe('1:00:00');
    expect(formatTimestamp(-4)).toBe('0:00');
    const date = new Date(2026, 0, 2, 3, 4);
    expect(recordingBaseName(date, 'Beach Bar')).toBe('dj-experience-set-beach-bar-2026-01-02-0304');
    expect(recordingBaseName(date, null)).toBe('dj-experience-set-2026-01-02-0304');
  });
});

/** A fake recorder: its clip's text says when it started. */
function fakeRecorders(clock: { now: number }) {
  const started: { at: number; stopped: boolean }[] = [];
  const record = (): ClipRecorder => {
    const entry = { at: clock.now, stopped: false };
    started.push(entry);
    return {
      mimeType: 'video/webm',
      stop: () => {
        entry.stopped = true;
        return Promise.resolve(new Blob([`from ${entry.at}`], { type: 'video/webm' }));
      },
    };
  };
  const running = () => started.filter((entry) => !entry.stopped).map((entry) => entry.at);
  return { record, started, running };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the highlight reel', () => {
  it('keeps two recorders running half a segment apart, restarting each after a segment', () => {
    const clock = { now: 0 };
    const recorders = fakeRecorders(clock);
    const reel = createHighlightReel({ record: recorders.record, now: () => clock.now, segmentSeconds: 12 });
    expect(recorders.running()).toEqual([0]);
    for (clock.now = 0; clock.now <= 30; clock.now += 0.25) reel.tick();
    // Started at 0 and 6, restarted at 12, 18, 24 and 30.
    expect(recorders.started.map((entry) => entry.at)).toEqual([0, 6, 12, 18, 24, 30]);
    expect(recorders.running()).toEqual([24, 30]);
  });

  it('keeps the last few seconds when a big Drop lands, carrying on a moment past it', async () => {
    const clock = { now: 0 };
    const recorders = fakeRecorders(clock);
    const kept: string[][] = [];
    const reel = createHighlightReel({
      record: recorders.record,
      now: () => clock.now,
      segmentSeconds: 12,
      tailSeconds: 2,
      onChange: (clips) => kept.push(clips.map((clip) => clip.label)),
    });
    for (clock.now = 0; clock.now < 20; clock.now += 0.25) reel.tick();
    // Running since 12 and 18. A Drop at 20; a second one a moment later shares the same clip.
    reel.bigDrop({ label: 'Drop at 0:20', at: 20 });
    clock.now = 21;
    reel.bigDrop({ label: 'Drop at 0:21', at: 21 });
    reel.tick();
    expect(reel.clips()).toEqual([]);
    clock.now = 22;
    reel.tick();
    await flush();
    const [clip] = reel.clips();
    expect(clip).toMatchObject({ id: 1, label: 'Drop at 0:20', at: 20, seconds: 10, mimeType: 'video/webm' });
    expect(await clip!.blob.text()).toBe('from 12');
    expect(kept).toEqual([['Drop at 0:20']]);
    // The older recorder was replaced by a fresh one; the other carries on.
    expect(recorders.running()).toEqual([18, 22]);
  });

  it('keeps at most the newest clips, and keeps a waiting clip when it stops', async () => {
    const clock = { now: 0 };
    const recorders = fakeRecorders(clock);
    const reel = createHighlightReel({ record: recorders.record, now: () => clock.now, tailSeconds: 2, maxClips: 2 });
    for (const at of [10, 20, 30]) {
      for (; clock.now < at; clock.now += 0.25) reel.tick();
      reel.bigDrop({ label: `Drop ${at}`, at });
      clock.now += 2;
      reel.tick();
    }
    await flush();
    expect(reel.clips().map((clip) => clip.label)).toEqual(['Drop 20', 'Drop 30']);

    reel.bigDrop({ label: 'Drop at the end', at: 40 });
    await reel.stop();
    expect(reel.clips().map((clip) => clip.label)).toEqual(['Drop 30', 'Drop at the end']);
    expect(recorders.running()).toEqual([]);
    // After it stops, nothing more is kept or started.
    reel.bigDrop({ label: 'Too late', at: 50 });
    clock.now += 10;
    reel.tick();
    expect(recorders.running()).toEqual([]);
  });

  it('reports a recorder that fails', async () => {
    const errors: unknown[] = [];
    const clock = { now: 0 };
    const reel = createHighlightReel({
      record: () => ({ mimeType: 'video/webm', stop: () => Promise.reject(new Error('encoder gone')) }),
      now: () => clock.now,
      onError: (error) => errors.push(error),
    });
    reel.bigDrop({ label: 'Drop', at: 0 });
    clock.now = 5;
    reel.tick();
    await flush();
    expect(errors).toEqual([new Error('encoder gone')]);
    expect(reel.clips()).toEqual([]);
  });
});
