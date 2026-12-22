import { BEATS_PER_BAR, type BeatGrid, type EngineSnapshot } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import { isGlowing, wardrobe, wardrobeGlow } from '../src/app/booth3d/uv-glow.ts';
import { GLOWING, uvGlow } from '../src/app/lighting/blacklight.ts';
import { BEATS_PER_PHRASE, createCueScheduler } from '../src/app/lighting/cues.ts';
import { createLightingOutput, maxFlashesPerSecond, REDUCED_FLASH_MAX_PER_SECOND } from '../src/app/lighting/output.ts';
import { BLACKLIGHT_LEVEL, blacklightOn, createLightShow } from '../src/app/lighting/program.ts';
import { createLightingSystem } from '../src/app/lighting/system.ts';
import { DEFAULT_BLACKLIGHT, parseVenueConfig, type VenueBlacklight, type VenueConfig, type VenueLightShow } from '../src/app/venue/config.ts';
import { VENUES, type VenueId } from '../src/app/venue/venues.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };

// UV-reactive crowd clothing under blacklight, per Venue (#165): the optional
// configuration, which clothes glow, and the blacklight's light channel,
// which the flash limiter covers like every other (ADR-0016).

const parse = (json: unknown): VenueConfig => {
  const result = parseVenueConfig(json);
  if (!result.ok) throw new Error(result.message);
  return result.venue;
};

/** The Club's configuration with one change, and what the parser says is wrong with it (or null). */
const broken = (change: (json: Record<string, any>) => void) => {
  const json = structuredClone(club) as Record<string, any>;
  change(json);
  const result = parseVenueConfig(json);
  return result.ok ? null : result.message;
};

/** The Club with a blacklight and UV clothing. */
const withUv = (blacklight: Record<string, unknown> = {}, uvClothing: Record<string, unknown> = {}) => {
  const json = structuredClone(club) as Record<string, any>;
  json['lightShow']['blacklight'] = blacklight;
  json['crowd']['uvClothing'] = uvClothing;
  return json;
};

describe('UV clothing in a Venue configuration (#165)', () => {
  it('is optional: a Venue file without it is read as before, with no blacklight and nothing glowing', async () => {
    const venue = parse(club);
    expect(venue.lightShow.blacklight).toBeNull();
    expect(venue.crowd.uvClothing).toBeNull();
    // Every bundled Venue still reads; the ones that turn UV on have a blacklight to glow under.
    for (const id of Object.keys(VENUES) as VenueId[]) {
      const config = parse(await VENUES[id]());
      if (config.crowd.uvClothing) expect(config.lightShow.blacklight).not.toBeNull();
    }
  });

  it('turns UV clothing on, with the blacklight’s defaults filled in', () => {
    const venue = parse(withUv());
    expect(venue.lightShow.blacklight).toEqual(DEFAULT_BLACKLIGHT);
    expect(venue.crowd.uvClothing).toEqual({ fluorescent: [] });
    const custom = parse(withUv({ colour: '#5a00ff', inWash: false, everyPhrases: 2 }, { fluorescent: ['#39ff14', '#FF2BD6'] }));
    expect(custom.lightShow.blacklight).toEqual({ colour: '#5a00ff', inWash: false, everyPhrases: 2 });
    expect(custom.crowd.uvClothing).toEqual({ fluorescent: ['#39ff14', '#FF2BD6'] });
  });

  it('reads the Warehouse and Space Station with UV turned on', async () => {
    const warehouse = parse(await VENUES.warehouse());
    expect(warehouse.lightShow.blacklight).toMatchObject({ inWash: true });
    expect(warehouse.crowd.uvClothing?.fluorescent.length).toBeGreaterThan(0);
    const station = parse(await VENUES['space-station']());
    expect(station.lightShow.blacklight).not.toBeNull();
    expect(station.crowd.uvClothing).toEqual({ fluorescent: [] });
  });

  it('says exactly what is wrong with a broken one', () => {
    expect(broken((json) => (json['crowd']['uvClothing'] = {}))).toBe('venue.crowd.uvClothing needs a venue.lightShow.blacklight to glow under');
    expect(broken((json) => (json['crowd']['uvClothing'] = true))).toBe('venue.crowd.uvClothing must be an object');
    expect(broken((json) => (json['crowd']['uvClothing'] = { neon: [] }))).toBe('venue.crowd.uvClothing.neon is not a UV clothing setting; the setting is fluorescent');
    expect(broken((json) => Object.assign(json, withUv({}, { fluorescent: ['lime'] })))).toBe('venue.crowd.uvClothing.fluorescent[0] must be a colour like #1a2b3c');
    expect(broken((json) => Object.assign(json, withUv({ everyPhrases: 20 })))).toBe('venue.lightShow.blacklight.everyPhrases must be between 0 and 16');
    expect(broken((json) => Object.assign(json, withUv({ everyPhrases: 1.5 })))).toBe('venue.lightShow.blacklight.everyPhrases must be a whole number');
    expect(broken((json) => Object.assign(json, withUv({ inWash: 'yes' })))).toBe('venue.lightShow.blacklight.inWash must be true or false');
    expect(broken((json) => Object.assign(json, withUv({ colour: 'violet' })))).toBe('venue.lightShow.blacklight.colour must be a colour like #1a2b3c');
    expect(broken((json) => Object.assign(json, withUv({ strobe: true })))).toBe(
      'venue.lightShow.blacklight.strobe is not a blacklight setting; the settings are colour, inWash, everyPhrases',
    );
    expect(broken((json) => Object.assign(json, withUv({ inWash: false, everyPhrases: 0 })))).toBe('venue.lightShow.blacklight must be on in the wash or on some Phrases');
    // A blacklight with no UV clothing is fine: the room still goes violet.
    expect(broken((json) => (json['lightShow']['blacklight'] = {}))).toBeNull();
  });
});

describe('which clothes glow under a blacklight (#165)', () => {
  it('glows whites, pale colours and neon dyes; not dark or dull colours', () => {
    for (const light of ['#ffffff', '#d8d4cc', '#e8ecf4', '#c0c8d8']) expect(uvGlow(light), light).toBeGreaterThanOrEqual(GLOWING);
    for (const neon of ['#39ff14', '#ff2bd6', '#3bf0ff']) expect(uvGlow(neon), neon).toBeGreaterThanOrEqual(GLOWING);
    for (const dark of ['#1a1a1a', '#2b2f3a', '#5b2020', '#3a2440', '#5b5f6e', '#7a2e3b']) expect(uvGlow(dark), dark).toBeLessThan(GLOWING);
    // Lighter glows more.
    expect(uvGlow('#ffffff')).toBeGreaterThan(uvGlow('#b0b0b0'));
    // A fluorescent fabric glows fully, whatever its colour.
    expect(uvGlow('#202a3a', true)).toBe(1);
  });

  it('adds the fluorescent colours to what people wear, and glows nothing without UV clothing', () => {
    const clothes = ['#1a1a1a', '#ffffff'];
    expect(wardrobe(clothes, null)).toBe(clothes);
    expect(wardrobe(clothes, { fluorescent: [] })).toBe(clothes);
    expect(wardrobe(clothes, { fluorescent: ['#ff2bd6'] })).toEqual(['#1a1a1a', '#ffffff', '#ff2bd6']);
    expect(wardrobeGlow(['#1a1a1a', '#ffffff'], null)).toEqual([0, 0]);
    const glows = wardrobeGlow(['#1a1a1a', '#ffffff', '#202a3a'], { fluorescent: ['#202a3a'] });
    expect(glows[0]).toBe(0);
    expect(glows[1]).toBeGreaterThan(0.9);
    expect(glows[2]).toBe(1);
  });

  it('counts someone as glowing only with the blacklight on and clothes that glow', () => {
    expect(isGlowing([1, 0, 0], 0.8)).toBe(true);
    expect(isGlowing([0, 0, 0.9], 0.8)).toBe(true);
    expect(isGlowing([1, 1, 1], 0)).toBe(false);
    expect(isGlowing([0.1, 0.1, 0], 0.8)).toBe(false);
  });
});

const gridOf = (bpm: number): BeatGrid => ({ bpm, firstDownbeatSeconds: 0, beatsPerBar: BEATS_PER_BAR, confidence: 1, edited: false });

const showWith = (blacklight: VenueBlacklight | null): VenueLightShow => ({ ...parse(club).lightShow, blacklight });

/** Plays a light show with or without music (a 128 BPM Beat Grid), and reads the blacklight's channel each frame. */
function runBlacklight({ show, crowdEnergy, reducedFlash, music = true, seconds = 20, bpm = 128, drops = [] as number[] }: { show: VenueLightShow; crowdEnergy: number; reducedFlash: boolean; music?: boolean; seconds?: number; bpm?: number; drops?: number[] }) {
  const output = createLightingOutput();
  const lights = createLightShow(show, output);
  const scheduler = createCueScheduler();
  const grid = gridOf(bpm);
  const frames: { seconds: number; brightness: number; phrase: number | null }[] = [];
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    const time = frame / 60;
    const cues = scheduler.update({ contextTime: time, latencySeconds: 0, displaySeconds: 0, lead: music ? { deck: 'left', grid, positionSeconds: time, rate: 1, playing: true, drops } : null });
    lights.update({ cues, crowdEnergy, safety: { reducedFlash }, frameSeconds: 1 / 60, seconds: time, spectrum: null });
    output.commit(time, { reducedFlash });
    frames.push({ seconds: time, brightness: lights.channels.blacklight.count > 0 ? output.reader.brightness(lights.channels.blacklight.start) : 0, phrase: cues.clock?.phrase ?? null });
  }
  return { frames, channels: lights.channels, flashes: maxFlashesPerSecond(frames) };
}

/** The Beat Grid clock at the start of a Phrase. */
const clock = (phrase: number) => ({ position: phrase * BEATS_PER_PHRASE, beatSeconds: 0.5, beatPhase: 0, barPhase: 0, phrasePhase: 0, bar: phrase * 8, phrase });

describe('the blacklight in the light show (#165)', () => {
  const phraseSeconds = (BEATS_PER_PHRASE * 60) / 128;

  it('has no channel in a Venue without one', () => {
    const run = runBlacklight({ show: showWith(null), crowdEnergy: 10, reducedFlash: false, music: false, seconds: 3 });
    expect(run.channels.blacklight.count).toBe(0);
    expect(run.frames.every((frame) => frame.brightness === 0)).toBe(true);
  });

  it('comes on in the wash, with no music or a quiet crowd, warming up rather than snapping on', () => {
    const show = showWith({ ...DEFAULT_BLACKLIGHT, inWash: true });
    for (const run of [runBlacklight({ show, crowdEnergy: 50, reducedFlash: false, music: false, seconds: 3 }), runBlacklight({ show, crowdEnergy: 5, reducedFlash: true, seconds: 3 })]) {
      expect(run.frames[1]!.brightness).toBeLessThan(0.1);
      expect(run.frames.at(-1)!.brightness).toBeCloseTo(BLACKLIGHT_LEVEL, 5);
    }
    // Off in the wash if the Venue says so.
    const notInWash = runBlacklight({ show: showWith({ ...DEFAULT_BLACKLIGHT, inWash: false, everyPhrases: 1 }), crowdEnergy: 10, reducedFlash: false, music: false, seconds: 3 });
    expect(notInWash.frames.at(-1)!.brightness).toBe(0);
  });

  it('comes on for one Phrase in every few once the show builds, and goes off between', () => {
    const blacklight: VenueBlacklight = { ...DEFAULT_BLACKLIGHT, inWash: true, everyPhrases: 2 };
    expect(blacklightOn(blacklight, null, 0)).toBe(true);
    expect([0, 1, 2, 3, 4].map((phrase) => blacklightOn(blacklight, clock(phrase), 1))).toEqual([true, false, true, false, true]);
    expect(blacklightOn({ ...blacklight, everyPhrases: 0 }, clock(0), 1)).toBe(false);

    const run = runBlacklight({ show: showWith(blacklight), crowdEnergy: 90, reducedFlash: true, seconds: phraseSeconds * 3 });
    const late = (phrase: number) => run.frames.filter((frame) => frame.phrase === phrase && frame.seconds > (phrase + 0.5) * phraseSeconds);
    expect(Math.min(...late(0).map((frame) => frame.brightness))).toBeGreaterThan(0.7);
    expect(Math.max(...late(1).map((frame) => frame.brightness))).toBe(0);
    expect(Math.min(...late(2).map((frame) => frame.brightness))).toBeGreaterThan(0.7);
  });

  it('pulses on the beat at full energy, but within the flash limiter’s rules in reduced-flash mode (ADR-0016)', () => {
    const show = showWith({ ...DEFAULT_BLACKLIGHT, everyPhrases: 1 });
    const full = runBlacklight({ show, crowdEnergy: 100, reducedFlash: false, seconds: 12 });
    // Brighter on the beat than off it: the glow follows the music.
    expect(full.flashes).toBeGreaterThanOrEqual(1);
    const reduced = runBlacklight({ show, crowdEnergy: 100, reducedFlash: true, seconds: 12, bpm: 180, drops: [2, 4, 6] });
    expect(reduced.flashes).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
  });

  it('shows the limited level in the lighting system’s view, which the crowd reads', () => {
    const system = createLightingSystem(showWith(DEFAULT_BLACKLIGHT), {
      engine: () => ({ contextTime: 0, outputLatency: 0, baseLatency: 0, decks: { left: { playing: false }, right: { playing: false } }, mixer: { channels: { left: { audibleGain: 0 }, right: { audibleGain: 0 } }, crossfader: 0 } }) as unknown as EngineSnapshot,
      crowdEnergy: () => 10,
      safety: () => ({ reducedFlash: true }),
      spectrum: () => null,
    });
    expect(system.view().blacklight).toBe(0);
    for (let frame = 0; frame < 180; frame += 1) system.frame(frame / 60, 1 / 60);
    expect(system.view().blacklight).toBeCloseTo(BLACKLIGHT_LEVEL, 5);
  });
});
