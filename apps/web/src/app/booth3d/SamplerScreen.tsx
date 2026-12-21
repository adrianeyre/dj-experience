import type { SamplerId, SamplerUnitSnapshot } from '@dj-experience/audio-engine';
import { useFrame } from '@react-three/fiber';
import { useEffect } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { slotSampler } from '../gear/booth-layout.ts';
import type { IndicatorManifest } from '../gear/manifest.ts';
import { useGear } from './controls/interaction.ts';
import { samplerScreenModel, type SamplerScreenModel } from './sampler-screen.ts';

/** The housing's base, as a Deck screen's. */
const BASE = 0.012;

/** What each Sampler Model's screen showed on its last frame, by unit, for the browser tests. */
export const samplerScreenModels = new Map<SamplerId, SamplerScreenModel>();

// The screen's glass is about 2.6 wide to 1 deep.
const WIDTH = 840;
const HEIGHT = 320;
const GRID = { left: 150, top: 86, right: WIDTH - 14, bottom: HEIGHT - 10 };

function draw(context: CanvasRenderingContext2D, model: SamplerScreenModel): void {
  context.fillStyle = '#07070b';
  context.fillRect(0, 0, WIDTH, HEIGHT);

  // Kit, tempo and sync source.
  context.textBaseline = 'alphabetic';
  context.font = '700 30px system-ui, sans-serif';
  context.textAlign = 'left';
  context.fillStyle = '#b98cff';
  context.fillText(model.kit.toUpperCase(), 14, 38);
  context.textAlign = 'center';
  context.fillStyle = '#ecebf2';
  context.fillText(model.tempo, WIDTH / 2, 38);
  context.textAlign = 'right';
  context.font = '600 22px system-ui, sans-serif';
  context.fillStyle = '#6ee7a8';
  context.fillText(`SYNC ${model.sync}`, WIDTH - 14, 36, 300);

  // Transport, level and the pad the step buttons edit.
  context.font = '600 18px system-ui, sans-serif';
  context.textAlign = 'left';
  context.fillStyle = model.transport === 'PLAYING' ? '#6ee7a8' : '#9a98a8';
  context.fillText(model.transport, 14, 70);
  context.fillStyle = '#9a98a8';
  context.fillText(`LEVEL ${model.level}`, 120, 70);
  // The on-board effect (lit while on) and a Pad Roll in progress.
  context.fillStyle = model.effect.on ? '#ff9f43' : '#5f5d6c';
  context.fillText(`FX ${model.effect.text}`, 250, 70, 210);
  if (model.roll) {
    context.fillStyle = '#b98cff';
    context.fillText(model.roll, 470, 70, 150);
  }
  context.textAlign = 'right';
  context.fillStyle = '#ff9f43';
  context.fillText(model.selected.toUpperCase(), WIDTH - 14, 70, 200);

  // The pattern grid: a row per pad, named, and a column per step, the playing step marked.
  const rows = Math.max(1, model.pads.length);
  const rowHeight = (GRID.bottom - GRID.top) / rows;
  const columns = Math.max(1, model.pads[0]?.steps.length ?? 16);
  const columnWidth = (GRID.right - GRID.left) / columns;
  if (model.playingStep !== null) {
    context.fillStyle = 'rgba(110, 231, 168, 0.22)';
    context.fillRect(GRID.left + model.playingStep * columnWidth, GRID.top, columnWidth, GRID.bottom - GRID.top);
  }
  context.font = `500 ${Math.floor(rowHeight * 0.85)}px system-ui, sans-serif`;
  model.pads.forEach((pad, row) => {
    const y = GRID.top + row * rowHeight;
    if (pad.selected) {
      context.fillStyle = 'rgba(255, 159, 67, 0.16)';
      context.fillRect(0, y, WIDTH, rowHeight);
    }
    context.textAlign = 'left';
    // An own sample's name is shown in the accent, so the player can tell it from a kit sound.
    context.fillStyle = pad.selected ? '#ff9f43' : pad.own ? '#e0c8ff' : '#c9c7d6';
    context.fillText(`${row + 1} ${pad.name}`, 14, y + rowHeight * 0.82, GRID.left - 22);
    pad.steps.forEach((on, step) => {
      const x = GRID.left + step * columnWidth;
      // Every beat's first step is a little brighter, to count along.
      context.fillStyle = on ? (pad.selected ? '#ff9f43' : '#b98cff') : step % 4 === 0 ? '#24222e' : '#17161f';
      context.fillRect(x + 1.5, y + 1.5, columnWidth - 3, rowHeight - 3);
    });
  });
}

/** One canvas texture per unit, kept for the app's lifetime and redrawn in place every frame. */
const screens = new Map<SamplerId, { texture: CanvasTexture; context: CanvasRenderingContext2D | null }>();

function screenFor(sampler: SamplerId) {
  let screen = screens.get(sampler);
  if (!screen) {
    const element = document.createElement('canvas');
    element.width = WIDTH;
    element.height = HEIGHT;
    const texture = new CanvasTexture(element);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    screen = { texture, context: element.getContext('2d') };
    screens.set(sampler, screen);
  }
  return screen;
}

function redraw(sampler: SamplerId, unit: SamplerUnitSnapshot, selectedPad: number): void {
  const screen = screenFor(sampler);
  const model = samplerScreenModel(unit, selectedPad);
  samplerScreenModels.set(sampler, model);
  if (!screen.context) return;
  draw(screen.context, model);
  screen.texture.needsUpdate = true;
}

/**
 * A Sampler Model's screen (#176, ADR-0056), like a Deck screen: the kit, the
 * pad names, the pattern grid with the playing step, the tempo and the sync
 * source, redrawn every frame from the snapshot without React state. The
 * tilted glass sits in its housing, placed from the manifest.
 */
export function SamplerScreen({ indicator }: { indicator: Extract<IndicatorManifest, { type: 'screen' }> }) {
  const gear = useGear();
  const sampler = slotSampler(gear.slot) ?? 'left';
  const texture = screenFor(sampler).texture;

  // A sampler taken out of the Booth shows nothing.
  useEffect(() => () => void samplerScreenModels.delete(sampler), [sampler]);
  useFrame(() => {
    redraw(sampler, gear.engine.getSnapshot().sampler.units[sampler], gear.ui.selectedPad(sampler));
  });

  const [width, depth] = indicator.size;
  const tilt = ((indicator.tiltDegrees ?? 0) * Math.PI) / 180;
  const rise = Math.sin(tilt) * (depth / 2);
  const reach = Math.cos(tilt) * (depth / 2);
  return (
    <group position={[indicator.at[0], 0, indicator.at[1]]}>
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
      <mesh position={[0, rise + BASE + 0.0005, 0]} rotation={[-Math.PI / 2 + tilt, 0, 0]} name={`${gear.slot}/screen`}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
