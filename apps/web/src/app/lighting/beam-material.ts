/**
 * The material for beams in haze (ADR-0061): an additive shaft, brightest
 * where its surface faces the camera and fading to nothing at its edges, as
 * a real beam does because the light passes through less haze there. A cone
 * drawn plain reads as a solid slab; this reads as light in the air.
 *
 * It draws instanced meshes, multiplying the geometry's vertex colour (the
 * fade along the beam) by each instance's colour, and costs nothing beyond a
 * plain additive material.
 */
import { AdditiveBlending, DoubleSide, ShaderMaterial } from 'three';

const vertexShader = /* glsl */ `
varying vec3 vColour;
varying float vFacing;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 objectNormal = normal;
  vec3 tint = vec3(1.0);
#ifdef USE_INSTANCING
  local = instanceMatrix * local;
  objectNormal = mat3(instanceMatrix) * objectNormal;
#endif
#ifdef USE_INSTANCING_COLOR
  tint = instanceColor;
#endif
#ifdef USE_COLOR
  tint *= color;
#endif
  vec4 view = modelViewMatrix * local;
  vec3 n = normalize(normalMatrix * objectNormal);
  vFacing = abs(dot(n, normalize(-view.xyz)));
  vColour = tint;
  gl_Position = projectionMatrix * view;
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColour;
varying float vFacing;
uniform float softness;
void main() {
  gl_FragColor = vec4(vColour * pow(vFacing, softness), 1.0);
  #include <colorspace_fragment>
}
`;

/** A beam material: `softness` is how quickly the shaft fades towards its edges (higher is a tighter core). */
export function createBeamMaterial(softness = 1.6): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { softness: { value: softness } },
    vertexColors: true,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
    toneMapped: false,
  });
}
