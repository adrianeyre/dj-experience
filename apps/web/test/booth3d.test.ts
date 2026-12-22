import { describe, expect, it } from 'vitest';
import { createEngine, type DeckSnapshot, type EngineCommand } from '@dj-experience/audio-engine';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { createBoothUi } from '../src/app/gear/booth-ui.ts';
import { resolveBehaviour, type BehaviourContext, type ButtonBehaviour, type ContinuousBehaviour } from '../src/app/gear/behaviours.ts';
import { loadBooth } from '../src/app/gear/booth.ts';
import { deckScreenModel, formatClock, markedMoments, MOMENT_MARKS, overviewSeconds, screenAreaAt, scrubSeconds } from '../src/app/booth3d/deck-screen.ts';
import { faderAxis, faderFraction } from '../src/app/booth3d/controls/Fader.tsx';
import { jogAngle, jogZoneAt, turnBetween } from '../src/app/booth3d/controls/JogPlatter.tsx';
import { snapToStep } from '../src/app/booth3d/controls/Knob.tsx';
import { litLeds } from '../src/app/booth3d/Meter.tsx';
import { applyLook, applyStep, MAX_STEP_METRES, MAX_YAW_DEGREES, START_LOOK } from '../src/app/booth3d/look.ts';

const degrees = (radians: number) => (radians * 180) / Math.PI;
const noDecode = () => Promise.reject(new Error('These tests load no audio'));

const deck = (changes: Partial<DeckSnapshot> = {}): DeckSnapshot => ({
  ...createEngine({ backend: createFakeBackend({ decode: noDecode }) }).getSnapshot().decks.left,
  ...changes,
});

function setup() {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const booth = loadBooth();
  const ui = createBoothUi();
  const context = (slot: 'left' | 'right' | null, params: Record<string, string | number> = {}): BehaviourContext => ({
    engine,
    ui,
    deck: slot,
    params,
    model: slot ? booth.decks[slot] : booth.mixer,
  });
  return { sent, engine, ui, context };
}

describe('first-person look', () => {
  it('turns right and looks up with the mouse, scaled by sensitivity', () => {
    const right = applyLook(START_LOOK, 10, 0, 1);
    expect(degrees(right.yaw)).toBeCloseTo(-2, 9);
    expect(degrees(applyLook(START_LOOK, 10, 0, 2).yaw)).toBeCloseTo(-4, 9);
    expect(applyLook(START_LOOK, 0, -10, 1).pitch).toBeGreaterThan(START_LOOK.pitch);
  });

  it('stays within reach of the Booth', () => {
    expect(degrees(applyLook(START_LOOK, -100_000, 0, 1).yaw)).toBeCloseTo(MAX_YAW_DEGREES, 9);
    expect(degrees(applyLook(START_LOOK, 0, 100_000, 1).pitch)).toBeCloseTo(-75, 9);
  });

  it('clamps nonsense sensitivity', () => {
    expect(applyLook(START_LOOK, 10, 0, Number.NaN)).toEqual(applyLook(START_LOOK, 10, 0, 1));
    expect(applyLook(START_LOOK, 10, 0, 99)).toEqual(applyLook(START_LOOK, 10, 0, 3));
  });

  it('steps the player sideways with a left drag, within the Booth', () => {
    expect(applyStep(0, 100, 1)).toBeCloseTo(0.2, 9);
    expect(applyStep(0, -100, 1)).toBeCloseTo(-0.2, 9);
    expect(applyStep(0, 100, 2)).toBeCloseTo(0.4, 9);
    expect(applyStep(0.1, 0, 1)).toBe(0.1);
    expect(applyStep(0, 100_000, 1)).toBe(MAX_STEP_METRES);
    expect(applyStep(0, -100_000, 1)).toBe(-MAX_STEP_METRES);
    expect(applyStep(0, 100, Number.NaN)).toBe(applyStep(0, 100, 1));
  });
});

describe('control geometry', () => {
  it('maps a fader position along its travel, either way round', () => {
    expect(faderAxis('away')).toEqual([0, -1]);
    expect(faderFraction([0, 0.07], [0, 0.11], 0.08, 'away')).toBeCloseTo(1, 9);
    expect(faderFraction([0, 0.15], [0, 0.11], 0.08, 'away')).toBeCloseTo(0, 9);
    expect(faderFraction([0, 0.13], [0, 0.11], 0.08, 'away')).toBeCloseTo(0.25, 9);
    expect(faderFraction([0.045, 0.18], [0, 0.18], 0.09, 'right')).toBeCloseTo(1, 9);
    expect(faderFraction([5, 5], [0, 0], 0.1, 'toward')).toBe(1);
  });

  it('tells the jog top from its edge', () => {
    expect(jogZoneAt(0.02, 0, 0.072, 0.72)).toBe('top');
    expect(jogZoneAt(0, 0.06, 0.072, 0.72)).toBe('edge');
  });

  it('turns clockwise (seen from above) as a positive revolution, across ±π', () => {
    expect(turnBetween(jogAngle(1, 0), jogAngle(0, 1))).toBeCloseTo(0.25, 9);
    expect(turnBetween(jogAngle(-1, 0.01), jogAngle(-1, -0.01))).toBeCloseTo(0.0032, 3);
  });

  it('snaps stepped knobs to their detents', () => {
    expect(snapToStep(2.6, [0, 1, 2, 3])).toBe(3);
    expect(snapToStep(0.37, undefined)).toBe(0.37);
  });

  it('lights meter LEDs by level', () => {
    expect(litLeds(0)).toBe(0);
    expect(litLeds(1)).toBe(12);
    expect(litLeds(0.5)).toBe(11);
    expect(litLeds(0.001)).toBe(0);
  });
});

describe('the Deck screen', () => {
  it('moves the Track with the mouse: the overview jumps to a point, the waveform drags', () => {
    expect(screenAreaAt(384, 307)).toBe('overview');
    expect(screenAreaAt(384, 187)).toBe('waveform');
    expect(screenAreaAt(384, 40)).toBeNull();
    expect(screenAreaAt(-5, 187)).toBeNull();
    expect(overviewSeconds(384, 300)).toBe(150);
    expect(overviewSeconds(900, 300)).toBe(300);
    // The waveform shows 8 s across 768 px: dragging a quarter of it left moves on 2 s, right goes back.
    expect(scrubSeconds(60, 480, 288, 300)).toBeCloseTo(62, 9);
    expect(scrubSeconds(60, 288, 480, 300)).toBeCloseTo(58, 9);
    expect(scrubSeconds(1, 0, 700, 300)).toBe(0);
    expect(scrubSeconds(299, 700, 0, 300)).toBe(300);
  });

  it('shows "—" for BPM and Key until the engine provides them', () => {
    const model = deckScreenModel(deck(), 4);
    expect(model).toMatchObject({ title: 'No Track', bpm: '—', key: '—', elapsed: '0:00.0', remaining: '-0:00.0', range: '±10%' });
    expect(model.status).toEqual(['VINYL', 'JUMP 4']);
  });

  it('shows elapsed and remaining time, BPM and Key when known', () => {
    const loaded = {
      ...deck({ track: { fileName: 'a.wav', durationSeconds: 125.5 }, positionSeconds: 61.25 }),
      bpm: 126.04,
      analysis: 'ready',
      quantize: true,
    } as DeckSnapshot;
    const model = deckScreenModel(loaded, 16);
    expect(model).toMatchObject({ title: 'a.wav', bpm: '126.0', key: '—', elapsed: '1:01.3', remaining: '-1:04.3' });
    expect(model.status).toContain('Q');
    expect(formatClock(-3)).toBe('0:00.0');
  });

  it('shows the Key from the Track’s tag, tidied, or the Set’s Key when given (ADR-0021)', () => {
    const tagged = { ...deck({ track: { fileName: 'a.mp3', durationSeconds: 60, tags: { title: null, artist: null, genre: 'Techno', key: 'F#m' } } }) } as DeckSnapshot;
    expect(deckScreenModel(tagged, 4).key).toBe('F♯ minor');
    expect(deckScreenModel(tagged, 4, 'C major').key).toBe('C major');
    // The player cleared it for this Set.
    expect(deckScreenModel(tagged, 4, null).key).toBe('—');
  });

  it('marks every Music Moment in the overview but its Drops, which have Drop markers (#214)', () => {
    const moments = [
      { kind: 'lead-in', seconds: 15 },
      { kind: 'breakdown', seconds: 60 },
      { kind: 'build', seconds: 75 },
      { kind: 'drop', seconds: 90 },
      { kind: 'bass-back', seconds: 150 },
    ] as const;
    expect(markedMoments(moments).map((moment) => moment.kind)).toEqual(['lead-in', 'breakdown', 'build', 'bass-back']);
    expect(markedMoments([])).toEqual([]);
  });

  it('tells each kind of Music Moment apart by shape, not only colour (PRD §10)', () => {
    const marks = Object.values(MOMENT_MARKS);
    expect(new Set(marks.map((mark) => mark.shape)).size).toBe(marks.length);
    expect(new Set(marks.map((mark) => mark.colour)).size).toBe(marks.length);
    // None is the Drop marker's red.
    expect(marks.map((mark) => mark.colour)).not.toContain('#ff4f4f');
  });
});

describe('gear behaviours send engine commands', () => {
  it('drives Mixer controls and reads them back from the snapshot', () => {
    const { sent, engine, context } = setup();
    const fader = resolveBehaviour({ binding: 'mixer.fader' }) as ContinuousBehaviour;
    fader.write(0.4, context(null, { channel: 'right' }));
    expect(sent).toEqual([{ type: 'mixer.setFader', deck: 'right', position: 0.4 }]);
    expect(fader.read(engine.getSnapshot(), context(null, { channel: 'right' }))).toBe(0.4);

    const cue = resolveBehaviour({ binding: 'mixer.cue' }) as ButtonBehaviour;
    cue.press(context(null, { channel: 'left' }), { shift: false });
    expect(cue.lit(engine.getSnapshot(), context(null, { channel: 'left' }))).toBe(true);
    const curve = resolveBehaviour({ binding: 'mixer.crossfaderCurve' }) as ButtonBehaviour;
    curve.press(context(null), { shift: false });
    expect(engine.getSnapshot().mixer.crossfader.curve).toBe('cut');
  });

  it('cycles the tempo range through the model’s ranges', () => {
    const { engine, context } = setup();
    engine.send({ type: 'engine.start' });
    const range = resolveBehaviour({ binding: 'deck.tempoRange' }) as ButtonBehaviour;
    return Promise.resolve().then(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (const expected of [16, 'wide', 6, 10]) {
        range.press(context('left'), { shift: false });
        expect(engine.getSnapshot().decks.left.tempo.range).toBe(expected);
      }
    });
  });

  it('jumps by the beat jump size and asks the page for a file to load', () => {
    const { sent, ui, context } = setup();
    const size = resolveBehaviour({ custom: 'deck.beatJumpSize' }) as ContinuousBehaviour;
    size.write(4.2, context('right'));
    expect(ui.beatJumpSize('right')).toBe(16);
    (resolveBehaviour({ binding: 'deck.beatJump' }) as ButtonBehaviour).press(context('right', { direction: -1 }), { shift: false });
    expect(sent.at(-1)).toEqual({ type: 'deck.beatJump', deck: 'right', beats: -16 });

    const requested: string[] = [];
    ui.onLoadRequest((slot) => requested.push(slot));
    (resolveBehaviour({ binding: 'deck.load' }) as ButtonBehaviour).press(context('left'), { shift: false });
    expect(requested).toEqual(['left']);
  });

  it('clears a hot cue on shift-click', () => {
    const { sent, context } = setup();
    (resolveBehaviour({ binding: 'deck.hotCue' }) as ButtonBehaviour).press(context('left', { index: 2 }), { shift: true });
    expect(sent).toEqual([{ type: 'deck.clearHotCue', deck: 'left', index: 2 }]);
  });
});
