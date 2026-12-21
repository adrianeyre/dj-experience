/**
 * UV-Reactive Clothing on the crowd (#165, ADR-0058): under the Venue's blacklight,
 * light and fluorescent clothes glow. Each piece of clothing carries its
 * glow (0 to 1, from `uvGlow`) and the shader adds light of the cloth's own
 * hue, pushed towards the blacklight's violet, scaled by the blacklight's
 * level after the flash limiter (ADR-0016). With the blacklight off, or a
 * Venue without UV clothing, it adds nothing.
 */
import { Vector4, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import { GLOWING, uvGlow, uvLight } from '../lighting/blacklight.ts';
import type { UvClothing } from '../venue/config.ts';

/** How bright a fully glowing fabric is under the blacklight at full level, as emitted light. */
export const UV_GLOW_STRENGTH = 0.65;
/** How far a glow is pushed from the cloth's own hue towards the blacklight's colour: white glows a cool blue-violet. */
const UV_TINT = 0.2;

/** The blacklight as a shader uniform: its colour, and in `w` its level times the glow strength. */
export class UvUniform {
  readonly value = new Vector4();
  /** Reads the blacklight the lighting system left for this frame. Returns its level. */
  update(): number {
    const { level, colour } = uvLight.current;
    this.value.set(colour[0], colour[1], colour[2], level * UV_GLOW_STRENGTH);
    return level;
  }
}

/**
 * GLSL for the light a fabric gives off: `tint` the cloth's colour, `glow`
 * how strongly it reacts. Its hue at full strength, nudged towards the
 * blacklight's colour.
 */
export const UV_GLOW_FUNCTION = /* glsl */ `
uniform vec4 uCrowdUv;
vec3 crowdUvGlow(vec3 tint, float glow) {
  vec3 hue = tint / max(max(tint.r, max(tint.g, tint.b)), 0.04);
  return mix(hue, uCrowdUv.rgb, ${UV_TINT.toFixed(2)}) * glow * uCrowdUv.w;
}
`;

/** What each person's clothes glow: their top, bottoms and shoes. All 0 without UV clothing. */
export type ClothesGlow = readonly [number, number, number];

/** The colours people wear in a Venue: its clothes, then any fluorescent ones (#165). */
export function wardrobe(clothes: readonly string[], uvClothing: UvClothing | null | undefined): readonly string[] {
  return uvClothing && uvClothing.fluorescent.length > 0 ? [...clothes, ...uvClothing.fluorescent] : clothes;
}

/**
 * How each colour in a wardrobe (from `wardrobe`) glows under a blacklight:
 * nothing without UV clothing; the fluorescent colours, at the end, fully.
 */
export function wardrobeGlow(worn: readonly string[], uvClothing: UvClothing | null | undefined): number[] {
  if (!uvClothing) return worn.map(() => 0);
  return worn.map((hex) => uvGlow(hex, uvClothing.fluorescent.includes(hex)));
}

/** Whether someone's clothes visibly glow at this blacklight level, for the browser tests' count. */
export function isGlowing(glow: ClothesGlow, level: number): boolean {
  return level > 0.05 && Math.max(...glow) >= GLOWING;
}

/**
 * Patches a Mannequin Crowd material (Lambert, coloured per instance) so its
 * clothes glow by the instance's `uvGlow` attribute under the blacklight.
 */
export function mannequinUvMaterial<M extends Material>(material: M, uniform: UvUniform): M {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms['uCrowdUv'] = uniform;
    shader.vertexShader = `attribute float uvGlow;\nvarying float vUvGlow;\n${shader.vertexShader.replace('void main() {', 'void main() {\n  vUvGlow = uvGlow;')}`;
    shader.fragmentShader = `varying float vUvGlow;\n${UV_GLOW_FUNCTION}${shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\ntotalEmissiveRadiance += crowdUvGlow(vColor.rgb, vUvGlow);\n#endif',
    )}`;
  };
  material.customProgramCacheKey = () => 'crowd-mannequin-uv';
  return material;
}
