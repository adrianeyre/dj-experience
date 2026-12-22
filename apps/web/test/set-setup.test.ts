/**
 * The menu's picks (#79, #81, #82): the Mode, the challenge, and the Booth
 * builder's Deck Models, Mixer Model and Venue, with locks from XP that Free
 * Play lifts; the Career XP that unlocks them; and the Tutorial's Tracks.
 */
import { CHALLENGES, EMPTY_PROGRESS, TUTORIAL_STEP_IDS, UNLOCKS, VENUE_LADDER, type Progress } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BOOTH, loadBooth } from '../src/app/gear/booth.ts';
import { boothIds, buildBooth, DECK_MODELS, gearLoad, MIXER_MODELS, SAMPLER_MODELS } from '../src/app/gear/load.ts';
import { createSetupStore, DEFAULT_SETUP, isVenueId, playedBooth, resolveSetup, setupChallenge, venueAvailability, venueChoices } from '../src/app/set-setup.ts';
import { BUNDLED_TRACKS, deckTrackName } from '../src/app/tracks/bundled.ts';
import { TUTORIAL_LOADS, TUTORIAL_TRACKS } from '../src/app/tutorial/tracks.ts';

const silverDeck = UNLOCKS.find((unlock) => unlock.id === 'vinyl-turntable')!;
const silverMixer = UNLOCKS.find((unlock) => unlock.id === 'battle-mixer')!;
const withXp = (xp: number): Progress => ({ ...EMPTY_PROGRESS, xp });
const none = () => EMPTY_PROGRESS;

describe('the gear the Booth builder offers', () => {
  it('loads every manifest, with more than one Deck Model and Mixer Model to pick from', () => {
    expect(gearLoad.ok).toBe(true);
    expect(DECK_MODELS.map((model) => model.id)).toEqual([
      'compact-digital',
      'flagship-digital',
      'club-digital',
      'apex-digital',
      'neon-digital',
      'vinyl-turntable',
      'battle-turntable',
      'studio-turntable',
      'vintage-turntable',
    ]);
    expect(MIXER_MODELS.map((model) => model.id)).toEqual(['club-mixer', 'battle-mixer']);
  });

  it('has every Deck Model and Mixer Model in the unlock table, with the starting gear unlocked from the start', () => {
    const kinds = { deck: 'deckModel', mixer: 'mixerModel', sampler: 'samplerModel' } as const;
    for (const model of [...DECK_MODELS, ...MIXER_MODELS, ...SAMPLER_MODELS]) expect(UNLOCKS.find((unlock) => unlock.id === model.id)?.kind).toBe(kinds[model.kind]);
    // The Sampler Model is an XP Unlock (#177): a Booth starts without one.
    for (const model of SAMPLER_MODELS) expect(UNLOCKS.find((unlock) => unlock.id === model.id)?.xp).toBeGreaterThan(0);
    expect(UNLOCKS.find((unlock) => unlock.id === DEFAULT_BOOTH.mixer)?.xp).toBe(0);
    expect(silverDeck.xp).toBeGreaterThan(0);
    expect(silverMixer.xp).toBeGreaterThan(0);
  });

  it('builds the chosen Booth from the manifests, any Deck Model on either Deck', () => {
    const built = buildBooth({ decks: { left: silverDeck.id, right: 'compact-digital' }, mixer: silverMixer.id });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(boothIds(built.gear)).toEqual({ decks: { left: 'vinyl-turntable', right: 'compact-digital' }, mixer: 'battle-mixer' });
    expect(built.gear.decks.left.name).toBe('Kova DD-12 Direct Drive');
    // A different EQ layout from the starting Mixer; the engine follows the Mixer Model picked (applyBoothToEngine).
    expect(built.gear.mixer.capabilities.eqBands).not.toBe(loadBooth(DEFAULT_BOOTH).mixer.capabilities.eqBands);
  });

  it('says what’s wrong with a Booth that can’t be built', () => {
    expect(buildBooth({ ...DEFAULT_BOOTH, mixer: 'nope' })).toEqual({ ok: false, message: 'The Booth asks for gear "nope", but there is no such manifest' });
  });
});

describe('the Venues', () => {
  it('follow the Career’s ladder, then the Venues off it in the order they unlock, then the Seasonal Venues, every one of them built', () => {
    const choices = venueChoices();
    const ids = choices.map((choice) => choice.id);
    expect(ids.slice(0, VENUE_LADDER.length)).toEqual(VENUE_LADDER.map((rung) => rung.id));
    expect(ids.slice(VENUE_LADDER.length)).toEqual([
      'pirate-radio',
      'jazz-cellar',
      'beach-bar',
      'silent-disco',
      'roller-disco',
      'river-boat',
      'wedding',
      'casino-lounge',
      'car-park',
      'rooftop',
      'forest-rave',
      'aquarium',
      'ski-lodge',
      'desert-rave',
      'space-station',
      'arena',
      'new-years-eve',
    ]);
    expect(ids.every(isVenueId)).toBe(true);
    expect(choices.find((choice) => choice.id === 'new-years-eve')?.season).toBe("New Year's Eve");
    expect(choices.find((choice) => choice.id === 'club')?.season).toBeNull();
  });

  it("open the New Year's Eve Venue only in its season, in every Mode (#119)", () => {
    const june = new Date(2026, 5, 1, 12);
    const nye = new Date(2026, 11, 31, 12);
    expect(venueAvailability('new-years-eve', 'career', EMPTY_PROGRESS, june)).toEqual({ status: 'out-of-season', how: 'Open from 27 December to 1 January' });
    expect(venueAvailability('new-years-eve', 'freePlay', EMPTY_PROGRESS, june).status).toBe('out-of-season');
    expect(venueAvailability('new-years-eve', 'career', EMPTY_PROGRESS, nye)).toEqual({ status: 'unlocked' });
    expect(venueAvailability('new-years-eve', 'career', EMPTY_PROGRESS, new Date(2027, 0, 1, 23))).toEqual({ status: 'unlocked' });
  });

  it('puts the Club back when a Seasonal Venue picked in its season is out of it', () => {
    let today = new Date(2026, 11, 30, 12);
    const store = createSetupStore(() => EMPTY_PROGRESS, DEFAULT_SETUP, () => today);
    store.update({ venue: 'new-years-eve' });
    expect(store.get().venue).toBe('new-years-eve');
    expect(resolveSetup(store.get(), EMPTY_PROGRESS, new Date(2027, 0, 2, 12)).venue).toBe('club');
    today = new Date(2027, 0, 2, 12);
    store.update({ mode: 'freePlay' });
    expect(store.get().venue).toBe('club');
  });

  it('unlock with XP in the Career, and are all open in Free Play', () => {
    expect(venueAvailability('house-party', 'career', EMPTY_PROGRESS)).toEqual({ status: 'unlocked' });
    expect(venueAvailability('club', 'career', EMPTY_PROGRESS)).toEqual({ status: 'unlocked' });
    expect(venueAvailability('festival', 'career', EMPTY_PROGRESS)).toMatchObject({ status: 'locked', how: 'Reach 12,000 XP to unlock' });
    expect(venueAvailability('arena', 'career', EMPTY_PROGRESS)).toMatchObject({ status: 'locked', how: 'Reach 20,000 XP to unlock' });
    expect(venueAvailability('festival', 'freePlay', EMPTY_PROGRESS)).toEqual({ status: 'unlocked' });
    expect(venueAvailability('no-such-venue', 'freePlay', EMPTY_PROGRESS)).toMatchObject({ status: 'coming-soon' });
  });
});

describe('the menu’s picks', () => {
  it('start as a Career Set with the starting Booth in the Club', () => {
    expect(DEFAULT_SETUP).toEqual({ mode: 'career', challengeId: CHALLENGES[0]!.id, booth: DEFAULT_BOOTH, venue: 'club' });
  });

  it('can’t pick locked gear; it goes back to the starting gear', () => {
    const store = createSetupStore(none);
    store.update({ decks: { left: silverDeck.id }, mixer: silverMixer.id });
    expect(store.get().booth).toEqual(DEFAULT_BOOTH);
  });

  it('can pick anything that’s built in Free Play, and puts locked picks back on leaving it', () => {
    const store = createSetupStore(none);
    store.update({ mode: 'freePlay' });
    store.update({ decks: { left: silverDeck.id }, mixer: silverMixer.id });
    expect(store.get().booth).toEqual({ decks: { left: silverDeck.id, right: 'compact-digital' }, mixer: silverMixer.id });
    store.update({ mode: 'career' });
    expect(store.get().booth).toEqual(DEFAULT_BOOTH);
  });

  it('can pick gear once the player has the XP for it', () => {
    let progress = EMPTY_PROGRESS;
    const store = createSetupStore(() => progress);
    progress = withXp(silverDeck.xp);
    store.update({ decks: { right: silverDeck.id } });
    expect(store.get().booth.decks.right).toBe(silverDeck.id);
  });

  it('only notify when something changed', () => {
    const store = createSetupStore(none);
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.update({ mode: 'career' });
    store.update({ decks: { left: silverDeck.id } });
    expect(calls).toBe(0);
    store.update({ mode: 'challenge', challengeId: 'clean-hands' });
    expect(calls).toBe(1);
  });

  it('play the challenge picked only in Challenge Mode, and put back an unknown one', () => {
    expect(setupChallenge({ ...DEFAULT_SETUP, mode: 'challenge', challengeId: 'clean-hands' })?.name).toBe('Clean hands');
    expect(setupChallenge({ ...DEFAULT_SETUP, mode: 'career', challengeId: 'clean-hands' })).toBeNull();
    expect(resolveSetup({ ...DEFAULT_SETUP, challengeId: 'gone' }, EMPTY_PROGRESS).challengeId).toBe(CHALLENGES[0]!.id);
  });

  it('use the starting Booth in the Club for the Tutorial', () => {
    const picked = { ...DEFAULT_SETUP, mode: 'tutorial' as const, booth: { decks: { left: silverDeck.id, right: silverDeck.id }, mixer: silverMixer.id } };
    expect(playedBooth(picked)).toEqual({ booth: DEFAULT_BOOTH, venue: 'club' });
  });
});

describe('the Tutorial’s Tracks', () => {
  it('are two bundled Tracks, named as they are on a Deck, a couple of BPM apart', () => {
    const [first, second] = [TUTORIAL_TRACKS.first, TUTORIAL_TRACKS.second].map((track) => BUNDLED_TRACKS.find((bundled) => bundled.id === track.id)!);
    expect(first && second).toBeTruthy();
    expect(deckTrackName(first!)).toBe(TUTORIAL_TRACKS.first.name);
    expect(deckTrackName(second!)).toBe(TUTORIAL_TRACKS.second.name);
    expect(first!.title).toBe(TUTORIAL_TRACKS.first.title);
    expect(Math.abs(first!.bpm - second!.bpm)).toBeGreaterThanOrEqual(1);
    expect(Math.abs(first!.bpm - second!.bpm)).toBeLessThanOrEqual(4);
  });

  it('go on the Left Deck, then the Right, at the Tutorial’s two load steps', () => {
    expect(Object.keys(TUTORIAL_LOADS).every((step) => (TUTORIAL_STEP_IDS as readonly string[]).includes(step))).toBe(true);
    expect(TUTORIAL_LOADS['load-first']).toEqual({ deck: 'left', track: TUTORIAL_TRACKS.first });
    expect(TUTORIAL_LOADS['load-second']).toEqual({ deck: 'right', track: TUTORIAL_TRACKS.second });
  });
});
