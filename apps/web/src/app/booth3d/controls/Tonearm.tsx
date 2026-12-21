import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { CatmullRomCurve3, Color, TubeGeometry, Vector3, type Group, type MeshStandardMaterial } from 'three';
import { resolveBehaviour, type TonearmBehaviour } from '../../gear/behaviours.ts';
import type { JogControl, TonearmControl, Vec2 } from '../../gear/manifest.ts';
import { FINISH_SURFACES, GEAR_ENVIRONMENT_INTENSITY, gearEnvironment } from '../parts.ts';
import { angleDifference, angleToward, stylusRadius, tonearmAngle } from '../tonearm.ts';
import { behaviourContext, claimPointer, emissiveFor, pointOnPanel, setCursor, useGear, useRegisterControl, type InteractionState } from './interaction.ts';
import { RECORD_SURFACE_HEIGHT } from './JogPlatter.tsx';

/** How high the arm's tube runs above the record, and how far it lifts while held. */
const ARM_HEIGHT = 0.016;
const LIFT = 0.01;
const TUBE_RADIUS = 0.0032;
/** How quickly the arm swings to a new groove after a needle drop, per frame. */
const SWING = 0.25;
/** The stylus can't be dragged nearer the spindle than this fraction of the record's radius. */
const INNERMOST = 0.3;

const DEGREES = Math.PI / 180;

/** The arm's tube from the pivot to the headshell, in the arm's own space (it points along +x). */
function armCurve(length: number, shape: TonearmControl['shape']): CatmullRomCurve3 {
  const end = length - 0.024;
  const points =
    shape === 'S'
      ? [
          new Vector3(0, 0, 0),
          new Vector3(end * 0.3, 0, -length * 0.055),
          new Vector3(end * 0.62, 0, length * 0.045),
          new Vector3(end * 0.88, 0, length * 0.03),
          new Vector3(end, 0, 0),
        ]
      : [new Vector3(0, 0, 0), new Vector3(end, 0, 0)];
  return new CatmullRomCurve3(points);
}

/**
 * A turntable's tonearm (PRD §3.3). With a Track loaded, the stylus follows
 * playback across the record from the lead-in to the run-out; with none, the
 * arm sits on its rest. Grab the headshell to lift the arm, swing it over the
 * record and let go to drop the needle, which sets the playback position.
 * Letting go off the record puts the arm back where it was.
 */
export function Tonearm({ control }: { control: TonearmControl }) {
  const gear = useGear();
  const gl = useThree((state) => state.gl);
  const envMap = useMemo(() => gearEnvironment(gl), [gl]);
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as TonearmBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const jog = gear.model.controls.find((other): other is JogControl => other.id === control.platter && other.type === 'jog')!;
  const spindle: Vec2 = jog.at;
  const recordRadius = jog.platter!.recordRadius;
  const restAngle = control.restAngleDegrees * DEGREES;
  const arm = useRef<Group>(null);
  const headshell = useRef<Group>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const emissive = useMemo(() => new Color(), []);
  const angle = useRef(restAngle);
  const held = useRef<number | null>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const point = useMemo(() => new Vector3(), []);
  const key = `${gear.slot}/${control.id}`;
  const tube = useMemo(() => new TubeGeometry(armCurve(control.length, control.shape), 24, TUBE_RADIUS, 12), [control.length, control.shape]);
  const height = RECORD_SURFACE_HEIGHT + ARM_HEIGHT;

  /** Where the stylus is now, as a fraction of the record's radius. */
  const needle = () => stylusRadius(control.at, control.length, angle.current, spindle, recordRadius);

  useRegisterControl(key, () =>
    headshell.current ? { key, type: 'tonearm', label: control.label, object: headshell.current, state: state.current, value: () => needle() } : null,
  );

  useFrame(() => {
    if (held.current === null) {
      const radius = behaviour.needle(gear.engine.getSnapshot(), context);
      const target = radius === null ? restAngle : (tonearmAngle(radius, control.at, control.length, spindle, recordRadius, restAngle) ?? restAngle);
      angle.current += angleDifference(target, angle.current) * SWING;
    } else {
      angle.current = held.current;
    }
    if (arm.current) {
      arm.current.rotation.y = -angle.current;
      arm.current.position.y = state.current.grabbed ? LIFT : 0;
    }
    material.current?.emissive.copy(emissiveFor(state.current, null, emissive));
  });

  const panelPoint = (event: ThreeEvent<PointerEvent>): Vec2 | null => {
    const panel = gear.panel.current;
    const hit = panel ? pointOnPanel(event.ray, panel, point) : null;
    return hit ? [hit.x, hit.z] : null;
  };

  const release = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    state.current.grabbed = false;
    // The needle lands where the stylus is; off the record, the arm swings back to playback or its rest.
    behaviour.drop(needle(), context);
    held.current = null;
    setCursor(key, state.current.hovered ? 'grab' : null);
  };

  return (
    <group position={[control.at[0], height, control.at[1]]}>
      {/* The pivot's gimbal, which stays put as the arm swings. */}
      <mesh position={[0, -0.004, 0]}>
        <cylinderGeometry args={[0.009, 0.011, 0.014, 24]} />
        <meshStandardMaterial color="#2b2c31" {...FINISH_SURFACES.metal} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
      </mesh>
      <group
        ref={arm}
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
          (event.target as unknown as Element).setPointerCapture(event.pointerId);
          state.current.grabbed = true;
          held.current = angle.current;
          setCursor(key, 'grabbing');
        }}
        onPointerMove={(event) => {
          if (!state.current.grabbed) return;
          const at = panelPoint(event);
          if (!at) return;
          const next = angleToward(control.at, at);
          // The arm swings between its rest and the innermost grooves, never over the spindle.
          if (stylusRadius(control.at, control.length, next, spindle, recordRadius) >= INNERMOST) held.current = next;
        }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <mesh geometry={tube}>
          <meshStandardMaterial ref={material} color="#d6d8dd" {...FINISH_SURFACES.chrome} envMap={envMap} envMapIntensity={1} />
        </mesh>
        {/* The counterweight behind the pivot. */}
        <mesh position={[-0.034, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.0105, 0.0105, 0.026, 24]} />
          <meshStandardMaterial color="#3a3b41" {...FINISH_SURFACES.metal} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
        </mesh>
        {/* The headshell, with its finger lift, and the cartridge and stylus under it. */}
        <group ref={headshell} position={[control.length - 0.012, 0, 0]} rotation={[0, -18 * DEGREES, 0]}>
          {/* A grab target a little bigger than the headshell, so the player needn't hit a 3 cm part exactly. */}
          <mesh position={[0, -0.002, 0]}>
            <boxGeometry args={[0.05, 0.02, 0.034]} />
            <meshBasicMaterial visible={false} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.03, 0.003, 0.016]} />
            <meshStandardMaterial color="#1b1c20" {...FINISH_SURFACES.metal} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
          </mesh>
          <mesh position={[0.006, -0.0045, 0]}>
            <boxGeometry args={[0.016, 0.006, 0.011]} />
            <meshStandardMaterial color="#c43a3a" {...FINISH_SURFACES.gloss} />
          </mesh>
          <mesh position={[0.011, -(ARM_HEIGHT - 0.004) / 2 - 0.004, 0]}>
            <cylinderGeometry args={[0.0004, 0.0008, ARM_HEIGHT - 0.008, 6]} />
            <meshStandardMaterial color="#e8e8ea" {...FINISH_SURFACES.chrome} />
          </mesh>
          <mesh position={[-0.004, 0.002, 0.011]} rotation={[0, 0, 0]}>
            <boxGeometry args={[0.012, 0.0015, 0.008]} />
            <meshStandardMaterial color="#d6d8dd" {...FINISH_SURFACES.chrome} envMap={envMap} envMapIntensity={1} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
