/**
 * Club Lights (ADR-0061): fifty kinds of real night club fixture, as data.
 * Each kind says what the fixture looks like (its body, lenses, beams and
 * what it throws on the floor), how it moves, what colour it is and what it
 * does on the beat. A Venue hangs them where it likes (`lightShow.clubLights`);
 * the light show plays them (`program.ts`) and the rig draws them
 * (`ClubLights.tsx`), and every lens goes through the flash limiter like any
 * other light (ADR-0016).
 *
 * Pure TypeScript with no randomness: the behaviours and movements are
 * functions of the beat, Crowd Energy and the render clock, so Vitest plays
 * them without a browser.
 */
import type { MovementPattern } from '../venue/config.ts';
import { BEATS_PER_PHRASE, type CueFrame } from './cues.ts';
import { patternAim } from './pattern.ts';

export const CLUB_LIGHT_KINDS = [
  'beam-head',
  'spot-head',
  'wash-head',
  'hybrid-head',
  'sharpy',
  'mini-beam-head',
  'led-beam-bar',
  'spider',
  'kinetic-ball',
  'kinetic-bar',
  'scanner',
  'barrel-scanner',
  'par-can',
  'led-par',
  'fresnel',
  'profile-spot',
  'gobo-projector',
  'cyc-light',
  'led-batten',
  'pixel-tube',
  'led-panel',
  'hex-panel',
  'led-ring',
  'matrix-blinder',
  'blinder-2-lite',
  'blinder-4-lite',
  'blinder-8-lite',
  'atomic-strobe',
  'led-strobe',
  'strobe-bar',
  'rgb-laser',
  'green-laser',
  'fan-laser',
  'laser-curtain',
  'laser-burst',
  'mirror-ball',
  'pin-spot',
  'derby',
  'moonflower',
  'flower-effect',
  'water-effect',
  'flame-effect',
  'rotating-beacon',
  'uv-cannon',
  'uv-bar',
  'follow-spot',
  'acl-bar',
  'skytracker',
  'co2-jet',
  'sparkular',
] as const;
/** One of the fifty kinds of Club Light. */
export type ClubLightKind = (typeof CLUB_LIGHT_KINDS)[number];

export function isClubLightKind(value: unknown): value is ClubLightKind {
  return typeof value === 'string' && (CLUB_LIGHT_KINDS as readonly string[]).includes(value);
}

type Vec3 = [number, number, number];

/** A piece of a fixture's body: a box, an upright cylinder or a sphere, `size` across. */
export interface BodyPart {
  shape: 'box' | 'cylinder' | 'sphere';
  size: Vec3;
  /** Where its centre sits from the fixture's hanging point (for a moving part, from the head's pivot). */
  offset: Vec3;
  /** True for the head, which turns with the fixture's pan, tilt and spin; the yoke and base stay put. */
  moves: boolean;
  finish: 'black' | 'grey' | 'silver' | 'mirror' | 'white';
}

/** The lenses (cells) on a fixture's face, in the head's frame: the face looks down its -y axis. */
export interface Emitters {
  layout: 'single' | 'row' | 'grid' | 'ring' | 'hex';
  /** Cells across (for a ring or hex, in all). */
  columns: number;
  rows: number;
  /** Each lens's diameter, in metres. */
  size: number;
  /** Centre to centre, in metres (for a ring, its radius). */
  spacing: number;
  /** How far below the pivot the face is (negative: above it, for fixtures that point up). */
  depth: number;
  /** A soft glow around each lit lens, this many metres across, or 0 for none. */
  glow: number;
  /** True when every cell has its own channel (a pixel fixture); otherwise one channel lights them all. */
  pixels: boolean;
}

/** What a fixture throws into the haze. */
export interface BeamSpec {
  /** A cone that fades with distance, a thin laser ray, or a plume rising from the fixture (CO2, sparks, a flame). */
  style: 'cone' | 'ray' | 'plume';
  /** Beams per fixture; with `cells`, one per lens instead. */
  count: number;
  /** Radius at the far end, in metres. */
  radius: number;
  length: number;
  /**
   * How the beams spread from the face: all one way, a flat fan, a ring
   * turning about the axis, a spray over a hemisphere (a mirror ball), or one
   * from each lens.
   */
  fan: 'single' | 'row' | 'ring' | 'sphere' | 'cells';
  /** The spread, in radians, from the axis to the outermost beam. */
  spread: number;
  /** How bright the beam is against its lens, 0 to 1. Lasers are nearly all beam; a wash is mostly glow. */
  strength: number;
}

/** A pattern projected where the fixture's axis meets the floor. */
export interface DecalSpec {
  texture: 'gobo' | 'water' | 'dots' | 'spot' | 'petals';
  /** Radius per metre from the fixture to the floor. */
  spread: number;
}

export const CLUB_LIGHT_BEHAVIOURS = ['wash', 'pulse', 'chase', 'pixel-chase', 'heads', 'strobe', 'blinder', 'phrase-blinder', 'matrix', 'laser', 'spin', 'flicker', 'drop-burst', 'uv', 'follow', 'build', 'beacon', 'bar-hit', 'sky'] as const;
/** What a fixture does on the beat. */
export type ClubLightBehaviour = (typeof CLUB_LIGHT_BEHAVIOURS)[number];

export const CLUB_LIGHT_MOTIONS = ['static', 'pattern', 'fast-fan', 'tilt-wave', 'drift', 'spin', 'scan', 'kinetic', 'follow', 'sky-sweep', 'zoom', 'flutter'] as const;
/** How a fixture moves. */
export type ClubLightMotion = (typeof CLUB_LIGHT_MOTIONS)[number];

export const CLUB_LIGHT_COLOURS = ['palette', 'cycle', 'multi', 'white', 'cool', 'warm', 'amber', 'uv', 'green', 'red', 'flame', 'spark'] as const;
/**
 * A fixture's colour: the Venue's palette (its own, turning with the bar at
 * full chaos), cycling through the palette on the beat, a different palette
 * colour per beam or lens, or a fixed colour (a strobe's daylight, tungsten, UV).
 */
export type ClubLightColour = (typeof CLUB_LIGHT_COLOURS)[number];

export interface ClubLightSpec {
  name: string;
  body: BodyPart[];
  emitters: Emitters;
  beam: BeamSpec | null;
  decal: DecalSpec | null;
  /** Which way the fixture's axis points before it moves: down, at the crowd, at the Booth, up, up a wall, or at the nearest mirror ball. */
  aim: 'down' | 'crowd' | 'booth' | 'up' | 'wall' | 'ball';
  motion: ClubLightMotion;
  behaviour: ClubLightBehaviour;
  colour: ClubLightColour;
  /** A flashing light (strobe, blinder): it shares the room's flash allowance (ADR-0016). */
  flash: boolean;
  /** Whether it can fill a large part of the screen, so reduced-flash mode slows it. */
  area: 'small' | 'large';
  /** How fast it spins or moves, a multiplier on its motion. */
  speed: number;
}

const part = (shape: BodyPart['shape'], size: Vec3, offset: Vec3 = [0, 0, 0], moves = false, look: BodyPart['finish'] = 'black'): BodyPart => ({ shape, size, offset, moves, finish: look });
/** A moving head's yoke and base, and its head hanging from the pivot. */
const movingHead = (head: Vec3, headShape: BodyPart['shape'] = 'box'): BodyPart[] => [
  part('box', [head[0] + 0.1, 0.1, head[2] * 0.8], [0, 0.12, 0]),
  part('box', [0.03, head[1] * 0.7, 0.06], [-(head[0] / 2 + 0.03), 0.02, 0]),
  part('box', [0.03, head[1] * 0.7, 0.06], [head[0] / 2 + 0.03, 0.02, 0]),
  part(headShape, head, [0, -head[1] * 0.3, 0], true),
];
const emitters = (partial: Partial<Emitters> & Pick<Emitters, 'size'>): Emitters => ({ layout: 'single', columns: 1, rows: 1, spacing: 0, depth: 0.2, glow: 0, pixels: false, ...partial });
const beamOf = (partial: Partial<BeamSpec> & Pick<BeamSpec, 'radius' | 'length'>): BeamSpec => ({ style: 'cone', count: 1, fan: 'single', spread: 0, strength: 1, ...partial });
const fixtureKind = (partial: Partial<ClubLightSpec> & Pick<ClubLightSpec, 'name' | 'body' | 'emitters' | 'behaviour' | 'motion' | 'colour'>): ClubLightSpec => ({
  beam: null,
  decal: null,
  aim: 'down',
  flash: false,
  area: 'small',
  speed: 1,
  ...partial,
});

/** Every kind of Club Light: how it looks, moves and plays. */
export const CLUB_LIGHTS: Readonly<Record<ClubLightKind, ClubLightSpec>> = {
  'beam-head': fixtureKind({
    name: 'Beam moving head',
    body: movingHead([0.24, 0.32, 0.24]),
    emitters: emitters({ size: 0.1, depth: 0.27, glow: 0.35 }),
    beam: beamOf({ radius: 0.14, length: 9 }),
    motion: 'pattern',
    behaviour: 'heads',
    colour: 'palette',
  }),
  'spot-head': fixtureKind({
    name: 'Gobo spot moving head',
    body: movingHead([0.28, 0.4, 0.28]),
    emitters: emitters({ size: 0.16, depth: 0.33, glow: 0.4 }),
    beam: beamOf({ radius: 0.6, length: 7.5, strength: 0.75 }),
    decal: { texture: 'gobo', spread: 0.09 },
    motion: 'pattern',
    behaviour: 'heads',
    colour: 'palette',
    speed: 0.5,
  }),
  'wash-head': fixtureKind({
    name: 'LED wash moving head',
    body: movingHead([0.3, 0.3, 0.3], 'cylinder'),
    emitters: emitters({ layout: 'ring', columns: 7, size: 0.05, spacing: 0.09, depth: 0.25, glow: 0.5 }),
    beam: beamOf({ radius: 1.6, length: 6.5, strength: 0.4 }),
    decal: { texture: 'spot', spread: 0.28 },
    motion: 'drift',
    behaviour: 'pulse',
    colour: 'cycle',
  }),
  'hybrid-head': fixtureKind({
    name: 'Hybrid beam-spot-wash head',
    body: movingHead([0.3, 0.42, 0.3]),
    emitters: emitters({ size: 0.15, depth: 0.34, glow: 0.45 }),
    beam: beamOf({ radius: 0.3, length: 9, count: 6, fan: 'ring', spread: 0.08 }),
    motion: 'zoom',
    behaviour: 'heads',
    colour: 'palette',
    speed: 0.5,
  }),
  sharpy: fixtureKind({
    name: 'Sharpy beam',
    body: movingHead([0.2, 0.3, 0.2]),
    emitters: emitters({ size: 0.07, depth: 0.25, glow: 0.3 }),
    beam: beamOf({ radius: 0.05, length: 14 }),
    motion: 'fast-fan',
    behaviour: 'heads',
    colour: 'white',
    speed: 2,
  }),
  'mini-beam-head': fixtureKind({
    name: 'Mini beam head',
    body: movingHead([0.14, 0.18, 0.14]),
    emitters: emitters({ size: 0.06, depth: 0.15, glow: 0.22 }),
    beam: beamOf({ radius: 0.09, length: 6 }),
    motion: 'scan',
    behaviour: 'chase',
    colour: 'cycle',
    speed: 2,
  }),
  'led-beam-bar': fixtureKind({
    name: 'LED beam bar',
    body: [part('box', [0.95, 0.08, 0.12], [0, 0.08, 0]), part('box', [0.9, 0.12, 0.1], [0, -0.04, 0], true)],
    emitters: emitters({ layout: 'row', columns: 7, size: 0.07, spacing: 0.12, depth: 0.1, glow: 0.2, pixels: true }),
    beam: beamOf({ radius: 0.12, length: 8, fan: 'cells', spread: 0.1 }),
    motion: 'tilt-wave',
    behaviour: 'pixel-chase',
    colour: 'palette',
  }),
  spider: fixtureKind({
    name: 'Spider effect',
    body: [part('box', [0.4, 0.14, 0.24], [0, 0.08, 0]), part('box', [0.36, 0.1, 0.2], [0, -0.04, 0], true)],
    emitters: emitters({ layout: 'grid', columns: 4, rows: 2, size: 0.045, spacing: 0.08, depth: 0.1, glow: 0.12, pixels: true }),
    beam: beamOf({ radius: 0.1, length: 6, fan: 'cells', spread: 0.6 }),
    motion: 'flutter',
    behaviour: 'pixel-chase',
    colour: 'multi',
    speed: 1.5,
  }),
  'kinetic-ball': fixtureKind({
    name: 'Kinetic LED ball',
    body: [part('cylinder', [0.12, 0.06, 0.12]), part('cylinder', [0.006, 0.4, 0.006], [0, 0.2, 0], true, 'grey'), part('sphere', [0.22, 0.22, 0.22], [0, 0, 0], true, 'white')],
    emitters: emitters({ size: 0.23, depth: 0, glow: 0.6 }),
    motion: 'kinetic',
    behaviour: 'build',
    colour: 'cycle',
    speed: 0.5,
  }),
  'kinetic-bar': fixtureKind({
    name: 'Kinetic LED bar',
    body: [part('box', [0.1, 0.05, 0.1]), part('box', [1.2, 0.05, 0.05], [0, 0, 0], true, 'white')],
    emitters: emitters({ layout: 'row', columns: 12, size: 0.075, spacing: 0.1, depth: 0.02, glow: 0.18, pixels: true }),
    motion: 'kinetic',
    behaviour: 'pixel-chase',
    colour: 'palette',
    speed: 0.5,
  }),
  scanner: fixtureKind({
    name: 'Mirror scanner',
    body: [part('box', [0.2, 0.18, 0.55], [0, 0, -0.25]), part('box', [0.14, 0.01, 0.14], [0, 0, 0], true, 'mirror')],
    emitters: emitters({ size: 0.07, depth: 0.02, glow: 0.2 }),
    beam: beamOf({ radius: 0.25, length: 7 }),
    decal: { texture: 'gobo', spread: 0.05 },
    motion: 'scan',
    behaviour: 'pulse',
    colour: 'cycle',
    speed: 1.5,
  }),
  'barrel-scanner': fixtureKind({
    name: 'Barrel scanner',
    body: [part('cylinder', [0.18, 0.4, 0.18], [0, 0.22, 0]), part('cylinder', [0.2, 0.1, 0.2], [0, 0, 0], true, 'mirror')],
    emitters: emitters({ size: 0.08, depth: 0.05, glow: 0.2 }),
    beam: beamOf({ radius: 0.3, length: 7, count: 2, fan: 'row', spread: 0.35 }),
    decal: { texture: 'gobo', spread: 0.06 },
    motion: 'spin',
    behaviour: 'chase',
    colour: 'cycle',
  }),
  'par-can': fixtureKind({
    name: 'PAR can',
    body: [part('cylinder', [0.2, 0.32, 0.2], [0, -0.1, 0], true)],
    emitters: emitters({ size: 0.18, depth: 0.27, glow: 0.45 }),
    beam: beamOf({ radius: 0.9, length: 5, strength: 0.45 }),
    decal: { texture: 'spot', spread: 0.18 },
    aim: 'crowd',
    motion: 'static',
    behaviour: 'pulse',
    colour: 'amber',
  }),
  'led-par': fixtureKind({
    name: 'LED PAR',
    body: [part('cylinder', [0.18, 0.12, 0.18], [0, -0.04, 0], true)],
    emitters: emitters({ layout: 'hex', columns: 7, size: 0.04, spacing: 0.05, depth: 0.105, glow: 0.4 }),
    beam: beamOf({ radius: 1, length: 4.5, strength: 0.4 }),
    decal: { texture: 'spot', spread: 0.22 },
    aim: 'crowd',
    motion: 'static',
    behaviour: 'chase',
    colour: 'cycle',
  }),
  fresnel: fixtureKind({
    name: 'Fresnel',
    body: [part('box', [0.26, 0.3, 0.26], [0, -0.1, 0], true), part('cylinder', [0.2, 0.05, 0.2], [0, -0.26, 0], true)],
    emitters: emitters({ size: 0.2, depth: 0.29, glow: 0.55 }),
    beam: beamOf({ radius: 1.2, length: 5, strength: 0.3 }),
    decal: { texture: 'spot', spread: 0.25 },
    aim: 'crowd',
    motion: 'static',
    behaviour: 'wash',
    colour: 'warm',
  }),
  'profile-spot': fixtureKind({
    name: 'Profile spot',
    body: [part('cylinder', [0.16, 0.6, 0.16], [0, -0.3, 0], true), part('box', [0.22, 0.2, 0.22], [0, 0, 0], true)],
    emitters: emitters({ size: 0.12, depth: 0.61, glow: 0.3 }),
    beam: beamOf({ radius: 0.5, length: 6, strength: 0.55 }),
    decal: { texture: 'gobo', spread: 0.08 },
    aim: 'crowd',
    motion: 'static',
    behaviour: 'wash',
    colour: 'cool',
  }),
  'gobo-projector': fixtureKind({
    name: 'Rotating gobo projector',
    body: [part('cylinder', [0.14, 0.34, 0.14], [0, -0.17, 0], true)],
    emitters: emitters({ size: 0.1, depth: 0.35, glow: 0.25 }),
    beam: beamOf({ radius: 0.7, length: 6, strength: 0.35 }),
    decal: { texture: 'gobo', spread: 0.15 },
    motion: 'spin',
    behaviour: 'wash',
    colour: 'palette',
    speed: 0.25,
  }),
  'cyc-light': fixtureKind({
    name: 'Cyc light',
    body: [part('box', [0.5, 0.22, 0.24], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 4, size: 0.1, spacing: 0.12, depth: 0.12, glow: 0.6 }),
    beam: beamOf({ radius: 2.2, length: 4, strength: 0.35 }),
    aim: 'wall',
    motion: 'static',
    behaviour: 'build',
    colour: 'cycle',
    area: 'large',
  }),
  'led-batten': fixtureKind({
    name: 'LED batten',
    body: [part('box', [1, 0.08, 0.06], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 12, size: 0.07, spacing: 0.08, depth: 0.045, glow: 0.18, pixels: true }),
    beam: beamOf({ radius: 0.6, length: 3, fan: 'cells', strength: 0.2 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'pixel-chase',
    colour: 'palette',
  }),
  'pixel-tube': fixtureKind({
    name: 'Pixel tube',
    body: [part('cylinder', [0.05, 1.6, 0.05], [0, -0.8, 0], false, 'white')],
    emitters: emitters({ layout: 'row', columns: 1, rows: 16, size: 0.065, spacing: 0.1, depth: 0, glow: 0.14, pixels: true }),
    motion: 'static',
    behaviour: 'pixel-chase',
    colour: 'cycle',
  }),
  'led-panel': fixtureKind({
    name: 'LED video panel',
    body: [part('box', [1, 0.08, 1], [0, 0, 0], true)],
    emitters: emitters({ layout: 'grid', columns: 8, rows: 8, size: 0.11, spacing: 0.12, depth: 0.045, glow: 0, pixels: true }),
    aim: 'booth',
    motion: 'static',
    behaviour: 'pixel-chase',
    colour: 'multi',
    area: 'large',
  }),
  'hex-panel': fixtureKind({
    name: 'Honeycomb hex panel',
    body: [part('cylinder', [0.62, 0.08, 0.62], [0, 0, 0], true)],
    emitters: emitters({ layout: 'hex', columns: 19, size: 0.1, spacing: 0.12, depth: 0.045, glow: 0.12, pixels: true }),
    aim: 'booth',
    motion: 'static',
    behaviour: 'pixel-chase',
    colour: 'cycle',
  }),
  'led-ring': fixtureKind({
    name: 'LED ring',
    body: [part('cylinder', [1.4, 0.04, 1.4], [0, 0, 0], true, 'grey')],
    emitters: emitters({ layout: 'ring', columns: 24, size: 0.08, spacing: 0.68, depth: 0.03, glow: 0.16, pixels: true }),
    aim: 'booth',
    motion: 'static',
    behaviour: 'pixel-chase',
    colour: 'palette',
  }),
  'matrix-blinder': fixtureKind({
    name: 'Matrix blinder',
    body: [part('box', [0.62, 0.14, 0.62], [0, 0, 0], true)],
    emitters: emitters({ layout: 'grid', columns: 5, rows: 5, size: 0.1, spacing: 0.12, depth: 0.075, glow: 0.3, pixels: true }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'matrix',
    colour: 'warm',
    flash: true,
    area: 'large',
  }),
  'blinder-2-lite': fixtureKind({
    name: 'Two-lite blinder',
    body: [part('box', [0.56, 0.2, 0.3], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 2, size: 0.22, spacing: 0.26, depth: 0.105, glow: 0.9 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'blinder',
    colour: 'warm',
    flash: true,
    area: 'large',
  }),
  'blinder-4-lite': fixtureKind({
    name: 'Four-lite blinder',
    body: [part('box', [0.56, 0.2, 0.56], [0, 0, 0], true)],
    emitters: emitters({ layout: 'grid', columns: 2, rows: 2, size: 0.22, spacing: 0.26, depth: 0.105, glow: 0.9 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'phrase-blinder',
    colour: 'warm',
    flash: true,
    area: 'large',
  }),
  'blinder-8-lite': fixtureKind({
    name: 'Eight-lite blinder (Molefay)',
    body: [part('box', [1.08, 0.2, 0.56], [0, 0, 0], true)],
    emitters: emitters({ layout: 'grid', columns: 4, rows: 2, size: 0.22, spacing: 0.26, depth: 0.105, glow: 0.9 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'blinder',
    colour: 'amber',
    flash: true,
    area: 'large',
  }),
  'atomic-strobe': fixtureKind({
    name: 'Xenon strobe',
    body: [part('box', [0.5, 0.2, 0.16], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 1, size: 0.13, depth: 0.105, glow: 1.6 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'strobe',
    colour: 'cool',
    flash: true,
  }),
  'led-strobe': fixtureKind({
    name: 'RGB LED strobe',
    body: [part('box', [0.46, 0.12, 0.12], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 6, size: 0.06, spacing: 0.07, depth: 0.065, glow: 0.4 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'strobe',
    colour: 'cycle',
    flash: true,
  }),
  'strobe-bar': fixtureKind({
    name: 'Pixel strobe bar',
    body: [part('box', [1, 0.12, 0.1], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 10, size: 0.08, spacing: 0.095, depth: 0.065, glow: 0.35, pixels: true }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'strobe',
    colour: 'white',
    flash: true,
  }),
  'rgb-laser': fixtureKind({
    name: 'RGB laser',
    body: [part('box', [0.28, 0.3, 0.14], [0, 0, 0], true)],
    emitters: emitters({ size: 0.03, depth: 0.16, glow: 0.12 }),
    beam: beamOf({ style: 'ray', radius: 0.012, length: 13, count: 12, fan: 'ring', spread: 0.22 }),
    aim: 'booth',
    motion: 'spin',
    behaviour: 'laser',
    colour: 'multi',
    speed: 0.5,
  }),
  'green-laser': fixtureKind({
    name: 'Green laser',
    body: [part('box', [0.22, 0.26, 0.12], [0, 0, 0], true)],
    emitters: emitters({ size: 0.03, depth: 0.14, glow: 0.12 }),
    beam: beamOf({ style: 'ray', radius: 0.01, length: 13, count: 8, fan: 'row', spread: 0.45 }),
    aim: 'booth',
    motion: 'tilt-wave',
    behaviour: 'laser',
    colour: 'green',
  }),
  'fan-laser': fixtureKind({
    name: 'Fan laser',
    body: [part('box', [0.32, 0.32, 0.14], [0, 0, 0], true)],
    emitters: emitters({ size: 0.03, depth: 0.17, glow: 0.12 }),
    beam: beamOf({ style: 'ray', radius: 0.01, length: 14, count: 24, fan: 'row', spread: 0.9 }),
    aim: 'booth',
    motion: 'fast-fan',
    behaviour: 'laser',
    colour: 'palette',
  }),
  'laser-curtain': fixtureKind({
    name: 'Laser curtain',
    body: [part('box', [0.3, 0.14, 0.3], [0, 0, 0], true)],
    emitters: emitters({ size: 0.03, depth: 0.08, glow: 0.12 }),
    beam: beamOf({ style: 'ray', radius: 0.01, length: 7, count: 40, fan: 'row', spread: 0.75 }),
    motion: 'tilt-wave',
    behaviour: 'laser',
    colour: 'red',
    speed: 0.5,
  }),
  'laser-burst': fixtureKind({
    name: 'Laser burst',
    body: [part('box', [0.34, 0.16, 0.34], [0, 0, 0], true)],
    emitters: emitters({ size: 0.03, depth: 0.09, glow: 0.14 }),
    beam: beamOf({ style: 'ray', radius: 0.012, length: 12, count: 32, fan: 'sphere', spread: 1.2 }),
    motion: 'spin',
    behaviour: 'laser',
    colour: 'multi',
    speed: 0.75,
  }),
  'mirror-ball': fixtureKind({
    name: 'Mirror ball',
    body: [part('cylinder', [0.02, 0.5, 0.02], [0, -0.25, 0]), part('sphere', [0.5, 0.5, 0.5], [0, -0.75, 0], true, 'mirror')],
    emitters: emitters({ size: 0.02, depth: 0.75, glow: 0 }),
    beam: beamOf({ style: 'ray', radius: 0.012, length: 8, count: 40, fan: 'sphere', spread: 1.45, strength: 0.2 }),
    decal: { texture: 'dots', spread: 1.1 },
    motion: 'spin',
    behaviour: 'spin',
    colour: 'cool',
    speed: 0.06,
  }),
  'pin-spot': fixtureKind({
    name: 'Pin spot',
    body: [part('cylinder', [0.1, 0.18, 0.1], [0, -0.09, 0], true)],
    emitters: emitters({ size: 0.06, depth: 0.19, glow: 0.2 }),
    beam: beamOf({ radius: 0.12, length: 3.2 }),
    aim: 'ball',
    motion: 'static',
    behaviour: 'spin',
    colour: 'cool',
  }),
  derby: fixtureKind({
    name: 'Derby',
    body: [part('box', [0.3, 0.2, 0.3], [0, 0.1, 0]), part('sphere', [0.22, 0.12, 0.22], [0, 0, 0], true, 'grey')],
    emitters: emitters({ size: 0.14, depth: 0.05, glow: 0.3 }),
    beam: beamOf({ radius: 0.18, length: 5, count: 8, fan: 'ring', spread: 0.55 }),
    decal: { texture: 'petals', spread: 0.6 },
    motion: 'spin',
    behaviour: 'pulse',
    colour: 'multi',
    speed: 0.5,
  }),
  moonflower: fixtureKind({
    name: 'Moonflower',
    body: [part('box', [0.32, 0.22, 0.32], [0, 0.1, 0]), part('sphere', [0.26, 0.16, 0.26], [0, 0, 0], true, 'grey')],
    emitters: emitters({ size: 0.18, depth: 0.06, glow: 0.35 }),
    beam: beamOf({ radius: 0.07, length: 6, count: 24, fan: 'sphere', spread: 0.8 }),
    decal: { texture: 'petals', spread: 0.8 },
    motion: 'spin',
    behaviour: 'spin',
    colour: 'multi',
    speed: 0.25,
  }),
  'flower-effect': fixtureKind({
    name: 'LED flower effect',
    body: [part('box', [0.3, 0.24, 0.3], [0, 0.1, 0]), part('sphere', [0.24, 0.14, 0.24], [0, 0, 0], true, 'grey')],
    emitters: emitters({ layout: 'hex', columns: 7, size: 0.04, spacing: 0.05, depth: 0.07, glow: 0.18 }),
    beam: beamOf({ radius: 0.08, length: 5, count: 16, fan: 'ring', spread: 0.4 }),
    decal: { texture: 'petals', spread: 0.5 },
    motion: 'flutter',
    behaviour: 'chase',
    colour: 'multi',
  }),
  'water-effect': fixtureKind({
    name: 'Water effect',
    body: [part('cylinder', [0.2, 0.3, 0.2], [0, -0.15, 0], true)],
    emitters: emitters({ size: 0.12, depth: 0.31, glow: 0.3 }),
    beam: beamOf({ radius: 1.5, length: 5, strength: 0.22 }),
    decal: { texture: 'water', spread: 0.4 },
    motion: 'spin',
    behaviour: 'wash',
    colour: 'cool',
    speed: 0.1,
  }),
  'flame-effect': fixtureKind({
    name: 'Flame effect light',
    body: [part('cylinder', [0.3, 0.2, 0.3], [0, 0.1, 0])],
    emitters: emitters({ size: 0.16, depth: -0.22, glow: 0.7 }),
    beam: beamOf({ style: 'plume', radius: 0.2, length: 0.9, count: 3, fan: 'ring', spread: 0.1, strength: 0.9 }),
    aim: 'up',
    motion: 'flutter',
    behaviour: 'flicker',
    colour: 'flame',
  }),
  'rotating-beacon': fixtureKind({
    name: 'Rotating beacon',
    body: [part('cylinder', [0.16, 0.06, 0.16], [0, 0, 0]), part('cylinder', [0.13, 0.16, 0.13], [0, 0.1, 0], false, 'grey')],
    emitters: emitters({ size: 0.08, depth: -0.1, glow: 0.4 }),
    beam: beamOf({ radius: 0.35, length: 4, strength: 0.6 }),
    aim: 'booth',
    motion: 'spin',
    behaviour: 'beacon',
    colour: 'red',
  }),
  'uv-cannon': fixtureKind({
    name: 'UV cannon',
    body: [part('box', [0.34, 0.3, 0.34], [0, -0.15, 0], true)],
    emitters: emitters({ size: 0.26, depth: 0.31, glow: 0.8 }),
    beam: beamOf({ radius: 2, length: 5.5, strength: 0.28 }),
    decal: { texture: 'spot', spread: 0.4 },
    aim: 'crowd',
    motion: 'static',
    behaviour: 'uv',
    colour: 'uv',
    area: 'large',
  }),
  'uv-bar': fixtureKind({
    name: 'UV LED bar',
    body: [part('box', [1, 0.06, 0.05], [0, 0, 0], true)],
    emitters: emitters({ layout: 'row', columns: 10, size: 0.08, spacing: 0.09, depth: 0.035, glow: 0.3 }),
    aim: 'crowd',
    motion: 'static',
    behaviour: 'uv',
    colour: 'uv',
  }),
  'follow-spot': fixtureKind({
    name: 'Follow spot',
    body: [part('cylinder', [0.24, 0.9, 0.24], [0, -0.3, 0], true), part('box', [0.12, 0.8, 0.12], [0, -0.4, 0])],
    emitters: emitters({ size: 0.2, depth: 0.76, glow: 0.6 }),
    beam: beamOf({ radius: 0.7, length: 14 }),
    decal: { texture: 'spot', spread: 0.06 },
    aim: 'crowd',
    motion: 'follow',
    behaviour: 'follow',
    colour: 'cool',
  }),
  'acl-bar': fixtureKind({
    name: 'ACL bar',
    body: [part('box', [0.8, 0.1, 0.12], [0, 0.1, 0]), part('box', [0.8, 0.16, 0.14], [0, -0.04, 0], true)],
    emitters: emitters({ layout: 'row', columns: 4, size: 0.14, spacing: 0.19, depth: 0.125, glow: 0.4, pixels: true }),
    beam: beamOf({ radius: 0.12, length: 12, fan: 'cells', spread: 0.25 }),
    motion: 'fast-fan',
    behaviour: 'bar-hit',
    colour: 'warm',
  }),
  skytracker: fixtureKind({
    name: 'Skytracker searchlight',
    body: [part('box', [0.6, 0.3, 0.6], [0, 0.15, 0]), part('cylinder', [0.4, 0.6, 0.4], [0, 0.6, 0], true)],
    emitters: emitters({ size: 0.38, depth: -0.91, glow: 0.9 }),
    beam: beamOf({ radius: 1, length: 60, strength: 0.6 }),
    aim: 'up',
    motion: 'sky-sweep',
    behaviour: 'sky',
    colour: 'cool',
    speed: 0.5,
  }),
  'co2-jet': fixtureKind({
    name: 'CO2 jet',
    body: [part('box', [0.3, 0.3, 0.3], [0, 0.15, 0]), part('cylinder', [0.08, 0.3, 0.08], [0, 0.45, 0], false, 'silver')],
    emitters: emitters({ size: 0.06, depth: -0.62, glow: 0 }),
    beam: beamOf({ style: 'plume', radius: 0.7, length: 5, strength: 0.9 }),
    aim: 'up',
    motion: 'static',
    behaviour: 'drop-burst',
    colour: 'white',
  }),
  sparkular: fixtureKind({
    name: 'Cold spark fountain',
    body: [part('box', [0.4, 0.3, 0.4], [0, 0.15, 0])],
    emitters: emitters({ size: 0.12, depth: -0.32, glow: 0.8 }),
    beam: beamOf({ style: 'plume', radius: 0.35, length: 3, count: 14, fan: 'sphere', spread: 0.12, strength: 1 }),
    aim: 'up',
    motion: 'flutter',
    behaviour: 'drop-burst',
    colour: 'spark',
  }),
};

/** Cells on a fixture's face. */
export function emitterCells(emitter: Emitters): number {
  switch (emitter.layout) {
    case 'single':
      return 1;
    case 'row':
    case 'grid':
      return emitter.columns * emitter.rows;
    case 'ring':
    case 'hex':
      return emitter.columns;
  }
}

/** Channels a fixture uses: one per cell for a pixel fixture, else one for them all. */
export function fixtureChannels(spec: ClubLightSpec): number {
  return spec.emitters.pixels ? emitterCells(spec.emitters) : 1;
}

/** Where cell `cell` sits on the face, in the head's frame (the face looks down -y). */
export function cellOffset(emitter: Emitters, cell: number): Vec3 {
  const depth = -emitter.depth;
  switch (emitter.layout) {
    case 'single':
      return [0, depth, 0];
    case 'row':
    case 'grid': {
      const column = cell % emitter.columns;
      const row = Math.floor(cell / emitter.columns);
      // A one-column row (a pixel tube) runs down the tube.
      if (emitter.columns === 1 && emitter.rows > 1) return [0, depth - (row + 0.5) * emitter.spacing, 0];
      return [(column - (emitter.columns - 1) / 2) * emitter.spacing, depth, (row - (emitter.rows - 1) / 2) * emitter.spacing];
    }
    case 'ring': {
      const around = (cell / emitter.columns) * Math.PI * 2;
      return [Math.cos(around) * emitter.spacing, depth, Math.sin(around) * emitter.spacing];
    }
    case 'hex': {
      // A centre lens, a ring of six, then a ring of twelve.
      if (cell === 0) return [0, depth, 0];
      const ring = cell <= 6 ? 1 : 2;
      const first = ring === 1 ? 1 : 7;
      const inRing = ring === 1 ? 6 : 12;
      const around = ((cell - first) / inRing) * Math.PI * 2;
      return [Math.cos(around) * emitter.spacing * ring, depth, Math.sin(around) * emitter.spacing * ring];
    }
  }
}

/** Beams a fixture draws: one per lens for `cells`, else its count. */
export function fixtureBeams(spec: ClubLightSpec): number {
  if (!spec.beam) return 0;
  return spec.beam.fan === 'cells' ? emitterCells(spec.emitters) : spec.beam.count;
}

/**
 * Beam `beam`'s turn away from the fixture's axis, as rotations about the
 * head's x and z axes in radians: a flat fan, a ring turning by `spin`, or a
 * spray over the hemisphere (a mirror ball's reflections, a moonflower).
 */
export function beamOffset(spec: BeamSpec, beam: number, beams: number, spin: number): { x: number; z: number } {
  switch (spec.fan) {
    case 'single':
      return { x: 0, z: 0 };
    case 'row':
    case 'cells': {
      const across = beams > 1 ? beam / (beams - 1) - 0.5 : 0;
      return { x: 0, z: across * 2 * spec.spread };
    }
    case 'ring': {
      const around = spin + (beam / beams) * Math.PI * 2;
      return { x: spec.spread * Math.sin(around), z: spec.spread * Math.cos(around) };
    }
    case 'sphere': {
      // Spread evenly by the golden angle, out to `spread` from the axis, turning with the spin.
      const around = spin + beam * 2.39996;
      const out = spec.spread * Math.sqrt((beam + 0.5) / beams);
      return { x: out * Math.sin(around), z: out * Math.cos(around) };
    }
  }
}

/** What a fixture's behaviour reads each frame. */
export interface FixtureContext {
  clock: CueFrame['clock'];
  /** The show's intensity and chaos (see `showLevels`). */
  intensity: number;
  chaos: number;
  /** Seconds on the render clock. */
  seconds: number;
  /** Seconds since the last Drop landed (Infinity before one), and its beat length. */
  sinceDrop: number;
  dropBeat: number;
  /** How bright the lasers are now, 0 to 1: on for a few bars from a Phrase or Drop cue at high Crowd Energy, and all through a Laser Show. */
  laser: number;
  /** The Drop's effects (CO2, sparks) fire only when the crowd was hot enough as it landed (the pyro threshold). */
  dropHot: boolean;
  reducedFlash: boolean;
  /** The strobe setting: false keeps every strobe dark. */
  strobes: boolean;
  /** Which of its kind this fixture is in the Venue, and how many there are. */
  index: number;
  count: number;
  /** The cell, and how many the fixture has (1 unless it's a pixel fixture). */
  cell: number;
  cells: number;
}

/** How long a strobe burst lasts on a Drop, in beats at full chaos. */
export const CLUB_STROBE_BEATS = 8;
/** How long blinders keep hitting on a Drop, in beats. */
export const CLUB_BLINDER_BEATS = 4;
/** How long CO2 and sparks fire on a Drop, in beats. */
export const DROP_BURST_BEATS = 4;
/** Strobe flashes per beat outside reduced-flash mode. */
const STROBE_FLASHES_PER_BEAT = 4;
const STROBE_DUTY = 0.3;
/** In reduced-flash mode a strobe pulses at most this often, well under the limiter's 3 a second. */
const REDUCED_PULSES_PER_SECOND = 2;

const fract = (value: number) => value - Math.floor(value);
const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** A fixture's level, 0 to 1, for one cell this frame: its behaviour on the beat, scaled by Crowd Energy. */
export function fixtureLevel(behaviour: ClubLightBehaviour, context: FixtureContext): number {
  const { clock, intensity, chaos, seconds, index, count, cell, cells } = context;
  const breathe = 0.04 * Math.sin(seconds * 0.6 + index * 1.3);
  if (!clock || chaos <= 0) {
    // A quiet room or no music: washes, glows and slow breathing; nothing flashes, chases or fires.
    switch (behaviour) {
      case 'strobe':
      case 'beacon':
        return 0;
      case 'blinder':
      case 'phrase-blinder':
      case 'matrix':
      case 'drop-burst':
      case 'laser':
        break;
      case 'uv':
        return 0.75;
      case 'flicker':
      case 'sky':
      case 'wash':
      case 'heads':
        break;
      case 'follow':
        return 0.45;
      case 'pixel-chase':
        return 0.18 + 0.12 * Math.sin(seconds * 0.8 + cell * 0.4 + index);
      default:
        return 0.25 + breathe;
    }
  }
  switch (behaviour) {
    case 'wash':
      return 0.3 + 0.55 * intensity + breathe;
    case 'pulse':
      return 0.2 + 0.4 * intensity + 0.4 * chaos * (1 - clock!.beatPhase) ** 2;
    case 'heads':
      return 0.15 + 0.5 * intensity + (clock ? (1 - clock.beatPhase) ** 3 * 0.35 * chaos : 0);
    case 'chase': {
      // The fixtures light in turn, one a beat, each fading through its beat.
      const behind = wrap(clock!.position - index, Math.max(1, count));
      return Math.max(0.1, 1 - behind / 1.5) * (0.4 + 0.6 * intensity);
    }
    case 'pixel-chase': {
      // A head of light runs along the cells once a beat, alternate fixtures running opposite ways, with a tail.
      const along = index % 2 === 0 ? cell : cells - 1 - cell;
      const head = clock!.beatPhase * cells;
      const behind = wrap(head - along, cells);
      return Math.max(0.06, 1 - behind / Math.max(1, cells * 0.35)) * (0.35 + 0.65 * intensity);
    }
    case 'strobe': {
      if (!context.strobes || !Number.isFinite(context.sinceDrop)) return 0;
      const length = CLUB_STROBE_BEATS * context.dropBeat * (0.5 + 0.5 * chaos);
      if (context.sinceDrop < 0 || context.sinceDrop >= length) return 0;
      if (context.reducedFlash) {
        // The same moment as a slower, softer pulse: whole beats apart and no more than twice a second.
        const period = context.dropBeat * Math.max(1, Math.ceil(1 / (REDUCED_PULSES_PER_SECOND * context.dropBeat)));
        return 0.7 * Math.sin((Math.PI * (context.sinceDrop % period)) / period) ** 2;
      }
      const period = context.dropBeat / STROBE_FLASHES_PER_BEAT;
      // A pixel strobe bar's cells fire in a ripple rather than all at once.
      const offset = cells > 1 ? (cell / cells) * period : 0;
      return fract((context.sinceDrop + offset) / period) < STROBE_DUTY ? 0.6 + 0.4 * intensity : 0;
    }
    case 'blinder': {
      if (!Number.isFinite(context.sinceDrop)) return 0;
      const length = CLUB_BLINDER_BEATS * context.dropBeat;
      if (context.sinceDrop < 0 || context.sinceDrop >= length) return 0;
      // A hit on each beat, fading through it; reduced-flash smooths it into one swell.
      return context.reducedFlash ? 0.8 * (1 - context.sinceDrop / length) : (1 - (context.sinceDrop % context.dropBeat) / context.dropBeat) ** 2;
    }
    case 'phrase-blinder': {
      // A Drop's hits, and at full chaos one more on the downbeat of every Phrase.
      const drop = fixtureLevel('blinder', context);
      if (!clock || chaos < 0.66) return drop;
      const intoPhrase = clock.phrasePhase * BEATS_PER_PHRASE;
      const hit = intoPhrase < 1 ? (context.reducedFlash ? 0.6 * (1 - intoPhrase) : (1 - intoPhrase) ** 2) : 0;
      return Math.max(drop, hit);
    }
    case 'matrix': {
      // Blinder hits on a Drop; at full chaos between them, a sparkle of cells on each beat.
      const drop = fixtureLevel('blinder', context);
      if (drop > 0 || !clock || chaos < 0.66) return drop;
      const beat = Math.floor(clock.position);
      const sparkling = (cell * 7 + beat * 11) % Math.max(1, cells) < Math.max(1, cells / 5);
      return sparkling ? 0.08 + 0.3 * (1 - clock.beatPhase) ** 2 : 0.04;
    }
    case 'laser':
      return context.laser;
    case 'spin':
      return 0.4 + 0.6 * intensity;
    case 'flicker':
      // Silk in a fan's draught, lit from below: it never flickers by as much as a flash.
      return 0.55 + 0.3 * intensity + 0.03 * Math.sin(seconds * 9.1 + index * 2.3) + 0.02 * Math.sin(seconds * 23.7 + index);
    case 'drop-burst': {
      if (!context.dropHot || !Number.isFinite(context.sinceDrop)) return 0;
      const length = DROP_BURST_BEATS * context.dropBeat;
      if (context.sinceDrop < 0 || context.sinceDrop >= length) return 0;
      const through = context.sinceDrop / length;
      return context.reducedFlash ? 0.8 * (1 - through) : (1 - through) ** 0.6;
    }
    case 'uv':
      // On in the wash, and on every fourth Phrase as the show builds; a glimmer otherwise.
      return clock!.phrase % 4 === 0 ? 0.6 + 0.2 * intensity : 0.12;
    case 'follow':
      return 0.65 + 0.35 * intensity;
    case 'build':
      // Swelling through each Phrase as the music builds to its next one.
      return 0.2 + 0.8 * clock!.phrasePhase ** 2 * (0.4 + 0.6 * chaos);
    case 'beacon':
      return 0.5 + 0.5 * intensity;
    case 'bar-hit': {
      // Aircraft landing lights: a punch on every beat at full chaos, one lens after another; a glow otherwise.
      if (chaos < 0.66) return 0.12 + 0.2 * intensity;
      const lit = Math.floor(clock!.position) % Math.max(1, cells) === cell;
      return lit ? Math.max(0.12, 1 - clock!.beatPhase / 0.8) : 0.12;
    }
    case 'sky':
      return 0.6 + 0.4 * intensity;
  }
}

/** How a fixture has moved this frame: pan and tilt (radians), spin (radians), lift (metres down) and zoom (beam width factor). */
export interface FixtureMove {
  pan: number;
  tilt: number;
  spin: number;
  lift: number;
  zoom: number;
}

/** What a fixture's motion reads each frame. */
export interface MotionContext {
  clock: CueFrame['clock'];
  chaos: number;
  seconds: number;
  /** Beats played (or the render clock's half-seconds without music). */
  beats: number;
  /** Beats since the last frame, at most one. */
  step: number;
  /** The moving heads' pattern this Phrase, and how far through its cycle they are. */
  pattern: MovementPattern;
  phase: number;
  index: number;
  count: number;
  /** The fixture's x, so the heads on each side mirror each other. */
  x: number;
  speed: number;
  /** The spin so far, which carries on from frame to frame. */
  spin: number;
}

/** Where a fixture's motion puts it this frame. */
export function fixtureMove(motion: ClubLightMotion, context: MotionContext): FixtureMove {
  const { chaos, seconds, beats, index, count, speed, step } = context;
  const move: FixtureMove = { pan: 0, tilt: 0, spin: context.spin, lift: 0, zoom: 1 };
  const lively = 0.3 + 0.7 * chaos;
  switch (motion) {
    case 'static':
      return move;
    case 'pattern': {
      const aim = patternAim(context.pattern, context.phase, index, count, context.x);
      return { ...move, pan: aim.pan, tilt: aim.tilt };
    }
    case 'zoom': {
      const aim = patternAim(context.pattern, context.phase, index, count, context.x);
      const punch = context.clock ? (1 - context.clock.beatPhase) ** 2 : 0;
      return { ...move, pan: aim.pan, tilt: aim.tilt, zoom: 0.5 + 0.9 * punch * chaos };
    }
    case 'fast-fan': {
      const spread = count > 1 ? index / (count - 1) - 0.5 : 0;
      const turn = beats * Math.PI * 0.25 * speed;
      return { ...move, pan: spread * 1.4 * Math.sin(turn) * lively, tilt: 0.3 + 0.25 * Math.sin(turn * 0.5 + index) * lively };
    }
    case 'tilt-wave':
      return { ...move, tilt: 0.55 * Math.sin(beats * Math.PI * 0.25 * speed + index * 0.7) * lively };
    case 'drift':
      return { ...move, pan: 0.35 * Math.sin(seconds * 0.2 + index * 1.7), tilt: 0.3 + 0.15 * Math.cos(seconds * 0.27 + index) };
    case 'spin':
      return { ...move, spin: context.spin + Math.max(0, step) * Math.PI * 0.5 * speed * (0.4 + 0.6 * chaos) };
    case 'scan': {
      // A mirror flicks across once a beat and back on the next.
      const sweep = fract(beats * 0.5 * speed + index * 0.25);
      const triangle = sweep < 0.5 ? sweep * 4 - 1 : 3 - sweep * 4;
      return { ...move, pan: 0.6 * triangle * lively, tilt: 0.35 + 0.2 * Math.sin(beats * 0.25 + index) };
    }
    case 'kinetic': {
      // Winches lowering and raising the lights in a slow wave across the rig, a cycle a Phrase.
      const phrase = context.clock ? context.clock.phrasePhase : fract(seconds / 30);
      return { ...move, lift: 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(phrase * Math.PI * 2 * speed * 2 + index * 0.6)) };
    }
    case 'follow':
      // An operator picking out dancers: a slow wander over the crowd.
      return { ...move, pan: 0.18 * Math.sin(seconds * 0.17 + index * 2.1), tilt: 0.08 * Math.sin(seconds * 0.23 + index) };
    case 'sky-sweep':
      return { ...move, pan: 0.5 * Math.sin(beats * Math.PI * 0.03 * speed + index * Math.PI), tilt: 0.25 * Math.sin(beats * Math.PI * 0.017 + index) };
    case 'flutter':
      return { ...move, spin: context.spin + Math.max(0, step) * 0.6 * speed, tilt: 0.05 * Math.sin(seconds * 3 + index) };
  }
}

/** The fixed colours, as CSS hex: a strobe's daylight, tungsten, amber, UV and so on. */
export const FIXED_COLOURS: Readonly<Partial<Record<ClubLightColour, string>>> = {
  white: '#ffffff',
  cool: '#e6efff',
  warm: '#ffcf8f',
  amber: '#ffa640',
  uv: '#6b2bff',
  green: '#2bff5a',
  red: '#ff2a2a',
  flame: '#ff7a1c',
  spark: '#ffe6a8',
};

/** Which palette colour a fixture (or a pixel's cell) is this frame: its own, turned by the bar at full chaos, or cycling by the beat. */
export function paletteStep(colour: ClubLightColour, own: number, clock: CueFrame['clock'], chaos: number, index: number, cell: number): number {
  if (colour === 'cycle') return own + (clock && chaos > 0 ? Math.floor(clock.position) : 0) + index + Math.floor(cell / 3);
  return own + (clock && chaos >= 0.66 ? clock.bar : 0);
}

/** A Club Light as a Venue hangs it. */
export interface ClubLightRig {
  kind: ClubLightKind;
  position: Vec3;
  /** An index into the light show's palette, for palette-coloured kinds. */
  colour: number;
  /** Turn about the vertical axis, in degrees: which way a bar or panel runs. */
  rotationY: number;
}

/** Kinds that stand on the floor and point up: CO2, sparks, flames, searchlights and cyc lights. */
export function groundedAim(spec: ClubLightSpec): boolean {
  return spec.aim === 'up' || spec.aim === 'wall';
}

/** One of every kind, in rows over a dance floor, for the catalogue (`?lights=catalogue` in dev builds). */
export function catalogueRig(area: { front: number; back: number; halfWidth: number }, floor: number, height: number): ClubLightRig[] {
  const columns = 10;
  const rows = Math.ceil(CLUB_LIGHT_KINDS.length / columns);
  return CLUB_LIGHT_KINDS.map((kind, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = -area.halfWidth + ((column + 0.5) / columns) * area.halfWidth * 2;
    const z = area.front - ((row + 0.5) / rows) * (area.front - area.back);
    return { kind, position: [x, groundedAim(CLUB_LIGHTS[kind]) ? floor : height, z] as Vec3, colour: index, rotationY: 0 };
  });
}
