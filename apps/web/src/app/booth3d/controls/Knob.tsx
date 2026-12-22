import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, Vector3, type Group, type MeshStandardMaterial, type Ray } from 'three';
import { resolveBehaviour, type ContinuousBehaviour } from '../../gear/behaviours.ts';
import type { KnobControl } from '../../gear/manifest.ts';
import { ControlMesh } from './ControlMesh.tsx';
import { behaviourContext, claimPointer, claimWheel, emissiveFor, meshHeight, pointOnPanel, setCursor, useControlInput, useGear, useRegisterControl, type InteractionState } from './interaction.ts';

/** Pixels of mouse travel that turn a knob from min to max. Shift is five times finer. */
export const KNOB_DRAG_PIXELS = 240;
/** Metres a controller's ray moves across the panel to turn a knob from min to max (#123). */
export const KNOB_RAY_METRES = 0.12;
/** Mouse wheel notches from min to max. */
export const KNOB_WHEEL_NOTCHES = 40;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Snaps to the nearest detent, if the knob has any. */
export function snapToStep(value: number, steps: readonly number[] | undefined): number {
  if (!steps?.length) return value;
  return steps.reduce((best, step) => (Math.abs(step - value) < Math.abs(best - value) ? step : best));
}

/**
 * A knob: drag up or right to turn it clockwise, scroll to nudge it, and
 * double-click to return it to its default. It shows the snapshot's value.
 */
export function Knob({ control }: { control: KnobControl }) {
  const gear = useGear();
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as ContinuousBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const cap = useRef<Group>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const drag = useRef({ x: 0, y: 0, raw: 0 });
  const emissive = useMemo(() => new Color(), []);
  const key = `${gear.slot}/${control.id}`;
  const { min, max } = control.range;
  const sweep = ((control.sweepDegrees ?? 300) * Math.PI) / 180;
  const height = meshHeight(control.mesh);

  const read = () => behaviour.read(gear.engine.getSnapshot(), context);
  const write = (value: number) => behaviour.write(clamp(snapToStep(value, control.steps), min, max), context);

  // A ray turns the knob as the mouse does: moving right or away from the player turns it clockwise.
  const point = useMemo(() => new Vector3(), []);
  const rayAt = useRef<[number, number] | null>(null);
  const panelPoint = (ray: Ray): [number, number] | null => {
    const panel = gear.panel.current;
    const hit = panel ? pointOnPanel(ray, panel, point) : null;
    return hit ? [hit.x, hit.z] : null;
  };
  const input = useControlInput({
    press: ({ ray }) => {
      rayAt.current = panelPoint(ray);
      if (!rayAt.current) return false;
      state.current.grabbed = true;
      drag.current.raw = read();
      return true;
    },
    drag: ({ ray }) => {
      const from = rayAt.current;
      const to = panelPoint(ray);
      if (!state.current.grabbed || !from || !to) return;
      rayAt.current = to;
      const metres = to[0] - from[0] - (to[1] - from[1]);
      drag.current.raw = clamp(drag.current.raw + (metres / KNOB_RAY_METRES) * (max - min), min, max);
      write(drag.current.raw);
    },
    release: () => {
      state.current.grabbed = false;
      rayAt.current = null;
    },
  });

  useRegisterControl(key, () => (cap.current ? { key, type: 'knob', label: control.label, object: cap.current, state: state.current, value: read, input } : null));

  useFrame(() => {
    const t = (read() - min) / (max - min);
    if (cap.current) cap.current.rotation.y = -(t - 0.5) * sweep;
    material.current?.emissive.copy(emissiveFor(state.current, null, emissive));
  });

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    claimPointer(event);
    (event.target as unknown as Element).setPointerCapture(event.pointerId);
    state.current.grabbed = true;
    drag.current = { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY, raw: read() };
    setCursor(key, 'grabbing');
  };
  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    const { clientX, clientY, shiftKey } = event.nativeEvent;
    const pixels = clientX - drag.current.x - (clientY - drag.current.y);
    drag.current.x = clientX;
    drag.current.y = clientY;
    drag.current.raw = clamp(drag.current.raw + (pixels / KNOB_DRAG_PIXELS) * (max - min) * (shiftKey ? 0.2 : 1), min, max);
    write(drag.current.raw);
  };
  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    state.current.grabbed = false;
    setCursor(key, state.current.hovered ? 'grab' : null);
  };

  return (
    <group position={[control.at[0], 0, control.at[1]]}>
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
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(event) => {
          event.stopPropagation();
          claimWheel(event);
          const notches = -Math.sign(event.nativeEvent.deltaY);
          const step = control.steps ? (max - min) / (control.steps.length - 1) : (max - min) / KNOB_WHEEL_NOTCHES;
          write(read() + notches * step);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          write(control.range.default);
        }}
      >
        <ControlMesh mesh={control.mesh} materialRef={material} position={[0, height / 2, 0]} />
        {/* The pointer line shows the knob's position at a glance. */}
        <mesh position={[0, height + 0.0006, -('radius' in control.mesh ? control.mesh.radius : 0.01) / 2]}>
          <boxGeometry args={[0.0018, 0.001, ('radius' in control.mesh ? control.mesh.radius : 0.01) * 0.9]} />
          <meshBasicMaterial color="#f2f1f7" />
        </mesh>
      </group>
    </group>
  );
}
