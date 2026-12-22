import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, type RefObject } from 'react';
import type { MeshStandardMaterial } from 'three';
import { useClonedNode } from '../../assets/use-gear-asset.ts';
import type { MeshRef } from '../../gear/manifest.ts';
import { FINISH_SURFACES, GEAR_ENVIRONMENT_INTENSITY, gearEnvironment, meshGeometry, partMaterial } from '../parts.ts';
import { meshColour, useGear } from './interaction.ts';

interface Props {
  mesh: MeshRef;
  materialRef: RefObject<MeshStandardMaterial | null>;
  /** Where the control's centre is. */
  position: [number, number, number];
}

/**
 * A control's mesh, built from its parametric part (PRD §9.5): a rounded box,
 * a cylinder or a turned knob with its finish. A knob also gets a cap in its
 * cap colour. The control owns its material, because it lights up and
 * highlights on hover; the geometry is shared with every control its size.
 *
 * Once the model's 3D asset has loaded, the control's node in it is drawn
 * instead (ADR-0048), and `materialRef` is the node's own copy of its
 * material. The pointer still hits the part, hidden under the node, so a
 * control is grabbed the same way whatever its asset looks like.
 */
export function ControlMesh({ mesh, materialRef, position }: Props) {
  const gl = useThree((state) => state.gl);
  const { asset } = useGear();
  const node = useClonedNode(asset, mesh.node);
  useLayoutEffect(() => {
    if (node) materialRef.current = node.material;
  }, [node, materialRef]);
  const envMap = useMemo(() => gearEnvironment(gl), [gl]);
  const colour = meshColour(mesh);
  const finish = mesh.finish ?? 'matte';
  const geometry = useMemo(() => meshGeometry(mesh), [mesh]);
  const cap = mesh.primitive === 'knob' && mesh.capColor ? { colour: mesh.capColor, radius: mesh.radius * 0.8, height: mesh.height } : null;
  const capColour = cap?.colour ?? null;
  const capMaterial = useMemo(() => (capColour ? partMaterial(capColour, 'metal', false, envMap) : null), [capColour, envMap]);

  if (node) {
    return (
      <group position={position}>
        <primitive object={node.object} />
        <mesh name="hit-area" geometry={geometry}>
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    );
  }
  return (
    <group position={position}>
      <mesh geometry={geometry} castShadow={false}>
        <meshStandardMaterial ref={materialRef} color={colour} {...FINISH_SURFACES[finish]} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
      </mesh>
      {cap && capMaterial && (
        <mesh position={[0, cap.height / 2 + 0.0003, 0]} rotation={[-Math.PI / 2, 0, 0]} material={capMaterial}>
          <circleGeometry args={[cap.radius, 28]} />
        </mesh>
      )}
    </group>
  );
}
