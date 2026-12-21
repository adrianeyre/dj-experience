/**
 * The versioned asset manifest (ADR-0024, ADR-0048). Compressed 3D assets are
 * built and published in the assets repo. Each asset version is a folder with
 * a `manifest.json` listing its models; a published version never changes.
 * The app pins one version, and its build copies that version onto the app's
 * own site (`scripts/gear-assets.ts`), so a new asset release reaches players
 * only when the app moves its pin.
 */

/** The folder on the app's site that holds the pinned asset version. */
export const ASSET_FOLDER = 'gear-assets';

/** Where the app loads assets from: its own site. A build can point elsewhere with `DJ_ASSET_SITE` (see `vite.config.ts`). */
export const DEFAULT_ASSET_SITE = `/${ASSET_FOLDER}`;

/** The asset version this build of the app uses. Move it to take a new asset release. */
export const ASSET_VERSION = 1;

declare const DJ_ASSET_SITE: string | undefined;

export const ASSET_SITE: string = (typeof DJ_ASSET_SITE === 'string' && DJ_ASSET_SITE !== '' ? DJ_ASSET_SITE : DEFAULT_ASSET_SITE).replace(/\/+$/, '');

/** Where a version's manifest is: a path on the app's site, or a URL on another. */
export function manifestUrl(site: string = ASSET_SITE, version: number = ASSET_VERSION): string {
  return `${site.replace(/\/+$/, '')}/v${version}/manifest.json`;
}

export interface AssetModel {
  /** The GLB, relative to the manifest. */
  url: string;
  bytes: number;
  sha256: string;
  triangles: number;
  /** The named nodes in the model, such as `body` and each control's node. */
  nodes: string[];
  /** The crowd's catalogue, on the crowd's model only (ADR-0054). */
  crowd?: CrowdCatalogue;
}

/** The model that holds the crowd's bodies, outfits and hair (ADR-0054). */
export const CROWD_ASSET = 'crowd';

export type CrowdAge = 'adult' | 'child' | 'older';
export type CrowdLod = 'near' | 'far';

/** One of the crowd's bodies, all on the one shared skeleton. */
export interface CrowdBody {
  id: string;
  age: CrowdAge;
  /** Its natural height in metres, and that over the skeleton's height. */
  height: number;
  scale: number;
  /** The outfit cuts and hair styles made for it. */
  outfits: string[];
  hair: string[];
}

/** One baked clip: its rows of the bone animation texture, and how many beats they last. */
export interface CrowdClip {
  id: string;
  /** Its Energy Group, `reaction`, or `moment` for a Music Moment clip (ADR-0060). */
  group: string;
  beats: number;
  /** The reference tempo it was authored at. */
  bpm: number;
  /** The first row, and how many rows (frames) the loop has. */
  row: number;
  frames: number;
  /** `half-time` or `double-time` for a version of another clip sharing its rows. */
  timing?: string;
  /** The loop a half-time or double-time version times differently. */
  of?: string;
  /** The Dance Style a loop belongs to (#164), such as `skank`; the general club loops have none. */
  style?: string;
  /** What it holds, by attachment bone: `{ "prop-hand-r": "phone" }`. */
  holds?: Record<string, string>;
  /** How far a walk clip strides in a beat, in metres. */
  metresPerBeat?: number;
}

/** The bone animation texture every body shares (ADR-0054), a file beside the crowd's model. */
export interface CrowdAnimations {
  /** Relative to the manifest, like a model's. */
  url: string;
  bytes: number;
  sha256: string;
  format: { type: 'RGBA16F'; width: number; height: number; texelsPerBone: number; bones: string[]; framesPerBeat: number };
  /** The Energy Groups, calmest first. */
  energyGroups: string[];
  clips: Record<string, CrowdClip>;
  /** Each Dance Style's loops (#164), by Energy Group and timing: `{ skank: { dance: { normal: [...] } } }`. Absent before asset version 7. */
  styles?: Record<string, Record<string, Record<string, string[]>>>;
}

export interface CrowdCatalogue {
  /** `attachments` names the bone each hand and the head carry props on: `{ "hand-r": "prop-hand-r" }`. */
  skeleton: { height: number; bones: string[]; attachments?: Record<string, string> };
  /** Node name patterns: `<body>-body-<lod>`, `<body>-outfit-<cut>-<lod>`, `<body>-hair-<style>-<lod>`. */
  nodes: { body: string; outfit: string; hair: string };
  bodies: CrowdBody[];
  animations: CrowdAnimations;
}

export interface AssetManifest {
  version: number;
  models: Record<string, AssetModel>;
}

export class AssetManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssetManifestError';
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Checks a fetched manifest is the version the app pinned and lists models
 * it can load. Throws an `AssetManifestError` saying what is wrong.
 */
export function parseAssetManifest(json: unknown, version: number = ASSET_VERSION): AssetManifest {
  if (!isObject(json)) throw new AssetManifestError('The asset manifest must be an object');
  if (json['version'] !== version) throw new AssetManifestError(`The asset manifest is version ${JSON.stringify(json['version'])}, but the app pins version ${version}`);
  const models = json['models'];
  if (!isObject(models)) throw new AssetManifestError('The asset manifest must list its models');
  for (const [id, model] of Object.entries(models)) {
    const where = `Asset "${id}"`;
    if (!isObject(model)) throw new AssetManifestError(`${where} must be an object`);
    if (typeof model['url'] !== 'string' || !/\.glb$/i.test(model['url'])) throw new AssetManifestError(`${where} must have the url of a .glb`);
    if (/^[a-z]+:|^\/\//i.test(model['url'])) throw new AssetManifestError(`${where}'s url must be relative to the manifest`);
    for (const field of ['bytes', 'triangles']) {
      if (!(typeof model[field] === 'number' && Number.isInteger(model[field]) && model[field] >= 0)) throw new AssetManifestError(`${where}.${field} must be a whole number`);
    }
    if (typeof model['sha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(model['sha256'])) throw new AssetManifestError(`${where}.sha256 must be a SHA-256 in hex`);
    if (!Array.isArray(model['nodes']) || !model['nodes'].every((node) => typeof node === 'string')) throw new AssetManifestError(`${where}.nodes must list node names`);
    if (model['crowd'] !== undefined) parseCrowdCatalogue(model['crowd'], `${where}.crowd`);
  }
  return json as unknown as AssetManifest;
}

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Checks the crowd's catalogue has what the app draws the crowd from. */
function parseCrowdCatalogue(crowd: unknown, where: string): void {
  if (!isObject(crowd)) throw new AssetManifestError(`${where} must be an object`);
  const skeleton = crowd['skeleton'];
  if (!isObject(skeleton) || !isPositive(skeleton['height']) || !isStrings(skeleton['bones'])) throw new AssetManifestError(`${where}.skeleton must give its height and bones`);
  const nodes = crowd['nodes'];
  if (!isObject(nodes) || !['body', 'outfit', 'hair'].every((part) => typeof nodes[part] === 'string')) throw new AssetManifestError(`${where}.nodes must give the body, outfit and hair node names`);
  const bodies = crowd['bodies'];
  if (!Array.isArray(bodies) || bodies.length === 0) throw new AssetManifestError(`${where}.bodies must list the bodies`);
  for (const body of bodies) {
    if (!isObject(body) || typeof body['id'] !== 'string') throw new AssetManifestError(`${where}.bodies must each have an id`);
    const at = `${where}.bodies "${body['id']}"`;
    if (!['adult', 'child', 'older'].includes(body['age'] as string)) throw new AssetManifestError(`${at}.age must be adult, child or older`);
    if (!isPositive(body['height']) || !isPositive(body['scale'])) throw new AssetManifestError(`${at} must give its height and scale`);
    if (!isStrings(body['outfits']) || body['outfits'].length === 0 || !isStrings(body['hair']) || body['hair'].length === 0) throw new AssetManifestError(`${at} must list its outfits and hair`);
  }
  const animations = crowd['animations'];
  if (!isObject(animations)) throw new AssetManifestError(`${where}.animations must be an object`);
  if (typeof animations['url'] !== 'string' || /^[a-z]+:|^\/\//i.test(animations['url'])) throw new AssetManifestError(`${where}.animations.url must be relative to the manifest`);
  if (!isWhole(animations['bytes'])) throw new AssetManifestError(`${where}.animations.bytes must be a whole number`);
  if (typeof animations['sha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(animations['sha256'])) throw new AssetManifestError(`${where}.animations.sha256 must be a SHA-256 in hex`);
  const format = animations['format'];
  if (!isObject(format) || format['type'] !== 'RGBA16F' || !isWhole(format['width']) || !isWhole(format['height']) || format['texelsPerBone'] !== 3 || !isStrings(format['bones']) || !isPositive(format['framesPerBeat'])) {
    throw new AssetManifestError(`${where}.animations.format must be an RGBA16F bone texture, three texels a bone`);
  }
  if (format['width'] !== format['bones'].length * 3) throw new AssetManifestError(`${where}.animations.format must be three texels wide for every bone`);
  if (!isStrings(animations['energyGroups']) || animations['energyGroups'].length === 0) throw new AssetManifestError(`${where}.animations.energyGroups must list the Energy Groups`);
  const clips = animations['clips'];
  if (!isObject(clips)) throw new AssetManifestError(`${where}.animations.clips must be an object`);
  for (const [id, clip] of Object.entries(clips)) {
    if (!isObject(clip) || clip['id'] !== id || typeof clip['group'] !== 'string' || !isPositive(clip['beats']) || !isPositive(clip['bpm']) || !isWhole(clip['row']) || !isWhole(clip['frames']) || clip['frames'] === 0) {
      throw new AssetManifestError(`${where}.animations.clips "${id}" must give its id, group, beats, tempo, row and frames`);
    }
    if (clip['row'] + clip['frames'] > format['height']) throw new AssetManifestError(`${where}.animations.clips "${id}" runs past the texture's last row`);
    if (clip['style'] !== undefined && typeof clip['style'] !== 'string') throw new AssetManifestError(`${where}.animations.clips "${id}".style must name a Dance Style`);
  }
}

/**
 * Every file of a version besides its manifest, each with the SHA-256 the
 * manifest gives: each model's GLB, and the crowd's bone animation texture.
 */
export function versionFiles(manifest: AssetManifest): { id: string; url: string; bytes: number; sha256: string }[] {
  return Object.entries(manifest.models).flatMap(([id, model]) => {
    const files = [{ id, url: model.url, bytes: model.bytes, sha256: model.sha256 }];
    const animations = model.crowd?.animations;
    if (animations) files.push({ id: `${id} animations`, url: animations.url, bytes: animations.bytes, sha256: animations.sha256 });
    return files;
  });
}

/** The absolute URL of a model in a manifest fetched from `from`. */
export function assetUrl(manifest: AssetManifest, id: string, from: string): string {
  const model = manifest.models[id];
  if (!model) throw new AssetManifestError(`Asset version ${manifest.version} has no model "${id}"`);
  return new URL(model.url, from).href;
}
