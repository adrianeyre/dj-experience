import { describe, expect, it } from 'vitest';
import { ASSET_SITE, ASSET_VERSION, AssetManifestError, DEFAULT_ASSET_SITE, assetUrl, manifestUrl, parseAssetManifest } from '../src/app/assets/manifest.ts';
import { BODY_NODE, assetNodes } from '../src/app/assets/nodes.ts';
import { DECK_MODELS, MIXER_MODELS, SAMPLER_MODELS } from '../src/app/gear/load.ts';

const entry = (overrides: Record<string, unknown> = {}) => ({
  url: 'models/digital-deck.glb',
  bytes: 1_005_632,
  sha256: 'b07d8354fee58bed13101d35dc0a70953fc7f7b07ed3b418c29e753e76ce8e8a',
  triangles: 41_324,
  nodes: ['body', 'play', 'jog', 'jog-top'],
  ...overrides,
});
const manifest = (overrides: Record<string, unknown> = {}) => ({ version: 1, models: { 'digital-deck': entry(overrides) } });

describe('the pinned asset version', () => {
  it("loads from the app's own site", () => {
    expect(DEFAULT_ASSET_SITE).toBe('/gear-assets');
    // Tests run without a DJ_ASSET_SITE override.
    expect(ASSET_SITE).toBe(DEFAULT_ASSET_SITE);
    expect(Number.isInteger(ASSET_VERSION) && ASSET_VERSION >= 1).toBe(true);
  });

  it("finds a version's manifest in its own folder", () => {
    expect(manifestUrl('https://assets.example', 3)).toBe('https://assets.example/v3/manifest.json');
    expect(manifestUrl('https://assets.example/', 3)).toBe('https://assets.example/v3/manifest.json');
    expect(manifestUrl()).toBe(`${DEFAULT_ASSET_SITE}/v${ASSET_VERSION}/manifest.json`);
  });
});

describe('parseAssetManifest', () => {
  it('accepts a manifest of the pinned version', () => {
    expect(parseAssetManifest(manifest(), 1).models['digital-deck']!.triangles).toBe(41_324);
  });

  it('rejects another version, so a build only ever uses the assets it pinned', () => {
    expect(() => parseAssetManifest({ ...manifest(), version: 2 }, 1)).toThrow('The asset manifest is version 2, but the app pins version 1');
  });

  it('rejects models it can’t load', () => {
    expect(() => parseAssetManifest(manifest({ url: 'models/deck.gltf' }), 1)).toThrow('must have the url of a .glb');
    expect(() => parseAssetManifest(manifest({ url: 'https://elsewhere.example/deck.glb' }), 1)).toThrow('url must be relative to the manifest');
    expect(() => parseAssetManifest(manifest({ sha256: 'abc' }), 1)).toThrow('sha256 must be a SHA-256 in hex');
    expect(() => parseAssetManifest(manifest({ bytes: -1 }), 1)).toThrow('bytes must be a whole number');
    expect(() => parseAssetManifest(manifest({ nodes: 'body' }), 1)).toThrow('nodes must list node names');
    expect(() => parseAssetManifest({ version: 1 }, 1)).toThrow(AssetManifestError);
    expect(() => parseAssetManifest(null, 1)).toThrow(AssetManifestError);
  });
});

describe('assetUrl', () => {
  it('resolves a model next to its manifest', () => {
    const parsed = parseAssetManifest(manifest(), 1);
    expect(assetUrl(parsed, 'digital-deck', 'https://assets.example/v1/manifest.json')).toBe('https://assets.example/v1/models/digital-deck.glb');
  });

  it('says when the pinned version has no such model', () => {
    const parsed = parseAssetManifest(manifest(), 1);
    expect(() => assetUrl(parsed, 'battle-mixer', 'https://assets.example/v1/manifest.json')).toThrow('Asset version 1 has no model "battle-mixer"');
  });
});

describe('the nodes a gear asset needs', () => {
  it("are the body, each control's node, and the jog's turning top", () => {
    const deck = DECK_MODELS.find((model) => model.asset === 'flagship-digital-deck')!;
    const nodes = assetNodes(deck);
    expect(BODY_NODE).toBe('body');
    expect(nodes).toContain('jog');
    expect(nodes).toContain('jog-top');
    expect(nodes).toContain('play');
    expect(new Set(nodes).size).toBe(nodes.length);
  });

  it('are named so three.js keeps the names (no dots, colons, slashes or brackets)', () => {
    for (const model of [...DECK_MODELS, ...MIXER_MODELS, ...SAMPLER_MODELS]) for (const node of assetNodes(model)) expect(node).toMatch(/^[a-z0-9-]+$/);
  });

  it('are given for every control of a model with an asset', () => {
    for (const model of DECK_MODELS.filter((deck) => deck.asset)) expect(model.controls.every((control) => control.mesh.node)).toBe(true);
  });

  it("are a node for each of the Sampler Model's 36 controls (#181)", () => {
    const sampler = SAMPLER_MODELS.find((model) => model.id === 'step-sampler')!;
    expect(sampler.asset).toBe('step-sampler');
    const nodes = assetNodes(sampler);
    expect(nodes).toHaveLength(36);
    expect(new Set(nodes).size).toBe(36);
    for (let n = 1; n <= 16; n += 1) expect(nodes).toEqual(expect.arrayContaining([`pad-${n}`, `step-${n}`]));
    expect(nodes).toEqual(expect.arrayContaining(['transport', 'level', 'kit', 'sync']));
  });
});
