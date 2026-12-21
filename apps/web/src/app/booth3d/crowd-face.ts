/**
 * The crowd's faces: everyone on the floor looks glad to be there, smiling
 * more and grinning open-mouthed as the Crowd Energy climbs, unless they're
 * booing or otherwise unhappy, when they frown. Pure, so it's unit-tested;
 * `PeopleCrowd.tsx` draws it on the face map and `Crowd.tsx` on the
 * mannequins' faces.
 */
import type { ClipMix } from './crowd-dance.ts';
import type { PlayedClip, ClipKind } from './people-crowd.ts';

/**
 * Where the face map (the crowd's skin's occlusion texture: a front view of
 * the face) has its features, in UV: the middle of the mouth, half the
 * lips' width, the line of the brows, and the left eye's middle and half
 * its size (the right eye mirrors it).
 */
export const FACE_MAP = { mouth: [0.5, 0.645], mouthHalf: 0.125, brows: 0.227, eye: [0.354, 0.324], eyeHalf: [0.08, 0.028] } as const;

/** A face, drawn over the face map around the mouth, eyes and brows (`crowd-face-shader.ts`). */
export interface Face {
  /** -1 (corners down, brows knitted) to 1 (corners up, brows raised). */
  smile: number;
  /** 0 (lips together) to 1: the lips parted wide over the top teeth, laughing. */
  grin: number;
  /** 0 (lips together) to 1: a round, open mouth, booing or shouting. */
  shout: number;
}

/**
 * The face that goes with each kind of clip. Everyone dancing smiles, from a
 * contented smile with the lips together standing about, to the lips parting
 * over the top teeth as they groove, to a broad laugh jumping with their
 * hands up; only the unhappy frown: booing worst, turned away in Dead Air, then
 * looking aside or muttering through a Clash.
 */
export const KIND_FACES: Record<ClipKind, Face> = {
  idle: { smile: 0.55, grin: 0, shout: 0 },
  groove: { smile: 0.8, grin: 0.45, shout: 0 },
  dance: { smile: 0.9, grin: 0.65, shout: 0 },
  jump: { smile: 1, grin: 0.85, shout: 0 },
  cheer: { smile: 1, grin: 0.9, shout: 0 },
  phone: { smile: 0.95, grin: 0.6, shout: 0 },
  lighter: { smile: 0.7, grin: 0, shout: 0 },
  'crowd-surf': { smile: 1, grin: 0.9, shout: 0 },
  'stand-side': { smile: 0.5, grin: 0, shout: 0 },
  walk: { smile: 0.5, grin: 0, shout: 0 },
  shout: { smile: 0.6, grin: 0.2, shout: 0.6 },
  boo: { smile: -1, grin: 0, shout: 1 },
  'turn-away': { smile: -0.7, grin: 0, shout: 0 },
  'look-aside': { smile: -0.4, grin: 0, shout: 0 },
  murmur: { smile: -0.35, grin: 0, shout: 0.25 },
  // Music Moments: a cheer for the hands going up, a shout on the clap and the spring, a soft smile swaying through a Breakdown.
  'moment-hands-up': { smile: 1, grin: 0.9, shout: 0.2 },
  'moment-clap': { smile: 0.95, grin: 0.7, shout: 0.15 },
  'moment-crouch': { smile: 0.9, grin: 0.6, shout: 0.35 },
  'moment-sway': { smile: 0.75, grin: 0.2, shout: 0 },
  'moment-sway-phone': { smile: 0.8, grin: 0.3, shout: 0 },
  'moment-sway-lighter': { smile: 0.75, grin: 0.1, shout: 0 },
};

/** The face before anyone's picked a clip. */
export const IDLE_FACE: Face = KIND_FACES.idle;

/** Above this, a face reads as smiling, and below minus it as frowning. */
export const SMILING = 0.3;

const blend = (from: Face, to: Face, w: number): Face => ({
  smile: from.smile + (to.smile - from.smile) * w,
  grin: from.grin + (to.grin - from.grin) * w,
  shout: from.shout + (to.shout - from.shout) * w,
});

/** A person's face, crossfading with their clips, so it always goes with what their body is doing. */
export function faceOf(mix: ClipMix<Pick<PlayedClip, 'id' | 'kind'>>): Face {
  const a = mix.a ? KIND_FACES[mix.a.kind] : IDLE_FACE;
  if (!mix.b || mix.w <= 0) return a;
  return blend(a, KIND_FACES[mix.b.kind], mix.w);
}

export const isSmiling = (face: Pick<Face, 'smile'>): boolean => face.smile > SMILING;
export const isFrowning = (face: Pick<Face, 'smile'>): boolean => face.smile < -SMILING;

/** What a mannequin is feeling, from its pose: all 0 to 1. */
export interface MannequinMood {
  /** How far up the Energy Groups the crowd is: nodding, then jumping (`danceLevels`). */
  nod: number;
  jump: number;
  /** How much the crowd boos (every mannequin boos). */
  boo: number;
  /** How far they've turned away in Dead Air. */
  away: number;
  /** How much they look aside through a Clash. */
  uneasy: number;
}

/**
 * A mannequin's face: a smile that grows with the Crowd Energy, giving way
 * to a frown as they boo, turn away or look aside.
 */
export function mannequinFace(mood: MannequinMood): Face {
  const happy: Face = { smile: 0.55 + 0.2 * mood.nod + 0.25 * mood.jump, grin: 0.45 * mood.nod + 0.4 * mood.jump, shout: 0 };
  let face = blend(happy, KIND_FACES['look-aside'], mood.uneasy);
  face = blend(face, KIND_FACES['turn-away'], mood.away);
  return blend(face, KIND_FACES.boo, mood.boo);
}
