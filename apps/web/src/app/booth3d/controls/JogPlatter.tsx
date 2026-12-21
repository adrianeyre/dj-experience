import type { JogZone } from '@dj-experience/audio-engine';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { Color, Vector3, type Group, type MeshStandardMaterial, type Ray } from 'three';
import { useClonedNode } from '../../assets/use-gear-asset.ts';
import { resolveBehaviour, type JogBehaviour } from '../../gear/behaviours.ts';
import type { JogControl, PlatterLook } from '../../gear/manifest.ts';
import { FINISH_SURFACES, GEAR_ENVIRONMENT_INTENSITY, gearEnvironment, ROUND_SEGMENTS } from '../parts.ts';
import { recordTexture, strobeTexture } from '../record-textures.ts';
import { COLOURS, behaviourContext, claimPointer, claimWheel, meshColour, pointOnPanel, setCursor, useControlInput, useGear, useRegisterControl, type InteractionState } from './interaction.ts';

/** Revolutions per wheel notch (100 px of `deltaY`): a gentle nudge, as in the 2D UI. */
export const JOG_WHEEL_REVOLUTIONS = 0.025;

/** Which part of a jog a point is on: the top inside `edgeFrom` of the radius, else the edge. */
export function jogZoneAt(x: number, z: number, radius: number, edgeFrom: number): JogZone {
  return Math.hypot(x, z) / radius >= edgeFrom ? 'edge' : 'top';
}

/** The angle of a point round the jog's centre. Growing angles are clockwise, seen from above. */
export function jogAngle(x: number, z: number): number {
  return Math.atan2(z, x);
}

/** The turn between two angles, in revolutions, taking the short way across ±π. */
export function turnBetween(from: number, to: number): number {
  let delta = to - from;
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  return delta / (2 * Math.PI);
}

/** Heights of a turntable's layers above the panel, in metres. */
const PLATTER = { rim: 0.014, slipmat: 0.0025, record: 0.0018 };

/**
 * A jog wheel or platter. Grabbing the top touches it (a scratch in vinyl
 * mode, which the pink highlight shows); grabbing the outer ring spins the
 * edge to nudge (pitch bend, in blue). Scrolling over it nudges too. It sends
 * only touch, move and release commands (ADR-0010).
 *
 * On a turntable (PRD §3.3) the top is the record and the edge is the
 * platter's strobe rim. The record turns with the playhead, as the audio file
 * drives it ("digital vinyl"), while the platter and slipmat turn with the
 * motor, so they keep spinning under a held record and slow down on the brake.
 */
export function JogPlatter({ control }: { control: JogControl }) {
  const gear = useGear();
  const gl = useThree((state) => state.gl);
  const envMap = useMemo(() => gearEnvironment(gl), [gl]);
  const behaviour = useMemo(() => resolveBehaviour(control.behaviour) as JogBehaviour, [control.behaviour]);
  const context = useMemo(() => behaviourContext(gear, control.behaviour.params), [gear, control.behaviour.params]);
  const record = useRef<Group>(null);
  const platter = useRef<Group>(null);
  const platterTurns = useRef(0);
  const top = useRef<MeshStandardMaterial>(null);
  const edge = useRef<MeshStandardMaterial>(null);
  const state = useRef<InteractionState>({ hovered: false, grabbed: false, zone: null });
  const lastAngle = useRef(0);
  const point = useMemo(() => new Vector3(), []);
  const colours = useMemo(() => ({ top: new Color(), edge: new Color(), scratch: new Color('#ff4f8b'), touch: new Color('#b0aec4') }), []);
  const key = `${gear.slot}/${control.id}`;
  const height = 'height' in control.mesh ? control.mesh.height : 0.012;
  const topRadius = control.radius * control.edgeFrom;
  const look = control.platter;
  // A 3D asset draws the edge as the control's node and the top as `<node>-top`.
  const edgeNode = useClonedNode(look ? null : gear.asset, control.mesh.node);
  const topNode = useClonedNode(look ? null : gear.asset, control.mesh.node ? `${control.mesh.node}-top` : undefined);
  useLayoutEffect(() => {
    if (edgeNode) edge.current = edgeNode.material;
    if (topNode) top.current = topNode.material;
  }, [edgeNode, topNode]);

  const local = (ray: Ray) => {
    const panel = gear.panel.current;
    const hit = panel ? pointOnPanel(ray, panel, point) : null;
    return hit ? { x: hit.x - control.at[0], z: hit.z - control.at[1] } : null;
  };

  /** Touches the top or the edge, whichever the ray meets. */
  const grab = (ray: Ray) => {
    const at = local(ray);
    if (!at) return null;
    const zone = jogZoneAt(at.x, at.z, control.radius, control.edgeFrom);
    state.current.grabbed = true;
    state.current.zone = zone;
    lastAngle.current = jogAngle(at.x, at.z);
    behaviour.touch(zone, context);
    return zone;
  };
  /** Turns the jog by however far round its centre the ray has moved. */
  const turn = (ray: Ray) => {
    const at = local(ray);
    if (!at) return;
    const angle = jogAngle(at.x, at.z);
    const revolutions = turnBetween(lastAngle.current, angle);
    lastAngle.current = angle;
    if (revolutions !== 0) behaviour.move(revolutions, context);
  };
  const letGo = () => {
    if (!state.current.grabbed) return;
    state.current.grabbed = false;
    behaviour.release(context);
    if (!state.current.hovered) state.current.zone = null;
  };
  const input = useControlInput({ press: ({ ray }) => grab(ray) !== null, drag: ({ ray }) => turn(ray), release: letGo });

  useRegisterControl(key, () =>
    record.current
      ? { key, type: 'jog', label: control.label, object: record.current, state: state.current, value: () => behaviour.turns(gear.engine.getSnapshot(), context), input }
      : null,
  );

  useFrame((_, delta) => {
    const snapshot = gear.engine.getSnapshot();
    // Turns clockwise (seen from above) as the Track plays forwards.
    if (record.current) record.current.rotation.y = -behaviour.turns(snapshot, context) * 2 * Math.PI;
    if (platter.current) {
      platterTurns.current = (platterTurns.current + behaviour.motor(snapshot, context) * Math.min(delta, 0.1)) % 1;
      platter.current.rotation.y = -platterTurns.current * 2 * Math.PI;
    }
    const { grabbed, zone } = state.current;
    const scratching = behaviour.mode(snapshot, context) === 'scratch';
    colours.top.copy(COLOURS.off);
    colours.edge.copy(COLOURS.off);
    if (zone === 'top') colours.top.copy(grabbed ? (scratching ? colours.scratch : colours.touch) : COLOURS.hover).multiplyScalar(grabbed ? 0.35 : 0.4);
    if (zone === 'edge') colours.edge.copy(COLOURS.edge).multiplyScalar(grabbed ? 0.6 : 0.3);
    top.current?.emissive.copy(colours.top);
    edge.current?.emissive.copy(colours.edge);
  });

  const hover = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    state.current.hovered = true;
    if (state.current.grabbed) return;
    const at = local(event.ray);
    state.current.zone = at ? jogZoneAt(at.x, at.z, control.radius, control.edgeFrom) : null;
    // The top is grabbed like a record; the edge is spun.
    setCursor(key, state.current.zone === 'edge' ? 'ew-resize' : 'grab');
  };

  const release = (event: ThreeEvent<PointerEvent>) => {
    if (!state.current.grabbed) return;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    letGo();
    setCursor(key, state.current.hovered ? 'grab' : null);
  };

  return (
    <group position={[control.at[0], 0, control.at[1]]}>
      <group
        name={key}
        onPointerOver={hover}
        onPointerMove={(event) => {
          if (!state.current.grabbed) {
            hover(event);
            return;
          }
          turn(event.ray);
        }}
        onPointerOut={() => {
          state.current.hovered = false;
          if (!state.current.grabbed) {
            state.current.zone = null;
            setCursor(key, null);
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          claimPointer(event);
          const zone = grab(event.ray);
          if (!zone) return;
          (event.target as unknown as Element).setPointerCapture(event.pointerId);
          setCursor(key, zone === 'edge' ? 'ew-resize' : 'grabbing');
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onWheel={(event) => {
          event.stopPropagation();
          claimWheel(event);
          behaviour.move((-event.nativeEvent.deltaY / 100) * JOG_WHEEL_REVOLUTIONS, context);
        }}
      >
        {look ? (
          <TurntablePlatter control={control} look={look} envMap={envMap} platterRef={platter} recordRef={record} topRef={top} edgeRef={edge} brand={gear.model.body.print?.brand ?? gear.model.name} />
        ) : (
          <>
            {/* The edge ring, under the top: the asset's node once it loads, over a hidden hit area. */}
            {edgeNode ? (
              <group position={[0, height / 2, 0]}>
                <primitive object={edgeNode.object} />
                <mesh name="hit-area">
                  <cylinderGeometry args={[control.radius, control.radius * 1.02, height, 64]} />
                  <meshBasicMaterial visible={false} />
                </mesh>
              </group>
            ) : (
              <mesh position={[0, height / 2, 0]}>
                <cylinderGeometry args={[control.radius, control.radius * 1.02, height, 64]} />
                <meshStandardMaterial
                  ref={edge}
                  color={meshColour(control.mesh, '#24232d')}
                  {...FINISH_SURFACES[control.mesh.finish ?? 'metal']}
                  envMap={envMap}
                  envMapIntensity={GEAR_ENVIRONMENT_INTENSITY}
                />
              </mesh>
            )}
            {control.glowColor && (
              <mesh position={[0, height + 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[topRadius * 1.01, topRadius * 1.05, 64]} />
                <meshBasicMaterial color={control.glowColor} toneMapped={false} />
              </mesh>
            )}
            <group ref={record}>
              {topNode ? (
                <group position={[0, height + 0.001, 0]}>
                  <primitive object={topNode.object} />
                  <mesh name="hit-area">
                    <cylinderGeometry args={[topRadius, topRadius, 0.002, 64]} />
                    <meshBasicMaterial visible={false} />
                  </mesh>
                </group>
              ) : (
                <mesh position={[0, height + 0.001, 0]}>
                  <cylinderGeometry args={[topRadius, topRadius, 0.002, 64]} />
                  <meshStandardMaterial ref={top} color="#131219" roughness={0.45} metalness={0.3} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
                </mesh>
              )}
              {/* The marker turns with the Track, like a record's label. */}
              <mesh position={[topRadius * 0.7, height + 0.0024, 0]}>
                <boxGeometry args={[topRadius * 0.45, 0.0008, 0.004]} />
                <meshBasicMaterial color={control.glowColor ?? '#ff4f8b'} toneMapped={false} />
              </mesh>
            </group>
          </>
        )}
      </group>
    </group>
  );
}

interface PlatterProps {
  control: JogControl;
  look: PlatterLook;
  envMap: ReturnType<typeof gearEnvironment>;
  brand: string;
  platterRef: RefObject<Group | null>;
  recordRef: RefObject<Group | null>;
  topRef: RefObject<MeshStandardMaterial | null>;
  edgeRef: RefObject<MeshStandardMaterial | null>;
}

/** A turntable's platter (with strobe dots), slipmat, record and spindle. */
function TurntablePlatter({ control, look, envMap, brand, platterRef, recordRef, topRef, edgeRef }: PlatterProps) {
  const rimColour = meshColour(control.mesh, '#8d8f96');
  const strobe = useMemo(() => (look.strobe ? strobeTexture(rimColour) : null), [look.strobe, rimColour]);
  const grooves = useMemo(() => recordTexture(look.recordColor, look.labelColor, brand), [look.recordColor, look.labelColor, brand]);
  const rimTop = PLATTER.rim;
  const matTop = rimTop + PLATTER.slipmat;
  return (
    <>
      <group ref={platterRef}>
        {/* The platter: a metal disc, its rim printed with strobe dots. */}
        <mesh position={[0, rimTop / 2, 0]}>
          <cylinderGeometry args={[control.radius, control.radius, rimTop, ROUND_SEGMENTS * 2, 1, true]} />
          <meshStandardMaterial ref={edgeRef} color="#ffffff" map={strobe} {...FINISH_SURFACES.metal} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
        </mesh>
        <mesh position={[0, rimTop, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[look.recordRadius * 0.98, control.radius, ROUND_SEGMENTS * 2]} />
          <meshStandardMaterial color={rimColour} {...FINISH_SURFACES.metal} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY} />
        </mesh>
        {/* The slipmat, which turns with the platter under a held record. */}
        <mesh position={[0, rimTop + PLATTER.slipmat / 2, 0]}>
          <cylinderGeometry args={[look.recordRadius * 0.99, look.recordRadius * 0.99, PLATTER.slipmat, ROUND_SEGMENTS * 2]} />
          <meshStandardMaterial color={look.slipmatColor} {...FINISH_SURFACES.rubber} />
        </mesh>
      </group>
      {/* The record: turns with the playhead. */}
      <group ref={recordRef}>
        <mesh position={[0, matTop + PLATTER.record / 2, 0]}>
          <cylinderGeometry args={[look.recordRadius, look.recordRadius, PLATTER.record, ROUND_SEGMENTS * 2, 1, true]} />
          <meshStandardMaterial color={look.recordColor} {...FINISH_SURFACES.gloss} />
        </mesh>
        <mesh position={[0, matTop + PLATTER.record + 0.0001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[look.recordRadius, ROUND_SEGMENTS * 2]} />
          <meshStandardMaterial ref={topRef} map={grooves} roughness={0.28} metalness={0.1} envMap={envMap} envMapIntensity={GEAR_ENVIRONMENT_INTENSITY * 1.5} />
        </mesh>
      </group>
      {/* The spindle. */}
      <mesh position={[0, matTop + PLATTER.record + 0.006, 0]}>
        <cylinderGeometry args={[0.0036, 0.0036, 0.012, 20]} />
        <meshStandardMaterial color="#d9dbe0" {...FINISH_SURFACES.chrome} envMap={envMap} envMapIntensity={1} />
      </mesh>
    </>
  );
}

/** The height of a turntable's record surface above the panel, where the stylus rests. */
export const RECORD_SURFACE_HEIGHT = PLATTER.rim + PLATTER.slipmat + PLATTER.record;
