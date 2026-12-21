import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, Matrix4, Ray, Raycaster, Vector3, type Object3D, type WebGLRenderer, type XRTargetRaySpace } from 'three';
import { controlRegistry, type ControlHandle } from './controls/interaction.ts';
import { attachXrRenderer } from './xr.ts';

/** How far a controller's ray reaches when it points at nothing, in metres. */
const RAY_LENGTH = 1.5;

/** One VR controller: its pointing ray, the control under it, and the control it holds. */
interface Hand {
  controller: XRTargetRaySpace;
  ray: Line;
  /** Where the controller pointed on the last frame. */
  aim: Ray;
  pointing: ControlHandle | null;
  holding: ControlHandle | null;
}

/** What the controllers are doing, for the browser tests. */
export const xrHands: { current: { pointing: (string | null)[]; holding: (string | null)[] } } = { current: { pointing: [], holding: [] } };

/**
 * The WebXR Booth's controllers (#123). Each controller casts a ray; the
 * control it points at lights up as if hovered, and the trigger presses,
 * grabs or drags it through the control's ray input, the same code the mouse
 * uses. Buttons, faders, knobs and jogs have a ray input; the tonearm doesn't
 * yet. The rays only show while a headset session is running.
 */
export function XrControllers() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const raycaster = useMemo(() => new Raycaster(), []);
  // The hands are frame-loop state, so they live in a ref, built once the renderer is known (ADR-0005).
  const hands = useRef<Hand[]>([]);

  useEffect(() => attachXrRenderer(gl), [gl]);
  useEffect(() => {
    const built = buildHands(gl, scene);
    hands.current = built.hands;
    return () => {
      hands.current = [];
      built.dispose();
    };
  }, [gl, scene]);
  useFrame(() => aimHands(hands.current, gl.xr.isPresenting, scene, raycaster));

  return null;
}

/** Adds both controllers to the scene, each with its ray, and listens to their triggers. */
function buildHands(gl: WebGLRenderer, scene: Object3D): { hands: Hand[]; dispose: () => void } {
  const hands = [0, 1].map((index): Hand => {
    const controller = gl.xr.getController(index);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
    const ray = new Line(geometry, new LineBasicMaterial({ color: '#ff4f8b' }));
    ray.name = `xr-ray-${index}`;
    ray.scale.z = RAY_LENGTH;
    ray.visible = false;
    controller.add(ray);
    return { controller, ray, aim: new Ray(), pointing: null, holding: null };
  });
  const cleanups = hands.map((hand) => {
    scene.add(hand.controller);
    const onSelectStart = () => {
      const target = hand.pointing;
      if (target?.input?.press({ ray: hand.aim })) hand.holding = target;
    };
    const onSelectEnd = () => {
      hand.holding?.input?.release();
      hand.holding = null;
    };
    hand.controller.addEventListener('selectstart', onSelectStart);
    hand.controller.addEventListener('selectend', onSelectEnd);
    return () => {
      onSelectEnd();
      hand.controller.removeEventListener('selectstart', onSelectStart);
      hand.controller.removeEventListener('selectend', onSelectEnd);
      hand.controller.remove(hand.ray);
      hand.ray.geometry.dispose();
      scene.remove(hand.controller);
    };
  });
  return {
    hands,
    dispose: () => {
      for (const cleanup of cleanups) cleanup();
    },
  };
}

/** The part of the scene a control can be hit on: its whole named group (a jog's edge as well as its top). */
function hitTarget(handle: ControlHandle, scene: Object3D): Object3D {
  return scene.getObjectByName(handle.key) ?? handle.object;
}

/** The control a hit object belongs to, by the named group it sits in. */
function owner(object: Object3D | null, byObject: Map<Object3D, ControlHandle>): ControlHandle | null {
  for (let node = object; node; node = node.parent) {
    const handle = byObject.get(node);
    if (handle) return handle;
  }
  return null;
}

const rotation = new Matrix4();
const direction = new Vector3();

/**
 * Casts each controller's ray. A held control follows its ray wherever it
 * points; otherwise the ray finds the nearest control with a ray input,
 * which lights up as hovered, and stops there.
 */
function aimHands(hands: Hand[], presenting: boolean, scene: Object3D, raycaster: Raycaster): void {
  const handles = presenting ? [...controlRegistry.values()].filter((handle) => handle.input) : [];
  const byObject = new Map(handles.map((handle) => [hitTarget(handle, scene), handle]));
  const targets = [...byObject.keys()];
  const pointed = new Set<ControlHandle>();

  for (const hand of hands) {
    hand.ray.visible = presenting;
    if (!presenting) {
      hand.pointing = null;
      continue;
    }
    hand.controller.updateMatrixWorld();
    rotation.extractRotation(hand.controller.matrixWorld);
    hand.aim.origin.setFromMatrixPosition(hand.controller.matrixWorld);
    hand.aim.direction.copy(direction.set(0, 0, -1).applyMatrix4(rotation));
    if (hand.holding) {
      hand.holding.input?.drag({ ray: hand.aim });
      pointed.add(hand.holding);
      continue;
    }
    raycaster.ray.copy(hand.aim);
    const hit = raycaster.intersectObjects(targets, true)[0];
    hand.pointing = owner(hit?.object ?? null, byObject);
    hand.ray.scale.z = hit ? hit.distance : RAY_LENGTH;
    if (hand.pointing) pointed.add(hand.pointing);
  }

  if (presenting) for (const handle of handles) handle.state.hovered = pointed.has(handle);
  xrHands.current = { pointing: hands.map((hand) => hand.pointing?.key ?? null), holding: hands.map((hand) => hand.holding?.key ?? null) };
}
