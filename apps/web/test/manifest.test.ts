import { afterEach, describe, expect, it } from 'vitest';
import { EQ_LAYOUTS } from '@dj-experience/audio-engine';
import { behaviourCatalogue, registerCustomBehaviour, SHARED_BEHAVIOURS, unregisterCustomBehaviour } from '../src/app/gear/behaviours.ts';
import { DEFAULT_BOOTH, GEAR_MANIFESTS, loadBooth } from '../src/app/gear/booth.ts';
import { ManifestError, validateManifest, type GearManifest } from '../src/app/gear/manifest.ts';
import deckJson from '../src/app/gear/models/compact-digital-deck.json';
import battleMixerJson from '../src/app/gear/models/battle-mixer.json';
import battleTurntableJson from '../src/app/gear/models/battle-turntable.json';
import clubMixerJson from '../src/app/gear/models/club-mixer.json';
import vinylTurntableJson from '../src/app/gear/models/vinyl-turntable.json';

const clone = <T>(value: T): T => structuredClone(value);
type Mutable = Record<string, unknown> & { controls: Record<string, unknown>[]; capabilities: Record<string, unknown>; indicators: Record<string, unknown>[] };
const deck = () => clone(deckJson) as unknown as Mutable;
/** The three-band battle Mixer Model. */
const mixer = () => clone(battleMixerJson) as unknown as Mutable;
const clubMixer = () => clone(clubMixerJson) as unknown as Mutable;
const turntable = () => clone(vinylTurntableJson) as unknown as Mutable;
const control = (model: Mutable, id: string) => model.controls.find((c) => c['id'] === id)!;

/** Validates and returns the problems, or [] when valid. */
function problems(manifest: unknown): string[] {
  try {
    validateManifest(manifest, behaviourCatalogue);
    return [];
  } catch (error) {
    if (error instanceof ManifestError) return error.problems;
    throw error;
  }
}

afterEach(() => unregisterCustomBehaviour('test.wobble'));

describe('the shipped gear manifests', () => {
  it('are valid', () => {
    for (const manifest of GEAR_MANIFESTS) expect(problems(manifest)).toEqual([]);
  });

  it('put the compact digital Deck Model on both Decks and the club Mixer Model in the middle', () => {
    const booth = loadBooth();
    expect(booth.decks.left.id).toBe('compact-digital');
    expect(booth.decks.right).toBe(booth.decks.left);
    expect(booth.mixer.id).toBe(DEFAULT_BOOTH.mixer);
  });

  it('give the Deck Model every Phase 2 control', () => {
    const bindings = new Set(loadBooth().decks.left.controls.map((c) => ('binding' in c.behaviour ? c.behaviour.binding : `custom:${c.behaviour.custom}`)));
    for (const binding of [
      'deck.load',
      'deck.playPause',
      'deck.cue',
      'deck.hotCue',
      'deck.loopIn',
      'deck.loopOut',
      'deck.reloopExit',
      'deck.loopHalve',
      'deck.loopDouble',
      'deck.beatJump',
      'custom:deck.beatJumpSize',
      'deck.sync',
      'deck.tempo',
      'deck.tempoRange',
      'deck.keyLock',
      'deck.vinylMode',
      'deck.jog',
    ]) {
      expect(bindings, binding).toContain(binding);
    }
    const hotCues = loadBooth().decks.left.controls.filter((c) => 'binding' in c.behaviour && c.behaviour.binding === 'deck.hotCue');
    expect(hotCues).toHaveLength(8);
  });

  it('give the club Mixer Model every Channel control with a four-band EQ, the cue, the crossfader and an effects section', () => {
    const { mixer: model } = loadBooth();
    expect(model.id).toBe('club-mixer');
    const ids = model.controls.map((c) => c.id);
    for (const channel of ['left', 'right']) {
      for (const part of ['trim', 'eq.high', 'eq.high-mid', 'eq.low-mid', 'eq.low', 'filter', 'cue', 'fader']) expect(ids).toContain(`${channel}.${part}`);
    }
    expect(ids).toEqual(expect.arrayContaining(['cue-mix', 'split-cue', 'crossfader', 'crossfader-curve', 'master']));
    expect(model.capabilities).toMatchObject({ eqBands: 4, effects: true });
    const bindings = model.controls.map((c) => ('binding' in c.behaviour ? c.behaviour.binding : null));
    for (const binding of ['mixer.effectType', 'mixer.effectBeats', 'mixer.effectTarget', 'mixer.effectLevel', 'mixer.effectOn']) expect(bindings).toContain(binding);
    expect(model.indicators.map((indicator) => indicator.type)).toContain('effects');
  });

  it('give the battle Mixer Model a three-band EQ and a crossfader with a curve control, and no effects', () => {
    const model = loadBooth({ ...DEFAULT_BOOTH, mixer: 'battle-mixer' }).mixer;
    const ids = model.controls.map((c) => c.id);
    for (const channel of ['left', 'right']) {
      for (const part of ['trim', 'eq.high', 'eq.mid', 'eq.low', 'filter', 'cue', 'fader']) expect(ids).toContain(`${channel}.${part}`);
    }
    expect(model.capabilities).toMatchObject({ eqBands: 3, effects: false });
    const shape = model.controls.find((c) => c.id === 'crossfader-shape')!;
    expect(shape.type).toBe('knob');
    expect('binding' in shape.behaviour && shape.behaviour.binding).toBe('mixer.crossfaderShape');
  });

  it('ship five digital and four vinyl Deck Models, and a club and a battle Mixer Model (#94)', () => {
    const models = GEAR_MANIFESTS.map((manifest) => validateManifest(manifest, behaviourCatalogue));
    const decks = models.filter((model) => model.kind === 'deck');
    expect(decks.filter((model) => model.style === 'digital').map((model) => model.id)).toEqual(['compact-digital', 'flagship-digital', 'club-digital', 'apex-digital', 'neon-digital']);
    expect(decks.filter((model) => model.style === 'vinyl').map((model) => model.id)).toEqual(['vinyl-turntable', 'battle-turntable', 'studio-turntable', 'vintage-turntable']);
    const mixers = models.filter((model) => model.kind === 'mixer');
    expect(mixers.map((model) => [model.id, model.style])).toEqual([
      ['club-mixer', 'club'],
      ['battle-mixer', 'battle'],
    ]);
  });

  it('use original names with no real trademarks', () => {
    const trademarks = /pioneer|alphatheta|technics|\bcdj|\bxdj|\bsl-?1200|\bpdx|\brane\b|allen|denon|numark|vestax|rekordbox|serato|\bdjm/i;
    for (const manifest of GEAR_MANIFESTS) {
      const model = validateManifest(manifest, behaviourCatalogue);
      const printed = [model.name, model.body.print?.brand, model.body.print?.model, ...(model.body.print?.sections ?? []).map((section) => section.label), ...model.controls.map((c) => c.label)];
      for (const text of printed) expect(text ?? '').not.toMatch(trademarks);
      expect(model.body.print?.brand).toBe('Kova');
    }
  });

  it('give every vinyl Deck Model a platter, a tonearm, start/stop, 33/45, a pitch fader and range, and pitch reset', () => {
    for (const id of ['vinyl-turntable', 'battle-turntable']) {
      const model = loadBooth({ ...DEFAULT_BOOTH, decks: { left: id, right: id } }).decks.left;
      const bindings = model.controls.map((c) => ('binding' in c.behaviour ? c.behaviour.binding : null));
      for (const binding of ['deck.jog', 'deck.needleDrop', 'deck.startStop', 'deck.platterSpeed', 'deck.tempo', 'deck.tempoRange', 'deck.tempoReset']) expect(bindings, `${id} ${binding}`).toContain(binding);
      expect(model.capabilities.platterSpeeds).toEqual([33, 45]);
      expect(bindings.includes('deck.reverse'), id).toBe(model.capabilities.reverse);
      expect(model.controls.find((c) => c.type === 'jog')).toMatchObject({ platter: expect.objectContaining({ recordRadius: expect.any(Number) }) });
    }
  });

  it('give the digital Deck Models slip and reverse', () => {
    for (const id of ['compact-digital', 'flagship-digital']) {
      const model = loadBooth({ ...DEFAULT_BOOTH, decks: { left: id, right: id } }).decks.left;
      expect(model.capabilities).toMatchObject({ reverse: true, slip: true });
      const bindings = model.controls.map((c) => ('binding' in c.behaviour ? c.behaviour.binding : null));
      expect(bindings).toEqual(expect.arrayContaining(['deck.reverse', 'deck.slip']));
    }
  });

  it('only use shared behaviours that exist', () => {
    expect(SHARED_BEHAVIOURS).toContain('mixer.cueMix');
  });
});

describe('manifest validation', () => {
  it('rejects something that is not a manifest', () => {
    expect(() => validateManifest(null, behaviourCatalogue)).toThrow(ManifestError);
    expect(problems({ kind: 'turntable' })).toEqual(expect.arrayContaining(['kind must be "deck", "mixer" or "sampler"']));
  });

  it('names the model and lists every problem in the error message', () => {
    const bad = deck();
    control(bad, 'tempo')['range'] = { min: 1, max: -1, default: 0 };
    control(bad, 'play')['mode'] = 'hold';
    expect(() => validateManifest(bad, behaviourCatalogue)).toThrow(
      /Gear manifest "compact-digital" is not a valid gear manifest:\n {2}- controls\[\d+\] \("play"\)\.mode must be one of momentary, toggle, trigger\n {2}- controls\[\d+\] \("tempo"\)\.range\.max \(-1\) must be greater than min \(1\)/,
    );
  });

  it('checks control types, ranges and geometry', () => {
    const bad = deck();
    control(bad, 'jog')['edgeFrom'] = 1.5;
    control(bad, 'cue')['type'] = 'slider';
    control(bad, 'load')['at'] = [0];
    control(bad, 'sync')['mesh'] = { primitive: 'sphere' };
    control(bad, 'tempo')['range'] = { min: -1, max: 1, default: 2 };
    expect(problems(bad)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\("jog"\)\.edgeFrom must be a fraction between 0 and 1/),
        expect.stringMatching(/\("cue"\)\.type must be one of knob, fader, button, jog, tonearm, strip, not "slider"/),
        expect.stringMatching(/\("load"\)\.at must be \[x, z\] in metres/),
        expect.stringMatching(/\("sync"\)\.mesh must be a "box", "roundedBox", "cylinder" or "knob" primitive/),
        expect.stringMatching(/\("tempo"\)\.range\.default \(2\) must be between min and max/),
      ]),
    );
  });

  it('rejects duplicate ids', () => {
    const bad = deck();
    control(bad, 'sync')['id'] = 'play';
    expect(problems(bad)).toEqual([expect.stringMatching(/id "play" is used by another control/)]);
  });

  it('rejects an unknown behaviour, or one on the wrong kind of control', () => {
    const bad = deck();
    control(bad, 'sync')['behaviour'] = { binding: 'deck.teleport' };
    control(bad, 'play')['behaviour'] = { binding: 'deck.tempo' };
    control(bad, 'load')['behaviour'] = { binding: 'mixer.splitCue' };
    expect(problems(bad)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\("sync"\)\.behaviour\.binding "deck\.teleport" is not a known behaviour/),
        expect.stringMatching(/\("play"\): "deck\.tempo" can't drive a button; it needs a knob or fader/),
        expect.stringMatching(/\("load"\): "mixer\.splitCue" belongs on a Mixer Model/),
      ]),
    );
  });

  it('keeps ranges inside what the engine accepts', () => {
    const bad = mixer();
    control(bad, 'left.fader')['range'] = { min: -1, max: 1, default: 0 };
    expect(problems(bad)).toEqual([expect.stringMatching(/\("left\.fader"\)\.range must lie within 0 to 1 for "mixer\.fader"/)]);
  });

  it('checks behaviour parameters against the model', () => {
    const bad = mixer();
    (control(bad, 'left.eq.mid')['behaviour'] as Record<string, unknown>)['params'] = { channel: 'left', band: 'lowMid' };
    (control(bad, 'right.trim')['behaviour'] as Record<string, unknown>)['params'] = { channel: 'centre' };
    expect(problems(bad)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\("left\.eq\.mid"\)\.behaviour\.params: band must be one of this Mixer's bands: low, mid, high/),
        expect.stringMatching(/\("right\.trim"\)\.behaviour\.params: channel must be "left" or "right"/),
      ]),
    );
    const deckBad = deck();
    (control(deckBad, 'hot-cue-a')['behaviour'] as Record<string, unknown>)['params'] = { index: 9 };
    expect(problems(deckBad)).toEqual([expect.stringMatching(/index must be a hot cue from 0 to 7/)]);
  });

  it('maps controls onto capability flags', () => {
    const noKeyLock = deck();
    noKeyLock.capabilities['keyLock'] = false;
    expect(problems(noKeyLock)).toEqual([expect.stringMatching(/\("key-lock"\): "deck\.keyLock" needs the "keyLock" capability/)]);

    const fourBand = mixer();
    fourBand.capabilities['eqBands'] = 4;
    expect(problems(fourBand)).toEqual(expect.arrayContaining([expect.stringMatching(/band must be one of this Mixer's bands: low, lowMid, highMid, high/)]));
    expect(EQ_LAYOUTS[4].bands).toHaveLength(4);

    const noReverse = deck();
    noReverse.capabilities['reverse'] = false;
    noReverse.capabilities['slip'] = false;
    expect(problems(noReverse)).toEqual(
      expect.arrayContaining([expect.stringMatching(/\("reverse"\): "deck\.reverse" needs the "reverse" capability/), expect.stringMatching(/\("slip"\): "deck\.slip" needs the "slip" capability/)]),
    );

    const noEffects = clubMixer();
    noEffects.capabilities['effects'] = false;
    expect(problems(noEffects)).toEqual(expect.arrayContaining([expect.stringMatching(/\("fx-on"\): "mixer\.effectOn" needs the "effects" capability/)]));
  });

  it('checks the turntable parts: platter speeds, a platter for the tonearm, and a tonearm that reaches the record', () => {
    const badSpeeds = turntable();
    badSpeeds.capabilities['platterSpeeds'] = [33, 78];
    expect(problems(badSpeeds)).toEqual(expect.arrayContaining([expect.stringMatching(/platterSpeeds/)]));

    const noPlatter = turntable();
    control(noPlatter, 'tonearm')['platter'] = 'nope';
    expect(problems(noPlatter)).toEqual(expect.arrayContaining([expect.stringMatching(/\("tonearm"\)\.platter/)]));

    const short = turntable();
    control(short, 'tonearm')['length'] = 0.05;
    expect(problems(short)).toEqual(expect.arrayContaining([expect.stringMatching(/\("tonearm"\)/)]));

    const digitalStartStop = deck();
    control(digitalStartStop, 'play')['behaviour'] = { binding: 'deck.startStop' };
    expect(problems(digitalStartStop).length).toBeGreaterThan(0);
    expect(problems(clone(battleTurntableJson))).toEqual([]);
  });

  it('rejects a bad indicator', () => {
    const bad = mixer();
    bad.indicators[0]!['source'] = 'booth';
    expect(problems(bad)).toEqual([expect.stringMatching(/indicators\[0\]\.source must be "left", "right" or "master"/)]);
  });

  it('accepts a primitive that names a node in a 3D asset', () => {
    const model = deck();
    control(model, 'play')['mesh'] = { primitive: 'cylinder', radius: 0.016, height: 0.008, node: 'PlayButton' };
    expect(problems(model)).toEqual([]);
  });

  it('needs a primitive as well as a node, to stand in until the asset loads', () => {
    const model = deck();
    control(model, 'play')['mesh'] = { node: 'PlayButton' };
    expect(problems(model)).toEqual([expect.stringMatching(/\("play"\)\.mesh must be a "box", "roundedBox", "cylinder" or "knob" primitive/)]);
  });

  it('rejects an empty node name', () => {
    const model = deck();
    (control(model, 'play')['mesh'] as Record<string, unknown>)['node'] = ' ';
    expect(problems(model)).toEqual([expect.stringMatching(/\("play"\)\.mesh\.node must name a node in the model's 3D asset/)]);
  });

  it('checks the asset id', () => {
    const model = deck();
    model['asset'] = 'Digital Deck.glb';
    expect(problems(model)).toEqual(['asset must be an asset id (lower-case letters, digits and dashes) when given']);
  });
});

describe('the custom behaviour escape hatch', () => {
  it('rejects a custom behaviour that is not registered', () => {
    const model = deck();
    control(model, 'sync')['behaviour'] = { custom: 'test.wobble' };
    expect(problems(model)).toEqual([expect.stringMatching(/behaviour\.custom "test\.wobble" is not registered; register it in code with registerCustomBehaviour\(\)/)]);
  });

  it('accepts a custom behaviour registered in code, with the same checks as a shared one', () => {
    registerCustomBehaviour('test.wobble', {
      kind: 'deck',
      controlTypes: ['button'],
      behaviour: { kind: 'button', lit: () => false, press: () => {} },
    });
    const model = deck();
    control(model, 'sync')['behaviour'] = { custom: 'test.wobble' };
    expect(problems(model)).toEqual([]);
    control(model, 'tempo')['behaviour'] = { custom: 'test.wobble' };
    expect(problems(model)).toEqual([expect.stringMatching(/"test\.wobble" can't drive a fader/)]);
  });

  it('cannot shadow a shared behaviour or register a name twice', () => {
    const definition = { kind: 'deck' as const, controlTypes: ['button' as const], behaviour: { kind: 'button' as const, lit: () => false, press: () => {} } };
    expect(() => registerCustomBehaviour('deck.sync', definition)).toThrow(/already a shared behaviour/);
    registerCustomBehaviour('test.wobble', definition);
    expect(() => registerCustomBehaviour('test.wobble', definition)).toThrow(/already registered/);
  });
});

describe('loading the Booth', () => {
  it('fails clearly for a missing or mismatched model', () => {
    expect(() => loadBooth({ ...DEFAULT_BOOTH, mixer: 'nope' })).toThrow('The Booth asks for gear "nope", but there is no such manifest');
    expect(() => loadBooth({ ...DEFAULT_BOOTH, mixer: 'compact-digital' })).toThrow('asks for "compact-digital" as a Mixer Model, but it is a Deck Model');
  });

  it('fails at load when any manifest is invalid', () => {
    const bad = mixer() as unknown as GearManifest & Mutable;
    control(bad, 'master')['range'] = { min: 0, max: 2, default: 1 };
    expect(() => loadBooth(DEFAULT_BOOTH, [deckJson, bad])).toThrow(ManifestError);
  });
});

describe('the five newer Deck Models', () => {
  const models = GEAR_MANIFESTS.map((manifest) => validateManifest(manifest, behaviourCatalogue));
  const deckModel = (id: string) => {
    const model = models.find((candidate) => candidate.id === id);
    if (model?.kind !== 'deck') throw new Error(`no Deck Model ${id}`);
    return model;
  };
  const NEW = ['club-digital', 'apex-digital', 'neon-digital', 'studio-turntable', 'vintage-turntable'];

  it('each have a name and look of their own, and draw from parametric parts', () => {
    const names = new Set(models.map((model) => model.name));
    expect(names.size).toBe(models.length);
    const looks = new Set(models.filter((model) => model.kind === 'deck').map((model) => `${model.body.color}/${model.body.print?.accent}`));
    expect(looks.size).toBe(models.filter((model) => model.kind === 'deck').length);
    for (const id of NEW) {
      const model = deckModel(id);
      expect(model.asset, id).toBeUndefined();
      expect(model.body.print?.model, id).toBe(model.name.replace(/^Kova /, ''));
    }
  });

  it('play differently: a starter deck with four hot cues and no slip, a slow belt-drive, a turntable with a wide tempo range', () => {
    const neon = deckModel('neon-digital');
    expect(neon.capabilities).toMatchObject({ hotCues: 4, slip: false });
    expect(neon.controls.filter((item) => 'binding' in item.behaviour && item.behaviour.binding === 'deck.hotCue')).toHaveLength(4);
    const startStop = (id: string) => deckModel(id).controls.find((item) => 'binding' in item.behaviour && item.behaviour.binding === 'deck.startStop')!.behaviour.params;
    expect(Number(startStop('vintage-turntable')!['brakeSeconds'])).toBeGreaterThan(Number(startStop('vinyl-turntable')!['brakeSeconds']));
    expect(deckModel('vintage-turntable').capabilities.tempoRanges).toEqual([8]);
    expect(deckModel('studio-turntable').capabilities.tempoRanges).toContain(50);
  });

  it('can each be put on either Deck', () => {
    for (const id of NEW) {
      const booth = loadBooth({ ...DEFAULT_BOOTH, decks: { left: id, right: id } });
      expect(booth.decks.left.id).toBe(id);
      expect(booth.decks.right.id).toBe(id);
    }
  });
});
