/**
 * The camera's default framing of the Booth (ADR-0056): pure, so it is
 * unit-tested and the camera only applies it. Two Decks and a Mixer use the
 * usual eye position and field of view. With Sampler Models either side the
 * gear is about 2.1 m wide, too wide to see from 0.5 m away at 62°, so the
 * view widens (up to 72°, before the edges look stretched) and the eye steps
 * back along the line it looks down, until both front corners of the gear
 * are on a 16:9 screen at the start look.
 */
import type { BoothGear } from '../gear/booth.ts';
import { GEAR_DEPTH, gearExtent } from '../gear/booth-layout.ts';
import { FOV_DEGREES, START_PITCH_DEGREES } from './look.ts';

export type Vec3 = [number, number, number];

/** Where the player's eyes are: standing behind the Booth, about 1.4 m up, leaning in. */
export const EYE_POSITION: Vec3 = [0, 1.4, 0.48];

export interface Framing {
  fovDegrees: number;
  eye: Vec3;
}

export const DEFAULT_FRAMING: Readonly<Framing> = { fovDegrees: FOV_DEGREES, eye: EYE_POSITION };

/** The widest the default view goes, the screen shape it's worked out for, and the table left showing beyond each end of the gear, in metres. */
export const MAX_FRAMING_FOV_DEGREES = 72;
export const FRAMING_ASPECT = 16 / 9;
export const FRAMING_MARGIN = 0.03;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (radiansValue: number) => (radiansValue * 180) / Math.PI;

/**
 * The framing that shows gear reaching `halfWidth` metres either side of the
 * Mixer's centre, whose front top edge is at `frontZ` and `topY`.
 */
export function framingFor({ halfWidth, frontZ, topY }: { halfWidth: number; frontZ: number; topY: number }): Framing {
  const pitch = radians(-START_PITCH_DEGREES);
  // The way the camera looks at the start: down at the Booth.
  const forward = { y: -Math.sin(pitch), z: -Math.cos(pitch) };
  const half = halfWidth + FRAMING_MARGIN;
  // How far in front of the eye the gear's front corners are, along the view.
  const ahead = (topY - EYE_POSITION[1]) * forward.y + (frontZ - EYE_POSITION[2]) * forward.z;
  const needed = degrees(2 * Math.atan(half / ahead / FRAMING_ASPECT));
  const fovDegrees = Math.min(MAX_FRAMING_FOV_DEGREES, Math.max(FOV_DEGREES, needed));
  const back = Math.max(0, half / (Math.tan(radians(fovDegrees / 2)) * FRAMING_ASPECT) - ahead);
  return { fovDegrees, eye: [EYE_POSITION[0], EYE_POSITION[1] - back * forward.y, EYE_POSITION[2] - back * forward.z] };
}

/** The default framing for the Booth's gear standing on a table `tableHeight` up: the usual one unless a Sampler Model is placed. */
export function boothFraming(gear: BoothGear, tableHeight: number): Framing {
  if (!gear.samplers?.left && !gear.samplers?.right) return DEFAULT_FRAMING;
  const models = [gear.decks.left, gear.decks.right, gear.mixer, ...Object.values(gear.samplers)];
  const { left, right } = gearExtent(gear);
  return framingFor({
    halfWidth: Math.max(left, right),
    frontZ: GEAR_DEPTH + Math.max(...models.map((model) => model.body.size[2])) / 2,
    topY: tableHeight + Math.max(...models.map((model) => model.body.size[1])),
  });
}
