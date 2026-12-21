import { beatsBetween, normaliseKey, type DeckId, type DeckSnapshot, type WaveformLevel } from '@dj-experience/audio-engine';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useRef } from 'react';
import { CanvasTexture, Plane, SRGBColorSpace, Vector3, type Mesh, type Ray } from 'three';
import type { IndicatorManifest } from '../gear/manifest.ts';
import { setTracks } from '../set-tracks.ts';
import {
  deckScreenModel,
  markedMoments,
  MOMENT_MARKS,
  OVERVIEW_AREA,
  overviewSeconds,
  SCREEN_PIXELS,
  screenAreaAt,
  scrubSeconds,
  WAVE_AREA,
  WAVEFORM_WINDOW_SECONDS,
  type DeckScreenModel,
  type MarkedMomentKind,
} from './deck-screen.ts';
import { claimPointer, setCursor, useGear } from './controls/interaction.ts';

export { WAVEFORM_WINDOW_SECONDS } from './deck-screen.ts';

/** What a Deck screen drew from Track analysis on its last frame. */
export interface ScreenDrawn {
  /** The scrolling waveform was drawn from the Track's waveform data. */
  waveform: boolean;
  /** The overview was drawn from the Track's waveform data. */
  overview: boolean;
  /** Beat Grid lines in the scrolling waveform, and how many of them are downbeats. */
  beats: number;
  downbeats: number;
  /** Drop markers in the scrolling waveform. */
  drops: number;
  /** Music Moment markers in the overview, by kind (#214). */
  moments: Record<MarkedMomentKind, number>;
}

/** What each Deck screen showed on its last frame, for the browser tests. */
export const screenModels = new Map<DeckId, DeckScreenModel & { drawn: ScreenDrawn }>();

const { width: WIDTH, height: HEIGHT } = SCREEN_PIXELS;
const HOT_CUE_COLOURS = ['#ff4f4f', '#ff9f1c', '#ffd166', '#7bd389', '#2ec4b6', '#4ea8ff', '#9b7bff', '#ff6fd8'];
const HOT_CUE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** A filled triangle with its tip at (x, y): `up` points up from below the tip, `down` hangs below it. Uses the current fill. */
function triangle(context: CanvasRenderingContext2D, x: number, y: number, size: number, direction: 'up' | 'down'): void {
  const base = direction === 'up' ? y : y + size;
  const tip = direction === 'up' ? y - size : y;
  context.beginPath();
  context.moveTo(x, tip);
  context.lineTo(x - size, base);
  context.lineTo(x + size, base);
  context.closePath();
  context.fill();
}

/** A Music Moment's mark, `size` across, hanging from (x, y) (#214). Uses the current fill. */
function momentMark(context: CanvasRenderingContext2D, shape: (typeof MOMENT_MARKS)[MarkedMomentKind]['shape'], x: number, y: number, size: number): void {
  const half = size / 2;
  context.beginPath();
  if (shape === 'falling') {
    // High on the left, falling to the right: the Track thinning down.
    context.moveTo(x - half, y);
    context.lineTo(x + half, y + size);
    context.lineTo(x - half, y + size);
  } else if (shape === 'rising') {
    // Low on the left, rising to the right: the energy building.
    context.moveTo(x + half, y);
    context.lineTo(x + half, y + size);
    context.lineTo(x - half, y + size);
  } else if (shape === 'diamond') {
    context.moveTo(x, y);
    context.lineTo(x + half, y + half);
    context.lineTo(x, y + size);
    context.lineTo(x - half, y + half);
  } else {
    context.arc(x, y + half, half, 0, Math.PI * 2);
  }
  context.closePath();
  context.fill();
}

const WAVE = WAVE_AREA;
/** Height of the screen housing's base, in metres. Deck assets build their housing to fit (`SCREEN_BASE` in the assets repo's `blender/deck.py`). */
const BASE = 0.012;
const OVERVIEW = OVERVIEW_AREA;

function drawLevel(context: CanvasRenderingContext2D, level: WaveformLevel, fromSeconds: number, secondsPerPixel: number, top: number, height: number): void {
  const middle = top + height / 2;
  for (let x = 0; x < WIDTH; x += 1) {
    const index = Math.floor((fromSeconds + x * secondsPerPixel) * level.pointsPerSecond);
    if (index < 0 || index >= level.peak.length) continue;
    const half = (level.peak[index]! / 255) * (height / 2);
    context.fillStyle = `rgb(${80 + (level.low[index]! * 175) / 255}, ${60 + (level.mid[index]! * 150) / 255}, ${120 + (level.high[index]! * 135) / 255})`;
    context.fillRect(x, middle - half, 1, Math.max(1, half * 2));
  }
}

function draw(context: CanvasRenderingContext2D, deck: DeckSnapshot, model: DeckScreenModel): ScreenDrawn {
  const drawn: ScreenDrawn = { waveform: false, overview: false, beats: 0, downbeats: 0, drops: 0, moments: { breakdown: 0, build: 0, 'lead-in': 0, 'bass-back': 0 } };
  context.fillStyle = '#07070b';
  context.fillRect(0, 0, WIDTH, HEIGHT);

  // Track and Key.
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#ecebf2';
  context.font = '600 28px system-ui, sans-serif';
  context.textAlign = 'left';
  context.fillText(model.title.length > 34 ? `${model.title.slice(0, 33)}…` : model.title, 20, 42, WIDTH - 200);
  context.textAlign = 'right';
  context.fillStyle = '#ffd166';
  context.fillText(`KEY ${model.key}`, WIDTH - 20, 42);

  // BPM, tempo and time.
  context.textAlign = 'left';
  context.fillStyle = '#ecebf2';
  context.font = '700 38px system-ui, sans-serif';
  context.fillText(model.bpm, 20, 92);
  context.font = '500 20px system-ui, sans-serif';
  context.fillStyle = '#9a98a8';
  context.fillText(`BPM   ${model.tempo}  ${model.range}`, 140, 90);
  context.textAlign = 'right';
  context.fillStyle = '#ecebf2';
  context.font = '600 28px system-ui, sans-serif';
  context.fillText(model.elapsed, WIDTH - 150, 92);
  context.fillStyle = '#ff9f1c';
  context.fillText(model.remaining, WIDTH - 20, 92);

  // The scrolling waveform, the playhead in the middle.
  const duration = deck.track?.durationSeconds ?? 0;
  const secondsPerPixel = (2 * WAVEFORM_WINDOW_SECONDS) / WIDTH;
  const from = deck.positionSeconds - WAVEFORM_WINDOW_SECONDS;
  const to = deck.positionSeconds + WAVEFORM_WINDOW_SECONDS;
  const xAt = (seconds: number) => (seconds - from) / secondsPerPixel;
  context.fillStyle = '#101018';
  context.fillRect(0, WAVE.top, WIDTH, WAVE.height);
  if (deck.loop && deck.loop.endSeconds !== null) {
    context.fillStyle = deck.loop.active ? 'rgba(255, 159, 28, 0.25)' : 'rgba(255, 159, 28, 0.1)';
    context.fillRect(xAt(deck.loop.startSeconds), WAVE.top, (deck.loop.endSeconds - deck.loop.startSeconds) / secondsPerPixel, WAVE.height);
  }
  if (deck.waveform) {
    drawLevel(context, deck.waveform.levels[0] ?? deck.waveform.overview, from, secondsPerPixel, WAVE.top, WAVE.height);
    drawn.waveform = true;
  } else if (deck.track) {
    context.fillStyle = '#6d6b7c';
    context.font = '500 20px system-ui, sans-serif';
    context.textAlign = 'center';
    context.fillText(deck.analysis === 'analysing' ? 'Analysing…' : 'No waveform', WIDTH / 2, WAVE.top + WAVE.height / 2 + 7);
  }
  // The Beat Grid overlay: every beat, with downbeats brighter.
  if (deck.beatGrid && deck.track) {
    for (const beat of beatsBetween(deck.beatGrid, Math.max(0, from), Math.min(duration, to))) {
      context.fillStyle = beat.downbeat ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.3)';
      context.fillRect(Math.round(xAt(beat.seconds)), WAVE.top, beat.downbeat ? 3 : 1, WAVE.height);
      drawn.beats += 1;
      if (beat.downbeat) drawn.downbeats += 1;
    }
  }
  // Markers differ by shape and label, not only colour (PRD §10): a Drop is a line with a
  // triangle at its foot, a Hot Cue a line with a tab bearing its letter.
  for (const drop of deck.drops) {
    if (drop < from || drop > to) continue;
    context.fillStyle = '#ff4f4f';
    context.fillRect(xAt(drop) - 1, WAVE.top, 3, WAVE.height);
    triangle(context, xAt(drop), WAVE.top + WAVE.height, 9, 'up');
    drawn.drops += 1;
  }
  deck.hotCues.forEach((seconds, index) => {
    if (seconds === null || seconds < from || seconds > to) return;
    const x = xAt(seconds);
    context.fillStyle = HOT_CUE_COLOURS[index] ?? '#ffffff';
    context.fillRect(x - 1, WAVE.top, 2, WAVE.height);
    context.fillRect(x - 1, WAVE.top, 20, 20);
    context.fillStyle = '#07070b';
    context.font = '700 16px system-ui, sans-serif';
    context.textAlign = 'center';
    context.fillText(HOT_CUE_LETTERS[index] ?? '?', x + 9, WAVE.top + 16);
  });
  context.fillStyle = '#ff4f8b';
  context.fillRect(WIDTH / 2 - 1, WAVE.top - 4, 3, WAVE.height + 8);

  // The overview: the whole Track, with the playhead and markers.
  context.fillStyle = '#101018';
  context.fillRect(0, OVERVIEW.top, WIDTH, OVERVIEW.height);
  if (duration > 0) {
    const overviewSecondsPerPixel = duration / WIDTH;
    if (deck.waveform) {
      drawLevel(context, deck.waveform.overview, 0, overviewSecondsPerPixel, OVERVIEW.top, OVERVIEW.height);
      drawn.overview = true;
    }
    const playhead = deck.positionSeconds / overviewSecondsPerPixel;
    context.fillStyle = 'rgba(7, 7, 11, 0.55)';
    context.fillRect(0, OVERVIEW.top, playhead, OVERVIEW.height);
    // Music Moments by kind, under the Drop markers (#214): a faint line with the kind's mark at its foot.
    for (const moment of markedMoments(deck.moments)) {
      const x = moment.seconds / overviewSecondsPerPixel;
      const mark = MOMENT_MARKS[moment.kind];
      context.fillStyle = mark.colour;
      context.globalAlpha = 0.5;
      context.fillRect(x - 0.5, OVERVIEW.top, 1, OVERVIEW.height);
      context.globalAlpha = 1;
      momentMark(context, mark.shape, x, OVERVIEW.top + OVERVIEW.height - 22, 12);
      drawn.moments[moment.kind] += 1;
    }
    for (const drop of deck.drops) {
      context.fillStyle = '#ff4f4f';
      context.fillRect(drop / overviewSecondsPerPixel - 1, OVERVIEW.top, 2, OVERVIEW.height);
      triangle(context, drop / overviewSecondsPerPixel, OVERVIEW.top, 6, 'down');
    }
    // The Cue Point: a triangle pointing up from the bottom edge.
    context.fillStyle = '#ff9f1c';
    triangle(context, deck.cueSeconds / overviewSecondsPerPixel, OVERVIEW.top + OVERVIEW.height, 9, 'up');
    context.fillStyle = '#ecebf2';
    context.fillRect(playhead - 1, OVERVIEW.top - 3, 3, OVERVIEW.height + 6);
  }

  // Status.
  context.textAlign = 'left';
  context.fillStyle = '#9a98a8';
  context.font = '600 20px system-ui, sans-serif';
  context.fillText(model.status.join('   '), 20, HEIGHT - 18);
  return drawn;
}

/** One canvas texture per Deck screen, kept for the app's lifetime and redrawn in place every frame. */
const screens = new Map<DeckId, { texture: CanvasTexture; context: CanvasRenderingContext2D | null }>();

function screenFor(deck: DeckId) {
  let screen = screens.get(deck);
  if (!screen) {
    const element = document.createElement('canvas');
    element.width = WIDTH;
    element.height = HEIGHT;
    const texture = new CanvasTexture(element);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    screen = { texture, context: element.getContext('2d') };
    screens.set(deck, screen);
  }
  return screen;
}

function redraw(deck: DeckId, snapshot: DeckSnapshot, model: DeckScreenModel): void {
  const screen = screenFor(deck);
  if (!screen.context) return;
  const drawn = draw(screen.context, snapshot, model);
  screen.texture.needsUpdate = true;
  screenModels.set(deck, { ...model, drawn });
}

const screenPlane = new Plane();
const screenNormal = new Vector3();
const screenHit = new Vector3();

/** Where a pointer ray meets the screen, in canvas pixels (x right, y down), or null if it runs parallel to it. */
function screenPixelAt(ray: Ray, screen: Mesh, width: number, depth: number): { x: number; y: number } | null {
  screen.updateWorldMatrix(true, false);
  screenNormal.set(0, 0, 1).transformDirection(screen.matrixWorld);
  screenPlane.setFromNormalAndCoplanarPoint(screenNormal, screen.getWorldPosition(screenHit));
  if (!ray.intersectPlane(screenPlane, screenHit)) return null;
  const local = screen.worldToLocal(screenHit);
  return { x: (local.x / width + 0.5) * WIDTH, y: (0.5 - local.y / depth) * HEIGHT };
}

/**
 * A Deck screen (PRD §3.2): the scrolling waveform with the Beat Grid overlay,
 * the overview, BPM, elapsed and remaining time and Key. Redrawn every frame
 * from the snapshot, without React state.
 *
 * The mouse moves the Track: press or drag on the overview to jump to that
 * point in the Track, or grab the scrolling waveform and drag it, left to move
 * on through the Track and right to go back.
 */
export function DeckScreen({ indicator }: { indicator: Extract<IndicatorManifest, { type: 'screen' }> }) {
  const gear = useGear();
  const deck = gear.slot as DeckId;
  const texture = screenFor(deck).texture;
  const screen = useRef<Mesh>(null);
  /** The scrub in hand: on the overview, or the waveform grabbed at a point with the playhead where it was. */
  const scrub = useRef<{ pointer: number; area: 'overview' } | { pointer: number; area: 'waveform'; fromX: number; fromSeconds: number } | null>(null);

  useFrame(() => {
    const snapshot = gear.engine.getSnapshot().decks[deck];
    // The Set's Track list has the player's changes; before the Track reaches it, the tag's Key.
    const entry = snapshot.track ? setTracks.get(snapshot.track.fileName) : null;
    const model = deckScreenModel(snapshot, gear.ui.beatJumpSize(deck), entry ? entry.key : normaliseKey(snapshot.track?.tags?.key));
    redraw(deck, snapshot, model);
  });

  const [width, depth] = indicator.size;
  const tilt = ((indicator.tiltDegrees ?? 0) * Math.PI) / 180;
  const rise = Math.sin(tilt) * (depth / 2);
  const reach = Math.cos(tilt) * (depth / 2);

  const seek = (seconds: number) => gear.engine.send({ type: 'deck.seek', deck, seconds });
  const pixelAt = (ray: Ray) => (screen.current ? screenPixelAt(ray, screen.current, width, depth) : null);
  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0 || scrub.current) return;
    const snapshot = gear.engine.getSnapshot().decks[deck];
    const duration = snapshot.track?.durationSeconds ?? 0;
    const at = pixelAt(event.ray);
    const area = at ? screenAreaAt(at.x, at.y) : null;
    if (!at || !area || duration <= 0) return;
    event.stopPropagation();
    claimPointer(event);
    (event.target as unknown as Element).setPointerCapture(event.pointerId);
    if (area === 'overview') {
      scrub.current = { pointer: event.pointerId, area };
      seek(overviewSeconds(at.x, duration));
    } else {
      scrub.current = { pointer: event.pointerId, area, fromX: at.x, fromSeconds: snapshot.positionSeconds };
    }
    setCursor(`${deck}/screen`, 'grabbing');
  };
  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    const held = scrub.current;
    if (held?.pointer !== event.pointerId) {
      const at = pixelAt(event.ray);
      setCursor(`${deck}/screen`, at && screenAreaAt(at.x, at.y) ? 'grab' : null);
      return;
    }
    const at = pixelAt(event.ray);
    const duration = gear.engine.getSnapshot().decks[deck].track?.durationSeconds ?? 0;
    if (!at || duration <= 0) return;
    seek(held.area === 'overview' ? overviewSeconds(at.x, duration) : scrubSeconds(held.fromSeconds, held.fromX, at.x, duration));
  };
  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (scrub.current?.pointer !== event.pointerId) return;
    scrub.current = null;
    (event.target as unknown as Element).releasePointerCapture?.(event.pointerId);
    setCursor(`${deck}/screen`, null);
  };
  return (
    <group position={[indicator.at[0], 0, indicator.at[1]]}>
      {/* The housing: a base, and a back that raises the screen's far edge so it tilts towards the player. A 3D asset has its own. */}
      {gear.asset ? null : (
        <>
          <mesh position={[0, BASE / 2, 0]}>
            <boxGeometry args={[width + 0.012, BASE, depth + 0.01]} />
            <meshStandardMaterial color="#111016" roughness={0.6} />
          </mesh>
          <mesh position={[0, (2 * rise + BASE) / 2, -reach - 0.004]}>
            <boxGeometry args={[width + 0.012, 2 * rise + BASE, 0.008]} />
            <meshStandardMaterial color="#111016" roughness={0.6} />
          </mesh>
        </>
      )}
      {/* Its centre sits `rise` above the base, so its near edge rests on the base and its far edge on the back. */}
      <mesh
        ref={screen}
        position={[0, rise + BASE + 0.0005, 0]}
        rotation={[-Math.PI / 2 + tilt, 0, 0]}
        name={`${gear.slot}/screen`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerOut={() => {
          if (!scrub.current) setCursor(`${deck}/screen`, null);
        }}
      >
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
