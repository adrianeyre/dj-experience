/**
 * What a Sampler Model's screen shows (#176): the kit, the pad names, the
 * pattern grid with the playing step, the tempo and the sync source.
 */
import { DEFAULT_SAMPLER_UNIT, SAMPLER_KITS, type SamplerUnitSnapshot } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { samplerScreenModel, samplerSyncText } from '../src/app/booth3d/sampler-screen.ts';

const unit = (change: Partial<SamplerUnitSnapshot> = {}): SamplerUnitSnapshot => ({
  ...DEFAULT_SAMPLER_UNIT,
  pads: SAMPLER_KITS[DEFAULT_SAMPLER_UNIT.kit],
  bpm: 124,
  syncDeck: 'left',
  step: null,
  ...change,
});

describe('a Sampler Model’s screen', () => {
  it('shows the kit, every pad’s name, the tempo and the sync source', () => {
    const model = samplerScreenModel(unit(), 0);
    expect(model.kit).toBe('Drums');
    expect(model.pads.map((pad) => pad.name)).toEqual([
      'Kick',
      'Clap',
      'Closed hat',
      'Open hat',
      'Snare',
      'Rim',
      'Shaker',
      'Cowbell',
      'Low tom',
      'Mid tom',
      'High tom',
      'Conga',
      'Crash',
      'Ride',
      'Clave',
      'Sub kick',
    ]);
    expect(model.tempo).toBe('124.0 BPM');
    expect(model.sync).toBe('Auto · Left Deck');
    expect(model.level).toBe('80%');
    expect(model.transport).toBe('STOPPED');
  });

  it('follows the kit picked', () => {
    const model = samplerScreenModel(unit({ kit: 'hype', pads: SAMPLER_KITS.hype }), 0);
    expect(model.kit).toBe('Hype');
    expect(model.pads[0]!.name).toBe('Hey!');
  });

  it('draws the pattern grid, a row of steps per pad, marking the selected pad', () => {
    const steps = Array.from({ length: 16 }, (_, pad) => (pad === 3 ? 'x...x...x...x...' : '................'));
    const model = samplerScreenModel(unit({ steps }), 3);
    expect(model.pads).toHaveLength(16);
    for (const pad of model.pads) expect(pad.steps).toHaveLength(16);
    expect(model.pads[3]!.steps.flatMap((on, step) => (on ? [step] : []))).toEqual([0, 4, 8, 12]);
    expect(model.pads[0]!.steps.some(Boolean)).toBe(false);
    expect(model.pads.filter((pad) => pad.selected).map((pad) => pad.name)).toEqual(['Open hat']);
    expect(model.selected).toBe('PAD 4 Open hat');
  });

  it('marks the playing step only while the Step Sequencer runs', () => {
    expect(samplerScreenModel(unit({ playing: true, step: 6 }), 0)).toMatchObject({ playingStep: 6, transport: 'PLAYING' });
    expect(samplerScreenModel(unit({ playing: false, step: 6 }), 0)).toMatchObject({ playingStep: null, transport: 'STOPPED' });
  });

  it('shows the on-board effect, lit while on, and a Pad Roll while one plays', () => {
    expect(samplerScreenModel(unit(), 0)).toMatchObject({ effect: { text: 'ECHO 1/2 · 50%', on: false }, roll: null });
    const busy = samplerScreenModel(unit({ effect: { type: 'pingPong', beats: 0.75, depth: 0.3, on: true }, roll: { pad: 2, division: 32 } }), 0);
    expect(busy).toMatchObject({ effect: { text: 'PING PONG 3/4 · 30%', on: true }, roll: 'ROLL PAD 3 · 1/32' });
  });

  it('names a pad by its own sample’s file name, where it has one', () => {
    const samples = DEFAULT_SAMPLER_UNIT.samples.map((name, pad) => (pad === 1 ? 'my vocal.wav' : name));
    const model = samplerScreenModel(unit({ samples }), 1);
    expect(model.pads[1]).toMatchObject({ name: 'my vocal', own: true });
    expect(model.pads[0]).toMatchObject({ name: 'Kick', own: false });
    expect(model.selected).toBe('PAD 2 my vocal');
  });

  it('says what each sync switch position is locked to', () => {
    expect(samplerSyncText({ sync: 'auto', syncDeck: 'right' })).toBe('Auto · Right Deck');
    expect(samplerSyncText({ sync: 'auto', syncDeck: null })).toBe('Auto · no Deck playing');
    expect(samplerSyncText({ sync: 'left', syncDeck: 'left' })).toBe('Left Deck');
    expect(samplerSyncText({ sync: 'right', syncDeck: null })).toBe('Right Deck · not playing');
    expect(samplerSyncText({ sync: 'free', syncDeck: null })).toBe('Free');
  });
});
