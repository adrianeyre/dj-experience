import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Mesh, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { assetLoad, loadGearAsset, subscribeToAssets, type GearAsset } from './load.ts';

/**
 * A gear model's asset: `null` while it loads, if it fails (the model stays
 * as primitives), or if the model has none.
 */
export function useGearAsset(id: string | undefined): GearAsset | null {
  const renderer = useThree((state) => state.gl);
  useEffect(() => {
    if (id) loadGearAsset(id, renderer);
  }, [id, renderer]);
  const load = useSyncExternalStore(
    subscribeToAssets,
    () => (id ? assetLoad(id) : null),
    () => null,
  );
  return load?.status === 'ready' ? load.asset : null;
}

export interface ClonedNode {
  object: Object3D;
  /** The first material, which a control lights and highlights. */
  material: MeshStandardMaterial | null;
}

/** Asset meshes are only drawn; the pointer hits each control's primitive instead. */
const noRaycast = () => {};

/**
 * A copy of one of an asset's nodes with its own materials, so one control
 * lighting up doesn't light every control sharing the material. Its pivot is
 * moved to the origin, for the caller to place, and the pointer passes
 * through it to the control's hit area.
 */
export function useClonedNode(asset: GearAsset | null, name: string | undefined): ClonedNode | null {
  const node = asset && name ? asset.node(name) : undefined;
  const cloned = useMemo(() => {
    if (!node) return null;
    const object = node.clone(true);
    object.position.set(0, 0, 0);
    const materials: Material[] = [];
    object.traverse((child) => {
      child.raycast = noRaycast;
      if (!(child instanceof Mesh)) return;
      child.material = Array.isArray(child.material) ? child.material.map((m: Material) => m.clone()) : (child.material as Material).clone();
      materials.push(...[child.material].flat());
    });
    const material = (materials.find((m) => 'emissive' in m) as MeshStandardMaterial | undefined) ?? null;
    return { object, material, materials };
  }, [node]);
  useEffect(() => () => cloned?.materials.forEach((material) => material.dispose()), [cloned]);
  return cloned ? { object: cloned.object, material: cloned.material } : null;
}
