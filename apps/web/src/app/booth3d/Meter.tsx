import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, type MeshBasicMaterial } from 'three';
import type { IndicatorManifest } from '../gear/manifest.ts';
import { useGear } from './controls/interaction.ts';

const LEDS = 12;
/** dBFS at the bottom LED; the top one is 0 dBFS. */
const FLOOR_DB = -48;

/** How many LEDs a peak level lights, from 0 to `LEDS`. */
export function litLeds(level: number, leds = LEDS): number {
  if (!(level > 0)) return 0;
  const db = 20 * Math.log10(level);
  return Math.max(0, Math.min(leds, Math.ceil(((db - FLOOR_DB) / -FLOOR_DB) * leds)));
}

/** A level meter: a column of LEDs lit from the snapshot's meter reading. */
export function Meter({ indicator }: { indicator: Extract<IndicatorManifest, { type: 'meter' }> }) {
  const gear = useGear();
  const materials = useRef<(MeshBasicMaterial | null)[]>([]);
  const [width, depth] = indicator.size;
  const leds = useMemo(
    () =>
      Array.from({ length: LEDS }, (_, index) => ({
        z: depth / 2 - (index + 0.5) * (depth / LEDS),
        on: new Color(index >= LEDS - 2 ? '#ff4f4f' : index >= LEDS - 4 ? '#ffd166' : '#7bd389'),
      })),
    [depth],
  );
  const off = useMemo(() => new Color('#1e1d25'), []);

  useFrame(() => {
    const lit = litLeds(gear.engine.getSnapshot().mixer.levels[indicator.source]);
    materials.current.forEach((material, index) => material?.color.copy(index < lit ? leds[index]!.on : off));
  });

  return (
    <group position={[indicator.at[0], 0.0006, indicator.at[1]]} name={`${gear.slot}/${indicator.id}`}>
      {leds.map((led, index) => (
        <mesh key={index} position={[0, 0, led.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width, (depth / LEDS) * 0.7]} />
          <meshBasicMaterial
            ref={(material) => {
              materials.current[index] = material;
            }}
            color={off}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}
