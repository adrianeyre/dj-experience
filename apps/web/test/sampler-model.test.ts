/**
 * The Sampler Model (#175, ADR-0056): its Gear Manifest kind, parsed and
 * validated like Deck and Mixer Models; the shipped model; the sampler slots
 * either side of the Decks; the camera's framing; and its controls reaching
 * the engine unit for its slot.
 */
import { createEngine, KIT_PADS, SEQUENCER_STEPS, type EngineCommand, type EngineEvent } from '@dj-experience/audio-engine';
import { EMPTY_PROGRESS as NO_PROGRESS, UNLOCKS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { boothFraming, DEFAULT_FRAMING, EYE_POSITION, FRAMING_ASPECT, MAX_FRAMING_FOV_DEGREES } from '../src/app/booth3d/framing.ts';
import { FOV_DEGREES, START_PITCH_DEGREES } from '../src/app/booth3d/look.ts';
import { behaviourCatalogue, resolveBehaviour, type BehaviourContext, type ButtonBehaviour, type ContinuousBehaviour } from '../src/app/gear/behaviours.ts';
import { DEFAULT_BOOTH, GEAR_MANIFESTS, loadBooth, type BoothChoice } from '../src/app/gear/booth.ts';
import { GEAR_GAP, gearExtent, gearLayout, gearSpan, SAMPLER_SLOTS, slotDeck, slotSampler } from '../src/app/gear/booth-layout.ts';
import { createBoothUi, flashPadsOnHits, PAD_FLASH_MS } from '../src/app/gear/booth-ui.ts';
import { budgetFor } from '../src/app/gear/budgets.ts';
import { boothIds, SAMPLER_MODELS } from '../src/app/gear/load.ts';
import { ManifestError, validateManifest, type SamplerModelManifest } from '../src/app/gear/manifest.ts';
import samplerJson from '../src/app/gear/models/step-sampler.json';
import { createSetupStore, DEFAULT_SETUP, resolveSetup } from '../src/app/set-setup.ts';

type Mutable = Record<string, unknown> & {
  controls: Record<string, unknown>[];
  capabilities: Record<string, unknown>;
  indicators: Record<string, unknown>[];
  body: Record<string, unknown>;
};
const sampler = () => structuredClone(samplerJson) as unknown as Mutable;
const behaviourOf = (control: Record<string, unknown>) => control['behaviour'] as { binding: string; params?: Record<string, number> };

function problems(manifest: unknown): string[] {
  try {
    validateManifest(manifest, behaviourCatalogue);
    return [];
  } catch (error) {
    if (error instanceof ManifestError) return error.problems;
    throw error;
  }
}

const TURNTABLES: BoothChoice = { decks: { left: 'vinyl-turntable', right: 'vinyl-turntable' }, mixer: 'club-mixer' };
const withSamplers = (choice: BoothChoice, samplers: NonNullable<BoothChoice['samplers']>): BoothChoice => ({ ...choice, samplers });

describe('the Sampler Model manifest kind', () => {
  it('ships one valid Sampler Model, about 0.40 m wide, with primitive parts and a 3D asset', () => {
    const model = validateManifest(samplerJson, behaviourCatalogue) as SamplerModelManifest;
    expect(model).toMatchObject({ kind: 'sampler', style: 'sampler', capabilities: { pads: KIT_PADS, steps: SEQUENCER_STEPS } });
    expect(model.body.size[0]).toBeCloseTo(0.4, 2);
    // Its 3D asset (#181) draws it once loaded; the parametric parts are the fallback (ADR-0048).
    expect(model.asset).toBe('step-sampler');
    expect(model.body.parts?.length).toBeGreaterThan(0);
    expect(SAMPLER_MODELS.map((m) => m.id)).toEqual([model.id]);
    expect(budgetFor(model)).toBeDefined();
  });

  it('has an original name and brand, as all the gear does (ADR-0023)', () => {
    const model = validateManifest(samplerJson, behaviourCatalogue);
    for (const text of [model.name, model.body.print!.brand, model.body.print!.model]) expect(text).not.toMatch(/pioneer|djs|alphatheta|roland|akai|mpc/i);
  });

  it('has a control for every pad and step, a transport, level, kit select and sync switch, and a screen', () => {
    const model = validateManifest(samplerJson, behaviourCatalogue);
    const bindings = model.controls.map((control) => behaviourOf(control as unknown as Record<string, unknown>));
    const indexes = (binding: string, param: string) =>
      bindings
        .filter((b) => b.binding === binding)
        .map((b) => b.params![param])
        .toSorted((a, b) => a! - b!);
    expect(indexes('sampler.pad', 'pad')).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(indexes('sampler.step', 'step')).toEqual(Array.from({ length: 16 }, (_, i) => i));
    for (const single of [
      'sampler.transport',
      'sampler.level',
      'sampler.kit',
      'sampler.sync',
      'sampler.strip',
      'sampler.effect',
      'sampler.effectBeats',
      'sampler.effectDepth',
      'sampler.effectOn',
    ]) {
      expect(bindings.filter((b) => b.binding === single), single).toHaveLength(1);
    }
    // The touch strip is a ribbon, and the new controls draw from primitives: the pinned asset version has no nodes for them yet.
    const strip = model.controls.find((control) => control.type === 'strip');
    expect(strip).toMatchObject({ id: 'strip', direction: 'away', range: { min: 0, max: 1, default: 0 } });
    for (const id of ['strip', 'fx', 'fx.beats', 'fx.depth', 'fx.on']) expect(model.controls.find((control) => control.id === id)?.mesh.node, id).toBeUndefined();
    expect(model.indicators.filter((indicator) => indicator.type === 'screen')).toHaveLength(1);
    // Every control sits on the top panel.
    const [width, , depth] = model.body.size;
    for (const control of model.controls) {
      expect(Math.abs(control.at[0]), control.id).toBeLessThan(width / 2);
      expect(Math.abs(control.at[1]), control.id).toBeLessThan(depth / 2);
    }
  });

  it('checks a touch strip’s range, length and direction', () => {
    const bad = sampler();
    const strip = bad.controls.find((control) => control['id'] === 'strip')!;
    strip['length'] = 0;
    strip['direction'] = 'up';
    strip['litColor'] = 'purple';
    expect(problems(bad)).toEqual(
      expect.arrayContaining([
        'controls[36] ("strip").length must be a positive number of metres',
        'controls[36] ("strip").direction must be one of away, toward, left, right',
        'controls[36] ("strip").litColor must be a colour like "#ff4f8b"',
      ]),
    );
    const knobStrip = sampler();
    knobStrip.controls.find((control) => control['id'] === 'level')!['behaviour'] = { binding: 'sampler.strip' };
    expect(problems(knobStrip).join('\n')).toContain('"sampler.strip" can\'t drive a knob; it needs a strip');
  });

  it('refuses a Sampler Model missing a pad, with two of a step, or without a transport, level, kit select, sync switch, touch strip, effect controls or screen', () => {
    const noPad = sampler();
    noPad.controls = noPad.controls.filter((control) => control['id'] !== 'pad.7');
    expect(problems(noPad)).toContain('controls need a "sampler.pad" control for every pad from 0 to 15; missing 6');

    const twoSteps = sampler();
    behaviourOf(twoSteps.controls.find((control) => control['id'] === 'step.2')!).params!['step'] = 0;
    expect(problems(twoSteps)).toEqual(
      expect.arrayContaining(['controls need a "sampler.step" control for every step from 0 to 15; missing 1', 'controls have two "sampler.step" controls for the same step']),
    );

    for (const [id, binding] of [
      ['transport', 'sampler.transport'],
      ['level', 'sampler.level'],
      ['kit', 'sampler.kit'],
      ['sync', 'sampler.sync'],
      ['strip', 'sampler.strip'],
      ['fx', 'sampler.effect'],
      ['fx.beats', 'sampler.effectBeats'],
      ['fx.depth', 'sampler.effectDepth'],
      ['fx.on', 'sampler.effectOn'],
    ]) {
      const missing = sampler();
      missing.controls = missing.controls.filter((control) => control['id'] !== id);
      expect(problems(missing).join('\n')).toContain(`exactly one "${binding}" control`);
    }

    const noScreen = sampler();
    noScreen.indicators = [];
    expect(problems(noScreen)).toContain('indicators need a "screen" for the Sampler Model\'s screen area');
  });

  it('checks a Sampler Model’s style, capabilities and parameters like any other model', () => {
    const bad = sampler();
    bad['style'] = 'club';
    bad.capabilities = { pads: 8, steps: 32 };
    expect(problems(bad)).toEqual(
      expect.arrayContaining([
        'style must be "sampler" for a Sampler Model',
        "capabilities.pads must be 16, as the engine's Sampler units have",
        "capabilities.steps must be 16, as the engine's Step Sequencer has",
      ]),
    );
    const outOfRange = sampler();
    behaviourOf(outOfRange.controls.find((control) => control['id'] === 'pad.1')!).params!['pad'] = 16;
    expect(problems(outOfRange).join('\n')).toContain('pad must be a whole number from 0 to 15');
    const kit = sampler();
    (kit.controls.find((control) => control['id'] === 'kit')!['range'] as Record<string, number>)['max'] = 5;
    expect(problems(kit).join('\n')).toContain('range must lie within 0 to 2 for "sampler.kit"');
  });

  it('keeps sampler behaviours on Sampler Models, and Deck behaviours off them', () => {
    const onSampler = sampler();
    onSampler.controls[0]!['behaviour'] = { binding: 'deck.load' };
    expect(problems(onSampler).join('\n')).toContain('"deck.load" belongs on a Deck Model');
    const deck = structuredClone(GEAR_MANIFESTS[0]) as Mutable;
    const button = deck.controls.find((control) => control['type'] === 'button')!;
    button['behaviour'] = { binding: 'sampler.transport' };
    expect(problems(deck).join('\n')).toContain('"sampler.transport" belongs on a Sampler Model');
  });
});

describe('the sampler slots in the Booth', () => {
  it('are empty by default, and nothing moves with no sampler placed', () => {
    for (const choice of [DEFAULT_BOOTH, TURNTABLES]) {
      const gear = loadBooth(choice);
      expect(gear.samplers).toBeUndefined();
      const layout = gearLayout(gear);
      expect(Object.keys(layout).toSorted()).toEqual(['left', 'mixer', 'right']);
      const mixerHalf = gear.mixer.body.size[0] / 2;
      expect(layout.right).toBeCloseTo(mixerHalf + GEAR_GAP + gear.decks.right.body.size[0] / 2, 9);
      expect(gearSpan(gear)).toBeCloseTo(gear.decks.left.body.size[0] + gear.mixer.body.size[0] + gear.decks.right.body.size[0] + 2 * GEAR_GAP, 9);
    }
  });

  it('puts one sampler outside its Deck, a gap away, and leaves the rest where it was', () => {
    const without = loadBooth(TURNTABLES);
    const gear = loadBooth(withSamplers(TURNTABLES, { right: 'step-sampler' }));
    expect(gear.samplers?.left).toBeUndefined();
    const layout = gearLayout(gear);
    expect({ left: layout.left, mixer: layout.mixer, right: layout.right }).toEqual(gearLayout(without));
    expect(layout.leftSampler).toBeUndefined();
    const placed = gear.samplers!.right!;
    expect(layout.rightSampler! - placed.body.size[0] / 2 - (layout.right + gear.decks.right.body.size[0] / 2)).toBeCloseTo(GEAR_GAP, 9);
    expect(gearExtent(gear).left).toBeCloseTo(gearExtent(without).left, 9);
    expect(gearSpan(gear)).toBeCloseTo(gearSpan(without) + GEAR_GAP + placed.body.size[0], 9);
  });

  it('puts two samplers either end: sampler, Deck, Mixer, Deck, sampler', () => {
    const gear = loadBooth(withSamplers(TURNTABLES, { left: 'step-sampler', right: 'step-sampler' }));
    const layout = gearLayout(gear);
    const order = (['leftSampler', 'left', 'mixer', 'right', 'rightSampler'] as const).map((slot) => layout[slot]!);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    const { left, right } = gear.samplers!;
    expect(layout.left - gear.decks.left.body.size[0] / 2 - (layout.leftSampler! + left!.body.size[0] / 2)).toBeCloseTo(GEAR_GAP, 9);
    expect(layout.leftSampler).toBeCloseTo(-layout.rightSampler!, 9);
    const span = gear.decks.left.body.size[0] + gear.mixer.body.size[0] + gear.decks.right.body.size[0] + left!.body.size[0] + right!.body.size[0] + 4 * GEAR_GAP;
    expect(gearSpan(gear)).toBeCloseTo(span, 9);
    expect(boothIds(gear)).toEqual({ decks: TURNTABLES.decks, mixer: 'club-mixer', samplers: { left: 'step-sampler', right: 'step-sampler' } });
  });

  it('names each slot’s Deck or engine unit', () => {
    expect(SAMPLER_SLOTS).toEqual({ left: 'leftSampler', right: 'rightSampler' });
    expect([slotDeck('left'), slotDeck('mixer'), slotDeck('leftSampler')]).toEqual(['left', null, null]);
    expect([slotSampler('rightSampler'), slotSampler('right'), slotSampler('mixer')]).toEqual(['right', null, null]);
  });

  it('refuses another kind of model in a sampler slot', () => {
    expect(() => loadBooth(withSamplers(DEFAULT_BOOTH, { left: 'club-mixer' }))).toThrow('The Booth asks for "club-mixer" as a Sampler Model, but it is a Mixer Model');
    expect(() => loadBooth({ ...DEFAULT_BOOTH, mixer: 'step-sampler' })).toThrow('as a Mixer Model, but it is a Sampler Model');
  });
});

/** The Booth's table top, as `TABLE_HEIGHT` in the Booth scene. */
const TABLE_TOP = 0.9;

/** Where a point lands across a 16:9 screen with a framing at the start look: -1 is the left edge, 1 the right. */
function across(framing: { fovDegrees: number; eye: readonly number[] }, point: readonly [number, number, number]): number {
  const pitch = (-START_PITCH_DEGREES * Math.PI) / 180;
  const [x, y, z] = point.map((value, axis) => value - framing.eye[axis]!) as [number, number, number];
  const ahead = -y * Math.sin(pitch) - z * Math.cos(pitch);
  return x / ahead / (Math.tan((framing.fovDegrees * Math.PI) / 360) * FRAMING_ASPECT);
}

describe('the camera’s default framing', () => {
  it('stays as it was without samplers', () => {
    for (const choice of [DEFAULT_BOOTH, TURNTABLES]) expect(boothFraming(loadBooth(choice), TABLE_TOP)).toBe(DEFAULT_FRAMING);
    expect(DEFAULT_FRAMING).toEqual({ fovDegrees: FOV_DEGREES, eye: EYE_POSITION });
  });

  it('widens to fit one or two samplers, with both front corners of the gear on screen', () => {
    const one = loadBooth(withSamplers(TURNTABLES, { left: 'step-sampler' }));
    const two = loadBooth(withSamplers(TURNTABLES, { left: 'step-sampler', right: 'step-sampler' }));
    const framings = [boothFraming(one, TABLE_TOP), boothFraming(two, TABLE_TOP)] as const;
    expect(framings[0].fovDegrees).toBeGreaterThan(FOV_DEGREES);
    expect(framings[1].fovDegrees).toBeLessThanOrEqual(MAX_FRAMING_FOV_DEGREES);
    // The camera stays centred, so one sampler needs the same room as two: the gear reaches as far on one side.
    expect(framings[0]).toEqual(framings[1]);
    // The eye steps back and up, along the line it looks down, never sideways.
    for (const framing of framings) {
      expect(framing.eye[0]).toBe(0);
      expect(framing.eye[1] - EYE_POSITION[1]).toBeCloseTo(framing.eye[2] - EYE_POSITION[2], 9);
      expect(framing.eye[2]).toBeGreaterThanOrEqual(EYE_POSITION[2]);
    }
    [one, two].forEach((gear, index) => {
      const { left, right } = gearExtent(gear);
      const front = -0.05 + 0.45 / 2;
      expect(across(framings[index]!, [-left, TABLE_TOP, front])).toBeGreaterThanOrEqual(-1);
      expect(across(framings[index]!, [right, TABLE_TOP, front])).toBeLessThanOrEqual(1);
    });
    // Without the new framing, two samplers' outer corners would be off screen.
    const { left } = gearExtent(two);
    expect(across(DEFAULT_FRAMING, [-left, TABLE_TOP, -0.05 + 0.45 / 2])).toBeLessThan(-1);
  });
});

const button = (binding: string) => resolveBehaviour({ binding }) as ButtonBehaviour;
const knob = (binding: string) => resolveBehaviour({ binding }) as ContinuousBehaviour;
const stripBehaviour = () => resolveBehaviour({ binding: 'sampler.strip' }) as ContinuousBehaviour;

/** An engine and a Sampler Model in the right sampler slot, recording what its controls send. */
function samplerSetup() {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: () => Promise.reject(new Error('These tests load no audio')) }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const model = loadBooth(withSamplers(DEFAULT_BOOTH, { right: 'step-sampler' })).samplers!.right!;
  const ui = createBoothUi();
  const context = (params: Record<string, number> = {}): BehaviourContext => ({ engine, ui, deck: null, sampler: 'right', params, model });
  return { sent, engine, ui, context };
}

describe('a Sampler Model’s controls', () => {
  it('send the engine’s commands for the unit in their slot', () => {
    const { sent, engine, ui, context } = samplerSetup();
    button('sampler.pad').press(context({ pad: 5 }), { shift: false });
    expect(ui.selectedPad('right')).toBe(5);
    button('sampler.step').press(context({ step: 3 }), { shift: false });
    button('sampler.transport').press(context(), { shift: false });
    knob('sampler.level').write(0.5, context());
    knob('sampler.kit').write(1.8, context());
    knob('sampler.sync').write(3, context());
    knob('sampler.effect').write(1, context());
    knob('sampler.effectBeats').write(3, context());
    knob('sampler.effectDepth').write(0.3, context());
    button('sampler.effectOn').press(context(), { shift: false });
    // The touch strip rolls the selected pad (5) at the zone touched, and stops when let go.
    stripBehaviour().write(0.3, context());
    expect(stripBehaviour().read(engine.getSnapshot(), context())).toBeCloseTo(0.375);
    expect(button('sampler.pad').lit(engine.getSnapshot(), context({ pad: 5 }))).toBe(true);
    stripBehaviour().write(0, context());
    expect(stripBehaviour().read(engine.getSnapshot(), context())).toBe(0);
    expect(sent.slice(6)).toEqual([
      { type: 'sampler.setEffect', sampler: 'right', effect: 'pingPong' },
      { type: 'sampler.setEffectBeats', sampler: 'right', beats: 1 },
      { type: 'sampler.setEffectDepth', sampler: 'right', depth: 0.3 },
      { type: 'sampler.setEffectOn', sampler: 'right', on: true },
      { type: 'sampler.startRoll', sampler: 'right', pad: 5, division: 8 },
      { type: 'sampler.stopRoll', sampler: 'right' },
    ]);
    expect(button('sampler.effectOn').lit(engine.getSnapshot(), context())).toBe(true);
    expect(knob('sampler.effect').read(engine.getSnapshot(), context())).toBe(1);
    expect(sent.slice(0, 6)).toEqual([
      { type: 'sampler.trigger', sampler: 'right', pad: 5 },
      { type: 'sampler.setStep', sampler: 'right', pad: 5, step: 3, on: true },
      { type: 'sampler.setPlaying', sampler: 'right', playing: true },
      { type: 'sampler.setLevel', sampler: 'right', level: 0.5 },
      { type: 'sampler.setKit', sampler: 'right', kit: 'hype' },
      { type: 'sampler.setSync', sampler: 'right', sync: 'free' },
    ]);
    const snapshot = engine.getSnapshot();
    expect(button('sampler.step').lit(snapshot, context({ step: 3 }))).toBe(true);
    expect(knob('sampler.kit').read(snapshot, context())).toBe(2);
    expect(snapshot.sampler.units.left).toMatchObject({ kit: 'drums', playing: false });
  });
});

describe('a Sampler Model’s lights (#176)', () => {
  it('light a pad when it’s hit, from any input, for a moment', () => {
    const { engine, ui, context } = samplerSetup();
    // The engine plays pads only once the night has started, so this one stands in for it, sending the event the engine sends.
    const listeners = new Set<(event: EngineEvent) => void>();
    flashPadsOnHits({ getSnapshot: engine.getSnapshot, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) }, ui);
    const hit = (event: EngineEvent) => listeners.forEach((listener) => listener(event));
    const pad = button('sampler.pad');
    expect(pad.lit(engine.getSnapshot(), context({ pad: 2 }))).toBe(false);
    // Hit by a command, as the keyboard or MIDI would, not by the 3D pad: it still lights. Pad 3 on the Drums kit is the closed hat.
    const before = performance.now();
    expect(engine.getSnapshot().sampler.units.right.pads[2]).toBe('closedHat');
    hit({ type: 'SamplePadTriggered', pad: 'closedHat', sampler: 'right', landsInBeats: 0, seconds: 0.1 });
    // The HUD Sampler's pads, with no unit, light nothing.
    hit({ type: 'SamplePadTriggered', pad: 'kick', landsInBeats: 0, seconds: 0.1 });
    expect(pad.lit(engine.getSnapshot(), context({ pad: 0 }))).toBe(false);
    expect(pad.lit(engine.getSnapshot(), context({ pad: 2 }))).toBe(true);
    expect(pad.lit(engine.getSnapshot(), context({ pad: 3 }))).toBe(false);
    expect(ui.padFlashing('right', 2, before + PAD_FLASH_MS + 1)).toBe(false);
    // The other unit's pad 2 isn't lit.
    expect(ui.padFlashing('left', 2)).toBe(false);
  });

  it('light the pads the Step Sequencer plays, step by step', () => {
    const { engine, context } = samplerSetup();
    const pad = button('sampler.pad');
    const unit = engine.getSnapshot().sampler.units.right;
    // The default house pattern: the kick (pad 1) on every beat.
    const kick = unit.steps[0]!;
    expect(kick[0]).toBe('x');
    const running = (step: number) => ({
      ...engine.getSnapshot(),
      sampler: { ...engine.getSnapshot().sampler, units: { ...engine.getSnapshot().sampler.units, right: { ...unit, playing: true, step } } },
    });
    expect(pad.lit(running(0), context({ pad: 0 }))).toBe(true);
    expect(pad.lit(running(1), context({ pad: 0 }))).toBe(kick[1] === 'x');
    // Stopped, nothing is played.
    expect(pad.lit(engine.getSnapshot(), context({ pad: 0 }))).toBe(false);
  });

  it('show the selected pad’s steps, with the playing step lit by flipping it', () => {
    const { engine, ui, context } = samplerSetup();
    const step = button('sampler.step');
    const unit = engine.getSnapshot().sampler.units.right;
    ui.setSelectedPad('right', 0);
    const at = (playing: boolean, now: number | null) => ({
      ...engine.getSnapshot(),
      sampler: { ...engine.getSnapshot().sampler, units: { ...engine.getSnapshot().sampler.units, right: { ...unit, playing, step: now } } },
    });
    const row = unit.steps[0]!;
    const off = [...row].findIndex((cell) => cell === '.');
    // Stopped: the steps that are on.
    expect(step.lit(at(false, null), context({ step: 0 }))).toBe(true);
    expect(step.lit(at(false, null), context({ step: off }))).toBe(false);
    // Running: the playing step flips, so it shows whether it's on or off.
    expect(step.lit(at(true, off), context({ step: off }))).toBe(true);
    expect(step.lit(at(true, 0), context({ step: 0 }))).toBe(false);
    expect(step.lit(at(true, off), context({ step: 0 }))).toBe(true);
  });
});

describe('the Booth choice with samplers', () => {
  it('keeps a Sampler Model in a slot, and empties a slot set to null', () => {
    const store = createSetupStore(() => NO_PROGRESS, DEFAULT_SETUP);
    expect(store.get().booth.samplers).toBeUndefined();
    store.update({ mode: 'freePlay', samplers: { left: 'step-sampler', right: 'step-sampler' } });
    expect(store.get().booth.samplers).toEqual({ left: 'step-sampler', right: 'step-sampler' });
    store.update({ samplers: { left: null } });
    expect(store.get().booth.samplers).toEqual({ right: 'step-sampler' });
    store.update({ decks: { left: 'vinyl-turntable' } });
    expect(store.get().booth.samplers).toEqual({ right: 'step-sampler' });
  });

  it('empties a slot whose Sampler Model is locked in a Career, until its XP is reached (#177)', () => {
    const xp = UNLOCKS.find((unlock) => unlock.id === 'step-sampler')!.xp;
    const store = createSetupStore(() => NO_PROGRESS, DEFAULT_SETUP);
    store.update({ mode: 'career', samplers: { left: 'step-sampler' } });
    expect(store.get().booth.samplers).toBeUndefined();
    const unlocked = createSetupStore(() => ({ ...NO_PROGRESS, xp }), DEFAULT_SETUP);
    unlocked.update({ mode: 'career', samplers: { left: 'step-sampler', right: 'step-sampler' } });
    expect(unlocked.get().booth.samplers).toEqual({ left: 'step-sampler', right: 'step-sampler' });
  });

  it('resolves a setup with samplers in Free Play unchanged', () => {
    const setup = { ...DEFAULT_SETUP, mode: 'freePlay' as const, booth: { ...DEFAULT_BOOTH, samplers: { left: 'step-sampler' } } };
    expect(resolveSetup(setup, NO_PROGRESS)).toBe(setup);
  });
});
