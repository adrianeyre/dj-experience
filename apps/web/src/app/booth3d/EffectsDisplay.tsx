import type { EffectBeats, EffectTarget, MixerSnapshot } from '@dj-experience/audio-engine';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { IndicatorManifest } from '../gear/manifest.ts';
import { useGear } from './controls/interaction.ts';

const WIDTH = 384;
const HEIGHT = 160;

const BEAT_LABELS: Record<EffectBeats, string> = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4', 1: '1', 2: '2', 4: '4', 8: '8', 16: '16' };
const TARGET_LABELS: Record<EffectTarget, string> = { left: 'CH 1', right: 'CH 2', master: 'MASTER' };

/** What the effects display shows, as text, so the browser tests can read it. */
export interface EffectsDisplayModel {
  effect: string;
  beats: string;
  target: string;
  level: string;
  on: boolean;
}

export function effectsDisplayModel(effects: MixerSnapshot['effects']): EffectsDisplayModel {
  return {
    effect: effects.type.toUpperCase(),
    beats: `${BEAT_LABELS[effects.beats]} BEAT`,
    target: TARGET_LABELS[effects.target],
    level: `${Math.round(effects.level * 100)}%`,
    on: effects.on,
  };
}

/** What the effects display showed on its last frame, for the browser tests. */
export const effectsDisplayView: { current: EffectsDisplayModel | null } = { current: null };

function draw(context: CanvasRenderingContext2D, model: EffectsDisplayModel): void {
  context.fillStyle = '#06070a';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.fillStyle = model.on ? '#7ee0ff' : '#5e6b78';
  context.font = '800 44px system-ui, sans-serif';
  context.fillText(model.effect, 18, 44);
  context.textAlign = 'right';
  context.fillStyle = '#ecebf2';
  context.font = '700 34px system-ui, sans-serif';
  context.fillText(model.beats, WIDTH - 18, 46);
  context.textAlign = 'left';
  context.font = '600 26px system-ui, sans-serif';
  context.fillStyle = '#9aa4b0';
  context.fillText(model.target, 18, 112);
  context.textAlign = 'right';
  context.fillText(`LEVEL ${model.level}`, WIDTH - 18, 112);
  if (model.on) {
    context.fillStyle = '#7ee0ff';
    context.fillRect(0, HEIGHT - 8, WIDTH, 8);
  }
}

interface Display {
  context: CanvasRenderingContext2D | null;
  texture: CanvasTexture;
  /** What was last drawn, so an unchanged display isn't redrawn. */
  signature: string;
}

function createDisplay(): Display {
  const element = document.createElement('canvas');
  element.width = WIDTH;
  element.height = HEIGHT;
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  return { context: element.getContext('2d'), texture, signature: '' };
}

function redraw(display: Display, model: EffectsDisplayModel): void {
  effectsDisplayView.current = model;
  const signature = JSON.stringify(model);
  if (signature === display.signature || !display.context) return;
  display.signature = signature;
  draw(display.context, model);
  display.texture.needsUpdate = true;
}

/** The effects section's display: the effect, its beats, where it goes and its level. */
export function EffectsDisplay({ indicator }: { indicator: Extract<IndicatorManifest, { type: 'effects' }> }) {
  const gear = useGear();
  const display = useMemo(() => createDisplay(), []);
  useEffect(() => () => display.texture.dispose(), [display]);

  useFrame(() => redraw(display, effectsDisplayModel(gear.engine.getSnapshot().mixer.effects)));

  const [width, depth] = indicator.size;
  return (
    <group position={[indicator.at[0], 0.0008, indicator.at[1]]} name={`${gear.slot}/${indicator.id}`}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial map={display.texture} toneMapped={false} />
      </mesh>
    </group>
  );
}
