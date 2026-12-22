import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, Vector3, type Group, type MeshStandardMaterial, type Ray } from 'three';
import { resolveBehaviour, type ContinuousBehaviour } from '../../gear/behaviours.ts';
import type { FaderControl, FaderDirection, MeshRef } from '../../gear/manifest.ts';
import { ControlMesh } from './ControlMesh.tsx';
import { behaviourContext, claimPointer, claimWheel, emissiveFor, meshHeight, pointOnPanel, setCursor, useControlInput, useGear, useRegisterControl, type InteractionState } from './interaction.ts';

/** The unit vector a fader's value increases along, in panel space (x right, z towards the player). */
export function faderAxis(direction: FaderDirection): [number, number] {
  switch (direction) {
    case 'away':
      return [0, -1];
    case 'toward':
      return [0, 1];
    case 'left':
      return [-1, 0];
    default:
      return [1, 0];
  }
}

/** Where along its travel a panel point is, for a fader centred at `at`: 0 to 1 within the slot, beyond it outside. */
function faderAlong(point: [number, number], at: [number, number], travel: number, direction: FaderDirection): number {
  const [ax, az] = faderAxis(direction);
  return ((point[0] - at[0]) * ax + (point[1] - at[1]) * az) / travel + 0.5;
}

/** Where along its travel (0 to 1) a panel point is, for a fader centred at `at`. */
export function faderFraction(point: [number, number], at: [number, number], travel: number, direction: FaderDirection): number {
  return Math.min(1, Math.max(0, faderAlong(point, at, travel, direction)));
}

/** The grab target's size: the cap's footprint, a little wider, and `height` tall. */
function grabSize(mesh: MeshRef, height: number): [number, number, number] {
  if (mesh.primitive === 'box' || mesh.primitive === 'roundedBox') return [mesh.size[0] * 1.2, height, mesh.size[2] * 1.4];
  return [mesh.radius * 2.2, height, mesh.radius * 2.2];
}

/**
 * A fader: grab the cap and slide it along its slot. The cap follows the
 * pointer exactly, keeping where it was grabbed, and shows the snapshot's
 * value. Scroll nudges it; double-click returns it to its default.
 */
export function Fader({ control }: { control: FaderControl }) {
  const gear = useGear();
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as ContinuousBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const cap = useRef<Group>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const grabOffset = useRef(0);
  const point = useMemo(() => new Vector3(), []);
  const emissive = useMemo(() => new Color(), []);
  const key = `${gear.slot}/${control.id}`;
  const { min, max } = control.range;
  const [ax, az] = faderAxis(control.direction);
  const height = meshHeight(control.mesh);
  const horizontal = ax !== 0;

  const read = () => behaviour.read(gear.engine.getSnapshot(), context);
  const fractionOf = (value: number) => (value - min) / (max - min);
  const write = (fraction: number) => behaviour.write(min + Math.min(1, Math.max(0, fraction)) * (max - min), context);
  const rayFraction = (ray: Ray) => {
    const panel = gear.panel.current;
    const local = panel ? pointOnPanel(ray, panel, point) : null;
    // Unclamped, so a cap grabbed off-centre still reaches the end of its slot when dragged past it.
    return local ? faderAlong([local.x, local.z], control.at, control.travel, control.direction) : null;
  };

  /** Takes hold of the cap where the ray meets the panel, keeping that offset as it slides. */
  const grab = (ray: Ray) => {
    const at = rayFraction(ray);
    if (at === null) return false;
    state.current.grabbed = true;
    grabOffset.current = fractionOf(read()) - at;
    return true;
  };
  const slide = (ray: Ray) => {
    if (!state.current.grabbed) return;
    const at = rayFraction(ray);
    if (at !== null) write(at + grabOffset.current);
  };
  const input = useControlInput({
    press: ({ ray }) => grab(ray),
    drag: ({ ray }) => slide(ray),
    release: () => {
      state.current.grabbed = false;
    },
  });

  useRegisterControl(key, () => (cap.current ? { key, type: 'fader', label: control.label, object: cap.current, state: state.current, value: read, input } : null));

  useFrame(() => {
    const offset = (fractionOf(read()) - 0.5) * control.travel;
    cap.current?.position.set(ax * offset, 0, az * offset);
    material.current?.emissive.copy(emissiveFor(state.current, null, emissive));
  });

  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    state.current.grabbed = false;
    setCursor(key, state.current.hovered ? 'grab' : null);
  };

  const slotLength = control.travel + (horizontal ? (('size' in control.mesh && control.mesh.size[0]) || 0.01) : (('size' in control.mesh && control.mesh.size[2]) || 0.01));

  return (
    <group position={[control.at[0], 0, control.at[1]]}>
      {/* The slot the cap slides in. A 3D asset has its own. */}
      {gear.asset ? null : (
        <mesh position={[0, 0.0004, 0]}>
          <boxGeometry args={horizontal ? [slotLength, 0.0008, 0.003] : [0.003, 0.0008, slotLength]} />
          <meshBasicMaterial color="#050507" />
        </mesh>
      )}
      <group
        ref={cap}
        name={key}
        onPointerOver={(event) => {
          event.stopPropagation();
          state.current.hovered = true;
          if (!state.current.grabbed) setCursor(key, 'grab');
        }}
        onPointerOut={() => {
          state.current.hovered = false;
          if (!state.current.grabbed) setCursor(key, null);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          claimPointer(event);
          if (!grab(event.ray)) return;
          (event.target as unknown as Element).setPointerCapture(event.pointerId);
          setCursor(key, 'grabbing');
        }}
        onPointerMove={(event) => slide(event.ray)}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(event) => {
          event.stopPropagation();
          claimWheel(event);
          write(fractionOf(read()) - Math.sign(event.nativeEvent.deltaY) / 40);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          write(fractionOf(control.range.default));
        }}
      >
        <ControlMesh mesh={control.mesh} materialRef={material} position={[0, height / 2 + 0.004, 0]} />
        {/* A grab target from the slot up to the cap, so a press just in front of the cap still takes hold of it. */}
        <mesh position={[0, (height + 0.004) / 2, 0]}>
          <boxGeometry args={grabSize(control.mesh, height + 0.004)} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
}
