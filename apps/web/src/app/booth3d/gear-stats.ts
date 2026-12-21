/**
 * What a piece of gear costs to draw (PRD §9.4, #99): its triangles, its draw
 * calls and the texture pixels it uploads, measured from the scene so the
 * browser tests can hold each model to its budget (gear/budgets.ts).
 */
import { Mesh, Texture, type Material, type Object3D } from 'three';
import { triangleCount } from './parts.ts';

export interface GearStats {
  triangles: number;
  /** Meshes drawn: one draw call each. */
  drawCalls: number;
  /** Pixels across the gear's own textures (panel prints, screens, records). The shared studio reflections aren't counted. */
  texturePixels: number;
}

/** The texture slots that hold the gear's own images; `envMap` is the shared reflection map, so it isn't one. */
const TEXTURE_SLOTS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'alphaMap', 'aoMap', 'bumpMap'] as const;

function texturesOf(material: Material): Texture[] {
  const slots = material as unknown as Partial<Record<(typeof TEXTURE_SLOTS)[number], unknown>>;
  return TEXTURE_SLOTS.map((slot) => slots[slot]).filter((texture): texture is Texture => texture instanceof Texture);
}

function texturePixels(texture: Texture): number {
  const image = texture.image as { width?: number; height?: number } | null;
  return (image?.width ?? 0) * (image?.height ?? 0);
}

/** Totals the meshes under a gear group that are drawn (visible materials only). */
export function gearStats(root: Object3D): GearStats {
  const stats: GearStats = { triangles: 0, drawCalls: 0, texturePixels: 0 };
  const textures = new Set<Texture>();
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    const materials = (Array.isArray(object.material) ? object.material : [object.material]) as Material[];
    const drawn = materials.filter((material) => material.visible);
    if (drawn.length === 0) return;
    stats.triangles += triangleCount(object.geometry);
    stats.drawCalls += drawn.length;
    for (const material of drawn) for (const texture of texturesOf(material)) textures.add(texture);
  });
  for (const texture of textures) stats.texturePixels += texturePixels(texture);
  return stats;
}
