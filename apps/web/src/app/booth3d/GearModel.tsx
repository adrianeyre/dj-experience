import type { Engine } from '@dj-experience/audio-engine';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CanvasTexture, SRGBColorSpace, type Group } from 'three';
import { reportDrawn, reportMissingNodes } from '../assets/load.ts';
import { BODY_NODE, assetNodes } from '../assets/nodes.ts';
import { useGearAsset } from '../assets/use-gear-asset.ts';
import type { BoothUi } from '../gear/booth-ui.ts';
import type { ControlManifest, GearManifest, IndicatorManifest, PartManifest } from '../gear/manifest.ts';
import { Button } from './controls/Button.tsx';
import { Fader } from './controls/Fader.tsx';
import { GearContext, type GearContextValue, type Slot } from './controls/interaction.ts';
import { JogPlatter } from './controls/JogPlatter.tsx';
import { Knob } from './controls/Knob.tsx';
import { Strip } from './controls/Strip.tsx';
import { Tonearm } from './controls/Tonearm.tsx';
import { DeckScreen } from './DeckScreen.tsx';
import { EffectsDisplay } from './EffectsDisplay.tsx';
import { Meter } from './Meter.tsx';
import { SamplerScreen } from './SamplerScreen.tsx';
import { drawPanel } from './panel-texture.ts';
import { boxGeometry, gearEnvironment, partGeometry, partMaterial, roundedBoxGeometry } from './parts.ts';

interface Props {
  model: GearManifest;
  slot: Slot;
  engine: Engine;
  ui: BoothUi;
  position: [number, number, number];
}

function Control({ control }: { control: ControlManifest }) {
  switch (control.type) {
    case 'knob':
      return <Knob control={control} />;
    case 'fader':
      return <Fader control={control} />;
    case 'button':
      return <Button control={control} />;
    case 'tonearm':
      return <Tonearm control={control} />;
    case 'strip':
      return <Strip control={control} />;
    default:
      return <JogPlatter control={control} />;
  }
}

function Indicator({ indicator, kind }: { indicator: IndicatorManifest; kind: GearManifest['kind'] }) {
  switch (indicator.type) {
    case 'screen':
      return kind === 'sampler' ? <SamplerScreen indicator={indicator} /> : <DeckScreen indicator={indicator} />;
    case 'effects':
      return <EffectsDisplay indicator={indicator} />;
    default:
      return <Meter indicator={indicator} />;
  }
}

const DEGREES = Math.PI / 180;

/** A decorative part of the body, sharing its geometry and material with every part like it. */
function Part({ part }: { part: PartManifest }) {
  const gl = useThree((state) => state.gl);
  const geometry = useMemo(() => partGeometry(part), [part]);
  const material = useMemo(() => partMaterial(part.color, part.finish, part.glow, gearEnvironment(gl)), [part.color, part.finish, part.glow, gl]);
  const [rx, ry, rz] = part.rotationDegrees ?? [0, 0, 0];
  return <mesh name={`part:${part.id}`} geometry={geometry} material={material} position={part.at} rotation={[rx * DEGREES, ry * DEGREES, rz * DEGREES]} />;
}

/**
 * One piece of gear, built entirely from its manifest (ADR-0011): the body
 * with its bevelled edges and finish, its decorative parts, the printed top
 * panel with its original branding (ADR-0023), and the shared control and
 * indicator components. A model with a 3D asset (ADR-0047) draws the asset's
 * body, with its parts, and its control nodes once it loads (ADR-0048); until
 * then, or without one, it is drawn from its parametric parts (ADR-0045).
 */
export function GearModel({ model, slot, engine, ui, position }: Props) {
  const panel = useRef<Group>(null);
  const gl = useThree((state) => state.gl);
  const [width, height, depth] = model.body.size;
  const asset = useGearAsset(model.asset);
  const assetBody = useMemo(() => asset?.node(BODY_NODE)?.clone(true) ?? null, [asset]);
  // Only when the body is there too: an asset without one isn't drawn at all.
  const drawn = assetBody ? asset : null;
  const gear = useMemo<GearContextValue>(() => ({ engine, ui, model, slot, panel, asset: drawn }), [engine, ui, model, slot, drawn]);
  // The printed panel sits inside the bevel, so the rounded edges show round it; the texture is cropped to match.
  const inset = model.body.bevel ?? 0;
  const texture = useMemo(() => {
    const result = new CanvasTexture(drawPanel(model, { printOnly: drawn !== null }));
    result.colorSpace = SRGBColorSpace;
    result.anisotropy = 8;
    const [w, , d] = model.body.size;
    const bevel = model.body.bevel ?? 0;
    result.repeat.set((w - bevel * 2) / w, (d - bevel * 2) / d);
    result.offset.set(bevel / w, bevel / d);
    return result;
  }, [model, drawn]);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => reportDrawn(slot, drawn ? drawn.id : null), [slot, drawn]);
  useEffect(() => {
    if (!asset || !model.asset) return;
    const needed = assetBody ? assetNodes(model) : [BODY_NODE];
    reportMissingNodes(model.asset, needed.filter((name) => !asset.node(name)));
  }, [asset, assetBody, model]);
  const body = useMemo(
    () => (model.body.bevel ? roundedBoxGeometry(model.body.size, model.body.bevel) : boxGeometry(model.body.size)),
    [model.body.size, model.body.bevel],
  );
  const bodyMaterial = useMemo(() => partMaterial(model.body.color, model.body.finish ?? 'matte', false, gearEnvironment(gl)), [model.body.color, model.body.finish, gl]);

  return (
    <GearContext.Provider value={gear}>
      <group position={position} name={`gear:${slot}`} userData={{ asset: drawn ? drawn.id : null }}>
        {assetBody ? (
          <primitive object={assetBody} />
        ) : (
          <mesh position={[0, height / 2, 0]} geometry={body} material={bodyMaterial} castShadow receiveShadow />
        )}
        <group ref={panel} position={[0, height, 0]}>
          <mesh position={[0, 0.0002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[width - inset * 2, depth - inset * 2]} />
            {drawn ? (
              // The print, laid over the asset's own panel.
              <meshStandardMaterial map={texture} roughness={0.62} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
            ) : (
              <meshStandardMaterial map={texture} roughness={0.62} metalness={0.15} envMap={gearEnvironment(gl)} envMapIntensity={0.25} />
            )}
          </mesh>
          {/* An asset's body has its parts modelled in. */}
          {drawn ? null : model.body.parts?.map((part) => <Part key={part.id} part={part} />)}
          {model.controls.map((control) => (
            <Control key={control.id} control={control} />
          ))}
          {model.indicators.map((indicator) => (
            <Indicator key={indicator.id} indicator={indicator} kind={model.kind} />
          ))}
        </group>
      </group>
    </GearContext.Provider>
  );
}
