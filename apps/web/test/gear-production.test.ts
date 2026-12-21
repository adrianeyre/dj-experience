/**
 * The production gear (#94): tonearm geometry and needle drop (#100), the
 * turntable, slip, reverse and effects behaviours (#100–#102), how the Booth's
 * gear puts its capabilities in force in the engine, where the gear stands,
 * and the per-model budgets (#99).
 */
import { createEngine, needleDropSeconds, needleRadius, TWELVE_INCH_GROOVES, type EngineCommand, type EngineSnapshot } from '@dj-experience/audio-engine';
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { gearStats } from '../src/app/booth3d/gear-stats.ts';
import { angleDifference, angleToward, stylusRadius, tonearmAngle } from '../src/app/booth3d/tonearm.ts';
import { effectsDisplayModel } from '../src/app/booth3d/EffectsDisplay.tsx';
import { createBoothUi } from '../src/app/gear/booth-ui.ts';
import { resolveBehaviour, type BehaviourContext, type ButtonBehaviour, type ContinuousBehaviour, type TonearmBehaviour } from '../src/app/gear/behaviours.ts';
import { DEFAULT_BOOTH, GEAR_MANIFESTS, loadBooth, type BoothChoice, type BoothGear } from '../src/app/gear/booth.ts';
import { GEAR_GAP, gearLayout, gearSpan } from '../src/app/gear/booth-layout.ts';
import { budgetFor, GEAR_BUDGETS } from '../src/app/gear/budgets.ts';
import { applyBoothToEngine, deckModelCapabilities, mixerModelCapabilities } from '../src/app/gear/engine-capabilities.ts';
import { behaviourCatalogue } from '../src/app/gear/behaviours.ts';
import { validateManifest, type DeckModelManifest, type JogControl, type TonearmControl } from '../src/app/gear/manifest.ts';

const noDecode = () => Promise.reject(new Error('These tests load no audio'));
const TURNTABLES: BoothChoice = { decks: { left: 'vinyl-turntable', right: 'battle-turntable' }, mixer: 'battle-mixer' };
/** The Booth's table, from the Club (venues/club.json). */
/** Every Venue's Booth table (#175): wide enough for Sampler Models outside both Decks. */
const TABLE_WIDTH = 2.3;

function setup(choice: BoothChoice = TURNTABLES) {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const booth = loadBooth(choice);
  applyBoothToEngine(engine, booth);
  sent.length = 0;
  const ui = createBoothUi();
  const context = (slot: 'left' | 'right' | null, params: Record<string, string | number> = {}): BehaviourContext => ({
    engine,
    ui,
    deck: slot,
    params,
    model: slot ? booth.decks[slot] : booth.mixer,
  });
  return { sent, engine, booth, context };
}

const paramsOf = (model: DeckModelManifest, id: string) => {
  const control = model.controls.find((c) => c.id === id)!;
  return ('params' in control.behaviour ? control.behaviour.params : undefined) ?? {};
};

function arm(model: DeckModelManifest) {
  const tonearm = model.controls.find((c): c is TonearmControl => c.type === 'tonearm')!;
  const jog = model.controls.find((c): c is JogControl => c.id === tonearm.platter && c.type === 'jog')!;
  return { tonearm, spindle: jog.at, recordRadius: jog.platter!.recordRadius, rest: (tonearm.restAngleDegrees * Math.PI) / 180 };
}

describe('the tonearm (#100)', () => {
  it('finds the arm angle that puts the stylus on any groove, on both turntables', () => {
    const booth = loadBooth(TURNTABLES);
    for (const model of [booth.decks.left, booth.decks.right]) {
      const { tonearm, spindle, recordRadius, rest } = arm(model);
      for (const radius of [TWELVE_INCH_GROOVES.startRadius, 0.75, 0.5, TWELVE_INCH_GROOVES.endRadius]) {
        const angle = tonearmAngle(radius, tonearm.at, tonearm.length, spindle, recordRadius, rest);
        expect(angle, `${model.id} at ${radius}`).not.toBeNull();
        expect(stylusRadius(tonearm.at, tonearm.length, angle!, spindle, recordRadius)).toBeCloseTo(radius, 9);
      }
      // The arm at rest is off the record.
      expect(stylusRadius(tonearm.at, tonearm.length, rest, spindle, recordRadius)).toBeGreaterThan(1);
    }
  });

  it('swings one way over the record: the crossing nearer its rest', () => {
    const pivot: [number, number] = [0.15, -0.1];
    const spindle: [number, number] = [0, 0];
    const restNear = Math.PI / 2;
    const a = tonearmAngle(0.5, pivot, 0.2, spindle, 0.15, restNear)!;
    const b = tonearmAngle(0.5, pivot, 0.2, spindle, 0.15, restNear + Math.PI)!;
    expect(a).not.toBeCloseTo(b, 3);
    expect(Math.abs(angleDifference(a, restNear))).toBeLessThan(Math.abs(angleDifference(b, restNear)));
    // Too short to reach the record.
    expect(tonearmAngle(0.5, pivot, 0.01, spindle, 0.15, restNear)).toBeNull();
  });

  it('points the arm where the headshell is dragged, and wraps angles the short way round', () => {
    expect(angleToward([0, 0], [0, 1])).toBeCloseTo(Math.PI / 2, 9);
    expect(angleDifference(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(-0.2, 9);
    expect(angleDifference(0.1, 2 * Math.PI)).toBeCloseTo(0.1, 9);
  });

  it('follows playback and drops the needle on the record only', () => {
    const { sent, context } = setup();
    const needle = resolveBehaviour({ binding: 'deck.needleDrop' }) as TonearmBehaviour;
    const track = { fileName: 'a.wav', durationSeconds: 300 };
    const fake = (positionSeconds: number) => {
      const snapshot = structuredClone(context('left').engine.getSnapshot()) as EngineSnapshot;
      snapshot.decks.left = { ...snapshot.decks.left, track: track as EngineSnapshot['decks']['left']['track'], positionSeconds };
      return snapshot;
    };
    expect(needle.needle(context('left').engine.getSnapshot(), context('left'))).toBeNull();
    expect(needle.needle(fake(150), context('left'))).toBeCloseTo(needleRadius(150, 300), 9);

    const loaded = { ...context('left'), engine: { ...context('left').engine, getSnapshot: () => fake(0) } };
    expect(needle.drop(0.6, loaded)).toBe(true);
    expect(sent).toEqual([{ type: 'deck.seek', deck: 'left', seconds: needleDropSeconds(0.6, 300) }]);
    // Off the record, or on the label: nothing happens, and the arm swings back.
    expect(needle.drop(1.1, loaded)).toBe(false);
    expect(needle.drop(0.2, loaded)).toBe(false);
    expect(needle.drop(0.6, context('left'))).toBe(false);
    expect(sent).toHaveLength(1);
  });
});

describe('the turntable behaviours (#100)', () => {
  it('start/stop spins up and brakes over the model’s own times', () => {
    const { sent, engine, booth, context } = setup();
    const startStop = resolveBehaviour({ binding: 'deck.startStop' }) as ButtonBehaviour;
    const params = paramsOf(booth.decks.left, 'start-stop');
    startStop.press(context('left', params), { shift: false });
    expect(sent).toEqual([{ type: 'deck.play', deck: 'left', motorRampSeconds: params['startSeconds'] }]);
    // The battle turntable starts and stops faster.
    const battle = paramsOf(booth.decks.right, 'start-stop');
    expect(battle['startSeconds']).toBeLessThan(params['startSeconds'] as number);
    expect(battle['brakeSeconds']).toBeLessThan(params['brakeSeconds'] as number);
    expect(startStop.lit(engine.getSnapshot(), context('left', params))).toBe(false);
  });

  it('switches 33/45, lighting the speed it is at', () => {
    const { sent, engine, context } = setup();
    const speed = resolveBehaviour({ binding: 'deck.platterSpeed' }) as ButtonBehaviour;
    expect(speed.lit(engine.getSnapshot(), context('left', { speed: 33 }))).toBe(true);
    expect(speed.lit(engine.getSnapshot(), context('left', { speed: 45 }))).toBe(false);
    speed.press(context('left', { speed: 45 }), { shift: false });
    expect(sent).toEqual([{ type: 'deck.setPlatterSpeed', deck: 'left', speed: 45 }]);
  });

  it('resets the pitch, lit while the pitch is at zero', () => {
    const { sent, engine, context } = setup();
    const reset = resolveBehaviour({ binding: 'deck.tempoReset' }) as ButtonBehaviour;
    expect(reset.lit(engine.getSnapshot(), context('left'))).toBe(true);
    reset.press(context('left'), { shift: false });
    expect(sent).toEqual([{ type: 'deck.setTempo', deck: 'left', fader: 0 }]);
  });

  it('switches reverse and slip on and off', () => {
    const { sent, engine, context } = setup();
    for (const binding of ['deck.reverse', 'deck.slip']) {
      const button = resolveBehaviour({ binding }) as ButtonBehaviour;
      expect(button.lit(engine.getSnapshot(), context('right'))).toBe(false);
      button.press(context('right'), { shift: false });
    }
    expect(sent).toEqual([
      { type: 'deck.setReverse', deck: 'right', enabled: true },
      { type: 'deck.setSlip', deck: 'right', enabled: true },
    ]);
  });

  it('turns the slipmat with the motor, not the record', () => {
    const { engine, context } = setup();
    const jog = resolveBehaviour({ binding: 'deck.jog' });
    expect(jog.kind).toBe('jog');
    if (jog.kind !== 'jog') return;
    expect(jog.motor(engine.getSnapshot(), context('left'))).toBe(0);
  });
});

describe('slip and the effects section (#101, #102)', () => {
  it('drives the club Mixer Model’s effects section, and shows it on its display', () => {
    const { engine, context } = setup(DEFAULT_BOOTH);
    const press = (binding: string, params: Record<string, string | number> = {}) => (resolveBehaviour({ binding }) as ButtonBehaviour).press(context(null, params), { shift: false });
    press('mixer.effectType', { effect: 'flanger' });
    press('mixer.effectTarget', { target: 'left' });
    press('mixer.effectBeats', { direction: 1 });
    press('mixer.effectBeats', { direction: 1 });
    press('mixer.effectBeats', { direction: -1 });
    (resolveBehaviour({ binding: 'mixer.effectLevel' }) as ContinuousBehaviour).write(0.3, context(null));
    press('mixer.effectOn');
    const { effects } = engine.getSnapshot().mixer;
    expect(effects).toMatchObject({ type: 'flanger', target: 'left', beats: 1, level: 0.3, on: true, available: true });
    expect((resolveBehaviour({ binding: 'mixer.effectType' }) as ButtonBehaviour).lit(engine.getSnapshot(), context(null, { effect: 'flanger' }))).toBe(true);
    expect(effectsDisplayModel(effects)).toEqual({ effect: 'FLANGER', beats: '1 BEAT', target: 'CH 1', level: '30%', on: true });
  });

  it('sharpens the battle Mixer Model’s crossfader with its curve control', () => {
    const { engine, context } = setup();
    const shape = resolveBehaviour({ binding: 'mixer.crossfaderShape' }) as ContinuousBehaviour;
    shape.write(1, context(null));
    expect(engine.getSnapshot().mixer.crossfader).toMatchObject({ shape: 1, curve: 'cut' });
    expect(shape.read(engine.getSnapshot(), context(null))).toBe(1);
    shape.write(0.2, context(null));
    expect(shape.read(engine.getSnapshot(), context(null))).toBeCloseTo(0.2, 9);
    // It has no effects section: the engine refuses one.
    engine.send({ type: 'mixer.setEffectOn', enabled: true });
    expect(engine.getSnapshot().mixer.effects).toMatchObject({ available: false, on: false });
  });
});

describe('the Booth’s gear in the engine (#102)', () => {
  it('maps each Deck Model onto the engine’s capabilities', () => {
    const booth = loadBooth(TURNTABLES);
    expect(deckModelCapabilities(booth.decks.left)).toEqual({ reverse: false, slip: false, keyLock: false, vinylMode: 'always', platterSpeeds: [33, 45], tempoRanges: [8, 16] });
    expect(deckModelCapabilities(booth.decks.right)).toMatchObject({ reverse: true, slip: false, vinylMode: 'always' });
    const digital = loadBooth(DEFAULT_BOOTH);
    expect(deckModelCapabilities(digital.decks.left)).toMatchObject({ reverse: true, slip: true, keyLock: true, vinylMode: 'switchable', platterSpeeds: [33] });
    expect(mixerModelCapabilities(booth.mixer)).toEqual({ eqBands: 3, effects: false });
    expect(mixerModelCapabilities(digital.mixer)).toEqual({ eqBands: 4, effects: true });
  });

  it('puts a newly placed model’s limits in force, before the night starts too', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
    applyBoothToEngine(engine, loadBooth(TURNTABLES));
    const { decks, mixer } = engine.getSnapshot();
    expect(decks.left.capabilities).toEqual(deckModelCapabilities(loadBooth(TURNTABLES).decks.left));
    expect(decks.left.vinylMode).toBe(true);
    expect(decks.right.capabilities.reverse).toBe(true);
    expect(mixer.eqBands).toEqual(['low', 'mid', 'high']);
    expect(mixer.effects.available).toBe(false);
    applyBoothToEngine(engine, loadBooth(DEFAULT_BOOTH));
    expect(engine.getSnapshot().decks.left.capabilities).toMatchObject({ slip: true, platterSpeeds: [33] });
    expect(engine.getSnapshot().mixer.eqBands).toHaveLength(4);
    expect(engine.getSnapshot().mixer.effects.available).toBe(true);
  });
});

describe('where the gear stands (#94)', () => {
  const booths: BoothChoice[] = [DEFAULT_BOOTH, TURNTABLES, { decks: { left: 'flagship-digital', right: 'vinyl-turntable' }, mixer: 'club-mixer' }];

  it('puts the Mixer Model in the middle and each Deck a gap from its side', () => {
    for (const choice of booths) {
      const gear = loadBooth(choice);
      const layout = gearLayout(gear);
      expect(layout.mixer).toBe(0);
      const mixerHalf = gear.mixer.body.size[0] / 2;
      expect(-layout.left - gear.decks.left.body.size[0] / 2 - mixerHalf).toBeCloseTo(GEAR_GAP, 9);
      expect(layout.right - gear.decks.right.body.size[0] / 2 - mixerHalf).toBeCloseTo(GEAR_GAP, 9);
    }
  });

  it('fits any Booth on the table', () => {
    const decks = GEAR_MANIFESTS.map((manifest) => validateManifest(manifest, behaviourCatalogue)).filter((model) => model.kind === 'deck');
    const mixers = GEAR_MANIFESTS.map((manifest) => validateManifest(manifest, behaviourCatalogue)).filter((model) => model.kind === 'mixer');
    for (const left of decks) {
      for (const right of decks) {
        for (const mixer of mixers) {
          const gear = { decks: { left, right }, mixer } as BoothGear;
          expect(gearSpan(gear), `${left.id} + ${mixer.id} + ${right.id}`).toBeLessThanOrEqual(TABLE_WIDTH);
        }
      }
    }
  });
});

describe('per-model budgets (#99)', () => {
  it('has a budget for every shipped model', () => {
    for (const manifest of GEAR_MANIFESTS) {
      const model = validateManifest(manifest, behaviourCatalogue);
      expect(budgetFor(model)).toBe(GEAR_BUDGETS[model.style]);
    }
  });

  it('measures the triangles, draw calls and own textures a gear group draws', () => {
    const root = new Group();
    const texture = new CanvasTexture({ width: 64, height: 32 } as unknown as HTMLCanvasElement);
    root.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: texture, envMap: new CanvasTexture({ width: 512, height: 512 } as unknown as HTMLCanvasElement) })));
    root.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: texture })));
    // A grab target nobody sees, and a hidden part, cost nothing.
    root.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial({ visible: false })));
    const hidden = new Mesh(new BoxGeometry());
    hidden.visible = false;
    root.add(hidden);
    expect(gearStats(root)).toEqual({ triangles: 24, drawCalls: 2, texturePixels: 64 * 32 });
  });
});
