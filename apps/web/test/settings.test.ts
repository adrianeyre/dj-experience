import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { SENSITIVITY_MAX } from '../src/app/booth3d/look.ts';
import { applySettingsChange, createSettingsStore, DEFAULT_SETTINGS, type Settings } from '../src/app/settings/settings.ts';
import { openRepository } from '../src/app/storage/repository.ts';

/** Lets the store's background writes land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('settings', () => {
  it('has every setting from PRD §10, with reduced-flash on and the warning not yet acknowledged', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      masterVolume: 1,
      crowdVolume: 0.8,
      cameraSensitivity: 1,
      graphics: 'medium',
      strobes: true,
      reducedFlash: true,
      photosensitivityAcknowledged: false,
      difficulty: 'forgiving',
      tutorialOffered: false,
      dropCamera: true,
      cosmetics: [],
      highlightClips: true,
    });
  });

  it('has the Drop camera on by default, which the player can turn off (#121)', () => {
    expect(applySettingsChange(DEFAULT_SETTINGS, { dropCamera: false }).dropCamera).toBe(false);
    expect(applySettingsChange(DEFAULT_SETTINGS, { dropCamera: 'no' }).dropCamera).toBe(true);
  });

  it('keeps only known Cosmetics, each once, and the same list when nothing changed (#120)', () => {
    const worn = applySettingsChange(DEFAULT_SETTINGS, { cosmetics: ['gold-headphones', 'nope', 'gold-headphones', 3, 'neon-booth-trim'] });
    expect(worn.cosmetics).toEqual(['gold-headphones', 'neon-booth-trim']);
    expect(applySettingsChange(worn, { cosmetics: ['gold-headphones', 'neon-booth-trim'] }).cosmetics).toBe(worn.cosmetics);
    expect(applySettingsChange(worn, { cosmetics: 'gold-headphones' }).cosmetics).toBe(worn.cosmetics);
  });

  it('has a Difficulty, forgiving by default, and ignores levels it does not know', () => {
    expect(applySettingsChange(DEFAULT_SETTINGS, { difficulty: 'tough' }).difficulty).toBe('tough');
    expect(applySettingsChange(DEFAULT_SETTINGS, { difficulty: 'nightmare' }).difficulty).toBe('forgiving');
  });

  it('keeps values in range and ignores values of the wrong type', () => {
    const changed = applySettingsChange(DEFAULT_SETTINGS, { masterVolume: 4, crowdVolume: -1, cameraSensitivity: 99, graphics: 'ultra', strobes: 'yes' });
    expect(changed).toEqual({ ...DEFAULT_SETTINGS, masterVolume: 1, crowdVolume: 0, cameraSensitivity: SENSITIVITY_MAX });
    expect(applySettingsChange(DEFAULT_SETTINGS, { masterVolume: Number.NaN }).masterVolume).toBe(1);
  });

  it('keeps reduced-flash mode on until the photosensitivity warning is acknowledged', () => {
    const store = createSettingsStore();
    store.update({ reducedFlash: false });
    expect(store.get().reducedFlash).toBe(true);
    store.acknowledgePhotosensitivity({ reducedFlash: false });
    expect(store.get()).toMatchObject({ photosensitivityAcknowledged: true, reducedFlash: false });
    // The player can turn it on again at any time, and off again.
    store.update({ reducedFlash: true });
    expect(store.get().reducedFlash).toBe(true);
    store.update({ reducedFlash: false });
    expect(store.get().reducedFlash).toBe(false);
  });

  it('shows the photosensitivity warning again on reset, turning reduced-flash mode back on', () => {
    const store = createSettingsStore();
    store.acknowledgePhotosensitivity({ reducedFlash: false });
    store.update({ strobes: false });
    store.resetPhotosensitivity();
    expect(store.get()).toMatchObject({ photosensitivityAcknowledged: false, reducedFlash: true, strobes: false });
    store.update({ reducedFlash: false });
    expect(store.get().reducedFlash).toBe(true);
  });

  it('can keep reduced-flash mode on when acknowledging the warning', () => {
    const store = createSettingsStore();
    store.acknowledgePhotosensitivity({ reducedFlash: true });
    expect(store.get()).toMatchObject({ photosensitivityAcknowledged: true, reducedFlash: true });
  });

  it('applies changes at once and tells subscribers', () => {
    const store = createSettingsStore();
    const seen: Settings[] = [];
    store.subscribe(() => seen.push(store.get()));
    store.update({ graphics: 'low' });
    store.update({ graphics: 'low' });
    expect(store.get().graphics).toBe('low');
    expect(seen).toHaveLength(1);
  });

  it('saves every change through the repository and loads it again after a reload', async () => {
    const factory = new IDBFactory();
    const store = createSettingsStore();
    await store.load(await openRepository({ indexedDB: factory }));
    store.update({
      masterVolume: 0.35,
      crowdVolume: 0.5,
      cameraSensitivity: 2.2,
      graphics: 'high',
      strobes: false,
      difficulty: 'tough',
      tutorialOffered: true,
      dropCamera: false,
      cosmetics: ['gold-headphones'],
      highlightClips: false,
    });
    store.acknowledgePhotosensitivity({ reducedFlash: false });
    await settle();

    const reloaded = createSettingsStore();
    await reloaded.load(await openRepository({ indexedDB: factory }));
    expect(reloaded.get()).toEqual({
      masterVolume: 0.35,
      crowdVolume: 0.5,
      cameraSensitivity: 2.2,
      graphics: 'high',
      strobes: false,
      reducedFlash: false,
      photosensitivityAcknowledged: true,
      difficulty: 'tough',
      tutorialOffered: true,
      dropCamera: false,
      cosmetics: ['gold-headphones'],
      highlightClips: false,
    });
  });

  it('remembers that the Tutorial has been offered, so it is offered on the first launch only (#82)', () => {
    expect(DEFAULT_SETTINGS.tutorialOffered).toBe(false);
    expect(applySettingsChange(DEFAULT_SETTINGS, { tutorialOffered: true }).tutorialOffered).toBe(true);
    expect(applySettingsChange({ ...DEFAULT_SETTINGS, tutorialOffered: true }, { tutorialOffered: 'yes' }).tutorialOffered).toBe(true);
  });

  it('keeps Highlight Clips on by default, and ignores a value of the wrong type (#114)', () => {
    expect(DEFAULT_SETTINGS.highlightClips).toBe(true);
    expect(applySettingsChange(DEFAULT_SETTINGS, { highlightClips: false }).highlightClips).toBe(false);
    expect(applySettingsChange(DEFAULT_SETTINGS, { highlightClips: 'no' }).highlightClips).toBe(true);
  });

  it('saves only the settings that changed', async () => {
    const repository = await openRepository({ indexedDB: new IDBFactory() });
    const store = createSettingsStore();
    await store.load(repository);
    store.update({ strobes: false });
    await settle();
    expect(await repository.list('settings')).toEqual([{ key: 'strobes', value: false }]);
  });

  it('ignores unknown or corrupt saved settings, and never loads reduced-flash off without the acknowledgement', async () => {
    const repository = await openRepository({ indexedDB: new IDBFactory() });
    await repository.set('settings', 'masterVolume', 'loud');
    await repository.set('settings', 'reducedFlash', false);
    await repository.set('settings', 'somethingOld', 1);
    const store = createSettingsStore();
    await store.load(repository);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
  });

  it('starts with the defaults in memory when storage is unavailable', async () => {
    const store = createSettingsStore();
    await store.load(await openRepository({ indexedDB: null }));
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    store.update({ masterVolume: 0.2 });
    expect(store.get().masterVolume).toBe(0.2);
  });
});
