import { findRandomEvent } from '@dj-experience/game';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { DoubleSide, type Group, type Mesh } from 'three';
import { game } from '../game.ts';
import type { BoothGear } from '../gear/booth.ts';
import { GEAR_DEPTH } from '../gear/booth-layout.ts';

/** What the Random Events draw in the Booth, for the browser tests. */
export interface RandomEventView {
  /** The spilled drink on the Mixer, and which Channel's side it's on. */
  spill: 'left' | 'right' | null;
  invader: boolean;
}

export const randomEventView: { current: RandomEventView } = { current: { spill: null, invader: false } };

/** Where the stage invader dances: on the stage just in front of the Booth, to the right, where the player can see them. */
const INVADER_AT: [number, number, number] = [0.9, 0, -0.62];
const SKIN = '#c68863';

/**
 * The Random Events in the 3D Booth (#118): a drink spilled on the Mixer
 * (a puddle on the Channel it hit, and the cup on its side) and a stage
 * invader dancing beside the Booth. A power cut takes the lights and the
 * sound instead (`random-events/power.ts`). They read the game in the frame
 * loop, so nothing re-renders.
 */
export function RandomEventProps({ gear, tableHeight }: { gear: BoothGear; tableHeight: number }) {
  const spill = useRef<Group>(null);
  const invader = useRef<Group>(null);
  const leftArm = useRef<Mesh>(null);
  const rightArm = useRef<Mesh>(null);
  const [, mixerHeight, mixerDepth] = gear.mixer.body.size;
  const mixerTop = tableHeight + mixerHeight;
  const channelX = gear.mixer.body.size[0] * 0.22;

  useFrame(({ clock }) => {
    const set = game.getSet().phase === 'playing';
    const event = set ? (game.getSnapshot()?.randomEvent ?? null) : null;
    const spilled = event && findRandomEvent(event.id)?.hitsChannel ? (event.deck ?? 'left') : null;
    if (spill.current) {
      spill.current.visible = spilled !== null;
      spill.current.position.x = spilled === 'right' ? channelX : -channelX;
    }
    const dancing = event?.id === 'stageInvader';
    if (invader.current) {
      invader.current.visible = dancing;
      if (dancing) {
        // A bounce on every beat or so and arms in the air: they're having a great time.
        const t = clock.elapsedTime;
        invader.current.position.y = INVADER_AT[1] + Math.abs(Math.sin(t * Math.PI * 2)) * 0.12;
        invader.current.rotation.y = Math.PI + Math.sin(t * 1.3) * 0.5;
        if (leftArm.current) leftArm.current.rotation.z = 2.6 + Math.sin(t * Math.PI * 4) * 0.35;
        if (rightArm.current) rightArm.current.rotation.z = -2.6 - Math.sin(t * Math.PI * 4 + 1) * 0.35;
      }
    }
    randomEventView.current = { spill: spilled, invader: dancing };
  });

  return (
    <>
      <group ref={spill} name="random-event:spill" position={[0, mixerTop + 0.002, GEAR_DEPTH]} visible={false}>
        <mesh scale={[0.09, 1, 0.13]} position={[0, 0, mixerDepth * 0.08]}>
          <cylinderGeometry args={[1, 1, 0.003, 24]} />
          <meshStandardMaterial color="#c97a2a" transparent opacity={0.72} roughness={0.05} metalness={0.2} />
        </mesh>
        {/* The cup, on its side, where it fell. */}
        <mesh position={[0.02, 0.03, -mixerDepth * 0.32]} rotation={[0, 0.5, Math.PI / 2]}>
          <cylinderGeometry args={[0.03, 0.024, 0.1, 16, 1, true]} />
          <meshStandardMaterial color="#e33b3b" roughness={0.6} side={DoubleSide} />
        </mesh>
      </group>
      <group ref={invader} name="random-event:invader" position={INVADER_AT} visible={false}>
        <mesh position={[0, 0.62, 0]}>
          <capsuleGeometry args={[0.17, 0.9, 4, 10]} />
          <meshStandardMaterial color="#3a6ee8" roughness={0.8} />
        </mesh>
        <mesh position={[0, 1.38, 0]}>
          <sphereGeometry args={[0.12, 14, 10]} />
          <meshStandardMaterial color={SKIN} roughness={0.7} />
        </mesh>
        <mesh ref={leftArm} position={[-0.22, 1.12, 0]} rotation={[0, 0, 2.6]}>
          <capsuleGeometry args={[0.045, 0.42, 4, 8]} />
          <meshStandardMaterial color={SKIN} roughness={0.7} />
        </mesh>
        <mesh ref={rightArm} position={[0.22, 1.12, 0]} rotation={[0, 0, -2.6]}>
          <capsuleGeometry args={[0.045, 0.42, 4, 8]} />
          <meshStandardMaterial color={SKIN} roughness={0.7} />
        </mesh>
      </group>
    </>
  );
}
