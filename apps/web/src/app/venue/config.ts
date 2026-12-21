/**
 * Venue configurations (PRD §7.1, §9.4): each Venue is reusable assets plus
 * data. One configuration covers the environment (placeholder geometry and
 * the baked lighting on it), the light show, the crowd, the room's audio and
 * the Venue Priorities its Reputation follows (ADR-0040), so a new Venue is a
 * new file rather than new code (ADR-0036).
 *
 * Coordinates are metres in the Booth's space: x runs right, y up and z
 * towards the player, with the top of the Booth's raised stage at y = 0. The
 * dance floor is below it and the crowd faces +z.
 */
import { validateRoomSettings, type RoomSettings } from '@dj-experience/audio-engine';
import { GENRES, isGenre, type Genre } from '@dj-experience/game/genre';
import { validateVenuePriorities, type VenuePriorities } from '@dj-experience/game/reputation';
import { CLUB_LIGHT_KINDS, isClubLightKind, type ClubLightRig } from '../lighting/club-lights.ts';

export type Vec3 = [number, number, number];
/** A CSS hex colour, `#rrggbb`. */
export type Colour = string;

export const PART_SHAPES = ['box', 'cylinder', 'sphere'] as const;
/**
 * A part's shape. A cylinder stands upright, `size` its width, height and
 * depth, so it can be an oval; a sphere fills `size` the same way. Domes,
 * columns, planets and the sun need them where boxes would look wrong.
 */
export type PartShape = (typeof PART_SHAPES)[number];

/** A piece of placeholder geometry, a box unless it says otherwise. Real models replace these once the assets repo exists (ADR-0024). */
export interface VenuePart {
  name: string;
  /** The part's centre. */
  position: Vec3;
  size: Vec3;
  /** Box when absent. */
  shape?: PartShape;
  colour: Colour;
  /** Turn about the vertical axis, in degrees. */
  rotationY?: number;
  /** A light source itself (a neon strip, a bar fridge): drawn at full colour and never shaded. */
  glow?: boolean;
}

/** A light whose effect is baked into the environment's colours when the Venue loads, at no cost per frame. */
export interface BakedLight {
  position: Vec3;
  colour: Colour;
  intensity: number;
  /** Beyond this distance, in metres, it adds nothing. */
  range: number;
}

export interface VenueEnvironment {
  background: Colour;
  fog: { colour: Colour; near: number; far: number };
  /** Light that reaches everywhere in the bake, before any baked light. */
  ambient: { colour: Colour; intensity: number };
  /** Darkens surfaces near the floor, as baked ambient occlusion does. 0 is none. */
  occlusion: number;
  parts: VenuePart[];
  bakedLights: BakedLight[];
  /**
   * The few real-time lights, for the gear and the crowd, which move or are
   * built at runtime and so can't be baked.
   */
  liveLights: { sky: Colour; ground: Colour; hemisphere: number; key: { position: Vec3; intensity: number } };
}

/** A beam fixture hung in the rig. The lighting system drives it (ADR-0015); the Venue says where it is. */
export interface BeamRig {
  position: Vec3;
  /** An index into the light show's palette. */
  colour: number;
}

/** A laser, firing fans, tunnels and patterns of rays from where it hangs. */
export interface LaserRig {
  position: Vec3;
  /** An index into the light show's palette. */
  colour: number;
}

/** A strobe or a blinder: where it hangs, facing the crowd. */
export interface FlashRig {
  position: Vec3;
}

/** An LED wall: a grid of pixels, facing +z unless turned. */
export interface LedWallRig {
  /** The wall's centre. */
  position: Vec3;
  /** Width and height, in metres. */
  size: [number, number];
  columns: number;
  rows: number;
  /** Turn about the vertical axis, in degrees. */
  rotationY?: number;
}

/** A pixel bar: a line of pixels along x unless turned. */
export interface PixelBarRig {
  /** The bar's centre. */
  position: Vec3;
  /** Length, in metres. */
  length: number;
  pixels: number;
  /** Turn about the vertical axis, in degrees. */
  rotationY?: number;
}

export const MOVEMENT_PATTERNS = ['sweep', 'fan', 'circle', 'cross', 'wave'] as const;
/** How the moving heads move: each is a cycle the heads repeat, timed to the beat. */
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];
export const LASER_LOOKS = ['fan', 'tunnel', 'pattern'] as const;
/** What a laser draws: a flat fan of rays, a turning cone (tunnel), or a moving lattice (pattern). */
export type LaserLook = (typeof LASER_LOOKS)[number];
export const LED_CHASES = ['sweep', 'pulse', 'checker', 'rainbow'] as const;
/** The colour chases LED walls and pixel bars play. */
export type LedChase = (typeof LED_CHASES)[number];

/**
 * What the Venue's light show does, as data (ADR-0015, ADR-0036). The
 * lighting system plays it: the Beat Grid times it, Crowd Energy scales it,
 * and every light goes through the flash limiter (ADR-0016). Crowd Energy
 * thresholds are 0 to 100.
 */
/** A pyrotechnic flame jet on the stage: it fires up on a Drop at high Crowd Energy. */
export interface PyroRig {
  /** Where the jet sits; the flame rises from here. */
  position: Vec3;
}

export interface LightShowProgram {
  /** Below this Crowd Energy the show is slow washes: the heads drift, nothing flashes and the lasers stay off. */
  washBelow: number;
  /** From this Crowd Energy the show is at full chaos. In between, it builds. */
  fullFrom: number;
  movingHeads: {
    /** The patterns the heads move in, one per phrase, in turn. */
    patterns: MovementPattern[];
    /** Beats for one cycle of a pattern at full energy; slower below it. */
    beatsPerCycle: number;
  };
  lasers: {
    /** The looks lasers fire on phrase cues, in turn. */
    looks: LaserLook[];
    /** The look lasers fire when a Drop lands. */
    dropLook: LaserLook;
    /** Lasers fire only at or above this Crowd Energy. */
    minEnergy: number;
    /** How long a look stays on once fired, in bars. */
    holdBars: number;
  };
  strobes: {
    /** Fire a burst when a Drop lands. */
    onDrop: boolean;
    /** How long a burst lasts at full energy, in beats. */
    beats: number;
    /** Flashes per beat in a burst (reduced-flash mode uses a slower pulse). */
    flashesPerBeat: number;
  };
  blinders: {
    /** Hit the crowd when a Drop lands. */
    onDrop: boolean;
    /** How long they keep hitting, in beats. */
    beats: number;
  };
  ledWalls: {
    /** The chases LED walls and pixel bars play, one per phrase, in turn. */
    chases: LedChase[];
    /** Adds spectrum bars from an FFT of the master to the turn: the only FFT the lights use (ADR-0015). */
    spectrum: boolean;
  };
  /** Pyro fires when a Drop lands at or above `minEnergy`, for `beats`. No pyro rig, no pyro. */
  pyro: { onDrop: boolean; minEnergy: number; beats: number };
}

/**
 * Blacklight: UV tubes in the rig (#165, ADR-0058). When they're on, the Venue's lights
 * are in their UV state, and a crowd in UV-reactive clothing glows. Their
 * level is a light channel like any other, so the flash limiter covers it,
 * and any pulse on the beat with it (ADR-0016).
 */
export interface VenueBlacklight {
  /** The tubes' colour: the violet the room and the glowing clothes take on. */
  colour: Colour;
  /** On while the Light Show is a wash: no music, or Crowd Energy below `washBelow`. */
  inWash: boolean;
  /** On for one Phrase in every this many, from the first, pulsing gently on the beat. 0 is never on a Phrase. */
  everyPhrases: number;
}

export const DEFAULT_BLACKLIGHT: VenueBlacklight = { colour: '#6b2bff', inWash: true, everyPhrases: 0 };

export interface VenueLightShow {
  /** The Venue's colours, which the light show picks from. */
  palette: Colour[];
  /** Every moving head's beam the rig can hold, most important first: Graphics Presets draw the first few. */
  beams: BeamRig[];
  /** Lasers, most important first: Graphics Presets draw the first few. */
  lasers: LaserRig[];
  strobes: FlashRig[];
  blinders: FlashRig[];
  ledWalls: LedWallRig[];
  pixelBars: PixelBarRig[];
  /** Flame jets, fired on big Drops. Most Venues have none. */
  pyro: PyroRig[];
  haze: { colour: Colour; /** The haze layers fill the air from the dance floor up to this height. */ height: number };
  /** Where the high preset's shadow-casting light hangs, pointing down at the dance floor. */
  shadowLight: Vec3;
  program: LightShowProgram;
  /** UV tubes in the rig, or null: most Venues have none (#165). */
  blacklight: VenueBlacklight | null;
  /**
   * Club Lights (ADR-0061): the Venue's pick of the fifty kinds of club
   * fixture, most important first, as Graphics Presets draw the first few.
   * In the file each is one fixture (`position`) or an evenly spaced row of
   * them (`from`, `to` and `count`).
   */
  clubLights: ClubLightRig[];
}

export const AUDIENCES = ['room', 'stream'] as const;
/**
 * Who the player plays to: a crowd in the room, or a Stream, where nobody is
 * in the room and the audience is a live chat (PRD §7.1, pirate radio).
 */
export type Audience = (typeof AUDIENCES)[number];

/**
 * How a Venue's crowd moves and what it holds up (PRD §6.4). Crowd Energy
 * still decides how lively they are; this decides how that looks here.
 * Every field is optional, and the defaults are the Club's crowd.
 */
export interface CrowdBehaviour {
  /** How high and how many people jump once the crowd is going, 0 to 1.5. The Club is 1. */
  jump: number;
  /** How far people sway in the groove, 0 to 1.5. The Club is 0.2; a warehouse, locked in, is about 1. */
  sway: number;
  /** How hard people nod along, 0 to 1.5. The Club is 1. */
  nod: number;
  /** How many hands go up when the crowd is jumping, 0 to 1. The Club is 1. */
  handsUp: number;
  /** The share of people holding up a phone, then a lighter, once the crowd is lively: 0 to 1 each. */
  phones: number;
  lighters: number;
  /** Crowd surfers carried over the crowd at full energy, at once. */
  crowdSurfers: number;
  /** How much the crowd sings along once it's going, 0 to 1: a sustained chorus in the crowd's voice. */
  singAlong: number;
  /** Mixed ages: the share of children and of older guests, who are shorter or greyer, and dance more gently. */
  ages: { children: number; older: number };
  /**
   * How full the dance floor is: the share of the crowd dancing when a
   * Favoured Genre isn't on the Lead Deck, and when one is. Everyone else
   * stands at the side. Absent, everyone is on the floor.
   */
  floorFill: { base: number; favoured: number } | null;
  /** Glowing headphones on every head (a silent disco), in the colours of its channels. Absent, no headphones. */
  headphones: { colours: Colour[] } | null;
}

export const DEFAULT_CROWD_BEHAVIOUR: CrowdBehaviour = {
  jump: 1,
  sway: 0.2,
  nod: 1,
  handsUp: 1,
  phones: 0,
  lighters: 0,
  crowdSurfers: 0,
  singAlong: 0,
  ages: { children: 0, older: 0 },
  floorFill: null,
  headphones: null,
};

/**
 * UV-Reactive Clothing (#165, ADR-0058): under the Venue's blacklight, light clothes
 * (whites and pale colours, with their optical brighteners) and fluorescent
 * ones glow. Dark clothes don't.
 */
export interface UvClothing {
  /** Fluorescent colours, worn alongside the crowd's `clothes`: these glow brightest, in their own colour. */
  fluorescent: Colour[];
}

export interface VenueCrowd {
  /** Where the crowd stands. Front and back are along z, half the width along x. */
  area: { front: number; back: number; halfWidth: number; spacing: number };
  /** The y of the dance floor the crowd stands on. */
  floor: number;
  /** What people wear. */
  clothes: Colour[];
  /** A crowd in the room (the default), or a Stream's chat. */
  audience: Audience;
  behaviour: CrowdBehaviour;
  /** Clothes that glow under the Venue's blacklight, or null: absent, nobody's clothes glow (#165). */
  uvClothing: UvClothing | null;
}

/**
 * How Requests are made here (PRD §6.5, §7.1). Shouted Requests (the
 * wedding) bring a guest up to the Booth to shout, louder and in their own
 * words; otherwise a crowd member calls one out. A Stream's Requests come
 * in the chat.
 */
export interface VenueRequests {
  shouted: boolean;
  /** What's shouted, `{genre}` for the Genre. Absent, the usual calls. */
  shouts: string[] | null;
  /** Who's shouting, picked in turn ("the bride's uncle"). */
  who: string[] | null;
}

export const DEFAULT_VENUE_REQUESTS: VenueRequests = { shouted: false, shouts: null, who: null };

/**
 * The ambience's layers, each 0 to 1. The first four are every room's; the
 * rest are optional, 0 when absent: waves on a beach, wind outdoors, traffic
 * below a rooftop, a space station's hum and the neighbour banging on the wall.
 */
export interface VenueAmbience {
  level: number;
  roomTone: number;
  chatter: number;
  glasses: number;
  waves: number;
  wind: number;
  traffic: number;
  hum: number;
  knocks: number;
}

export const EXTRA_AMBIENCE_LAYERS = ['waves', 'wind', 'traffic', 'hum', 'knocks'] as const;

export interface VenueAudio {
  /** The room effect the master and the crowd pass through (ADR-0035). */
  room: RoomSettings;
  /** The room's own sound: overall level, then the mix of its layers, each 0 to 1. */
  ambience: VenueAmbience;
  /** How loud the crowd's voice is in this Venue, 0 to 1. */
  crowd: { level: number };
}

/** Venue Genre fit (PRD §6.6). */
export interface VenueGenreFit {
  /** The Genres this Venue's crowd rewards when they're on the Lead Deck. May be empty: a Venue that has no favourites. */
  favouredGenres: Genre[];
}

export interface VenueConfig {
  id: string;
  name: string;
  environment: VenueEnvironment;
  lightShow: VenueLightShow;
  crowd: VenueCrowd;
  audio: VenueAudio;
  genreFit: VenueGenreFit;
  /** What this Venue's crowd cares about, each weighted: how a Set changes the player's Reputation here (#76). */
  reputation: VenuePriorities;
  requests: VenueRequests;
}

class ConfigError extends Error {}

type Json = Record<string, unknown>;

const fail = (path: string, problem: string): never => {
  throw new ConfigError(`${path} ${problem}`);
};

function object(value: unknown, path: string): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : fail(path, 'must be an object');
}

function array(value: unknown, path: string, minLength = 1): unknown[] {
  if (!Array.isArray(value)) return fail(path, 'must be a list');
  return value.length >= minLength ? value : fail(path, `must have at least ${minLength} item${minLength === 1 ? '' : 's'}`);
}

function text(value: unknown, path: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fail(path, 'must be some text');
}

function number(value: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail(path, 'must be a number');
  return value >= min && value <= max ? value : fail(path, `must be between ${min} and ${max}`);
}

function colour(value: unknown, path: string): Colour {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fail(path, 'must be a colour like #1a2b3c');
}

function vec3(value: unknown, path: string, min = -Infinity): Vec3 {
  const list = array(value, path, 3);
  if (list.length !== 3) fail(path, 'must be three numbers [x, y, z]');
  return [number(list[0], `${path}[0]`, min), number(list[1], `${path}[1]`, min), number(list[2], `${path}[2]`, min)];
}

function part(value: unknown, path: string): VenuePart {
  const json = object(value, path);
  return {
    name: text(json['name'], `${path}.name`),
    position: vec3(json['position'], `${path}.position`),
    size: vec3(json['size'], `${path}.size`, 0.001),
    colour: colour(json['colour'], `${path}.colour`),
    ...(json['shape'] === undefined ? {} : { shape: oneOf(json['shape'], `${path}.shape`, PART_SHAPES) }),
    ...(json['rotationY'] === undefined ? {} : { rotationY: number(json['rotationY'], `${path}.rotationY`, -360, 360) }),
    ...(json['glow'] === undefined ? {} : { glow: typeof json['glow'] === 'boolean' ? json['glow'] : fail(`${path}.glow`, 'must be true or false') }),
  };
}

function bakedLight(value: unknown, path: string): BakedLight {
  const json = object(value, path);
  return {
    position: vec3(json['position'], `${path}.position`),
    colour: colour(json['colour'], `${path}.colour`),
    intensity: number(json['intensity'], `${path}.intensity`, 0, 10),
    range: number(json['range'], `${path}.range`, 0.1, 100),
  };
}

function environment(value: unknown, path: string): VenueEnvironment {
  const json = object(value, path);
  const fog = object(json['fog'], `${path}.fog`);
  const ambient = object(json['ambient'], `${path}.ambient`);
  const live = object(json['liveLights'], `${path}.liveLights`);
  const key = object(live['key'], `${path}.liveLights.key`);
  const near = number(fog['near'], `${path}.fog.near`, 0);
  return {
    background: colour(json['background'], `${path}.background`),
    fog: { colour: colour(fog['colour'], `${path}.fog.colour`), near, far: number(fog['far'], `${path}.fog.far`, near + 0.1) },
    ambient: { colour: colour(ambient['colour'], `${path}.ambient.colour`), intensity: number(ambient['intensity'], `${path}.ambient.intensity`, 0, 10) },
    occlusion: number(json['occlusion'], `${path}.occlusion`, 0, 1),
    parts: array(json['parts'], `${path}.parts`).map((item, index) => part(item, `${path}.parts[${index}]`)),
    bakedLights: array(json['bakedLights'], `${path}.bakedLights`, 0).map((item, index) => bakedLight(item, `${path}.bakedLights[${index}]`)),
    liveLights: {
      sky: colour(live['sky'], `${path}.liveLights.sky`),
      ground: colour(live['ground'], `${path}.liveLights.ground`),
      hemisphere: number(live['hemisphere'], `${path}.liveLights.hemisphere`, 0, 10),
      key: { position: vec3(key['position'], `${path}.liveLights.key.position`), intensity: number(key['intensity'], `${path}.liveLights.key.intensity`, 0, 20) },
    },
  };
}

function integer(value: unknown, path: string, min: number, max: number): number {
  const result = number(value, path, min, max);
  return Number.isInteger(result) ? result : fail(path, 'must be a whole number');
}

function boolean(value: unknown, path: string): boolean {
  return typeof value === 'boolean' ? value : fail(path, 'must be true or false');
}

function oneOf<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  return options.find((option) => option === value) ?? fail(path, `must be one of ${options.join(', ')}`);
}

function rotation(json: Json, path: string): { rotationY?: number } {
  return json['rotationY'] === undefined ? {} : { rotationY: number(json['rotationY'], `${path}.rotationY`, -360, 360) };
}

function program(value: unknown, path: string): LightShowProgram {
  const json = object(value, path);
  const heads = object(json['movingHeads'], `${path}.movingHeads`);
  const lasers = object(json['lasers'], `${path}.lasers`);
  const strobes = object(json['strobes'], `${path}.strobes`);
  const blinders = object(json['blinders'], `${path}.blinders`);
  const walls = object(json['ledWalls'], `${path}.ledWalls`);
  const washBelow = number(json['washBelow'], `${path}.washBelow`, 0, 100);
  return {
    washBelow,
    fullFrom: number(json['fullFrom'], `${path}.fullFrom`, washBelow + 1, 100),
    movingHeads: {
      patterns: array(heads['patterns'], `${path}.movingHeads.patterns`).map((item, index) => oneOf(item, `${path}.movingHeads.patterns[${index}]`, MOVEMENT_PATTERNS)),
      beatsPerCycle: integer(heads['beatsPerCycle'], `${path}.movingHeads.beatsPerCycle`, 1, 64),
    },
    lasers: {
      looks: array(lasers['looks'], `${path}.lasers.looks`).map((item, index) => oneOf(item, `${path}.lasers.looks[${index}]`, LASER_LOOKS)),
      dropLook: oneOf(lasers['dropLook'], `${path}.lasers.dropLook`, LASER_LOOKS),
      minEnergy: number(lasers['minEnergy'], `${path}.lasers.minEnergy`, 0, 100),
      holdBars: integer(lasers['holdBars'], `${path}.lasers.holdBars`, 1, 32),
    },
    strobes: {
      onDrop: boolean(strobes['onDrop'], `${path}.strobes.onDrop`),
      beats: integer(strobes['beats'], `${path}.strobes.beats`, 1, 64),
      flashesPerBeat: integer(strobes['flashesPerBeat'], `${path}.strobes.flashesPerBeat`, 1, 8),
    },
    blinders: {
      onDrop: boolean(blinders['onDrop'], `${path}.blinders.onDrop`),
      beats: integer(blinders['beats'], `${path}.blinders.beats`, 1, 64),
    },
    ledWalls: {
      chases: array(walls['chases'], `${path}.ledWalls.chases`).map((item, index) => oneOf(item, `${path}.ledWalls.chases[${index}]`, LED_CHASES)),
      spectrum: boolean(walls['spectrum'], `${path}.ledWalls.spectrum`),
    },
    pyro: pyroProgram(json['pyro'], `${path}.pyro`),
  };
}

const NO_PYRO: LightShowProgram['pyro'] = { onDrop: false, minEnergy: 100, beats: 1 };

function pyroProgram(value: unknown, path: string): LightShowProgram['pyro'] {
  if (value === undefined) return NO_PYRO;
  const json = object(value, path);
  return {
    onDrop: boolean(json['onDrop'], `${path}.onDrop`),
    minEnergy: number(json['minEnergy'], `${path}.minEnergy`, 0, 100),
    beats: integer(json['beats'], `${path}.beats`, 1, 32),
  };
}

function lightShow(value: unknown, path: string): VenueLightShow {
  const json = object(value, path);
  const palette = array(json['palette'], `${path}.palette`).map((item, index) => colour(item, `${path}.palette[${index}]`));
  const haze = object(json['haze'], `${path}.haze`);
  const paletteIndex = (item: unknown, at: string) => integer(item, at, 0, palette.length - 1);
  const flash = (field: string) =>
    array(json[field], `${path}.${field}`, 0).map((item, index) => ({ position: vec3(object(item, `${path}.${field}[${index}]`)['position'], `${path}.${field}[${index}].position`) }));
  return {
    palette,
    beams: array(json['beams'], `${path}.beams`, 0).map((item, index) => {
      const beam = object(item, `${path}.beams[${index}]`);
      return {
        position: vec3(beam['position'], `${path}.beams[${index}].position`),
        colour: paletteIndex(beam['colour'], `${path}.beams[${index}].colour`),
      };
    }),
    lasers: array(json['lasers'], `${path}.lasers`, 0).map((item, index) => {
      const laser = object(item, `${path}.lasers[${index}]`);
      return {
        position: vec3(laser['position'], `${path}.lasers[${index}].position`),
        colour: paletteIndex(laser['colour'], `${path}.lasers[${index}].colour`),
      };
    }),
    strobes: flash('strobes'),
    blinders: flash('blinders'),
    ledWalls: array(json['ledWalls'], `${path}.ledWalls`, 0).map((item, index) => {
      const at = `${path}.ledWalls[${index}]`;
      const wall = object(item, at);
      const size = array(wall['size'], `${at}.size`, 2);
      if (size.length !== 2) fail(`${at}.size`, 'must be two numbers [width, height]');
      return {
        position: vec3(wall['position'], `${at}.position`),
        size: [number(size[0], `${at}.size[0]`, 0.1, 50), number(size[1], `${at}.size[1]`, 0.1, 50)] as [number, number],
        columns: integer(wall['columns'], `${at}.columns`, 1, 128),
        rows: integer(wall['rows'], `${at}.rows`, 1, 64),
        ...rotation(wall, at),
      };
    }),
    pixelBars: array(json['pixelBars'], `${path}.pixelBars`, 0).map((item, index) => {
      const at = `${path}.pixelBars[${index}]`;
      const bar = object(item, at);
      return {
        position: vec3(bar['position'], `${at}.position`),
        length: number(bar['length'], `${at}.length`, 0.1, 50),
        pixels: integer(bar['pixels'], `${at}.pixels`, 1, 256),
        ...rotation(bar, at),
      };
    }),
    pyro: json['pyro'] === undefined ? [] : array(json['pyro'], `${path}.pyro`, 0).map((item, index) => ({ position: vec3(object(item, `${path}.pyro[${index}]`)['position'], `${path}.pyro[${index}].position`) })),
    haze: { colour: colour(haze['colour'], `${path}.haze.colour`), height: number(haze['height'], `${path}.haze.height`, 0.1, 50) },
    shadowLight: vec3(json['shadowLight'], `${path}.shadowLight`),
    program: program(json['program'], `${path}.program`),
    blacklight: blacklight(json['blacklight'], `${path}.blacklight`),
    clubLights: clubLights(json['clubLights'], `${path}.clubLights`, palette.length),
  };
}

/** The most Club Lights a Venue can hang, so no Venue's data can outgrow the rig's budget (ADR-0061). */
export const MAX_CLUB_LIGHTS = 160;

function clubLights(value: unknown, path: string, paletteSize: number): ClubLightRig[] {
  if (value === undefined) return [];
  const rig: ClubLightRig[] = [];
  array(value, path, 0).forEach((item, index) => {
    const at = `${path}[${index}]`;
    const json = object(item, at);
    const kind = isClubLightKind(json['kind']) ? json['kind'] : fail(`${at}.kind`, `must be one of the Club Lights: ${CLUB_LIGHT_KINDS.join(', ')}`);
    const first = json['colour'] === undefined ? 0 : integer(json['colour'], `${at}.colour`, 0, paletteSize - 1);
    const rotationY = json['rotationY'] === undefined ? 0 : number(json['rotationY'], `${at}.rotationY`, -360, 360);
    if (json['position'] !== undefined) {
      if (json['from'] !== undefined || json['to'] !== undefined || json['count'] !== undefined) fail(at, 'must have a position, or from, to and count for a row, not both');
      rig.push({ kind, position: vec3(json['position'], `${at}.position`), colour: first, rotationY });
      return;
    }
    const from = vec3(json['from'], `${at}.from`);
    const to = vec3(json['to'], `${at}.to`);
    const count = integer(json['count'], `${at}.count`, 1, 64);
    for (let step = 0; step < count; step += 1) {
      const t = count > 1 ? step / (count - 1) : 0.5;
      // A row's colours step through the palette from its first, so a truss of PARs isn't all one colour.
      const shift = json['colourStep'] === undefined ? 0 : integer(json['colourStep'], `${at}.colourStep`, 0, 16) * step;
      rig.push({ kind, position: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t], colour: (first + shift) % paletteSize, rotationY });
    }
  });
  if (rig.length > MAX_CLUB_LIGHTS) fail(path, `must hang no more than ${MAX_CLUB_LIGHTS} Club Lights`);
  return rig;
}

function blacklight(value: unknown, path: string): VenueBlacklight | null {
  if (value === undefined) return null;
  const json = object(value, path);
  const known = Object.keys(DEFAULT_BLACKLIGHT);
  for (const key of Object.keys(json)) if (!known.includes(key)) fail(`${path}.${key}`, `is not a blacklight setting; the settings are ${known.join(', ')}`);
  const result: VenueBlacklight = {
    colour: json['colour'] === undefined ? DEFAULT_BLACKLIGHT.colour : colour(json['colour'], `${path}.colour`),
    inWash: json['inWash'] === undefined ? DEFAULT_BLACKLIGHT.inWash : boolean(json['inWash'], `${path}.inWash`),
    everyPhrases: json['everyPhrases'] === undefined ? DEFAULT_BLACKLIGHT.everyPhrases : integer(json['everyPhrases'], `${path}.everyPhrases`, 0, 16),
  };
  if (!result.inWash && result.everyPhrases === 0) fail(path, 'must be on in the wash or on some Phrases');
  return result;
}

function uvClothing(value: unknown, path: string): UvClothing | null {
  if (value === undefined) return null;
  const json = object(value, path);
  for (const key of Object.keys(json)) if (key !== 'fluorescent') fail(`${path}.${key}`, 'is not a UV clothing setting; the setting is fluorescent');
  return {
    fluorescent: json['fluorescent'] === undefined ? [] : array(json['fluorescent'], `${path}.fluorescent`, 0).map((item, index) => colour(item, `${path}.fluorescent[${index}]`)),
  };
}

function crowd(value: unknown, path: string): VenueCrowd {
  const json = object(value, path);
  const area = object(json['area'], `${path}.area`);
  const back = number(area['back'], `${path}.area.back`);
  return {
    area: {
      front: number(area['front'], `${path}.area.front`, back),
      back,
      halfWidth: number(area['halfWidth'], `${path}.area.halfWidth`, 0.1),
      spacing: number(area['spacing'], `${path}.area.spacing`, 0.3, 5),
    },
    floor: number(json['floor'], `${path}.floor`),
    clothes: array(json['clothes'], `${path}.clothes`).map((item, index) => colour(item, `${path}.clothes[${index}]`)),
    audience: json['audience'] === undefined ? 'room' : oneOf(json['audience'], `${path}.audience`, AUDIENCES),
    behaviour: behaviour(json['behaviour'], `${path}.behaviour`),
    uvClothing: uvClothing(json['uvClothing'], `${path}.uvClothing`),
  };
}

function behaviour(value: unknown, path: string): CrowdBehaviour {
  if (value === undefined) return DEFAULT_CROWD_BEHAVIOUR;
  const json = object(value, path);
  const known = Object.keys(DEFAULT_CROWD_BEHAVIOUR);
  for (const key of Object.keys(json)) if (!known.includes(key)) fail(`${path}.${key}`, `is not a crowd behaviour; the behaviours are ${known.join(', ')}`);
  const defaults = DEFAULT_CROWD_BEHAVIOUR;
  const level = (field: 'jump' | 'sway' | 'nod' | 'handsUp' | 'phones' | 'lighters' | 'singAlong', max: number) =>
    json[field] === undefined ? defaults[field] : number(json[field], `${path}.${field}`, 0, max);
  const result: CrowdBehaviour = {
    jump: level('jump', 1.5),
    sway: level('sway', 1.5),
    nod: level('nod', 1.5),
    handsUp: level('handsUp', 1),
    phones: level('phones', 1),
    lighters: level('lighters', 1),
    crowdSurfers: json['crowdSurfers'] === undefined ? defaults.crowdSurfers : integer(json['crowdSurfers'], `${path}.crowdSurfers`, 0, 8),
    singAlong: level('singAlong', 1),
    ages: defaults.ages,
    floorFill: null,
    headphones: null,
  };
  if (result.phones + result.lighters > 1) fail(`${path}.lighters`, 'and phones must add up to no more than 1');
  if (json['ages'] !== undefined) {
    const ages = object(json['ages'], `${path}.ages`);
    result.ages = { children: number(ages['children'], `${path}.ages.children`, 0, 1), older: number(ages['older'], `${path}.ages.older`, 0, 1) };
    if (result.ages.children + result.ages.older > 1) fail(`${path}.ages`, 'children and older must add up to no more than 1');
  }
  if (json['floorFill'] !== undefined) {
    const fill = object(json['floorFill'], `${path}.floorFill`);
    const base = number(fill['base'], `${path}.floorFill.base`, 0, 1);
    result.floorFill = { base, favoured: number(fill['favoured'], `${path}.floorFill.favoured`, base, 1) };
  }
  if (json['headphones'] !== undefined) {
    const headphones = object(json['headphones'], `${path}.headphones`);
    result.headphones = { colours: array(headphones['colours'], `${path}.headphones.colours`).map((item, index) => colour(item, `${path}.headphones.colours[${index}]`)) };
  }
  return result;
}

function requests(value: unknown, path: string): VenueRequests {
  if (value === undefined) return DEFAULT_VENUE_REQUESTS;
  const json = object(value, path);
  const lines = (field: 'shouts' | 'who') =>
    json[field] === undefined ? null : array(json[field], `${path}.${field}`).map((item, index) => text(item, `${path}.${field}[${index}]`));
  const shouts = lines('shouts');
  shouts?.forEach((line, index) => {
    if (!line.includes('{genre}')) fail(`${path}.shouts[${index}]`, 'must say {genre} where the Genre goes');
  });
  return { shouted: boolean(json['shouted'], `${path}.shouted`), shouts, who: lines('who') };
}

function audio(value: unknown, path: string): VenueAudio {
  const json = object(value, path);
  const roomProblem = validateRoomSettings(json['room']);
  // The engine's check names the field `room.…`; prefix it with where the room is in this file.
  if (roomProblem) throw new ConfigError(`${path}.${roomProblem}`);
  const room = json['room'] as RoomSettings;
  const ambience = object(json['ambience'], `${path}.ambience`);
  const level = (field: string) => number(ambience[field], `${path}.ambience.${field}`, 0, 1);
  const extra = (field: (typeof EXTRA_AMBIENCE_LAYERS)[number]) => (ambience[field] === undefined ? 0 : level(field));
  return {
    room: { reverb: room.reverb, decaySeconds: room.decaySeconds, preDelaySeconds: room.preDelaySeconds, damping: room.damping },
    ambience: {
      level: level('level'),
      roomTone: level('roomTone'),
      chatter: level('chatter'),
      glasses: level('glasses'),
      waves: extra('waves'),
      wind: extra('wind'),
      traffic: extra('traffic'),
      hum: extra('hum'),
      knocks: extra('knocks'),
    },
    crowd: { level: number(object(json['crowd'], `${path}.crowd`)['level'], `${path}.crowd.level`, 0, 1) },
  };
}

function genreFit(value: unknown, path: string): VenueGenreFit {
  const json = object(value, path);
  const favouredGenres = array(json['favouredGenres'], `${path}.favouredGenres`, 0).map((item, index) =>
    isGenre(item) ? item : fail(`${path}.favouredGenres[${index}]`, `must be one of ${GENRES.join(', ')}`),
  );
  if (new Set(favouredGenres).size !== favouredGenres.length) fail(`${path}.favouredGenres`, 'must not list a Genre twice');
  return { favouredGenres };
}

function reputation(value: unknown, path: string): VenuePriorities {
  const problem = validateVenuePriorities(value);
  if (problem) fail(path, problem);
  return { ...(value as VenuePriorities) };
}

/** Reads a Venue configuration from untyped JSON, or says exactly what's wrong with it. */
export function parseVenueConfig(value: unknown): { ok: true; venue: VenueConfig } | { ok: false; message: string } {
  try {
    const json = object(value, 'venue');
    const id = text(json['id'], 'venue.id');
    if (!/^[a-z][a-z0-9-]*$/.test(id)) fail('venue.id', 'must be lower-case letters, digits and hyphens');
    const venueLightShow = lightShow(json['lightShow'], 'venue.lightShow');
    const venueCrowd = crowd(json['crowd'], 'venue.crowd');
    // UV-reactive clothes glow only under a blacklight.
    if (venueCrowd.uvClothing && !venueLightShow.blacklight) fail('venue.crowd.uvClothing', 'needs a venue.lightShow.blacklight to glow under');
    return {
      ok: true,
      venue: {
        id,
        name: text(json['name'], 'venue.name'),
        environment: environment(json['environment'], 'venue.environment'),
        lightShow: venueLightShow,
        crowd: venueCrowd,
        audio: audio(json['audio'], 'venue.audio'),
        genreFit: genreFit(json['genreFit'], 'venue.genreFit'),
        reputation: reputation(json['reputation'], 'venue.reputation'),
        requests: requests(json['requests'], 'venue.requests'),
      },
    };
  } catch (error) {
    if (error instanceof ConfigError) return { ok: false, message: error.message };
    throw error;
  }
}
