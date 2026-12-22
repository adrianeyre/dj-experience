import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, Vector3, type Group, type Mesh, type MeshStandardMaterial, type Ray } from 'three';
import { resolveBehaviour, type ContinuousBehaviour } from '../../gear/behaviours.ts';
import type { StripControl } from '../../gear/manifest.ts';
import { ControlMesh } from './ControlMesh.tsx';
import { faderAxis, faderFraction } from './Fader.tsx';
import { behaviourContext, claimPointer, emissiveFor, meshHeight, pointOnPanel, setCursor, useControlInput, useGear, useRegisterControl, type InteractionState } from './interaction.ts';

/** The lowest value a touch gives, so a finger at the very start of the strip still counts as touching it. */
export const STRIP_TOUCH_MIN = 0.01;

/** The value a touch at a fraction of the strip's length gives: just above the minimum at the start, the maximum at the far end. */
export function stripValue(fraction: number, min: number, max: number): number {
  return min + Math.min(1, Math.max(STRIP_TOUCH_MIN, fraction)) * (max - min);
}

/**
 * A touch strip (#182, ADR-0057): hold a finger (or the mouse, or a WebXR
 * controller's ray) on the ribbon and it acts for as long as it's held, at
 * the spot touched; slide along it to change; let go and it springs back. A
 * light under the touched spot shows the snapshot's value.
 */
export function Strip({ control }: { control: StripControl }) {
  const gear = useGear();
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as ContinuousBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const ribbon = useRef<Group>(null);
  const marker = useRef<Mesh>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const point = useMemo(() => new Vector3(), []);
  const emissive = useMemo(() => new Color(), []);
  const lit = useMemo(() => new Color(control.litColor ?? '#b98cff'), [control.litColor]);
  const key = `${gear.slot}/${control.id}`;
  const { min, max } = control.range;
  const [ax, az] = faderAxis(control.direction);
  const height = meshHeight(control.mesh);

  const read = () => behaviour.read(gear.engine.getSnapshot(), context);
  const touchAt = (ray: Ray): boolean => {
    const panel = gear.panel.current;
    const local = panel ? pointOnPanel(ray, panel, point) : null;
    if (!local) return false;
    behaviour.write(stripValue(faderFraction([local.x, local.z], control.at, control.length, control.direction), min, max), context);
    return true;
  };
  const press = (ray: Ray) => {
    if (!touchAt(ray)) return false;
    state.current.grabbed = true;
    return true;
  };
  const letGo = () => {
    if (!state.current.grabbed) return;
    state.current.grabbed = false;
    behaviour.write(min, context);
  };
  const input = useControlInput({
    press: ({ ray }) => press(ray),
    drag: ({ ray }) => {
      if (state.current.grabbed) touchAt(ray);
    },
    release: letGo,
  });

  useRegisterControl(key, () => (ribbon.current ? { key, type: 'strip', label: control.label, object: ribbon.current, state: state.current, value: read, input } : null));

  useFrame(() => {
    const value = read();
    const touched = value > min;
    if (marker.current) {
      marker.current.visible = touched;
      const offset = ((value - min) / (max - min) - 0.5) * control.length;
      marker.current.position.set(ax * offset, height + 0.0006, az * offset);
    }
    material.current?.emissive.copy(emissiveFor(state.current, touched ? lit : null, emissive).multiplyScalar(touched ? 0.35 : 1));
  });

  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    letGo();
    setCursor(key, state.current.hovered ? 'pointer' : null);
  };

  const along = control.length;
  const across = 'size' in control.mesh ? (ax !== 0 ? control.mesh.size[2] : control.mesh.size[0]) : 0.02;
  return (
    <group position={[control.at[0], 0, control.at[1]]}>
      <group
        ref={ribbon}
        name={key}
        onPointerOver={(event) => {
          event.stopPropagation();
          state.current.hovered = true;
          if (!state.current.grabbed) setCursor(key, 'pointer');
        }}
        onPointerOut={() => {
          state.current.hovered = false;
          if (!state.current.grabbed) setCursor(key, null);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          claimPointer(event);
          if (!press(event.ray)) return;
          (event.target as unknown as Element).setPointerCapture(event.pointerId);
          setCursor(key, 'grabbing');
        }}
        onPointerMove={(event) => {
          if (state.current.grabbed) touchAt(event.ray);
        }}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <ControlMesh mesh={control.mesh} materialRef={material} position={[0, height / 2, 0]} />
        {/* The touched spot, lit while the strip acts. */}
        <mesh ref={marker} visible={false}>
          <boxGeometry args={ax !== 0 ? [0.006, 0.0008, across * 0.9] : [across * 0.9, 0.0008, 0.006]} />
          <meshBasicMaterial color={lit} toneMapped={false} />
        </mesh>
        {/* A grab target the length of the ribbon, a little taller, so a touch anywhere on it counts. */}
        <mesh position={[0, (height + 0.004) / 2, 0]}>
          <boxGeometry args={ax !== 0 ? [along, height + 0.004, across * 1.4] : [across * 1.4, height + 0.004, along]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
}
