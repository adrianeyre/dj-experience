import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSET_VERSION, parseAssetManifest, versionFiles, type CrowdAnimations, type CrowdBody, type CrowdClip } from '../src/app/assets/manifest.ts';
import { crowdLayout, personRole, type CrowdFeel } from '../src/app/booth3d/crowd-pose.ts';
import { clipFor } from '../src/app/booth3d/crowd-dance.ts';
import { clipKind, crowdChoice, danceKinds, HANDS_UP_SHARE, danceTarget, dressPerson, partNode, personLod, personScale, type PersonState } from '../src/app/booth3d/people-crowd.ts';
import { DEFAULT_CROWD_BEHAVIOUR } from '../src/app/venue/config.ts';

const body = (id: string, age: CrowdBody['age'], changes: Partial<CrowdBody> = {}): CrowdBody => ({ id, age, height: 1.66, scale: 1, outfits: ['tshirt', 'hoodie'], hair: ['crop', 'bob', 'bun'], ...changes });
const BODIES: CrowdBody[] = [body('adult-01', 'adult'), body('adult-02', 'adult', { scale: 1.05 }), body('child-01', 'child', { scale: 0.75 }), body('older-01', 'older', { hair: ['short'] })];

const clip = (id: string, group: string, beats: number, bpm: number, row: number, timing?: string): CrowdClip => ({ id, group, beats, bpm, row, frames: 32, ...(timing ? { timing } : {}) });
const CLIPS: Record<string, CrowdClip> = Object.fromEntries(
  [
    clip('idle-wait', 'idle', 8, 120, 0),
    clip('groove-nod', 'groove', 4, 120, 32),
    clip('groove-two-step', 'groove', 4, 120, 64),
    clip('dance-111', 'dance', 8, 126, 96),
    clip('dance-111-half-time', 'dance', 16, 252, 96, 'half-time'),
    clip('dance-111-double-time', 'dance', 4, 63, 96, 'double-time'),
    clip('jump-pogo', 'jump', 4, 120, 128),
    clip('boo', 'reaction', 4, 120, 160),
    clip('turn-away', 'reaction', 4, 120, 192),
    clip('stand-side', 'reaction', 8, 120, 224),
    clip('look-aside', 'reaction', 8, 120, 256),
    clip('phone', 'reaction', 8, 120, 288),
    clip('lighter', 'reaction', 8, 120, 320),
  ].map((entry) => [entry.id, entry]),
);
const SHA = 'd7f7d9a0d02df55b4c459519d79aa621150440286e9c4d456a5c81a1360de76c';
const animations = (changes: Partial<CrowdAnimations> = {}): CrowdAnimations => ({
  url: 'models/crowd-animations.bin',
  bytes: 87 * 352 * 8,
  sha256: SHA,
  format: { type: 'RGBA16F', width: 87, height: 352, texelsPerBone: 3, bones: Array.from({ length: 29 }, (_, n) => `bone-${n}`), framesPerBeat: 8 },
  energyGroups: ['idle', 'groove', 'dance', 'jump'],
  clips: CLIPS,
  ...changes,
});
const catalogue = (changes: Record<string, unknown> = {}) => ({
  skeleton: { height: 1.6631, bones: ['hips'] },
  nodes: { body: '<body>-body-<lod>', outfit: '<body>-outfit-<cut>-<lod>', hair: '<body>-hair-<style>-<lod>' },
  bodies: BODIES,
  animations: animations(),
  ...changes,
});
const manifest = (crowd: unknown = catalogue()) => ({
  version: ASSET_VERSION,
  models: { crowd: { url: 'models/crowd.glb', bytes: 1_697_804, sha256: '7d11dfac7d56a8e964b3c7c43702d528a48925a663810fde0fce364791251bc2', triangles: 210_513, nodes: ['crowd'], crowd } },
});

describe('which crowd a Venue draws', () => {
  it('draws the mannequins on Medium and High until the crowd’s assets arrive, then the new crowd', () => {
    for (const preset of ['medium', 'high'] as const) {
      expect(crowdChoice(preset, 'room', 'idle')).toEqual({ fetch: true, draw: 'mannequins' });
      expect(crowdChoice(preset, 'room', 'loading')).toEqual({ fetch: true, draw: 'mannequins' });
      expect(crowdChoice(preset, 'room', 'ready')).toEqual({ fetch: true, draw: 'people' });
    }
  });

  it('keeps the mannequins if the assets fail, and tries again with the next Venue', () => {
    expect(crowdChoice('medium', 'room', 'failed')).toEqual({ fetch: true, draw: 'mannequins' });
  });

  it('draws the mannequins on Low and never fetches the assets, even once they have loaded', () => {
    for (const status of ['idle', 'loading', 'ready', 'failed', 'off'] as const) expect(crowdChoice('low', 'room', status)).toEqual({ fetch: false, draw: 'mannequins' });
  });

  it('fetches nothing for a Stream, which has nobody in the room', () => {
    for (const preset of ['low', 'medium', 'high'] as const) expect(crowdChoice(preset, 'stream', 'idle')).toEqual({ fetch: false, draw: 'none' });
  });

  it('keeps the mannequins when the crowd assets switch is off', () => {
    // Each Venue asks again, so a switch turned back on takes effect at the next Venue.
    expect(crowdChoice('medium', 'room', 'off')).toEqual({ fetch: true, draw: 'mannequins' });
  });
});

describe("the crowd's catalogue in the asset manifest", () => {
  it('is accepted with its bodies and bone animation texture', () => {
    const parsed = parseAssetManifest(manifest(), ASSET_VERSION);
    expect(parsed.models['crowd']!.crowd!.bodies).toHaveLength(4);
    expect(parsed.models['crowd']!.crowd!.animations.clips['boo']!.row).toBe(160);
  });

  it("lists the animations as a file of the version, so the build copies them with the crowd's model", () => {
    expect(versionFiles(parseAssetManifest(manifest(), ASSET_VERSION))).toEqual([
      { id: 'crowd', url: 'models/crowd.glb', bytes: 1_697_804, sha256: '7d11dfac7d56a8e964b3c7c43702d528a48925a663810fde0fce364791251bc2' },
      { id: 'crowd animations', url: 'models/crowd-animations.bin', bytes: 87 * 352 * 8, sha256: SHA },
    ]);
  });

  it('rejects a catalogue the crowd can’t be drawn from', () => {
    expect(() => parseAssetManifest(manifest(catalogue({ bodies: [] })), ASSET_VERSION)).toThrow('must list the bodies');
    expect(() => parseAssetManifest(manifest(catalogue({ bodies: [body('adult-01', 'teen' as never)] })), ASSET_VERSION)).toThrow('age must be adult, child or older');
    expect(() => parseAssetManifest(manifest(catalogue({ animations: animations({ url: 'https://elsewhere.example/a.bin' }) })), ASSET_VERSION)).toThrow('relative to the manifest');
    expect(() => parseAssetManifest(manifest(catalogue({ animations: animations({ sha256: 'abc' }) })), ASSET_VERSION)).toThrow('SHA-256');
    expect(() => parseAssetManifest(manifest(catalogue({ animations: { ...animations(), format: { ...animations().format, type: 'RGBA8' } } })), ASSET_VERSION)).toThrow('RGBA16F bone texture');
    expect(() => parseAssetManifest(manifest(catalogue({ animations: animations({ clips: { boo: { ...CLIPS['boo']!, row: 340 } } }) })), ASSET_VERSION)).toThrow("runs past the texture's last row");
    expect(() => parseAssetManifest(manifest(catalogue({ animations: animations({ clips: { boo: { ...CLIPS['boo']!, style: 7 as never } } }) })), ASSET_VERSION)).toThrow('must name a Dance Style');
    expect(() => parseAssetManifest(manifest(catalogue({ nodes: { body: '<body>-body-<lod>' } })), ASSET_VERSION)).toThrow('body, outfit and hair node names');
  });
});

describe('dressing the crowd', () => {
  const people = crowdLayout();

  it('names each part’s node from the catalogue’s patterns', () => {
    const nodes = catalogue().nodes;
    expect(partNode({ nodes }, 'body', 'adult-01', 'body', 'near')).toBe('adult-01-body-near');
    expect(partNode({ nodes }, 'outfit', 'adult-01', 'hoodie', 'far')).toBe('adult-01-outfit-hoodie-far');
    expect(partNode({ nodes }, 'hair', 'older-01', 'short', 'near')).toBe('older-01-hair-short-near');
  });

  it('gives children and older guests their own bodies, and everyone one of their body’s outfits and hair styles, the same every time', () => {
    for (const person of people) {
      for (const age of ['adult', 'child', 'older'] as const) {
        const dress = dressPerson(person, age, BODIES);
        expect(dress.body.age).toBe(age);
        expect(dress.body.outfits).toContain(dress.outfit);
        expect(dress.body.hair).toContain(dress.hair);
        expect(dressPerson(person, age, BODIES)).toEqual(dress);
      }
    }
    // A crowd of adults wears more than one body, outfit and hair style.
    const dresses = people.map((person) => dressPerson(person, 'adult', BODIES));
    expect(new Set(dresses.map((dress) => dress.body.id)).size).toBe(2);
    expect(new Set(dresses.map((dress) => dress.outfit)).size).toBe(2);
    expect(new Set(dresses.map((dress) => dress.hair)).size).toBe(3);
  });

  it('falls back to any body when the catalogue has none of an age group', () => {
    expect(dressPerson(people[0]!, 'child', [BODIES[0]!]).body.id).toBe('adult-01');
  });

  it('draws the front rows at the near level of detail and the rest far', () => {
    const area = { front: -1.5 };
    expect(personLod({ z: -1.5 }, area)).toBe('near');
    expect(personLod({ z: -3.9 }, area)).toBe('near');
    expect(personLod({ z: -4.1 }, area)).toBe('far');
    const lods = people.map((person) => personLod(person, area));
    expect(lods.filter((lod) => lod === 'near').length).toBeGreaterThan(0);
    expect(lods.filter((lod) => lod === 'far').length).toBeGreaterThan(lods.filter((lod) => lod === 'near').length);
  });

  it("draws each body at its own height, varied a little by the person's place in the layout", () => {
    expect(personScale({ height: 1 }, { scale: 1.05 })).toBeCloseTo(1.05);
    expect(personScale({ height: 1.1 }, { scale: 1 })).toBeCloseTo(1.05);
    expect(personScale({ height: 0.9 }, { scale: 0.75 })).toBeCloseTo(0.7125);
  });
});

describe("the clip each person plays", () => {
  const thresholds = DEFAULT_GAME_PARAMS.crowd;
  const person = { keen: 0.5, phase: 0.3, turnRank: 0.6 };
  const state = (feel: Partial<CrowdFeel> = {}, changes: Partial<PersonState> = {}): PersonState => ({
    feel: { energy: 50, boo: 0, uneasy: 0, ...feel },
    role: { age: 'adult', prop: null },
    behaviour: DEFAULT_CROWD_BEHAVIOUR,
    thresholds,
    turnedAway: false,
    ...changes,
  });

  it('dances by Crowd Energy: idle, grooving, dancing, then jumping', () => {
    expect(clipKind(person, state({ energy: 10 }))).toBe('idle');
    expect(clipKind(person, state({ energy: thresholds.noddingAt + 6 }))).toBe('groove');
    expect(clipKind(person, state({ energy: thresholds.jumpingAt - 6 }))).toBe('dance');
    expect(clipKind(person, state({ energy: 95 }))).toBe('jump');
  });

  it('moves up a little earlier for keener people, so the crowd doesn’t change all at once', () => {
    const at = thresholds.noddingAt - 2;
    expect(clipKind({ keen: 0.9, turnRank: 0.6 }, state({ energy: at }))).toBe('groove');
    expect(clipKind({ keen: 0.1, turnRank: 0.6 }, state({ energy: at }))).toBe('idle');
  });

  it('blends between neighbouring Energy Groups near a threshold, heaviest first', () => {
    const kinds = danceKinds(person, state({ energy: thresholds.jumpingAt }));
    expect(kinds.map((entry) => entry.kind).toSorted()).toEqual(['dance', 'jump']);
    expect(kinds[0]!.weight + kinds[1]!.weight).toBeCloseTo(1);
    expect(kinds[0]!.weight).toBeGreaterThanOrEqual(kinds[1]!.weight);
    expect(danceKinds(person, state({ energy: 95 }))).toEqual([{ kind: 'jump', weight: 1 }]);
  });

  it('boos after a Trainwreck, turns away in Dead Air, stands at the side off the floor and looks aside when uneasy', () => {
    expect(clipKind(person, state({ energy: 95, boo: 0.8 }))).toBe('boo');
    expect(clipKind(person, state({ energy: 95 }, { turnedAway: true }))).toBe('turn-away');
    expect(clipKind(person, state({ energy: 95 }, { activity: 'side' }))).toBe('stand-side');
    expect(clipKind({ keen: 0.3, turnRank: 0.6 }, state({ energy: 50, uneasy: 0.8 }))).toBe('look-aside');
  });

  it('holds up phones at high energy and lighters in the groove, and dances instead of jumping where the Venue or the age group doesn’t jump', () => {
    expect(clipKind(person, state({ energy: 95 }, { role: { age: 'adult', prop: 'phone' } }))).toBe('phone');
    expect(clipKind(person, state({ energy: thresholds.noddingAt + 6 }, { role: { age: 'adult', prop: 'lighter' } }))).toBe('lighter');
    expect(clipKind(person, state({ energy: 95 }, { role: { age: 'older', prop: null } }))).toBe('dance');
    expect(clipKind(person, state({ energy: 95 }, { behaviour: { ...DEFAULT_CROWD_BEHAVIOUR, jump: 0.2, handsUp: 0 } }))).toBe('dance');
    // Those who don't jump put their hands up and cheer instead, if they raise them.
    expect(clipKind(person, state({ energy: 95 }, { behaviour: { ...DEFAULT_CROWD_BEHAVIOUR, jump: 0.2, handsUp: 1 / HANDS_UP_SHARE } }))).toBe('cheer');
  });

  it("plays one of its Energy Group's loops, each person keeping theirs so neighbours don't move alike", () => {
    const anims = animations();
    const loops = new Set(crowdLayout().map((p) => clipFor('groove', p, anims)!.id));
    expect(loops).toEqual(new Set(['groove-nod', 'groove-two-step']));
    expect(clipFor('groove', person, anims)).toBe(clipFor('groove', { ...person }, anims));
    expect(clipFor('boo', person, anims)!.id).toBe('boo');
  });

  it('plays the half-time loop for a much faster Track and the double-time loop for a much slower one', () => {
    const anims = animations();
    const dancer = { keen: 0.5, turnRank: 0.1 };
    expect(clipFor('dance', dancer, anims, null)!.id).toBe('dance-111');
    expect(clipFor('dance', dancer, anims, 'half-time')!.id).toBe('dance-111-half-time');
    expect(clipFor('dance', dancer, anims, 'double-time')!.id).toBe('dance-111-double-time');
    // Loops without those versions, and reactions, keep their own timing.
    expect(clipFor('jump', dancer, anims, 'half-time')!.id).toBe('jump-pogo');
    expect(clipFor('boo', dancer, anims, 'half-time')!.id).toBe('boo');
  });

  it('targets the reaction alone, or the blend of loops, each started on the person’s own whole beat', () => {
    const anims = animations();
    expect(danceTarget(person, state({ boo: 1 }), anims, null)).toEqual([{ clip: { id: 'boo', clip: CLIPS['boo'], offset: 1, kind: 'boo' }, weight: 1 }]);
    const blend = danceTarget(person, state({ energy: thresholds.jumpingAt }), anims, 'half-time');
    expect(blend.map((entry) => entry.clip.id).toSorted()).toEqual(['dance-111-half-time', 'jump-pogo']);
    for (const { clip: played } of blend) {
      expect(Number.isInteger(played.offset)).toBe(true);
      expect(played.offset).toBe(Math.floor(person.phase * played.clip.beats));
    }
  });

  it('gives the Club’s crowd a mix of loops at middling energy', () => {
    const people = crowdLayout();
    const ids = new Set(people.map((p) => danceTarget(p, state({ energy: 45 }, { role: personRole(p) }), animations(), null)[0]?.clip.id));
    expect(ids.size).toBeGreaterThan(1);
  });
});

/** The crowd's loader, fresh, with the decoding stubbed out. */
async function loader(loadCrowd: () => Promise<unknown>) {
  vi.doMock('../src/app/assets/crowd-gltf.ts', () => ({ loadCrowd }));
  vi.doMock('../src/app/booth3d/PeopleCrowd.tsx', () => ({ default: () => null }));
  return import('../src/app/assets/crowd.ts');
}

describe("loading the crowd's assets", () => {
  const renderer = {} as never;
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { href: 'http://localhost/app/' } });
    vi.stubGlobal('localStorage', { getItem: () => null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('../src/app/assets/crowd-gltf.ts');
    vi.doUnmock('../src/app/booth3d/PeopleCrowd.tsx');
  });

  it('fetches the manifest and the crowd once a session, however many Venues ask', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(manifest()), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('window', { location: { href: 'http://localhost/app/' } });
    const assets = { bytes: 1 };
    const loadCrowd = vi.fn(async () => assets);
    const crowd = await loader(loadCrowd);
    const statuses: string[] = [];
    crowd.subscribeToCrowdAssets(() => statuses.push(crowd.crowdAssetsLoad().status));
    crowd.loadCrowdAssets(renderer);
    crowd.loadCrowdAssets(renderer);
    expect(crowd.crowdAssetsLoad().status).toBe('loading');
    await vi.waitFor(() => expect(crowd.crowdAssetsLoad().status).toBe('ready'));
    crowd.loadCrowdAssets(renderer);
    expect(loadCrowd).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(['loading', 'ready']);
    expect(crowd.crowdAssetsLoad()).toEqual({ status: 'ready', assets });
  });

  it('says when they fail, and tries again when the next Venue asks', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(manifest()), { status: 200 })));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loadCrowd = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ bytes: 1 });
    const crowd = await loader(loadCrowd);
    crowd.loadCrowdAssets(renderer);
    await vi.waitFor(() => expect(crowd.crowdAssetsLoad()).toEqual({ status: 'failed', message: 'offline' }));
    crowd.loadCrowdAssets(renderer);
    await vi.waitFor(() => expect(crowd.crowdAssetsLoad().status).toBe('ready'));
    expect(loadCrowd).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing when the crowd assets switch is off', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'dj-experience:crowd-assets' ? 'off' : null) });
    const loadCrowd = vi.fn();
    const crowd = await loader(loadCrowd);
    crowd.loadCrowdAssets(renderer);
    expect(crowd.crowdAssetsLoad().status).toBe('off');
    expect(fetch).not.toHaveBeenCalled();
    expect(loadCrowd).not.toHaveBeenCalled();
  });

  it('is switched off by the browser tests, except the crowd’s own', async () => {
    const { readFileSync } = await import('node:fs');
    const { CROWD_ASSETS_SWITCH } = await import('../src/app/assets/crowd.ts');
    const config = readFileSync(new URL('../playwright.config.ts', import.meta.url), 'utf8');
    expect(config).toContain(`const CROWD_ASSETS_SWITCH = '${CROWD_ASSETS_SWITCH}';`);
  });
});
