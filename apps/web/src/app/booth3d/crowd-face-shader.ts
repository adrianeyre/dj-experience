/**
 * The crowd's faces in GLSL: `crowd-face.ts` says which face each person
 * makes, and this draws it over the face map in the body's fragment shader.
 *
 * The face map's own closed lips give way, around the mouth, to lips drawn
 * here, shaped as a real smile shapes them: the corners pull up and out, the
 * lips thin as they stretch, and the upper lip lifts off the top teeth, which
 * fall into shadow towards the corners; the lower lip curves under the
 * opening. The cheeks lift with the smile, deepening the folds from the nose
 * to the mouth's corners and pushing up the lower lids. Booing, the corners
 * drop and the lips round into an open mouth; the brows knit.
 */
import { FACE_MAP } from './crowd-face.ts';
import { FEATURE_FUNCTIONS } from './crowd-features.ts';

/** The face map's width, in metres (`FACE_BOX` in the assets repo's `blender/crowd_parts.py`). */
const FACE_BOX = 0.2;

// Lengths around the mouth are in "mouth units": its half width on the face map (FACE_MAP.mouthHalf, about 25 mm), with
// y up. The face is (smile, grin, shout), as in `Face`.
export const FACE_FUNCTIONS = /* glsl */ `
// How much of this fragment is teeth in the open mouth: the lips' geometry there faces down, so the teeth turn to the light.
float crowdOpenMouth = 0.0;
// How much of this fragment is the wet surface of an eye, which is glossy, so it catches the lights.
float crowdEyeWet = 0.0;
${FEATURE_FUNCTIONS}
const vec2 CROWD_MOUTH = vec2(${FACE_MAP.mouth[0]}, ${FACE_MAP.mouth[1]});
const float CROWD_MOUTH_HALF = ${FACE_MAP.mouthHalf};
const float CROWD_BROWS = ${FACE_MAP.brows};
const vec2 CROWD_EYE = vec2(${FACE_MAP.eye[0]}, ${FACE_MAP.eye[1]});
const vec2 CROWD_EYE_HALF = vec2(${FACE_MAP.eyeHalf[0]}, ${FACE_MAP.eyeHalf[1]});

// 1 inside (d < 0), 0 outside, over a soft edge of aa.
float crowdInside(float d, float aa) {
  return 1.0 - smoothstep(-aa, aa, d);
}

// Where to read the face map from, so the brows knit at their inner ends when unhappy.
vec2 crowdBrowWarp(vec2 uv, vec3 face) {
  float across = abs(uv.x - CROWD_MOUTH.x);
  float browBand = smoothstep(CROWD_BROWS - 0.09, CROWD_BROWS - 0.05, uv.y) * (1.0 - smoothstep(CROWD_BROWS + 0.035, CROWD_BROWS + 0.058, uv.y)) * (1.0 - smoothstep(0.3, 0.36, across));
  float innerEnd = 1.0 - smoothstep(0.02, 0.26, across);
  uv.y -= browBand * 0.03 * max(-face.x, 0.0) * innerEnd;
  return uv;
}

// A real smile lifts the cheeks: the folds from the nose's wings to past the mouth's corners deepen, with the cheek full
// and catching the light above them. q is in mouth units.
vec3 crowdCheeks(vec3 albedo, vec2 q, vec3 face) {
  float happy = max(face.x, 0.0);
  float t = clamp((0.85 - q.y) / 1.15, 0.0, 1.2);
  float fold = 0.66 + 0.74 * (1.0 - (1.0 - min(t, 1.0)) * (1.0 - min(t, 1.0))) + 0.08 * happy;
  float d = abs(q.x) - fold;
  float aa = max(fwidth(q.x), 0.02);
  float along = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.8, 1.15, t));
  float crease = (1.0 - smoothstep(0.0, 0.07 + aa, abs(d + 0.02))) * along;
  float cheek = smoothstep(0.0, 0.08, d) * (1.0 - smoothstep(0.12, 0.45, d)) * along;
  float inner = smoothstep(0.0, -0.06, d) * (1.0 - smoothstep(-0.06, -0.28, d)) * along;
  albedo *= 1.0 - (0.04 + 0.16 * happy) * crease - 0.05 * happy * inner;
  return albedo * (1.0 + 0.07 * happy * cheek);
}

// A real smile narrows the eyes: the lower lids rise, pushed up by the cheeks, flattening over the bottom of each eye,
// with the lash line along their edge and a soft crease below.
vec3 crowdEyes(vec3 albedo, vec2 uv, vec3 face, vec3 skin) {
  float happy = max(face.x, 0.0);
  // e is across the eye (-1 at its inner corner, 1 at its outer) and down it (-1 at the top, 1 at the bottom).
  vec2 e = vec2(abs(uv.x - CROWD_MOUTH.x) - (CROWD_MOUTH.x - CROWD_EYE.x), uv.y - CROWD_EYE.y) / CROWD_EYE_HALF;
  float lid = 1.0 - happy * 0.6 * (1.0 - 0.3 * e.x * e.x) + 0.08 * e.x;
  float aa = max(fwidth(e.y), 0.05);
  float within = (1.0 - smoothstep(0.85, 1.1, abs(e.x))) * step(0.01, happy);
  float covered = smoothstep(lid - aa, lid + aa, e.y) * (1.0 - smoothstep(1.3, 1.6, e.y)) * within;
  albedo = mix(albedo, skin * 0.93, covered);
  float lashes = (1.0 - smoothstep(0.0, 0.14 + aa, abs(e.y - lid))) * within * min(1.0, happy * 2.0);
  albedo = mix(albedo, skin * 0.5, lashes * 0.7);
  float crease = (1.0 - smoothstep(0.0, 0.3 + aa, abs(e.y - lid - 0.9))) * within * happy;
  return albedo * (1.0 - 0.1 * crease);
}

// An eye, on the eyeball's own geometry (the eye whites' mask): the white, shaded darker and pinker into the corners and
// under the upper lid; the iris in the person's colour, with fibres, a darker rim and a lighter ring round the pupil;
// the pupil; and a catch-light. Lids close over it as the person blinks, lashes along their edge. Lengths in metres.
vec3 crowdEyeball(vec2 uv, vec3 features, float blink, vec3 skin, vec3 whites) {
  float side = uv.x < CROWD_MOUTH.x ? -1.0 : 1.0;
  vec2 centre = vec2(CROWD_MOUTH.x + side * (CROWD_MOUTH.x - CROWD_EYE.x), CROWD_EYE.y);
  // p is from the eye's middle, x across the face and y down it.
  vec2 p = (uv - centre) * ${FACE_BOX};
  // Both eyes look the same way: a little to one side, each person their own, and up towards the Booth.
  vec2 gaze = vec2((fract(features.y * 13.7) - 0.5) * 0.0036, -0.0006);
  vec2 ip = p - gaze;
  float r = length(ip);
  float aa = max(fwidth(r), 0.00025);
  float across = abs(p.x) / ${FACE_MAP.eyeHalf[0] * FACE_BOX};
  // The white is never white: off-white, darker and pinker into the corners, shaded under the upper lid.
  vec3 sclera = whites * vec3(0.92, 0.88, 0.84) * mix(1.0, 0.62, smoothstep(0.25, 0.95, across));
  sclera *= mix(vec3(1.0), vec3(1.0, 0.78, 0.74), smoothstep(0.55, 1.0, across));
  // The iris: fibres running out from the pupil, lighter round it, and a dark ring where it meets the white.
  float angle = atan(ip.y, ip.x);
  float fibres = 0.86 + 0.14 * sin(angle * 29.0 + features.y * 40.0) * sin(angle * 11.0 + r * 1900.0);
  float fibresSeen = 1.0 - smoothstep(0.0004, 0.0012, fwidth(angle) * r);
  vec3 iris = crowdIris(features.x) * mix(1.0, fibres, fibresSeen) * mix(1.5, 0.75, smoothstep(0.0022, 0.0048, r));
  iris *= 1.0 - 0.55 * smoothstep(0.0042, 0.0058, r);
  vec3 eye = mix(sclera, iris, crowdInside(r - 0.0058, aa));
  eye = mix(eye, vec3(0.008, 0.006, 0.006), crowdInside(r - 0.0023, aa));
  // The upper lid shades the top of the eye.
  eye *= mix(1.0, 0.42, 1.0 - smoothstep(-0.0065, -0.0015, p.y));
  // A catch-light: the room's lights in the wet of the eye, up and to one side, on both eyes alike.
  float glint = crowdInside(length(ip - vec2(0.0017, -0.0019)) - 0.00085, aa);
  eye = mix(eye, vec3(1.0), glint * 0.85);
  crowdEyeWet = 1.0;
  // Blinking, the upper lid comes down over the eye, its lashes along its edge.
  float lid = mix(-0.0075, 0.0075, blink);
  float covered = 1.0 - smoothstep(lid - aa, lid + aa, p.y);
  float lashes = (1.0 - smoothstep(0.0, 0.0007 + aa, abs(p.y - lid))) * step(0.02, blink);
  eye = mix(eye, skin * 0.82, covered);
  crowdEyeWet *= 1.0 - covered;
  return mix(eye, skin * 0.18, lashes);
}

// The skin of the face, so it reads as skin over bone rather than a painted mask: warmer over the cheeks, the nose and
// the chin, where blood shows; a little darker under the eyes; the bridge of the nose catching the light, its sides
// and the groove above the lip in shadow. q is in mouth units.
vec3 crowdFaceTone(vec3 albedo, vec2 q) {
  vec2 cheek = vec2(abs(q.x) - 1.55, q.y - 1.35) / vec2(0.85, 0.75);
  float flush = exp(-dot(cheek, cheek));
  vec2 tip = vec2(q.x, q.y - 1.0) / vec2(0.32, 0.3);
  flush += 0.8 * exp(-dot(tip, tip));
  vec2 chin = vec2(q.x, q.y + 1.45) / vec2(0.6, 0.4);
  flush += 0.5 * exp(-dot(chin, chin));
  albedo *= mix(vec3(1.0), vec3(1.1, 0.93, 0.92), min(flush, 1.0) * 0.8);
  vec2 under = vec2(abs(q.x) - 1.17, q.y - 2.12) / vec2(0.5, 0.2);
  albedo *= mix(vec3(1.0), vec3(0.9, 0.88, 0.93), exp(-dot(under, under)));
  float bridge = exp(-pow(q.x / 0.13, 2.0)) * smoothstep(1.05, 1.35, q.y) * (1.0 - smoothstep(2.2, 2.5, q.y));
  float flanks = exp(-pow((abs(q.x) - 0.36) / 0.12, 2.0)) * smoothstep(0.95, 1.2, q.y) * (1.0 - smoothstep(1.9, 2.3, q.y));
  float groove = exp(-pow(q.x / 0.09, 2.0)) * smoothstep(0.38, 0.5, q.y) * (1.0 - smoothstep(0.7, 0.85, q.y));
  return albedo * (1.0 + 0.07 * bridge - 0.09 * flanks - 0.06 * groove);
}

// The mouth, at q in mouth units: the lips, apart over the top teeth in a grin, or round and open booing.
vec3 crowdMouth(vec3 albedo, vec2 q, vec3 face, vec3 skin, vec3 whites, vec3 lip) {
  float smile = face.x;
  float happy = max(smile, 0.0);
  float open = face.y;
  float shout = face.z;
  float aa = max(fwidth(q.y), 0.025);
  // The corners pull out as they lift, and in as the lips round.
  float w = 1.0 + 0.1 * happy - 0.32 * shout;
  float x = q.x / w;
  float ax = min(abs(x), 1.0);
  // 1 in the middle of the mouth, falling to 0 at its corners.
  float e = sqrt(max(0.0, 1.0 - x * x));
  // Where the lips meet: flat in the middle, the corners up in a smile and down in a frown.
  float meet = (smile > 0.0 ? 0.34 : 0.22) * smile * pow(ax, 2.2);
  // The opening: the upper lip lifts a little, the lower drops into a curve under it.
  float top = meet + (0.02 * open + 0.12 * shout) * pow(e, 0.6);
  float bottom = meet - (0.42 * open + 0.42 * shout) * pow(e, 0.75);
  // The lips around it, thinning as a smile stretches them; the upper has a Cupid's bow.
  float bow = 1.0 + 0.2 * (1.0 - smoothstep(0.0, 0.22, abs(abs(x) - 0.24))) - 0.14 * (1.0 - smoothstep(0.0, 0.14, abs(x)));
  float upper = top + (0.27 - 0.07 * happy + 0.04 * shout) * pow(e, 0.45) * bow;
  float lower = bottom - (0.36 - 0.1 * happy - 0.04 * shout) * pow(e, 0.55);
  float lips = crowdInside(max(q.y - upper, lower - q.y), aa) * step(abs(x), 1.0);
  // The lower lip catches the light in its middle; both are a touch darker at their edges.
  float lowerLight = smoothstep(lower, bottom, q.y) * (1.0 - smoothstep(bottom - 0.04, bottom, q.y)) * e;
  vec3 lipColour = albedo * lip * (q.y > meet ? 0.88 : 1.0) * (1.0 + 0.14 * lowerLight * step(q.y, bottom));
  albedo = mix(albedo, lipColour, lips);
  // A soft shadow under the lower lip, and at the corners, deeper in a smile.
  float under = (1.0 - smoothstep(0.0, 0.2, lower - q.y)) * step(q.y, lower) * e;
  albedo *= 1.0 - 0.12 * under;
  float corner = 1.0 - smoothstep(0.0, 0.12 + 0.05 * happy, length(vec2(abs(q.x) - w * 1.01, q.y - meet - 0.02 * happy)));
  albedo *= 1.0 - (0.1 + 0.14 * happy) * corner;
  // The line between closed lips, running just into the corners.
  float closed = (1.0 - smoothstep(0.0, 0.035 + aa, abs(q.y - meet))) * (1.0 - smoothstep(0.9, 1.06, abs(x)));
  albedo = mix(albedo, albedo * 0.55, closed * (1.0 - smoothstep(0.02, 0.08, top - bottom)));
  // Inside: the mouth's shadow, the top teeth hanging from under the upper lip, a hint of the lower teeth in a laugh.
  float inside = crowdInside(max(q.y - top, bottom - q.y), aa) * step(abs(x), 1.0);
  vec3 dark = skin * vec3(0.14, 0.05, 0.05);
  float teethLength = (0.3 * pow(e, 0.4)) * (1.0 - 0.75 * shout);
  float teeth = crowdInside(top - teethLength - q.y, aa);
  // The teeth fall into shadow towards the corners and under the upper lip; faint gaps between the front ones.
  float gapsSeen = 1.0 - smoothstep(0.02, 0.05, fwidth(q.x));
  float gap = min(abs(q.x), min(abs(abs(q.x) - 0.22), abs(abs(q.x) - 0.42)));
  float gaps = gapsSeen * (1.0 - smoothstep(0.0, 0.022, gap));
  float lit = mix(1.0, 0.3, smoothstep(0.45, 1.0, ax)) * mix(0.7, 1.0, smoothstep(0.0, 0.05, top - q.y)) * (1.0 - 0.2 * gaps);
  vec3 toothColour = whites * vec3(0.7, 0.64, 0.54) * lit;
  float lowerTeeth = crowdInside(q.y - (bottom + 0.07 * open * e), aa) * smoothstep(0.5, 0.9, open);
  vec3 insideColour = mix(dark, toothColour, teeth);
  insideColour = mix(insideColour, whites * 0.45 * lit, lowerTeeth * (1.0 - teeth));
  crowdOpenMouth = inside * max(teeth, lowerTeeth);
  return mix(albedo, insideColour, inside);
}

// A body's albedo: skin, with brows of the hair colour and lips from the face map, eyes on the eye whites, and their
// face over it. features is the person's (iris, seed, brows), seconds the clock their blinks keep.
vec3 crowdSkin(sampler2D faceMap, vec2 uv, vec4 mask, vec3 skin, vec3 hair, vec3 whites, vec3 lip, vec3 face, vec3 features, float seconds) {
  vec2 q = (uv - CROWD_MOUTH) / CROWD_MOUTH_HALF * vec2(1.0, -1.0);
  vec2 browUv = crowdBrowWarp(uv, face);
  vec3 map = texture2D(faceMap, browUv).rgb;
  // Brows as full as the person's: the painted arch thickened downwards, in hair that thins at its edges.
  float fuller = texture2D(faceMap, browUv + vec2(0.0, 0.004 + 0.004 * features.z)).g;
  map.g = max(map.g, fuller * (0.55 + 0.3 * features.z));
  // Around the mouth, the face map's closed lips give way to the lips drawn here.
  float drawn = 1.0 - smoothstep(1.2, 1.55, length(q / vec2(1.0, 0.55)));
  map.r = mix(map.r, 1.0, drawn);
  map.b *= 1.0 - drawn;
  vec3 tone = skin * mask.a;
  vec3 albedo = mix(skin * crowdFaceTone(vec3(1.0), q), hair * 0.8, map.g) * mask.a * map.r;
  albedo = mix(albedo, albedo * lip, map.b);
  albedo = crowdCheeks(albedo, q, face);
  // The eyes, drawn on the eyeballs themselves rather than the face map's grey paint.
  float blink = crowdBlink(seconds, features.y);
  albedo = mix(albedo, crowdEyeball(uv, features, blink, skin, whites) * mask.a, mask.b);
  crowdEyeWet *= mask.b;
  albedo = crowdEyes(albedo, uv, face, tone);
  return crowdMouth(albedo, q, face, tone, whites, lip);
}
`;

// After three.js's own normal: the teeth face out of the face, so they are lit as front teeth are, not as the
// underside of the lip they're drawn on, and matte, so they don't glint in the club's lights.
export const FACE_NORMAL = /* glsl */ `
#include <normal_fragment_begin>
normal = normalize(mix(normal, vec3(0.0, 0.0, 1.0), 0.6 * crowdOpenMouth));
#ifdef STANDARD
roughnessFactor = mix(roughnessFactor, 1.0, crowdOpenMouth);
roughnessFactor = mix(roughnessFactor, 0.12, crowdEyeWet);
#endif
`;
