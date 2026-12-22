/**
 * Baked-style lighting (PRD §7.3, §9.4): the Venue's fixed lights are worked
 * out once, per vertex, while the Venue loads, and stored as vertex colours.
 * The environment is then drawn unlit, so its lighting costs nothing per
 * frame. Pure maths, so it's unit-tested.
 */
import type { BakedLight, Colour } from './config.ts';

export type Rgb = [number, number, number];

/** One sRGB byte as a linear value, 0 to 1. */
const toLinear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** A `#rrggbb` colour in linear RGB, which is what vertex colours and lighting maths use. */
export function linearRgb(hex: Colour): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [toLinear((value >> 16) & 0xff), toLinear((value >> 8) & 0xff), toLinear(value & 0xff)];
}

export interface BakeLighting {
  ambient: { colour: Colour; intensity: number };
  lights: BakedLight[];
  /** 0 to 1: how much walls darken near the floor. */
  occlusion: number;
  /** The lowest floor's height, for the occlusion. */
  floor: number;
}

/** How far up a wall the baked occlusion reaches, roughly, in metres. */
const OCCLUSION_HEIGHT = 0.7;

/**
 * The light arriving at a point on a surface with the given normal: ambient,
 * plus each baked light by distance (a smooth fall-off to zero at its range)
 * and angle (Lambert), times the occlusion near the floor.
 */
export function bakedLight(position: Rgb, normal: Rgb, lighting: BakeLighting, lights = lighting.lights.map((light) => ({ ...light, rgb: linearRgb(light.colour) }))): Rgb {
  const ambient = linearRgb(lighting.ambient.colour);
  const result: Rgb = [ambient[0] * lighting.ambient.intensity, ambient[1] * lighting.ambient.intensity, ambient[2] * lighting.ambient.intensity];
  for (const light of lights) {
    const dx = light.position[0] - position[0];
    const dy = light.position[1] - position[1];
    const dz = light.position[2] - position[2];
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= light.range || distance === 0) continue;
    const facing = (normal[0] * dx + normal[1] * dy + normal[2] * dz) / distance;
    if (facing <= 0) continue;
    const falloff = (1 - distance / light.range) ** 2;
    const amount = light.intensity * facing * falloff;
    result[0] += light.rgb[0] * amount;
    result[1] += light.rgb[1] * amount;
    result[2] += light.rgb[2] * amount;
  }
  // Walls (not floors or ceilings) darken towards the floor.
  const wall = 1 - Math.abs(normal[1]);
  const shade = 1 - lighting.occlusion * wall * Math.exp(-Math.max(0, position[1] - lighting.floor) / OCCLUSION_HEIGHT);
  return [result[0] * shade, result[1] * shade, result[2] * shade];
}

/**
 * Vertex colours for a part: its colour times the baked light at each vertex,
 * or its own colour unshaded if it glows. `positions` and `normals` are in
 * the Venue's space, three numbers per vertex.
 */
export function bakeVertexColours(positions: ArrayLike<number>, normals: ArrayLike<number>, colour: Colour, glow: boolean, lighting: BakeLighting): Float32Array {
  const base = linearRgb(colour);
  const colours = new Float32Array(positions.length);
  const lights = lighting.lights.map((light) => ({ ...light, rgb: linearRgb(light.colour) }));
  for (let i = 0; i < positions.length; i += 3) {
    const light: Rgb = glow
      ? [1, 1, 1]
      : bakedLight([positions[i]!, positions[i + 1]!, positions[i + 2]!], [normals[i]!, normals[i + 1]!, normals[i + 2]!], lighting, lights);
    colours[i] = base[0] * light[0];
    colours[i + 1] = base[1] * light[1];
    colours[i + 2] = base[2] * light[2];
  }
  return colours;
}

/** Box segments along a side this long: about one every half metre, so baked pools of light have vertices to land on. */
export function segmentsFor(length: number): number {
  return Math.max(1, Math.min(48, Math.round(length / 0.5)));
}
