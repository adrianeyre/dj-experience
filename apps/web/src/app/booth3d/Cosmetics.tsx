import { wornCosmetics, type Cosmetic, type CosmeticLook } from '@dj-experience/game';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Color, DoubleSide, Matrix4, Quaternion, Euler, Vector3, type InstancedMesh, type Mesh } from 'three';
import { game } from '../game.ts';
import { useProgress } from '../progress/progress.ts';
import { useSettings } from '../settings/settings.ts';
import type { CrowdArea } from './crowd-pose.ts';

/** What Cosmetics are drawn, for the browser tests. */
export interface CosmeticsView {
  /** The ids of the Cosmetics worn and drawn. */
  worn: string[];
  /** Confetti bursts thrown so far, one per landed Drop. */
  confettiBursts: number;
}

export const cosmeticsView: { current: CosmeticsView } = { current: { worn: [], confettiBursts: 0 } };

/** The Booth's table (part of the Venue): its width, and where its front edge is. */
const TABLE_WIDTH = 1.3;
const TABLE_FRONT_Z = -0.366;

function BoothTrim({ colour, tableHeight }: { colour: string; tableHeight: number }) {
  return (
    <mesh name="cosmetic:boothTrim" position={[0, tableHeight - 0.015, TABLE_FRONT_Z - 0.004]}>
      <boxGeometry args={[TABLE_WIDTH, 0.022, 0.01]} />
      <meshBasicMaterial color={colour} toneMapped={false} />
    </mesh>
  );
}

const TAPE_STRIPES = 13;

function BoothTape({ colours, tableHeight }: { colours: readonly [string, string]; tableHeight: number }) {
  const width = TABLE_WIDTH / TAPE_STRIPES;
  return (
    <group name="cosmetic:boothTape" position={[0, tableHeight - 0.06, TABLE_FRONT_Z - 0.004]}>
      {Array.from({ length: TAPE_STRIPES }, (_, stripe) => (
        <mesh key={stripe} position={[-TABLE_WIDTH / 2 + width * (stripe + 0.5), 0, 0]}>
          <boxGeometry args={[width, 0.07, 0.006]} />
          <meshStandardMaterial color={stripe % 2 === 0 ? colours[0] : colours[1]} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** Headphones hung over the front corner of the table, where they're in view and out of the way of the gear. */
function Headphones({ colour, tableHeight }: { colour: string; tableHeight: number }) {
  return (
    <group name="cosmetic:headphones" position={[TABLE_WIDTH / 2 - 0.08, tableHeight + 0.01, TABLE_FRONT_Z + 0.02]} rotation={[0, 0, 0]}>
      {/* The headband over the edge, the cups either side of it. */}
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.07, 0.009, 8, 24, Math.PI]} />
        <meshStandardMaterial color={colour} metalness={0.85} roughness={0.25} />
      </mesh>
      {[0.07, -0.07].map((z) => (
        <mesh key={z} position={[0, -0.005, z]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.035, 0.035, 0.025, 20]} />
          <meshStandardMaterial color={colour} metalness={0.85} roughness={0.3} />
        </mesh>
      ))}
    </group>
  );
}

/** A mirror ball turning over the Booth, its facets catching the room's light. */
function MirrorBall({ colour = '#d8dce8' }: { colour?: string | undefined }) {
  const ball = useRef<Mesh>(null);
  useFrame((_, delta) => {
    if (ball.current) ball.current.rotation.y += delta * 0.6;
  });
  return (
    <group name="cosmetic:mirrorBall" position={[0, 3.05, -1.7]}>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.006, 0.006, 0.5, 6]} />
        <meshStandardMaterial color="#888" />
      </mesh>
      <mesh ref={ball}>
        <sphereGeometry args={[0.22, 18, 12]} />
        <meshStandardMaterial color={colour} metalness={1} roughness={0.12} flatShading />
      </mesh>
    </group>
  );
}

const CONFETTI_PIECES = 260;
const CONFETTI_SECONDS = 4.5;

/** Confetti thrown up over the crowd every time a Drop lands, falling and turning as it comes down. */
function Confetti({ colours, area, floor }: { colours: readonly string[]; area: CrowdArea; floor: number }) {
  const mesh = useRef<InstancedMesh>(null);
  const burst = useRef<number | null>(null);
  const clock = useRef(0);
  const pieces = useMemo(() => {
    // A fixed scatter, so every burst looks the same and nothing random runs per frame.
    let seed = 20_271_231;
    const next = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    return Array.from({ length: CONFETTI_PIECES }, () => ({
      x: (next() * 2 - 1) * area.halfWidth,
      z: area.front + (area.back - area.front) * next(),
      height: 2.6 + next() * 1.6,
      fall: 0.6 + next() * 0.6,
      drift: (next() * 2 - 1) * 0.4,
      spin: 2 + next() * 6,
      phase: next() * Math.PI * 2,
      colour: colours[Math.floor(next() * colours.length)] ?? '#ffffff',
    }));
  }, [area, colours]);

  useLayoutEffect(() => {
    const instances = mesh.current;
    if (!instances) return;
    const colour = new Color();
    pieces.forEach((piece, index) => instances.setColorAt(index, colour.set(piece.colour)));
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
  }, [pieces]);

  useEffect(
    () =>
      game.onEvent((event) => {
        if (event.type !== 'DropLanded') return;
        burst.current = clock.current;
        cosmeticsView.current = { ...cosmeticsView.current, confettiBursts: cosmeticsView.current.confettiBursts + 1 };
      }),
    [],
  );

  const matrix = useMemo(() => new Matrix4(), []);
  const position = useMemo(() => new Vector3(), []);
  const rotation = useMemo(() => new Quaternion(), []);
  const euler = useMemo(() => new Euler(), []);
  const scale = useMemo(() => new Vector3(1, 1, 1), []);

  useFrame((_, delta) => {
    clock.current += delta;
    const instances = mesh.current;
    if (!instances) return;
    const since = burst.current === null ? null : clock.current - burst.current;
    const showing = since !== null && since < CONFETTI_SECONDS;
    instances.visible = showing;
    if (!showing) return;
    pieces.forEach((piece, index) => {
      const fallen = Math.min(piece.height, since * piece.fall);
      position.set(piece.x + Math.sin(since * 1.5 + piece.phase) * piece.drift, floor + piece.height - fallen, piece.z);
      euler.set(since * piece.spin + piece.phase, since * piece.spin * 0.7, piece.phase);
      matrix.compose(position, rotation.setFromEuler(euler), scale);
      instances.setMatrixAt(index, matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} name="cosmetic:confetti" args={[undefined, undefined, CONFETTI_PIECES]} visible={false} frustumCulled={false}>
      <planeGeometry args={[0.05, 0.03]} />
      <meshBasicMaterial side={DoubleSide} toneMapped={false} />
    </instancedMesh>
  );
}

function CosmeticLookMesh({ look, tableHeight, area, floor }: { look: CosmeticLook; tableHeight: number; area: CrowdArea; floor: number }) {
  switch (look.kind) {
    case 'boothTrim':
      return <BoothTrim colour={look.colour} tableHeight={tableHeight} />;
    case 'boothTape':
      return <BoothTape colours={look.colours} tableHeight={tableHeight} />;
    case 'headphones':
      return <Headphones colour={look.colour} tableHeight={tableHeight} />;
    case 'mirrorBall':
      return <MirrorBall colour={look.colour} />;
    case 'confetti':
      return <Confetti colours={look.colours} area={area} floor={floor} />;
  }
}

/**
 * The Cosmetics the player wears (#120), drawn on the Booth or in the Venue:
 * only unlocked ones, one per slot, as the settings and progress say. They
 * change how things look, never how the game plays.
 */
export function Cosmetics({ tableHeight, area, floor }: { tableHeight: number; area: CrowdArea; floor: number }) {
  const { cosmetics } = useSettings();
  const progress = useProgress();
  const worn: Cosmetic[] = useMemo(() => wornCosmetics(cosmetics, progress), [cosmetics, progress]);
  useEffect(() => {
    cosmeticsView.current = { ...cosmeticsView.current, worn: worn.map((cosmetic) => cosmetic.id) };
  }, [worn]);
  return (
    <>
      {worn.map((cosmetic) => (
        <CosmeticLookMesh key={cosmetic.id} look={cosmetic.look} tableHeight={tableHeight} area={area} floor={floor} />
      ))}
    </>
  );
}
