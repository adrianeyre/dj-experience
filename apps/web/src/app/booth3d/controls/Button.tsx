import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, type Group, type MeshStandardMaterial } from 'three';
import { resolveBehaviour, type ButtonBehaviour } from '../../gear/behaviours.ts';
import type { ButtonControl } from '../../gear/manifest.ts';
import { ControlMesh } from './ControlMesh.tsx';
import { behaviourContext, claimPointer, emissiveFor, meshHeight, setCursor, useControlInput, useGear, useRegisterControl, type InteractionState } from './interaction.ts';

/** How far a button cap goes down while held. */
const PRESS_DEPTH = 0.0025;

/**
 * A button: click to trigger or toggle it, or hold it for a momentary one
 * such as cue. Shift-click uses its second function, such as clearing a hot
 * cue. It lights up from the snapshot.
 */
export function Button({ control }: { control: ButtonControl }) {
  const gear = useGear();
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as ButtonBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const cap = useRef<Group>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const lit = useMemo(() => new Color(control.litColor ?? '#ffffff'), [control.litColor]);
  const emissive = useMemo(() => new Color(), []);
  const key = `${gear.slot}/${control.id}`;
  const height = meshHeight(control.mesh);
  const isLit = () => behaviour.lit(gear.engine.getSnapshot(), context);

  const press = (shift: boolean) => {
    state.current.grabbed = true;
    behaviour.press(context, { shift });
  };
  const letGo = () => {
    if (!state.current.grabbed) return;
    state.current.grabbed = false;
    if (control.mode === 'momentary') behaviour.release?.(context);
  };
  const input = useControlInput({
    press: () => {
      press(false);
      return true;
    },
    drag: () => {},
    release: letGo,
  });

  useRegisterControl(key, () =>
    cap.current
      ? {
          key,
          type: 'button',
          label: control.label,
          object: cap.current,
          state: state.current,
          value: isLit,
          input,
        }
      : null,
  );

  useFrame(() => {
    if (cap.current) cap.current.position.y = state.current.grabbed ? -PRESS_DEPTH : 0;
    material.current?.emissive.copy(emissiveFor(state.current, isLit() ? lit : null, emissive));
  });

  const release = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    letGo();
  };

  return (
    <group position={[control.at[0], 0, control.at[1]]}>
      <group
        ref={cap}
        name={key}
        onPointerOver={(event) => {
          event.stopPropagation();
          state.current.hovered = true;
          setCursor(key, 'pointer');
        }}
        onPointerOut={() => {
          state.current.hovered = false;
          setCursor(key, null);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          claimPointer(event);
          (event.target as unknown as Element).setPointerCapture(event.pointerId);
          press(event.nativeEvent.shiftKey);
        }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <ControlMesh mesh={control.mesh} materialRef={material} position={[0, height / 2, 0]} />
      </group>
    </group>
  );
}
