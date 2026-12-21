/**
 * Gear manifests (ADR-0011): every Deck Model, Mixer Model and Sampler Model
 * is data. A
 * manifest lists the model's controls, each one a shared control type (knob,
 * fader, button or jog) with a range and a behaviour, placed on the model's
 * top panel with a reference to its mesh. Capability flags say what the model
 * can do. Adding a model means new data and a 3D asset (ADR-0024), not new
 * code.
 *
 * Coordinates are in metres. A model's origin is the centre of its base; the
 * top panel's `at: [x, z]` positions run right (+x) and towards the player
 * (+z) from the panel's centre.
 *
 * The production models (Phase 6, ADR-0045) are built from parametric parts
 * (PRD §9.5): rounded and bevelled meshes with material finishes, decorative
 * body parts, a printed panel with the model's original branding (ADR-0023),
 * a record, slipmat and strobe platter for turntables, and a tonearm.
 */
import {
  EQ_LAYOUTS,
  isPlatterSpeed,
  KIT_PADS,
  SEQUENCER_STEPS,
  PLATTER_SPEEDS,
  TEMPO_RANGES,
  TWELVE_INCH_GROOVES,
  type EqBand,
  type EqBandCount,
  type PlatterSpeed,
  type TempoRange,
} from '@dj-experience/audio-engine';

export const CONTROL_TYPES = ['knob', 'fader', 'button', 'jog', 'tonearm', 'strip'] as const;
export type ControlType = (typeof CONTROL_TYPES)[number];

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/**
 * A surface finish, which sets a part's roughness and metalness: `matte`
 * plastic, `gloss` plastic, brushed `metal`, polished `chrome` or soft
 * `rubber`.
 */
export const FINISHES = ['matte', 'gloss', 'metal', 'chrome', 'rubber'] as const;
export type Finish = (typeof FINISHES)[number];

/**
 * What a control looks like: a parametric part (PRD §9.5), which is also its
 * size and the area the pointer grabs. `roundedBox` is a box with rounded
 * edges of `radius`; `knob` is a turned knob with a skirt, a knurled grip and
 * a cap. A model with a glTF asset (ADR-0024, ADR-0048) names the `node` in it
 * that draws the control instead, centred where the part would be; the part
 * stands in until the asset loads, or if it can't.
 */
export type MeshRef =
  | { primitive: 'box'; size: Vec3; color?: string; finish?: Finish; node?: string }
  | { primitive: 'roundedBox'; size: Vec3; radius: number; color?: string; finish?: Finish; node?: string }
  | { primitive: 'cylinder'; radius: number; height: number; color?: string; finish?: Finish; node?: string }
  | { primitive: 'knob'; radius: number; height: number; color?: string; capColor?: string; finish?: Finish; node?: string };

export const PART_SHAPES = ['box', 'roundedBox', 'cylinder', 'ring', 'sphere'] as const;
export type PartShape = (typeof PART_SHAPES)[number];

/**
 * A decorative, non-interactive part of a model's body: a bezel, a jog ring,
 * a foot, a spindle, a tonearm base, a screen surround. `at` is its centre in
 * metres from the top panel's centre, with y up from the panel.
 */
export interface PartManifest {
  id: string;
  shape: PartShape;
  at: Vec3;
  /** Width, height and depth, for `box` and `roundedBox`. */
  size?: Vec3;
  /** The radius of a `cylinder`, `ring` or `sphere`, or a `roundedBox`'s corner radius. */
  radius?: number;
  /** A `ring`'s hole. */
  innerRadius?: number;
  /** A `cylinder`'s or `ring`'s height. */
  height?: number;
  /** Rotation about x, y and z, in degrees. */
  rotationDegrees?: Vec3;
  color: string;
  finish?: Finish;
  /** Lit from within, such as an LED ring. */
  glow?: boolean;
}

/** A printed outline that groups controls on the panel, as real gear has. */
export interface PanelSection {
  at: Vec2;
  size: Vec2;
  /** Printed small along its top edge. */
  label?: string;
}

/** The panel's printing: the model's original brand and name (ADR-0023), its accent colour and the section outlines. */
export interface PanelPrint {
  brand: string;
  model: string;
  /** Where the brand's logo is printed, and how wide. */
  logoAt: Vec2;
  logoWidth: number;
  accent: string;
  ink: string;
  sections?: PanelSection[];
}

/**
 * What a control does: a shared behaviour by name (see `behaviours.ts`), with
 * parameters such as the Channel or hot cue index, or, for the rare control
 * that doesn't fit, a named custom behaviour registered in code.
 */
export type BehaviourRef = { binding: string; params?: Record<string, string | number> } | { custom: string; params?: Record<string, string | number> };

export interface Range {
  min: number;
  max: number;
  /** Where a double-click returns the control to. */
  default: number;
}

interface ControlBase {
  /** Unique within the model, for example `play` or `left.fader`. */
  id: string;
  /** The text printed on the panel, and the control's name in tests and tooltips. */
  label: string;
  /** Where the control sits on the top panel. */
  at: Vec2;
  /** Where its label is printed, if not just behind it. */
  labelAt?: Vec2;
  mesh: MeshRef;
  behaviour: BehaviourRef;
}

export interface KnobControl extends ControlBase {
  type: 'knob';
  range: Range;
  /** Detents the knob clicks between, for example beat jump sizes. Leave out for a smooth knob. */
  steps?: number[];
  /** How far the knob turns from min to max. Real knobs turn about 300°. */
  sweepDegrees?: number;
}

/** Which way a fader's value goes up, seen by the player standing at the Booth. */
export const FADER_DIRECTIONS = ['away', 'toward', 'left', 'right'] as const;
export type FaderDirection = (typeof FADER_DIRECTIONS)[number];

export interface FaderControl extends ControlBase {
  type: 'fader';
  range: Range;
  /** The cap's travel from min to max. */
  travel: number;
  direction: FaderDirection;
}

/**
 * A touch strip (#182, ADR-0057): a flat ribbon the player holds a finger on.
 * Its value is where the finger is, from just above `range.min` at the start
 * to `range.max` at the far end, and `range.min` when nothing touches it, so
 * it springs back when let go. `direction` is the way its value goes up.
 */
export interface StripControl extends ControlBase {
  type: 'strip';
  range: Range;
  /** The ribbon's length along `direction`. */
  length: number;
  direction: FaderDirection;
  /** The colour the touched spot lights up. */
  litColor?: string;
}

/** `momentary` acts while held (cue); `toggle` and `trigger` act on press. */
export const BUTTON_MODES = ['momentary', 'toggle', 'trigger'] as const;
export type ButtonMode = (typeof BUTTON_MODES)[number];

export interface ButtonControl extends ControlBase {
  type: 'button';
  mode: ButtonMode;
  /** The colour it lights up when on. */
  litColor?: string;
}

/**
 * A turntable's platter (PRD §3.3): a record on a slipmat on a platter with
 * strobe dots round its rim. The record turns with the playhead ("digital
 * vinyl"); the platter and slipmat turn with the motor, so they keep spinning
 * under a held record.
 */
export interface PlatterLook {
  /** The record's radius: 152 mm for a 12-inch record. */
  recordRadius: number;
  recordColor: string;
  labelColor: string;
  slipmatColor: string;
  /** Strobe dots round the platter's rim. */
  strobe: boolean;
}

export interface JogControl extends ControlBase {
  type: 'jog';
  radius: number;
  /**
   * Where the edge starts, as a fraction of the radius. Grabbing inside it
   * touches the top (scratch in vinyl mode); grabbing the ring outside it
   * spins the edge (nudge to bend).
   */
  edgeFrom: number;
  /** A turntable's platter and record. Without it, the jog is a CDJ-style wheel. */
  platter?: PlatterLook;
  /** A ring of light round a CDJ-style jog's top, which turns with the Track. */
  glowColor?: string;
}

/**
 * A turntable's tonearm (PRD §3.3). `at` is its pivot. The stylus is `length`
 * from the pivot; the arm swings over the record of the jog named by
 * `platter`. Dragging the headshell and letting go over the record drops the
 * needle, which sets the playback position.
 */
export interface TonearmControl extends ControlBase {
  type: 'tonearm';
  /** The id of the jog control whose record the arm plays. */
  platter: string;
  length: number;
  /** The arm's angle on its rest, in degrees: 0 points right (+x), 90 towards the player (+z). */
  restAngleDegrees: number;
  /** An S-shaped arm, as on a club turntable, or a straight one, as on a battle turntable. */
  shape: 'S' | 'straight';
}

export type ControlManifest = KnobControl | FaderControl | ButtonControl | JogControl | TonearmControl | StripControl;

/** Displays that show engine state but take no input. `effects` shows the effects section's effect, beats and tempo. */
export type IndicatorManifest =
  | { type: 'screen'; id: string; at: Vec2; size: Vec2; tiltDegrees?: number }
  | { type: 'meter'; id: string; at: Vec2; size: Vec2; source: 'left' | 'right' | 'master' }
  | { type: 'effects'; id: string; at: Vec2; size: Vec2 };

export interface BodyManifest {
  /** Width, height and depth. */
  size: Vec3;
  color: string;
  panelColor: string;
  /** The radius of the body's rounded edges. Leave out for a plain box. */
  bevel?: number;
  finish?: Finish;
  /** Decorative parts: bezels, rings, feet, a tonearm base. */
  parts?: PartManifest[];
  /** The printed panel: brand, model and section outlines. */
  print?: PanelPrint;
}

/** Engine capability flags a Deck Model maps onto (ADR-0011). */
export interface DeckCapabilities {
  keyLock: boolean;
  vinylMode: boolean;
  sync: boolean;
  beatJump: boolean;
  quantize: boolean;
  /** Plays in reverse (PRD §3.2). */
  reverse: boolean;
  /** Slip mode (PRD §3.2). */
  slip: boolean;
  hotCues: number;
  tempoRanges: TempoRange[];
  /** The platter speeds it can select. A turntable has 33 and 45; leave out for 33 alone. */
  platterSpeeds?: PlatterSpeed[];
}

export interface MixerCapabilities {
  eqBands: EqBandCount;
  filter: boolean;
  headphoneCue: boolean;
  /** An effects section (PRD §3.4). */
  effects: boolean;
}

export interface DeckModelManifest {
  kind: 'deck';
  id: string;
  name: string;
  style: 'digital' | 'vinyl';
  /**
   * The model's 3D asset: its id in the pinned asset manifest (ADR-0024).
   * Without one, or until it loads, the model is drawn from primitives.
   */
  asset?: string;
  body: BodyManifest;
  capabilities: DeckCapabilities;
  controls: ControlManifest[];
  indicators: IndicatorManifest[];
}

export interface MixerModelManifest {
  kind: 'mixer';
  id: string;
  name: string;
  style: 'club' | 'battle';
  asset?: string;
  body: BodyManifest;
  capabilities: MixerCapabilities;
  controls: ControlManifest[];
  indicators: IndicatorManifest[];
}

/** What a Sampler Model has (ADR-0056): 16 Sample Pads and a Step Sequencer of 16 steps per pad, as the engine's units do. */
export interface SamplerCapabilities {
  pads: number;
  steps: number;
}

/**
 * A Sampler Model (ADR-0056), for a sampler slot either side of the Decks:
 * 16 pads, the Step Sequencer's step buttons, transport, level, kit select,
 * sync switch and a screen.
 */
export interface SamplerModelManifest {
  kind: 'sampler';
  id: string;
  name: string;
  style: 'sampler';
  asset?: string;
  body: BodyManifest;
  capabilities: SamplerCapabilities;
  controls: ControlManifest[];
  indicators: IndicatorManifest[];
}

export type GearManifest = DeckModelManifest | MixerModelManifest | SamplerModelManifest;

/** Each kind of model's name, for messages. */
export const GEAR_KIND_NAMES: Readonly<Record<GearManifest['kind'], string>> = { deck: 'Deck Model', mixer: 'Mixer Model', sampler: 'Sampler Model' };

export class ManifestError extends Error {
  readonly problems: string[];
  constructor(model: string, problems: string[]) {
    super(`${model} is not a valid gear manifest:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ManifestError';
    this.problems = problems;
  }
}

/**
 * How a behaviour is checked against a control: which control types it fits,
 * which parameters it needs, the value range it accepts, and which capability
 * the model must have. `behaviours.ts` provides these.
 */
export interface BehaviourSpec {
  controlTypes: readonly ControlType[];
  /** The engine's range for this value; a control's range must lie inside it. */
  domain?: { min: number; max: number };
  /** Checks the parameters against the model; returns problems. */
  checkParams?: (params: Record<string, string | number>, model: GearManifest) => string[];
  /** The model kind it belongs on. */
  kind: GearManifest['kind'];
  requires?: (model: GearManifest) => string | null;
}

export interface BehaviourCatalogue {
  binding(name: string): BehaviourSpec | undefined;
  custom(name: string): BehaviourSpec | undefined;
}

// ---- Validation ----

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPositive = (value: unknown): value is number => isFiniteNumber(value) && value > 0;
const isVec = (value: unknown, length: number): boolean => Array.isArray(value) && value.length === length && value.every(isFiniteNumber);
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

const isPositiveVec = (value: unknown, length: number): boolean => isVec(value, length) && (value as number[]).every((n) => n > 0);

function checkFinish(value: unknown, where: string, problems: string[]): void {
  if (value !== undefined && !FINISHES.some((finish) => finish === value)) problems.push(`${where} must be one of ${FINISHES.join(', ')}`);
}

function checkMesh(mesh: unknown, where: string, problems: string[]): void {
  if (!isObject(mesh)) {
    problems.push(`${where}.mesh must be an object`);
    return;
  }
  if (mesh['node'] !== undefined && !isNonEmptyString(mesh['node'])) problems.push(`${where}.mesh.node must name a node in the model's 3D asset`);
  if (mesh['color'] !== undefined && !isColor(mesh['color'])) problems.push(`${where}.mesh.color must be a colour like "#1a1a1f"`);
  checkFinish(mesh['finish'], `${where}.mesh.finish`, problems);
  switch (mesh['primitive']) {
    case 'box':
      if (!isPositiveVec(mesh['size'], 3)) problems.push(`${where}.mesh.size must be three positive numbers`);
      return;
    case 'roundedBox':
      if (!isPositiveVec(mesh['size'], 3)) problems.push(`${where}.mesh.size must be three positive numbers`);
      else if (!(isPositive(mesh['radius']) && mesh['radius'] * 2 <= Math.min(...(mesh['size'] as number[])))) problems.push(`${where}.mesh.radius must be positive and fit the box`);
      return;
    case 'knob':
    case 'cylinder':
      // A knob is sized like a cylinder.
      if (mesh['primitive'] === 'knob' && mesh['capColor'] !== undefined && !isColor(mesh['capColor'])) problems.push(`${where}.mesh.capColor must be a colour like "#1a1a1f"`);
      if (!isPositive(mesh['radius'])) problems.push(`${where}.mesh.radius must be a positive number`);
      if (!isPositive(mesh['height'])) problems.push(`${where}.mesh.height must be a positive number`);
      return;
    default:
      problems.push(`${where}.mesh must be a "box", "roundedBox", "cylinder" or "knob" primitive`);
  }
}

function checkPart(part: unknown, index: number, problems: string[], ids: Set<string>): void {
  const where = `body.parts[${index}]${isObject(part) && typeof part['id'] === 'string' ? ` ("${part['id']}")` : ''}`;
  if (!isObject(part)) {
    problems.push(`${where} must be an object`);
    return;
  }
  if (!isNonEmptyString(part['id'])) problems.push(`${where}.id must be a non-empty string`);
  else if (ids.has(part['id'])) problems.push(`${where}.id "${part['id']}" is used by another part`);
  else ids.add(part['id']);
  if (!isVec(part['at'], 3)) problems.push(`${where}.at must be [x, y, z] in metres`);
  if (!isColor(part['color'])) problems.push(`${where}.color must be a colour like "#1a1a1f"`);
  checkFinish(part['finish'], `${where}.finish`, problems);
  if (part['rotationDegrees'] !== undefined && !isVec(part['rotationDegrees'], 3)) problems.push(`${where}.rotationDegrees must be three numbers`);
  if (part['glow'] !== undefined && typeof part['glow'] !== 'boolean') problems.push(`${where}.glow must be true or false`);
  switch (part['shape']) {
    case 'box':
      if (!isPositiveVec(part['size'], 3)) problems.push(`${where}.size must be three positive numbers`);
      return;
    case 'roundedBox':
      if (!isPositiveVec(part['size'], 3)) problems.push(`${where}.size must be three positive numbers`);
      else if (!(isPositive(part['radius']) && part['radius'] * 2 <= Math.min(...(part['size'] as number[])))) problems.push(`${where}.radius must be positive and fit the box`);
      return;
    case 'cylinder':
      if (!isPositive(part['radius']) || !isPositive(part['height'])) problems.push(`${where} needs a positive radius and height`);
      return;
    case 'ring':
      if (!isPositive(part['radius']) || !isPositive(part['height'])) problems.push(`${where} needs a positive radius and height`);
      if (!(isPositive(part['innerRadius']) && part['innerRadius'] < (part['radius'] as number))) problems.push(`${where}.innerRadius must be positive and inside the radius`);
      return;
    case 'sphere':
      if (!isPositive(part['radius'])) problems.push(`${where}.radius must be a positive number`);
      return;
    default:
      problems.push(`${where}.shape must be one of ${PART_SHAPES.join(', ')}`);
  }
}

function checkPrint(print: unknown, problems: string[]): void {
  if (!isObject(print)) {
    problems.push('body.print must be an object');
    return;
  }
  if (!isNonEmptyString(print['brand'])) problems.push('body.print.brand must be a non-empty string');
  if (!isNonEmptyString(print['model'])) problems.push('body.print.model must be a non-empty string');
  if (!isVec(print['logoAt'], 2)) problems.push('body.print.logoAt must be [x, z] in metres');
  if (!isPositive(print['logoWidth'])) problems.push('body.print.logoWidth must be a positive number of metres');
  if (!isColor(print['accent'])) problems.push('body.print.accent must be a colour like "#ff4f8b"');
  if (!isColor(print['ink'])) problems.push('body.print.ink must be a colour like "#9a98a8"');
  const sections = print['sections'];
  if (sections === undefined) return;
  if (!Array.isArray(sections)) {
    problems.push('body.print.sections must be a list');
    return;
  }
  sections.forEach((section: unknown, index) => {
    if (!isObject(section) || !isVec(section['at'], 2) || !isPositiveVec(section['size'], 2)) problems.push(`body.print.sections[${index}] needs an at and a positive size`);
    else if (section['label'] !== undefined && typeof section['label'] !== 'string') problems.push(`body.print.sections[${index}].label must be a string`);
  });
}

function checkPlatter(platter: unknown, radius: unknown, where: string, problems: string[]): void {
  if (!isObject(platter)) {
    problems.push(`${where}.platter must be an object`);
    return;
  }
  if (!isPositive(platter['recordRadius'])) problems.push(`${where}.platter.recordRadius must be a positive number of metres`);
  else if (isPositive(radius) && platter['recordRadius'] > radius) problems.push(`${where}.platter.recordRadius must fit on the platter`);
  for (const colour of ['recordColor', 'labelColor', 'slipmatColor']) {
    if (!isColor(platter[colour])) problems.push(`${where}.platter.${colour} must be a colour like "#111111"`);
  }
  if (typeof platter['strobe'] !== 'boolean') problems.push(`${where}.platter.strobe must be true or false`);
}

/** Checks a tonearm against the platter it plays: the stylus must reach every groove of the record. */
function checkTonearm(control: Json, model: Json, where: string, problems: string[]): void {
  if (!isPositive(control['length'])) problems.push(`${where}.length must be a positive number of metres`);
  if (!isFiniteNumber(control['restAngleDegrees'])) problems.push(`${where}.restAngleDegrees must be a number`);
  if (control['shape'] !== 'S' && control['shape'] !== 'straight') problems.push(`${where}.shape must be "S" or "straight"`);
  const controls = Array.isArray(model['controls']) ? (model['controls'] as unknown[]) : [];
  const jog = controls.find((other) => isObject(other) && other['id'] === control['platter'] && other['type'] === 'jog') as Json | undefined;
  if (!jog || !isObject(jog['platter'])) {
    problems.push(`${where}.platter must name a jog control with a platter`);
    return;
  }
  const record = (jog['platter'] as Json)['recordRadius'];
  if (!isPositive(record) || !isVec(jog['at'], 2) || !isVec(control['at'], 2) || !isPositive(control['length'])) return;
  const [jx, jz] = jog['at'] as number[];
  const [px, pz] = control['at'] as number[];
  const distance = Math.hypot(px! - jx!, pz! - jz!);
  // The stylus swings on a circle round the pivot; it must cross every groove from the lead-in to the run-out.
  const inner = TWELVE_INCH_GROOVES.endRadius * record;
  const outer = TWELVE_INCH_GROOVES.startRadius * record;
  if (Math.abs(distance - control['length']) > inner || distance + control['length'] < outer) {
    problems.push(`${where}: the stylus can't reach every groove of the record from the pivot`);
  }
}

function checkRange(control: Json, where: string, problems: string[]): Range | null {
  const range = control['range'];
  if (!isObject(range) || !isFiniteNumber(range['min']) || !isFiniteNumber(range['max']) || !isFiniteNumber(range['default'])) {
    problems.push(`${where}.range must have numeric min, max and default`);
    return null;
  }
  const { min, max } = range;
  if (min >= max) problems.push(`${where}.range.max (${max}) must be greater than min (${min})`);
  if (range['default'] < min || range['default'] > max) problems.push(`${where}.range.default (${range['default']}) must be between min and max`);
  return range as unknown as Range;
}

function checkControl(control: unknown, index: number, model: Json, catalogue: BehaviourCatalogue, problems: string[], ids: Set<string>): void {
  const label = isObject(control) && typeof control['id'] === 'string' ? ` ("${control['id']}")` : '';
  const where = `controls[${index}]${label}`;
  if (!isObject(control)) {
    problems.push(`${where} must be an object`);
    return;
  }
  if (!isNonEmptyString(control['id'])) problems.push(`${where}.id must be a non-empty string`);
  else if (ids.has(control['id'])) problems.push(`${where}.id "${control['id']}" is used by another control`);
  else ids.add(control['id']);
  if (!isNonEmptyString(control['label'])) problems.push(`${where}.label must be a non-empty string`);
  if (!isVec(control['at'], 2)) problems.push(`${where}.at must be [x, z] in metres`);
  if (control['labelAt'] !== undefined && !isVec(control['labelAt'], 2)) problems.push(`${where}.labelAt must be [x, z] in metres`);
  checkMesh(control['mesh'], where, problems);

  const type = control['type'];
  if (!CONTROL_TYPES.some((known) => known === type)) {
    problems.push(`${where}.type must be one of ${CONTROL_TYPES.join(', ')}, not ${JSON.stringify(type)}`);
    return;
  }
  let range: Range | null = null;
  switch (type) {
    case 'knob':
      range = checkRange(control, where, problems);
      if (control['steps'] !== undefined) {
        const steps = control['steps'];
        if (!Array.isArray(steps) || steps.length < 2 || !steps.every(isFiniteNumber)) problems.push(`${where}.steps must be at least two numbers`);
        else if (range && steps.some((step) => step < range!.min || step > range!.max)) problems.push(`${where}.steps must lie within the range`);
      }
      if (control['sweepDegrees'] !== undefined && !(isPositive(control['sweepDegrees']) && control['sweepDegrees'] <= 360)) {
        problems.push(`${where}.sweepDegrees must be between 0 and 360`);
      }
      break;
    case 'fader':
      range = checkRange(control, where, problems);
      if (!isPositive(control['travel'])) problems.push(`${where}.travel must be a positive number of metres`);
      if (!FADER_DIRECTIONS.some((direction) => direction === control['direction'])) problems.push(`${where}.direction must be one of ${FADER_DIRECTIONS.join(', ')}`);
      break;
    case 'strip':
      range = checkRange(control, where, problems);
      if (!isPositive(control['length'])) problems.push(`${where}.length must be a positive number of metres`);
      if (!FADER_DIRECTIONS.some((direction) => direction === control['direction'])) problems.push(`${where}.direction must be one of ${FADER_DIRECTIONS.join(', ')}`);
      if (control['litColor'] !== undefined && !isColor(control['litColor'])) problems.push(`${where}.litColor must be a colour like "#ff4f8b"`);
      break;
    case 'button':
      if (!BUTTON_MODES.some((mode) => mode === control['mode'])) problems.push(`${where}.mode must be one of ${BUTTON_MODES.join(', ')}`);
      if (control['litColor'] !== undefined && !isColor(control['litColor'])) problems.push(`${where}.litColor must be a colour like "#ff4f8b"`);
      break;
    case 'jog':
      if (!isPositive(control['radius'])) problems.push(`${where}.radius must be a positive number of metres`);
      if (!(isFiniteNumber(control['edgeFrom']) && control['edgeFrom'] > 0 && control['edgeFrom'] < 1)) problems.push(`${where}.edgeFrom must be a fraction between 0 and 1`);
      if (control['platter'] !== undefined) checkPlatter(control['platter'], control['radius'], where, problems);
      if (control['glowColor'] !== undefined && !isColor(control['glowColor'])) problems.push(`${where}.glowColor must be a colour like "#4ea8ff"`);
      break;
    case 'tonearm':
      checkTonearm(control, model, where, problems);
      break;
  }

  const behaviour = control['behaviour'];
  if (!isObject(behaviour) || (typeof behaviour['binding'] !== 'string' && typeof behaviour['custom'] !== 'string')) {
    problems.push(`${where}.behaviour must name a "binding" or a "custom" behaviour`);
    return;
  }
  const params = behaviour['params'] ?? {};
  if (!isObject(params) || !Object.values(params).every((value) => typeof value === 'string' || isFiniteNumber(value))) {
    problems.push(`${where}.behaviour.params must map names to strings or numbers`);
    return;
  }
  const isCustom = typeof behaviour['custom'] === 'string';
  const name = (isCustom ? behaviour['custom'] : behaviour['binding']) as string;
  const spec = isCustom ? catalogue.custom(name) : catalogue.binding(name);
  if (!spec) {
    problems.push(
      isCustom
        ? `${where}.behaviour.custom "${name}" is not registered; register it in code with registerCustomBehaviour()`
        : `${where}.behaviour.binding "${name}" is not a known behaviour`,
    );
    return;
  }
  const gear = model as unknown as GearManifest;
  if (spec.kind !== model['kind']) problems.push(`${where}: "${name}" belongs on a ${GEAR_KIND_NAMES[spec.kind]}`);
  if (!spec.controlTypes.includes(type as ControlType)) problems.push(`${where}: "${name}" can't drive a ${type as string}; it needs a ${spec.controlTypes.join(' or ')}`);
  if (range && spec.domain && (range.min < spec.domain.min || range.max > spec.domain.max)) {
    problems.push(`${where}.range must lie within ${spec.domain.min} to ${spec.domain.max} for "${name}"`);
  }
  const needs = spec.requires?.(gear);
  if (needs) problems.push(`${where}: "${name}" ${needs}`);
  for (const problem of spec.checkParams?.(params as Record<string, string | number>, gear) ?? []) problems.push(`${where}.behaviour.params: ${problem}`);
}

function checkIndicator(indicator: unknown, index: number, problems: string[], ids: Set<string>): void {
  const where = `indicators[${index}]`;
  if (!isObject(indicator)) {
    problems.push(`${where} must be an object`);
    return;
  }
  if (!isNonEmptyString(indicator['id'])) problems.push(`${where}.id must be a non-empty string`);
  else if (ids.has(indicator['id'])) problems.push(`${where}.id "${indicator['id']}" is used by another control or indicator`);
  else ids.add(indicator['id']);
  if (!isVec(indicator['at'], 2)) problems.push(`${where}.at must be [x, z] in metres`);
  if (!isVec(indicator['size'], 2) || !(indicator['size'] as number[]).every((n) => n > 0)) problems.push(`${where}.size must be two positive numbers`);
  if (indicator['type'] === 'meter') {
    if (!['left', 'right', 'master'].includes(indicator['source'] as string)) problems.push(`${where}.source must be "left", "right" or "master"`);
  } else if (indicator['type'] === 'screen') {
    if (indicator['tiltDegrees'] !== undefined && !isFiniteNumber(indicator['tiltDegrees'])) problems.push(`${where}.tiltDegrees must be a number`);
  } else if (indicator['type'] !== 'effects') {
    problems.push(`${where}.type must be "screen", "meter" or "effects"`);
  }
}

function checkBody(body: unknown, problems: string[]): void {
  if (!isObject(body)) {
    problems.push('body must be an object');
    return;
  }
  if (!isVec(body['size'], 3) || !(body['size'] as number[]).every((n) => n > 0)) problems.push('body.size must be three positive numbers');
  if (!isColor(body['color'])) problems.push('body.color must be a colour like "#1a1a1f"');
  if (!isColor(body['panelColor'])) problems.push('body.panelColor must be a colour like "#1a1a1f"');
  if (body['bevel'] !== undefined && !(isPositive(body['bevel']) && isVec(body['size'], 3) && body['bevel'] * 2 <= Math.min(...(body['size'] as number[])))) {
    problems.push('body.bevel must be positive and fit the body');
  }
  checkFinish(body['finish'], 'body.finish', problems);
  if (body['parts'] !== undefined) {
    if (!Array.isArray(body['parts'])) problems.push('body.parts must be a list');
    else {
      const ids = new Set<string>();
      body['parts'].forEach((part, index) => checkPart(part, index, problems, ids));
    }
  }
  if (body['print'] !== undefined) checkPrint(body['print'], problems);
}

function checkDeckCapabilities(capabilities: unknown, problems: string[]): void {
  if (!isObject(capabilities)) {
    problems.push('capabilities must be an object');
    return;
  }
  for (const flag of ['keyLock', 'vinylMode', 'sync', 'beatJump', 'quantize', 'reverse', 'slip']) {
    if (typeof capabilities[flag] !== 'boolean') problems.push(`capabilities.${flag} must be true or false`);
  }
  const speeds = capabilities['platterSpeeds'];
  if (speeds !== undefined && !(Array.isArray(speeds) && speeds.length > 0 && speeds.every(isPlatterSpeed))) {
    problems.push(`capabilities.platterSpeeds must list some of ${PLATTER_SPEEDS.join(', ')}`);
  }
  const hotCues = capabilities['hotCues'];
  if (!(Number.isInteger(hotCues) && (hotCues as number) >= 0 && (hotCues as number) <= 8)) problems.push('capabilities.hotCues must be a whole number from 0 to 8');
  const ranges = capabilities['tempoRanges'];
  if (!Array.isArray(ranges) || ranges.length === 0 || !ranges.every((range) => TEMPO_RANGES.some((known) => known === range))) {
    problems.push(`capabilities.tempoRanges must list some of ${TEMPO_RANGES.map((range) => JSON.stringify(range)).join(', ')}`);
  }
}

function checkMixerCapabilities(capabilities: unknown, problems: string[]): void {
  if (!isObject(capabilities)) {
    problems.push('capabilities must be an object');
    return;
  }
  if (!Object.hasOwn(EQ_LAYOUTS, String(capabilities['eqBands']))) problems.push('capabilities.eqBands must be 3 or 4');
  if (typeof capabilities['filter'] !== 'boolean') problems.push('capabilities.filter must be true or false');
  if (typeof capabilities['headphoneCue'] !== 'boolean') problems.push('capabilities.headphoneCue must be true or false');
  if (typeof capabilities['effects'] !== 'boolean') problems.push('capabilities.effects must be true or false');
}

function checkSamplerCapabilities(capabilities: unknown, problems: string[]): void {
  if (!isObject(capabilities)) {
    problems.push('capabilities must be an object');
    return;
  }
  if (capabilities['pads'] !== KIT_PADS) problems.push(`capabilities.pads must be ${KIT_PADS}, as the engine's Sampler units have`);
  if (capabilities['steps'] !== SEQUENCER_STEPS) problems.push(`capabilities.steps must be ${SEQUENCER_STEPS}, as the engine's Step Sequencer has`);
}

/** The single-control behaviours a Sampler Model must have, and what each is for. */
const SAMPLER_SINGLES = {
  'sampler.transport': 'a transport button',
  'sampler.level': 'a level control',
  'sampler.kit': 'a kit select',
  'sampler.sync': 'a sync switch',
  'sampler.strip': 'a touch strip for the Pad Roll',
  'sampler.effect': 'an effect select',
  'sampler.effectBeats': 'an effect beats select',
  'sampler.effectDepth': 'an effect depth control',
  'sampler.effectOn': 'an effect on/off button',
} as const;

/**
 * Checks a Sampler Model has everything the engine's unit can do: a pad
 * control for each of its 16 pads, a step button for each of the 16 steps,
 * one transport, level, kit select and sync switch, one touch strip, one of
 * each effect control (ADR-0057), and a screen.
 */
function checkSamplerLayout(input: Json, problems: string[]): void {
  const controls = (input['controls'] as Json[]).filter(isObject);
  const bindings = controls.map((control) => (isObject(control['behaviour']) ? control['behaviour'] : {}));
  const indexes = (binding: string, param: string) =>
    bindings.filter((behaviour) => behaviour['binding'] === binding).map((behaviour) => (isObject(behaviour['params']) ? behaviour['params'][param] : undefined));
  for (const [binding, param, count] of [
    ['sampler.pad', 'pad', KIT_PADS],
    ['sampler.step', 'step', SEQUENCER_STEPS],
  ] as const) {
    const found = indexes(binding, param);
    const missing = Array.from({ length: count }, (_, index) => index).filter((index) => !found.includes(index));
    if (missing.length > 0) problems.push(`controls need a "${binding}" control for every ${param} from 0 to ${count - 1}; missing ${missing.join(', ')}`);
    if (new Set(found).size !== found.length) problems.push(`controls have two "${binding}" controls for the same ${param}`);
  }
  for (const [binding, what] of Object.entries(SAMPLER_SINGLES)) {
    const count = bindings.filter((behaviour) => behaviour['binding'] === binding).length;
    if (count !== 1) problems.push(`controls need exactly one "${binding}" control (${what}), not ${count}`);
  }
  const indicators = Array.isArray(input['indicators']) ? (input['indicators'] as unknown[]) : [];
  if (!indicators.some((indicator) => isObject(indicator) && indicator['type'] === 'screen')) problems.push('indicators need a "screen" for the Sampler Model\'s screen area');
}

/**
 * Checks a manifest loaded from data. Returns it typed, or throws a
 * `ManifestError` that lists every problem with where it is.
 */
export function validateManifest(input: unknown, catalogue: BehaviourCatalogue): GearManifest {
  const name = isObject(input) && typeof input['id'] === 'string' ? `Gear manifest "${input['id']}"` : 'A gear manifest';
  const problems: string[] = [];
  if (!isObject(input)) throw new ManifestError(name, ['it must be an object']);
  if (input['kind'] !== 'deck' && input['kind'] !== 'mixer' && input['kind'] !== 'sampler') problems.push('kind must be "deck", "mixer" or "sampler"');
  if (!isNonEmptyString(input['id']) || !/^[a-z0-9-]+$/.test(input['id'])) problems.push('id must be lower-case letters, digits and dashes');
  if (!isNonEmptyString(input['name'])) problems.push('name must be a non-empty string');
  if (input['asset'] !== undefined && !(isNonEmptyString(input['asset']) && /^[a-z0-9-]+$/.test(input['asset']))) {
    problems.push('asset must be an asset id (lower-case letters, digits and dashes) when given');
  }
  checkBody(input['body'], problems);
  if (input['kind'] === 'deck') {
    if (input['style'] !== 'digital' && input['style'] !== 'vinyl') problems.push('style must be "digital" or "vinyl" for a Deck Model');
    checkDeckCapabilities(input['capabilities'], problems);
  } else if (input['kind'] === 'mixer') {
    if (input['style'] !== 'club' && input['style'] !== 'battle') problems.push('style must be "club" or "battle" for a Mixer Model');
    checkMixerCapabilities(input['capabilities'], problems);
  } else if (input['kind'] === 'sampler') {
    if (input['style'] !== 'sampler') problems.push('style must be "sampler" for a Sampler Model');
    checkSamplerCapabilities(input['capabilities'], problems);
  }
  const ids = new Set<string>();
  if (!Array.isArray(input['controls']) || input['controls'].length === 0) problems.push('controls must be a non-empty list');
  else if (problems.length === 0) input['controls'].forEach((control, index) => checkControl(control, index, input, catalogue, problems, ids));
  if (!Array.isArray(input['indicators'])) problems.push('indicators must be a list (it may be empty)');
  else input['indicators'].forEach((indicator, index) => checkIndicator(indicator, index, problems, ids));
  if (problems.length === 0 && input['kind'] === 'sampler') checkSamplerLayout(input, problems);
  if (problems.length > 0) throw new ManifestError(name, problems);
  return input as unknown as GearManifest;
}

/** The platter speeds a Deck Model can select: 33 unless it says otherwise. */
export function platterSpeeds(model: DeckModelManifest): readonly PlatterSpeed[] {
  return model.capabilities.platterSpeeds ?? [33];
}

/** The EQ bands a Mixer Model has, lowest first. */
export function mixerBands(model: MixerModelManifest): readonly EqBand[] {
  return EQ_LAYOUTS[model.capabilities.eqBands].bands;
}
