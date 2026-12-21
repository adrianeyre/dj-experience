import { DEFAULT_GAME_PARAMS, topPriorities } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { ambienceLevel, crowdLayerLevels, crowdLevel, ease } from '../src/app/audio/levels.ts';
import { canvasPixelRatio, GRAPHICS, GRAPHICS_PRESETS, GraphicsSafeguard, lowerPreset, RENDER_SCALE_SWITCH, renderScale, SAFEGUARD_SLOW_WINDOWS, SAFEGUARD_WARM_UP_SECONDS, SAFEGUARD_WINDOW_SECONDS } from '../src/app/graphics/presets.ts';
import { DRAW_EVERY_SWITCH, drawEvery } from '../src/app/booth3d/DrawLessOften.tsx';
import { bakedLight, bakeVertexColours, linearRgb, segmentsFor, type BakeLighting } from '../src/app/venue/bake.ts';
import { parseVenueConfig, type VenueConfig } from '../src/app/venue/config.ts';
import { buildPart, loadVenue } from '../src/app/venue/load.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };

/** The Club Venue (#62), room and crowd audio levels (#63, #64) and Graphics Presets (#65). */

const parsedClub = (): VenueConfig => {
  const result = parseVenueConfig(club);
  if (!result.ok) throw new Error(result.message);
  return result.venue;
};

/** The Club's configuration with one change, and what the parser says is wrong with it. */
const broken = (change: (json: typeof club) => void) => {
  const json = structuredClone(club);
  change(json);
  const result = parseVenueConfig(json);
  return result.ok ? null : result.message;
};

describe('Venue configuration', () => {
  it('reads the Club: environment, light show, crowd settings and room audio', () => {
    const venue = parsedClub();
    expect(venue.id).toBe('club');
    expect(venue.environment.parts.length).toBeGreaterThan(20);
    expect(venue.environment.bakedLights.length).toBeGreaterThan(0);
    expect(venue.lightShow.beams.length).toBeGreaterThanOrEqual(GRAPHICS.high.beams);
    expect(venue.crowd.area.front).toBeGreaterThan(venue.crowd.area.back);
    expect(venue.audio.room.reverb).toBeGreaterThan(0);
    expect(venue.audio.ambience.level).toBeGreaterThan(0);
    // What the Club's crowd cares about for Reputation (#76): a lively room and landed Drops most.
    expect(topPriorities(venue.reputation)).toEqual(['crowdEnergy', 'drops']);
  });

  it('lists the Club’s favoured Genres for Venue Genre fit (PRD §6.6)', () => {
    expect(parsedClub().genreFit.favouredGenres).toEqual(['House', 'Tech House', 'Techno']);
  });

  it('checks favoured Genres are on the Genre list, once each, and allows none', () => {
    expect(broken((json) => (json.genreFit.favouredGenres = ['House', 'Polka']))).toBe(
      'venue.genreFit.favouredGenres[1] must be one of House, Tech House, Techno, Trance, Drum & Bass, Breakbeat, UK Garage, Disco, Hip-Hop, Downtempo',
    );
    expect(broken((json) => (json.genreFit.favouredGenres = ['House', 'House']))).toBe('venue.genreFit.favouredGenres must not list a Genre twice');
    expect(broken((json) => delete (json as Partial<typeof club>).genreFit)).toBe('venue.genreFit must be an object');
    expect(broken((json) => (json.genreFit.favouredGenres = []))).toBeNull();
  });

  it('says exactly what is wrong with a broken configuration', () => {
    expect(parseVenueConfig(null)).toEqual({ ok: false, message: 'venue must be an object' });
    expect(broken((json) => (json.id = 'The Club'))).toBe('venue.id must be lower-case letters, digits and hyphens');
    expect(broken((json) => (json.environment.parts[2]!.colour = 'pink'))).toBe('venue.environment.parts[2].colour must be a colour like #1a2b3c');
    expect(broken((json) => (json.environment.parts[0]!.size = [1, 0, 1]))).toBe('venue.environment.parts[0].size[1] must be between 0.001 and Infinity');
    expect(broken((json) => (json.lightShow.beams[0]!.colour = 9))).toBe('venue.lightShow.beams[0].colour must be between 0 and 3');
    expect(broken((json) => (json.audio.room.reverb = 3))).toBe('venue.audio.room.reverb must be between 0 and 1');
    expect(broken((json) => (json.audio.ambience.glasses = -1))).toBe('venue.audio.ambience.glasses must be between 0 and 1');
    expect(broken((json) => (json.crowd.clothes = []))).toBe('venue.crowd.clothes must have at least 1 item');
    expect(broken((json) => Object.assign(json.reputation, { vibes: 2 }))).toMatch(/^venue\.reputation vibes is not a priority/);
    expect(broken((json) => (json.reputation.drops = -1))).toBe('venue.reputation drops must be a number of 0 or more');
    expect(broken((json) => delete (json as Partial<typeof club>).reputation)).toBe('venue.reputation must be an object');
  });
});

describe('baked lighting', () => {
  const lighting: BakeLighting = {
    ambient: { colour: '#ffffff', intensity: 0.2 },
    lights: [{ position: [0, 3, 0], colour: '#ffffff', intensity: 1, range: 5 }],
    occlusion: 0.5,
    floor: 0,
  };

  it('converts colours to linear RGB', () => {
    expect(linearRgb('#ffffff')).toEqual([1, 1, 1]);
    expect(linearRgb('#000000')).toEqual([0, 0, 0]);
    expect(linearRgb('#808080')[0]).toBeCloseTo(0.2158, 3);
  });

  it('lights surfaces facing a light, falling off with distance, and only ambient beyond its range', () => {
    const under = bakedLight([0, 1, 0], [0, 1, 0], lighting)[0];
    const aside = bakedLight([2, 1, 0], [0, 1, 0], lighting)[0];
    const away = bakedLight([0, 1, 0], [0, -1, 0], lighting)[0];
    const far = bakedLight([0, 1, 9], [0, 1, 0], lighting)[0];
    expect(under).toBeGreaterThan(aside);
    expect(aside).toBeGreaterThan(0.2);
    expect(away).toBeCloseTo(0.2, 9);
    expect(far).toBeCloseTo(0.2, 9);
  });

  it('darkens walls near the floor, but not the floor itself', () => {
    const dark = { ...lighting, lights: [] };
    expect(bakedLight([0, 0, 0], [1, 0, 0], dark)[0]).toBeCloseTo(0.1, 9);
    expect(bakedLight([0, 3, 0], [1, 0, 0], dark)[0]).toBeGreaterThan(0.19);
    expect(bakedLight([0, 0, 0], [0, 1, 0], dark)[0]).toBeCloseTo(0.2, 9);
  });

  it('bakes vertex colours, leaving glowing parts at full colour', () => {
    const positions = [0, 1, 0, 9, 1, 9];
    const normals = [0, 1, 0, 0, 1, 0];
    const lit = bakeVertexColours(positions, normals, '#ff0000', false, lighting);
    expect(lit[0]).toBeGreaterThan(lit[3]!);
    expect(lit[1]).toBe(0);
    expect([...bakeVertexColours(positions, normals, '#ff0000', true, lighting)]).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('gives big surfaces enough vertices to hold the light', () => {
    expect(segmentsFor(0.1)).toBe(1);
    expect(segmentsFor(15)).toBe(30);
    expect(segmentsFor(500)).toBe(48);
    const floor = buildPart({ name: 'floor', position: [0, 0, 0], size: [10, 0.1, 10], colour: '#808080' }, lighting);
    expect(floor.getAttribute('color').count).toBe(floor.getAttribute('position').count);
    expect(floor.getAttribute('uv')).toBeUndefined();
  });

  it('loads the Club as one mesh, reporting progress from 0 to 1', async () => {
    const progress: number[] = [];
    const venue = await loadVenue('club', ({ fraction }) => progress.push(fraction));
    expect(venue.config.name).toBe('the Club');
    expect(venue.environment.getAttribute('color').count).toBe(venue.environment.getAttribute('position').count);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.toSorted((a, b) => a - b)).toEqual(progress);
    expect(progress.length).toBeGreaterThan(5);
  });
});

describe('crowd and ambience levels', () => {
  const thresholds = DEFAULT_GAME_PARAMS.crowd;

  it('cheers more, and whistles once jumping, as Crowd Energy rises', () => {
    const low = crowdLayerLevels({ energy: 10, uneasy: 0, boo: 0 }, thresholds);
    const mid = crowdLayerLevels({ energy: 50, uneasy: 0, boo: 0 }, thresholds);
    const high = crowdLayerLevels({ energy: 95, uneasy: 0, boo: 0 }, thresholds);
    expect(low.cheer).toBe(0);
    expect(mid.cheer).toBeGreaterThan(0);
    expect(high.cheer).toBeGreaterThan(mid.cheer);
    expect(mid.whistles).toBe(0);
    expect(high.whistles).toBeGreaterThan(0);
    expect(low.chatter).toBeGreaterThan(high.chatter);
    expect(high.chatter).toBeGreaterThan(0);
  });

  it('murmurs after a Clash, and a boo drowns out the cheering', () => {
    const uneasy = crowdLayerLevels({ energy: 80, uneasy: 1, boo: 0 }, thresholds);
    expect(uneasy.murmur).toBe(1);
    expect(uneasy.cheer).toBeLessThan(crowdLayerLevels({ energy: 80, uneasy: 0, boo: 0 }, thresholds).cheer);
    const booing = crowdLayerLevels({ energy: 80, uneasy: 0, boo: 1 }, thresholds);
    expect(booing.cheer).toBe(0);
    expect(booing.whistles).toBe(0);
  });

  it('scales the crowd and ambience by the Venue and the crowd volume setting', () => {
    expect(crowdLevel(0.8, 0.5)).toBeCloseTo(0.4, 9);
    expect(ambienceLevel(0.5, 0)).toBe(0);
    expect(ambienceLevel(0.5, 1)).toBe(0.5);
    expect(ambienceLevel(2, 2)).toBe(1);
    expect(ease(0, 1, 10, 1)).toBeCloseTo(1, 3);
  });
});

describe('Graphics Presets', () => {
  it('go from low to high in beams, haze, shadows, crowd density and resolution', () => {
    const [low, medium, high] = GRAPHICS_PRESETS.map((id) => GRAPHICS[id]);
    expect(low!.beams).toBeLessThan(medium!.beams);
    expect(medium!.beams).toBeLessThan(high!.beams);
    expect(low!.haze.layers).toBe(0);
    expect(high!.haze.layers).toBeGreaterThan(medium!.haze.layers);
    expect([low!.shadows, medium!.shadows, high!.shadows]).toEqual([false, false, true]);
    expect(low!.crowdDensity).toBeLessThan(medium!.crowdDensity);
    expect(medium!.crowdDensity).toBeLessThanOrEqual(high!.crowdDensity);
    expect(low!.resolutionScale).toBeLessThan(high!.resolutionScale);
  });

  it('scale the pixel ratio, only dropping below the screen on low', () => {
    expect(canvasPixelRatio(GRAPHICS.high, 2)).toBe(2);
    expect(canvasPixelRatio(GRAPHICS.high, 3)).toBe(2);
    expect(canvasPixelRatio(GRAPHICS.medium, 2)).toBe(1.5);
    expect(canvasPixelRatio(GRAPHICS.medium, 1)).toBe(1);
    expect(canvasPixelRatio(GRAPHICS.low, 1)).toBe(0.5);
    expect(canvasPixelRatio(GRAPHICS.low, Number.NaN)).toBe(0.5);
  });

  it('step down one at a time', () => {
    expect(lowerPreset('high')).toBe('medium');
    expect(lowerPreset('medium')).toBe('low');
    expect(lowerPreset('low')).toBeNull();
  });
});

/** Runs `seconds` of frames at a frame rate and returns any suggestion. */
const run = (safeguard: GraphicsSafeguard, fps: number, seconds: number, preset = 'medium' as const) => {
  let suggestion = null;
  for (let i = 0; i < Math.round(fps * seconds); i += 1) suggestion ??= safeguard.frame(1 / fps, preset);
  return suggestion;
};

describe('the graphics FPS safeguard', () => {
  const stay = SAFEGUARD_WARM_UP_SECONDS + SAFEGUARD_WINDOW_SECONDS * SAFEGUARD_SLOW_WINDOWS + 0.5;

  it('suggests the next preset down when the frame rate stays low', () => {
    const safeguard = new GraphicsSafeguard();
    expect(run(safeguard, 30, stay)).toBe('low');
    expect(safeguard.lastFps).toBeCloseTo(30, 0);
  });

  it('says nothing about a frame rate that is fine, or only briefly low', () => {
    expect(run(new GraphicsSafeguard(), 60, 30)).toBeNull();
    const brief = new GraphicsSafeguard();
    run(brief, 60, SAFEGUARD_WARM_UP_SECONDS);
    run(brief, 30, SAFEGUARD_WINDOW_SECONDS);
    expect(run(brief, 60, 10)).toBeNull();
  });

  it('suggests once per preset, and nothing below low', () => {
    const safeguard = new GraphicsSafeguard();
    expect(run(safeguard, 20, stay)).toBe('low');
    expect(run(safeguard, 20, stay)).toBeNull();
    safeguard.reset();
    expect(run(safeguard, 20, stay, 'low' as never)).toBeNull();
  });
});

/** Storage holding a value for the browser tests' drawing switches. */
const stored = (value: string | null) => ({ getItem: (key: string) => ([RENDER_SCALE_SWITCH, DRAW_EVERY_SWITCH].includes(key) ? value : null) });

describe('the render scale the browser tests use', () => {
  it('is every pixel unless the switch holds a share of them', () => {
    expect(renderScale(stored(null))).toBe(1);
    expect(renderScale(stored('0.25'))).toBe(0.25);
    for (const bad of ['0', '-1', '4', 'off', '']) expect(renderScale(stored(bad))).toBe(1);
    expect(
      renderScale({
        getItem: () => {
          throw new Error('Storage is blocked');
        },
      }),
    ).toBe(1);
  });
});

describe('how often the browser tests draw', () => {
  it('is every frame unless the switch holds up to a second', () => {
    expect(drawEvery(stored(null))).toBe(0);
    expect(drawEvery(stored('250'))).toBe(250);
    for (const bad of ['0', '-5', '60000', 'off', '']) expect(drawEvery(stored(bad))).toBe(0);
  });
});
