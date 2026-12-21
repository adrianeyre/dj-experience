/**
 * What the shared 3D controls have in common: hover and grab states, the
 * cursor, highlight colours, and a registry of mounted controls that the
 * browser tests (and the FPS overlay) can read. Everything here is plain
 * mutable data read in the frame loop, never React state (ADR-0005).
 */
import type { Engine } from '@dj-experience/audio-engine';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { Color, Plane, Vector3, type Camera, type Object3D, type Ray } from 'three';
import type { GearAsset } from '../../assets/load.ts';
import type { BehaviourContext } from '../../gear/behaviours.ts';
import type { BoothUi } from '../../gear/booth-ui.ts';
import { slotDeck, slotSampler, type GearSlot } from '../../gear/booth-layout.ts';
import type { GearManifest, MeshRef } from '../../gear/manifest.ts';

/** Where a model sits in the Booth: a Deck slot, the Mixer or a sampler slot. */
export type Slot = GearSlot;

export interface InteractionState {
  hovered: boolean;
  grabbed: boolean;
  /** For the jog: the part under the pointer or in the hand. */
  zone: 'top' | 'edge' | null;
}

export interface ControlHandle {
  /** `<slot>/<control id>`, for example `left/play` or `mixer/left.fader`. */
  key: string;
  type: 'knob' | 'fader' | 'button' | 'jog' | 'tonearm' | 'strip';
  label: string;
  /** The part the player grabs, for screen positions. */
  object: Object3D;
  state: InteractionState;
  /** The value the control shows, read from the engine snapshot. */
  value(): number | boolean;
  /** Grabbing the control with a ray rather than a pointer event, for WebXR controllers (#123). Controls without it can't be used in a headset yet. */
  input?: ControlInput;
}

/** A ray that grabs a control: a WebXR controller's pointing ray. */
export interface RayInput {
  ray: Ray;
}

/** Press, drag and let go of a control with a ray (#123). `press` returns false if the ray missed the part that can be grabbed. */
export interface ControlInput {
  press(input: RayInput): boolean;
  drag(input: RayInput): void;
  release(): void;
}

/** A stable `ControlInput` that always calls the latest render's functions, for a control's registry entry. */
export function useControlInput(input: ControlInput): ControlInput {
  const latest = useRef(input);
  useLayoutEffect(() => {
    latest.current = input;
  });
  return useMemo(() => ({ press: (ray) => latest.current.press(ray), drag: (ray) => latest.current.drag(ray), release: () => latest.current.release() }), []);
}

const claimed = new WeakSet<Event>();

/**
 * Marks a pointer press as taken by a control, so the touch look (#122)
 * leaves it alone: a finger on a fader moves the fader, not the view.
 */
export function claimPointer(event: ThreeEvent<PointerEvent>): void {
  claimed.add(event.nativeEvent);
}

/** Marks a mouse wheel turn as taken by a control, so it turns the knob, not the camera's zoom. */
export function claimWheel(event: ThreeEvent<WheelEvent>): void {
  claimed.add(event.nativeEvent);
}

/** Whether a control took this pointer press or wheel turn. */
export function isClaimed(event: Event): boolean {
  return claimed.has(event);
}

export const controlRegistry = new Map<string, ControlHandle>();

/** The Booth's shared context for every control in a model. */
export interface GearContextValue {
  engine: Engine;
  ui: BoothUi;
  model: GearManifest;
  slot: Slot;
  /** The model's top panel, whose local space is `[x, 0, z]` in manifest coordinates. */
  panel: { current: Object3D | null };
  /** The model's loaded 3D asset, or `null` while it is drawn from primitives. */
  asset: GearAsset | null;
}

export const GearContext = createContext<GearContextValue | null>(null);

export function useGear(): GearContextValue {
  const gear = useContext(GearContext);
  if (!gear) throw new Error('A gear control must sit inside a gear model');
  return gear;
}

export function behaviourContext(gear: GearContextValue, params: Record<string, string | number> = {}): BehaviourContext {
  return { engine: gear.engine, ui: gear.ui, model: gear.model, deck: slotDeck(gear.slot), sampler: slotSampler(gear.slot), params };
}

/** Registers a mounted control under its key for as long as it is mounted. `build` reads refs, which are set by the time effects run. */
export function useRegisterControl(key: string, build: () => ControlHandle | null): void {
  const latest = useRef(build);
  useLayoutEffect(() => {
    latest.current = build;
  });
  useEffect(() => {
    const control = latest.current();
    if (!control) return;
    controlRegistry.set(key, control);
    return () => {
      if (controlRegistry.get(key) === control) controlRegistry.delete(key);
    };
  }, [key]);
}

let cursorOwner: string | null = null;

/** Shows what the pointer will do: `grab`, `grabbing`, `pointer` or the default. */
export function setCursor(owner: string, cursor: string | null): void {
  if (cursor === null) {
    if (cursorOwner !== owner) return;
    cursorOwner = null;
    document.body.style.cursor = '';
    return;
  }
  cursorOwner = owner;
  document.body.style.cursor = cursor;
}

export const COLOURS = {
  hover: new Color('#4b4766'),
  grab: new Color('#ff4f8b'),
  /** The jog's edge, so nudging reads differently from scratching. */
  edge: new Color('#4ea8ff'),
  off: new Color('#000000'),
};

const scratch = new Color();

/** The emissive colour for a control: lit by its state, then grabbed, then hovered. */
export function emissiveFor(state: InteractionState, lit: Color | null, out: Color): Color {
  out.copy(COLOURS.off);
  if (lit) out.copy(lit).multiplyScalar(0.9);
  if (state.grabbed) return out.add(scratch.copy(COLOURS.grab).multiplyScalar(0.45));
  if (state.hovered) return out.add(scratch.copy(COLOURS.hover).multiplyScalar(0.6));
  return out;
}

/** The height of a control's mesh above the panel. */
export function meshHeight(mesh: MeshRef): number {
  return mesh.primitive === 'box' || mesh.primitive === 'roundedBox' ? mesh.size[1] : mesh.height;
}

export function meshColour(mesh: MeshRef, fallback = '#3a3946'): string {
  return mesh.color ?? fallback;
}

const plane = new Plane();
const normal = new Vector3();
const origin = new Vector3();

/**
 * Where a pointer ray meets the panel's plane, in the panel's local space
 * (x right, z towards the player). Null if the ray runs parallel to it.
 */
export function pointOnPanel(ray: Ray, panel: Object3D, out: Vector3): Vector3 | null {
  panel.updateWorldMatrix(true, false);
  normal.set(0, 1, 0).transformDirection(panel.matrixWorld);
  panel.getWorldPosition(origin);
  plane.setFromNormalAndCoplanarPoint(normal, origin);
  if (!ray.intersectPlane(plane, out)) return null;
  return panel.worldToLocal(out);
}

/** A world position in CSS pixels on the canvas, for tests. */
export function toScreen(world: Vector3, camera: Camera, canvas: HTMLCanvasElement): { x: number; y: number } {
  const projected = world.clone().project(camera);
  const rect = canvas.getBoundingClientRect();
  return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
}
