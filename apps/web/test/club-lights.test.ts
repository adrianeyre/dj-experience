import { BEATS_PER_BAR, type BeatGrid } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import {
  beamOffset,
  catalogueRig,
  cellOffset,
  CLUB_LIGHT_BEHAVIOURS,
  CLUB_LIGHT_KINDS,
  CLUB_LIGHT_MOTIONS,
  CLUB_LIGHTS,
  emitterCells,
  fixtureChannels,
  fixtureLevel,
  fixtureMove,
  type FixtureContext,
} from '../src/app/lighting/club-lights.ts';
import { aimDirection, CLUB_LIGHT_BUDGETS, clubLightCounts } from '../src/app/lighting/ClubLights.tsx';
import { createCueScheduler } from '../src/app/lighting/cues.ts';
import { createLightingOutput, LARGE_AREA_MAX_CHANGE_PER_SECOND, maxFlashesPerSecond, REDUCED_FLASH_MAX_PER_SECOND } from '../src/app/lighting/output.ts';
import { createLightShow, FIXTURE_MOTION } from '../src/app/lighting/program.ts';
import { MAX_CLUB_LIGHTS, parseVenueConfig, type VenueConfig, type VenueLightShow } from '../src/app/venue/config.ts';
import { VENUES, type VenueId } from '../src/app/venue/venues.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };

/** Club Lights (ADR-0061): fifty kinds of club fixture as data, played by the light show and drawn by the rig. */

const ids = Object.keys(VENUES) as VenueId[];
const configs = new Map<VenueId, VenueConfig>();
for (const id of ids) {
  const result = parseVenueConfig(await VENUES[id]());
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  configs.set(id, result.venue);
}
const clubConfig = configs.get('club')!;

/** The Club's light show with one of every Club Light hung over its dance floor, as the catalogue shows them. */
const catalogueShow = (): VenueLightShow => ({
  ...structuredClone(clubConfig.lightShow),
  clubLights: catalogueRig(clubConfig.crowd.area, clubConfig.crowd.floor, 3.8),
});

/** The kinds of Club Light a Venue hangs. */
const kinds = (id: VenueId) => new Set(configs.get(id)!.lightShow.clubLights.map((fixture) => fixture.kind));

/** The Club's file with these Club Lights, read. */
const rigged = (clubLights: unknown) => {
  const json = structuredClone(club) as Record<string, any>;
  json['lightShow']['clubLights'] = clubLights;
  return parseVenueConfig(json);
};

const gridOf = (bpm: number): BeatGrid => ({ bpm, firstDownbeatSeconds: 0, beatsPerBar: BEATS_PER_BAR, confidence: 1, edited: false });

/** Plays a light show at 60 frames a second over a Track with these Drops, returning every channel's level each frame. */
function play(show: VenueLightShow, { crowdEnergy, reducedFlash, strobes = true, seconds = 12, drops = [] as number[], bpm = 128 }: { crowdEnergy: number; reducedFlash: boolean; strobes?: boolean; seconds?: number; drops?: number[]; bpm?: number }) {
  const output = createLightingOutput();
  const lights = createLightShow(show, output);
  const scheduler = createCueScheduler();
  const grid = gridOf(bpm);
  const frames: { seconds: number; levels: number[]; motion: number[] }[] = [];
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    const time = frame / 60;
    const cues = scheduler.update({ contextTime: time, latencySeconds: 0, displaySeconds: 0, lead: { deck: 'left', grid, positionSeconds: time, rate: 1, playing: true, drops } });
    lights.update({ cues, crowdEnergy, safety: { reducedFlash, strobes }, frameSeconds: 1 / 60, seconds: time, spectrum: null });
    output.commit(time, { reducedFlash });
    frames.push({ seconds: time, levels: Array.from({ length: output.reader.size }, (_, channel) => output.reader.brightness(channel)), motion: [...lights.motion.fixtures] });
  }
  const flashes = (channel: number) => maxFlashesPerSecond(frames.map((frame) => ({ seconds: frame.seconds, brightness: frame.levels[channel]! })));
  const peak = (channel: number) => Math.max(...frames.map((frame) => frame.levels[channel]!));
  return { lights, frames, flashes, peak, channels: lights.channels };
}

const context = (overrides: Partial<FixtureContext> = {}): FixtureContext => ({
  clock: { position: 33.25, beatSeconds: 0.47, beatPhase: 0.25, barPhase: 0.3125, phrasePhase: 0.04, bar: 8, phrase: 1 },
  intensity: 1,
  chaos: 1,
  seconds: 20,
  sinceDrop: 0.1,
  dropBeat: 0.47,
  laser: 0.8,
  dropHot: true,
  reducedFlash: false,
  strobes: true,
  index: 0,
  count: 4,
  cell: 0,
  cells: 1,
  ...overrides,
});

describe('the fifty Club Lights (ADR-0061)', () => {
  it('has fifty kinds, each named once, each with its own look', () => {
    expect(CLUB_LIGHT_KINDS).toHaveLength(50);
    expect(new Set(CLUB_LIGHT_KINDS).size).toBe(50);
    expect(Object.keys(CLUB_LIGHTS).toSorted()).toEqual([...CLUB_LIGHT_KINDS].toSorted());
    const names = CLUB_LIGHT_KINDS.map((kind) => CLUB_LIGHTS[kind].name);
    expect(new Set(names).size).toBe(50);
    // No two kinds look the same: body, lenses, beams and floor pattern together differ for every one.
    const looks = CLUB_LIGHT_KINDS.map((kind) => {
      const { body, emitters, beam, decal } = CLUB_LIGHTS[kind];
      return JSON.stringify({ body, emitters, beam, decal });
    });
    expect(new Set(looks).size).toBe(50);
    // And no two play the same: what they do on the beat, how they move and their colour.
    const plays = CLUB_LIGHT_KINDS.map((kind) => {
      const { behaviour, motion, colour, beam, decal, aim } = CLUB_LIGHTS[kind];
      return JSON.stringify({ behaviour, motion, colour, beam: beam?.style ?? null, fan: beam?.fan ?? null, decal: decal?.texture ?? null, aim });
    });
    expect(new Set(plays).size).toBe(50);
  });

  it('gives every kind a renderer: a body, lenses, and the beams and floor pattern its data asks for', () => {
    for (const kind of CLUB_LIGHT_KINDS) {
      const spec = CLUB_LIGHTS[kind];
      const counts = clubLightCounts([{ kind, position: [0, 4, -5], colour: 0, rotationY: 0 }], true);
      expect(counts.box + counts.cylinder + counts.sphere, kind).toBeGreaterThan(0);
      expect(counts.lenses, kind).toBe(emitterCells(spec.emitters));
      expect(counts.beams + counts.rays, kind).toBe(spec.beam ? (spec.beam.fan === 'cells' ? emitterCells(spec.emitters) : spec.beam.count) : 0);
      expect(Object.values(counts.decals).reduce((sum, count) => sum + count, 0), kind).toBe(spec.decal ? 1 : 0);
      // Every lens has a place on the face, and every beam a direction.
      for (let cell = 0; cell < emitterCells(spec.emitters); cell += 1) expect(cellOffset(spec.emitters, cell).every(Number.isFinite), kind).toBe(true);
      if (spec.beam) for (let beam = 0; beam < spec.beam.count; beam += 1) expect(Object.values(beamOffset(spec.beam, beam, spec.beam.count, 1.2)).every(Number.isFinite), kind).toBe(true);
      const direction = aimDirection(spec, [0, 4, -5], [0, 0, -6], [[1, 4.5, -6]]);
      expect(direction.length(), kind).toBeCloseTo(1, 6);
    }
  });

  it('gives every behaviour and movement a level from 0 to 1 and a place, in a quiet room and at full chaos', () => {
    for (const behaviour of CLUB_LIGHT_BEHAVIOURS) {
      for (const overrides of [{}, { chaos: 0, intensity: 0.3 }, { clock: null }, { reducedFlash: true }, { strobes: false }, { sinceDrop: Infinity }, { cell: 3, cells: 8 }]) {
        const level = fixtureLevel(behaviour, context(overrides));
        expect(level, behaviour).toBeGreaterThanOrEqual(0);
        expect(level, behaviour).toBeLessThanOrEqual(1.05);
      }
    }
    for (const motion of CLUB_LIGHT_MOTIONS) {
      const move = fixtureMove(motion, { clock: context().clock, chaos: 1, seconds: 10, beats: 21.3, step: 0.1, pattern: 'circle', phase: 0.3, index: 1, count: 4, x: -2, speed: 1, spin: 0.5 });
      expect(Object.values(move).every(Number.isFinite), motion).toBe(true);
    }
  });

  it('plays every kind in the light show: each one lights up, and every moving kind moves', () => {
    const show = catalogueShow();
    const run = play(show, { crowdEnergy: 95, reducedFlash: false, drops: [4, 8], seconds: 10 });
    show.clubLights.forEach((fixture, index) => {
      const block = run.channels.clubLights[index]!;
      expect(block.count, fixture.kind).toBe(fixtureChannels(CLUB_LIGHTS[fixture.kind]));
      const peak = Math.max(...Array.from({ length: block.count }, (_, cell) => run.peak(block.start + cell)));
      expect(peak, fixture.kind).toBeGreaterThan(0.3);
      if (CLUB_LIGHTS[fixture.kind].motion !== 'static') {
        const moved = new Set(run.frames.map((frame) => frame.motion.slice(index * FIXTURE_MOTION, index * FIXTURE_MOTION + 4).map((value) => value.toFixed(3)).join()));
        expect(moved.size, fixture.kind).toBeGreaterThan(10);
      }
    });
  });

  it('times the flashing kinds from the Drop: strobes and blinders fire on it, CO2 and sparks only with the crowd hot', () => {
    const show = catalogueShow();
    const fired = (crowdEnergy: number, kind: string) => {
      const run = play(show, { crowdEnergy, reducedFlash: false, drops: [4], seconds: 7 });
      const index = show.clubLights.findIndex((fixture) => fixture.kind === kind);
      const block = run.channels.clubLights[index]!;
      const before = Math.max(...run.frames.filter((frame) => frame.seconds < 3.9).map((frame) => frame.levels[block.start]!));
      const after = Math.max(...run.frames.filter((frame) => frame.seconds >= 4).map((frame) => frame.levels[block.start]!));
      return { before, after };
    };
    for (const kind of ['atomic-strobe', 'blinder-2-lite', 'blinder-8-lite', 'co2-jet', 'sparkular']) {
      const hot = fired(95, kind);
      expect(hot.before, kind).toBe(0);
      expect(hot.after, kind).toBeGreaterThan(0.5);
    }
    // A matrix blinder sparkles between hits, and hits on the Drop.
    expect(fired(95, 'matrix-blinder').before).toBeLessThan(0.5);
    expect(fired(95, 'matrix-blinder').after).toBeGreaterThan(0.5);
    expect(fired(50, 'co2-jet').after).toBe(0);
    // The strobe setting keeps every strobe dark.
    const off = play(show, { crowdEnergy: 95, reducedFlash: false, strobes: false, drops: [2], seconds: 5 });
    show.clubLights.forEach((fixture, index) => {
      if (CLUB_LIGHTS[fixture.kind].behaviour !== 'strobe') return;
      const block = off.channels.clubLights[index]!;
      for (let cell = 0; cell < block.count; cell += 1) expect(off.peak(block.start + cell), fixture.kind).toBe(0);
    });
  });

  it('keeps every kind within the reduced-flash limits through the flash limiter (ADR-0016)', () => {
    const show = catalogueShow();
    // A fast Track full of Drops, the crowd at its wildest.
    const run = play(show, { crowdEnergy: 100, reducedFlash: true, drops: [1, 1.5, 2, 3, 4.2, 4.4, 6, 8, 9], seconds: 11, bpm: 180 });
    show.clubLights.forEach((fixture, index) => {
      const block = run.channels.clubLights[index]!;
      for (let cell = 0; cell < block.count; cell += 1) expect(run.flashes(block.start + cell), fixture.kind).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
      // Large areas never jump.
      if (block.area === 'large') {
        for (let cell = 0; cell < block.count; cell += 1) {
          for (let frame = 1; frame < run.frames.length; frame += 1) {
            const change = Math.abs(run.frames[frame]!.levels[block.start + cell]! - run.frames[frame - 1]!.levels[block.start + cell]!);
            expect(change, fixture.kind).toBeLessThanOrEqual(LARGE_AREA_MAX_CHANGE_PER_SECOND / 60 + 1e-5);
          }
        }
      }
    });
    // Every flashing light in the room, the Venue's own and the Club Lights, flashes together within the limit.
    const room = [run.channels.strobes, run.channels.blinders, run.channels.crowdFlash, run.channels.glare, ...run.channels.clubLights.filter((_, index) => CLUB_LIGHTS[show.clubLights[index]!.kind].flash)].flatMap((block) =>
      Array.from({ length: block.count }, (_, cell) => block.start + cell),
    );
    const together = run.frames.map((frame) => ({ seconds: frame.seconds, brightness: Math.max(...room.map((channel) => frame.levels[channel]!)) }));
    expect(maxFlashesPerSecond(together)).toBeLessThanOrEqual(REDUCED_FLASH_MAX_PER_SECOND);
  });
});

describe('Club Lights in the Venues (ADR-0061)', () => {
  it('hangs a rig of them in every Venue, and every one of the fifty in at least one', () => {
    const hung = new Set<string>();
    for (const id of ids) {
      const rig = configs.get(id)!.lightShow.clubLights;
      expect(rig.length, id).toBeGreaterThan(0);
      expect(rig.length, id).toBeLessThanOrEqual(MAX_CLUB_LIGHTS);
      for (const fixture of rig) hung.add(fixture.kind);
    }
    expect([...hung].toSorted()).toEqual([...CLUB_LIGHT_KINDS].toSorted());
    // Real rigs pick for the room: the warehouse strobes and lasers, the wedding uplights and a mirror ball, the festival searchlights.
    expect(kinds('warehouse').has('atomic-strobe') && kinds('warehouse').has('fan-laser')).toBe(true);
    expect(kinds('wedding').has('mirror-ball') && kinds('wedding').has('par-can')).toBe(true);
    expect(kinds('festival').has('skytracker')).toBe(true);
    expect(kinds('pirate-radio').size).toBeLessThan(kinds('arena').size);
  });

  it('reads Club Lights from the Venue file, one at a time or in rows, and says what is wrong with a broken one', () => {
    const row = rigged([{ kind: 'led-par', from: [-2, 3, -4], to: [2, 3, -4], count: 3, colour: 1, colourStep: 1 }]);
    expect(row.ok && row.venue.lightShow.clubLights.map((fixture) => [fixture.position[0], fixture.colour])).toEqual([
      [-2, 1],
      [0, 2],
      [2, 3],
    ]);
    const missing = rigged(undefined);
    expect(missing.ok && missing.venue.lightShow.clubLights).toEqual([]);
    expect(rigged([{ kind: 'lava-lamp', position: [0, 3, -4] }])).toMatchObject({ ok: false, message: expect.stringMatching(/^venue\.lightShow\.clubLights\[0\]\.kind must be one of the Club Lights/) });
    expect(rigged([{ kind: 'derby', position: [0, 3, -4], from: [0, 3, -4] }])).toMatchObject({ ok: false, message: expect.stringMatching(/not both/) });
    expect(rigged([{ kind: 'derby', position: [0, 3, -4], colour: 9 }])).toMatchObject({ ok: false, message: expect.stringMatching(/colour must be between 0/) });
    expect(rigged(Array.from({ length: 3 }, () => ({ kind: 'led-par', from: [0, 3, -4], to: [1, 3, -4], count: 64 })))).toMatchObject({ ok: false, message: expect.stringMatching(/no more than 160/) });
  });

  it('draws each Venue to the Graphics Preset’s budget in a handful of draw calls; Low draws no beams', () => {
    expect(CLUB_LIGHT_BUDGETS.low.beams).toBe(false);
    expect(CLUB_LIGHT_BUDGETS.low.fixtures).toBeLessThan(CLUB_LIGHT_BUDGETS.medium.fixtures);
    expect(CLUB_LIGHT_BUDGETS.medium.fixtures).toBeLessThanOrEqual(CLUB_LIGHT_BUDGETS.high.fixtures);
    for (const id of ids) {
      for (const preset of ['low', 'medium', 'high'] as const) {
        const budget = CLUB_LIGHT_BUDGETS[preset];
        const counts = clubLightCounts(configs.get(id)!.lightShow.clubLights.slice(0, budget.fixtures), budget.beams);
        if (!budget.beams) expect(counts.beams + counts.rays + Object.keys(counts.decals).length, `${id} ${preset}`).toBe(0);
        // Three bodies, lenses, glows, beams, rays and at most five floor patterns.
        expect(3 + 2 + (counts.beams > 0 ? 1 : 0) + (counts.rays > 0 ? 1 : 0) + Object.keys(counts.decals).length, `${id} ${preset}`).toBeLessThanOrEqual(12);
        // Beams are the fill-rate cost: at most a few hundred, even in the arena.
        expect(counts.beams + counts.rays, `${id} ${preset}`).toBeLessThan(400);
      }
    }
  });
});
