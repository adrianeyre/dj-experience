/**
 * The Mannequin Crowd's faces (ADR-0054): drawn in the face's own fragment
 * shader, so the Low Graphics Preset's crowd has human faces for no more
 * draw calls. Eyes with whites, irises in the person's colour, pupils, lids
 * that blink and a catch-light; brows; a nose shaded on to the face; and the
 * realistic crowd's lips (`crowd-face-shader.ts`), shaped by the
 * same smile, grin and shout. Each face reads its expression and features
 * from per-instance attributes, and the clock its blinks keep from a uniform.
 */
import { MeshLambertMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { FACE_FUNCTIONS } from './crowd-face-shader.ts';

/** A uniform the frame loop moves on: the clock the faces blink by, in seconds. */
export class FaceClock {
  value = 0;
  set(value: number): void {
    this.value = value;
  }
}

/** The face's size, in the face sphere's own units (radius 0.1, before the head squashes it), and where its features are. */
export const MANNEQUIN_FACE = {
  /** The middle of the mouth, and its half width: the face's "mouth unit". */
  mouth: [0, -0.043],
  mouthHalf: 0.024,
  /** The left eye's middle (the right mirrors it), and its half width and half height. */
  eye: [-0.03, 0.019],
  eyeHalf: [0.016, 0.0085],
} as const;

const FRAGMENT = /* glsl */ `
uniform float uFaceSeconds;
varying vec3 vFaceForward;
varying vec3 vFacePos;
varying vec3 vFaceMood;
varying vec3 vFaceFeatures;
${FACE_FUNCTIONS}

// An eye at p (the face's units, from the eye's middle; y up), almond-shaped, under lids that blink.
vec3 mannequinEye(vec3 albedo, vec2 p, vec3 features, float blink, vec3 skin) {
  vec2 e = p / vec2(${MANNEQUIN_FACE.eyeHalf[0]}, ${MANNEQUIN_FACE.eyeHalf[1]});
  float aa = max(fwidth(e.y), 0.06);
  // The almond: the upper lid arches higher than the lower, both meeting at the corners.
  float upper = 1.0 - e.x * e.x * 0.95;
  float lower = -(1.0 - e.x * e.x) * 0.75;
  float lid = mix(upper, lower, blink);
  float open = crowdInside(max(e.y - lid, lower - e.y), aa) * crowdInside(abs(e.x) - 1.0, aa);
  // Its socket is a touch darker, so the eye sits in the face.
  float socket = exp(-dot(e / vec2(1.5, 2.2), e / vec2(1.5, 2.2)));
  albedo *= 1.0 - 0.12 * socket;
  vec2 gaze = vec2((fract(features.y * 13.7) - 0.5) * 0.4, 0.05);
  vec2 ie = (e - gaze) * vec2(1.0, ${MANNEQUIN_FACE.eyeHalf[1] / MANNEQUIN_FACE.eyeHalf[0]});
  float r = length(ie);
  float raa = max(fwidth(r), 0.02);
  vec3 sclera = vec3(0.82, 0.78, 0.74) * mix(1.0, 0.7, smoothstep(0.4, 1.0, abs(e.x)));
  vec3 iris = crowdIris(features.x) * mix(1.4, 0.7, smoothstep(0.15, 0.42, r));
  vec3 eye = mix(sclera, iris, crowdInside(r - 0.46, raa));
  eye = mix(eye, vec3(0.01), crowdInside(r - 0.19, raa));
  eye *= mix(1.0, 0.5, smoothstep(upper - 0.6, upper, e.y));
  eye = mix(eye, vec3(1.0), crowdInside(length(ie - vec2(0.16, 0.12)) - 0.08, raa) * 0.85);
  albedo = mix(albedo, eye, open);
  // Lashes along the upper lid, flicking out at the outer corner.
  float lashes = (1.0 - smoothstep(0.0, 0.14 + aa, abs(e.y - lid))) * crowdInside(abs(e.x) - 1.05, aa);
  return mix(albedo, skin * 0.15, lashes * 0.9);
}

// A brow over the eye at p (as above), as full as the person's; knitted when unhappy, raised when happy.
vec3 mannequinBrow(vec3 albedo, vec2 p, float inner, vec3 features, float smile, vec3 skin) {
  vec2 e = p / vec2(${MANNEQUIN_FACE.eyeHalf[0]}, ${MANNEQUIN_FACE.eyeHalf[1]});
  float x = e.x * inner;
  float arch = 2.6 + 0.45 * (1.0 - x * x) + 0.25 * max(smile, 0.0) - 0.55 * max(-smile, 0.0) * (1.0 - smoothstep(-1.0, 0.2, x));
  float thick = (0.32 + 0.2 * features.z) * mix(1.25, 0.7, smoothstep(-1.0, 1.1, x));
  float aa = max(fwidth(e.y), 0.06);
  float brow = crowdInside(abs(e.y - arch) - thick, aa) * crowdInside(abs(e.x + 0.05 * inner) - 1.15, aa);
  return mix(albedo, skin * 0.22 + vec3(0.015, 0.01, 0.008), brow * 0.92);
}

// The nose, shaded on to the flat face: its bridge in the light, its sides and the shadow under its tip, and nostrils.
vec3 mannequinNose(vec3 albedo, vec2 q) {
  float bridge = exp(-pow(q.x / 0.16, 2.0)) * smoothstep(0.95, 1.3, q.y) * (1.0 - smoothstep(2.1, 2.5, q.y));
  float flanks = exp(-pow((abs(q.x) - 0.38) / 0.14, 2.0)) * smoothstep(0.75, 1.05, q.y) * (1.0 - smoothstep(1.8, 2.3, q.y));
  vec2 under = vec2(q.x / 0.55, (q.y - 0.78) / 0.12);
  vec2 nostril = vec2((abs(q.x) - 0.24) / 0.13, (q.y - 0.84) / 0.07);
  albedo *= 1.0 + 0.12 * bridge - 0.16 * flanks - 0.22 * exp(-dot(under, under)) - 0.4 * exp(-dot(nostril, nostril));
  return albedo;
}

vec3 mannequinFace(vec3 skin, vec3 p, vec3 mood, vec3 features, float seconds) {
  // Only the front of the face carries features; they fade out round its sides.
  float front = smoothstep(0.02, 0.06, p.z);
  vec2 q = (p.xy - vec2(${MANNEQUIN_FACE.mouth[0]}, ${MANNEQUIN_FACE.mouth[1]})) / ${MANNEQUIN_FACE.mouthHalf};
  vec3 albedo = crowdFaceTone(skin, q);
  albedo = mannequinNose(albedo, q);
  float side = p.x < 0.0 ? -1.0 : 1.0;
  vec2 eyeAt = vec2(${MANNEQUIN_FACE.eye[0]} * -side, ${MANNEQUIN_FACE.eye[1]});
  vec2 pe = (p.xy - eyeAt) * vec2(side, 1.0);
  float blink = crowdBlink(seconds, features.y);
  albedo = mannequinBrow(albedo, pe, 1.0, features, mood.x, skin);
  albedo = mannequinEye(albedo, (p.xy - eyeAt), features, blink, skin);
  albedo = crowdMouth(albedo, q, mood, skin, vec3(0.86), vec3(0.8, 0.52, 0.54));
  return mix(skin, albedo, front);
}
`;

/**
 * The faces' material: Lambert, as the rest of the Mannequin Crowd, with the
 * features drawn over its skin colour. Its geometry carries two per-instance
 * attributes: `faceMood` (smile, grin, shout, as `Face`) and `faceFeatures`
 * (iris, seed, brows, as `FaceFeatures`).
 */
export function mannequinFaceMaterial(seconds: { value: number }): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms['uFaceSeconds'] = seconds;
    shader.vertexShader = `attribute vec3 faceMood;\nattribute vec3 faceFeatures;\nvarying vec3 vFaceForward;\nvarying vec3 vFacePos;\nvarying vec3 vFaceMood;\nvarying vec3 vFaceFeatures;\n${shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacePos = position;\nvFaceMood = faceMood;\nvFaceFeatures = faceFeatures;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvFaceForward = normalMatrix * (mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));')}`;
    shader.fragmentShader = `${FRAGMENT}${shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mannequinFace(diffuseColor.rgb, vFacePos, vFaceMood, vFaceFeatures, uFaceSeconds);')
      // The face is a squashed sphere, so its lower half turned away from the room's lights and read as a beard: the front is lit more as the flatter face it stands for.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(mix(normal, normalize(vFaceForward), 0.5 * smoothstep(0.02, 0.07, vFacePos.z)));')}`;
  };
  material.customProgramCacheKey = () => 'crowd-mannequin-face';
  return material;
}
