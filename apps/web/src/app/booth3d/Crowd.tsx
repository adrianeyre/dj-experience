import { beatPosition, type MusicMomentKind } from '@dj-experience/audio-engine';
import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  Euler,
  InstancedBufferAttribute,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type InstancedMesh,
} from 'three';
import { engine } from '../engine.ts';
import { game } from '../game.ts';
import { DEFAULT_CROWD_BEHAVIOUR, type CrowdBehaviour, type UvClothing } from '../venue/config.ts';
import {
  AGE_GROUPS,
  ALWAYS_DRAWN_SHARE,
  approach,
  CROWD_AREA,
  CrowdSafeguard,
  crowdLayout,
  crowdSurfers,
  danceLevels,
  floorShare,
  isOnFloor,
  isTurnedAway,
  personPose,
  personRole,
  sidePlace,
  surferPlace,
  type CrowdArea,
  type CrowdFeel,
} from './crowd-pose.ts';
import { isFrowning, isSmiling, mannequinFace } from './crowd-face.ts';
import { momentLag, momentPose, momentRoom, personMoment, type MomentSource } from './crowd-moments.ts';
import { cheerLevel, updateLeadMoment } from './lead-moment.ts';
import { crowdSkinTone, visitSkinRoll } from './skin-tone.ts';
import { faceFeatures } from './crowd-features.ts';
import { FaceClock, mannequinFaceMaterial } from './mannequin-face.ts';
import type { DanceStyle } from './crowd-style.ts';
import { isGlowing, mannequinUvMaterial, UvUniform, wardrobe, wardrobeGlow, type ClothesGlow } from './uv-glow.ts';

/** The dance floor, below the raised Booth. */
export const DANCE_FLOOR_HEIGHT = -0.9;

/** The crowd's palettes: the Club's clothes, and everyone's hair. Skin tones are drawn afresh each visit (skin-tone.ts). */
export const CLOTHES = ['#2b2f3a', '#3a2440', '#1f3b3a', '#4a3324', '#262626', '#5b5f6e', '#7a2e3b', '#2e4a7a', '#6b5b2e', '#d8d4cc'];
export const HAIR = ['#14110f', '#2a1c14', '#4a3020', '#7a5a35', '#b89a6a', '#3b3b3b'];
/** Older guests' hair. */
export const GREY_HAIR = ['#b9b6b0', '#d8d5cf', '#8f8b85', '#efece6'];

/** How fast the crowd's mood eases towards the simulation's, per second. */
const ENERGY_EASE = 30;
const BOO_EASE = 3;
const UNEASY_EASE = 2;
/** How fast people turn around, in radians per second. */
const TURN_RATE = 3;
/** How fast people walk on to or off the dance floor, and on to or off the crowd's hands: the share of the way a second. */
const FLOOR_RATE = 0.5;
const SURF_RATE = 0.6;
/** A guest shouting a Request walks up to the Booth over about a second and a half, shouts, then goes back. */
const SHOUT_WALK_RATE = 0.7;
const SHOUT_SECONDS = 5;

/** What the crowd is doing, for the browser tests: a summary of the poses on screen. */
export interface CrowdView {
  /** Which crowd is drawn: the Mannequin Crowd, or the people from the crowd's assets (ADR-0054). `null` with nobody in the room. */
  crowd: 'mannequins' | 'people' | null;
  /** People drawn, after the FPS safeguard. */
  people: number;
  /** Everyone on the dance floor. */
  total: number;
  /** The share of them the Graphics Preset draws, before the FPS safeguard thins the crowd further. */
  density: number;
  /** The share of those the crowd's FPS safeguard leaves drawn: `people` is `total × density × safeguard`, rounded. */
  safeguard: number;
  /** People drawn at the near and far levels of detail (ADR-0054); the Mannequin Crowd has one level, counted as neither. */
  near: number;
  far: number;
  /** The draw calls the crowd takes a frame, before the shadows'. */
  drawCalls: number;
  /** People facing away from the Booth (turned away in Dead Air), not those facing a friend. */
  facingAway: number;
  /** People turned to face a friend, in pairs or small groups, at middling Crowd Energy (the crowd from the assets only, #161). */
  pairedUp: number;
  /** People looking aside, and murmuring among themselves, while a Clash makes the crowd uneasy (the Mannequin Crowd only looks aside). */
  lookingAside: number;
  murmuring: number;
  /** People walking on to or off the dance floor, or to the Booth and back (the crowd from the assets only). */
  walking: number;
  /** People with their hands above their heads. */
  handsUp: number;
  /** People smiling, glad to be there, and frowning: booing, turned away or put off by a Clash. */
  smiling: number;
  frowning: number;
  /** People with their arms out in front, booing. */
  booing: number;
  /** People jumping in time. */
  jumping: number;
  /** People nodding along. */
  nodding: number;
  /** People swaying in the groove. */
  swaying: number;
  /** People holding up a phone, and a lighter. */
  phones: number;
  lighters: number;
  /** People being passed over the crowd. */
  surfing: number;
  /** People dancing on the floor, and standing at the side of it. */
  onFloor: number;
  offFloor: number;
  /** Children and older guests drawn. */
  children: number;
  older: number;
  /** Glowing headphones drawn, one pair a head. */
  headphones: number;
  /** The blacklight's level the crowd is lit by, after the flash limiter: above 0, the Venue's lights are in their UV state (#165). */
  uv: number;
  /** People drawn whose clothes glow under the blacklight now, and of them at the near and far levels of detail. */
  glowing: number;
  glowingNear: number;
  glowingFar: number;
  /** A guest at the front of the crowd shouting a Request. */
  shouting: boolean;
  /** People dancing their loops' half-time and double-time versions, for a very fast or very slow Track (ADR-0054). */
  halfTime: number;
  doubleTime: number;
  /**
   * The beat the crowd from the assets dances to, this frame: its Dance Clock and the Lead Deck's Beat Grid position, in
   * beats (`lead` is null with nothing playing on it), and the tempo. `null` for the Mannequin Crowd.
   */
  beat: { crowd: number; lead: number | null; bpm: number } | null;
  /** The Music Moment the crowd is reacting to, after the Mixer gates the Lead Deck's timeline (ADR-0060), and where it came from. */
  moment: { kind: MusicMomentKind; source: MomentSource } | null;
  /** People reacting to the Music Moment, and of them those clapping overhead in a Build and crouched to spring before a Drop. */
  reacting: number;
  clapping: number;
  crouching: number;
  /** People cheering with their hands up as the game cheers or roars. */
  cheering: number;
  /**
   * The Dance Style the crowd from the assets is moving into, from the Lead Deck's Genre (#164); `null` for the Mannequin
   * Crowd, which has one style.
   */
  danceStyle: DanceStyle | null;
  /** People drawn by the Dance Style of the clip with the most weight in their crossfade: idle sway and reactions count as `club`. */
  styles: Record<DanceStyle, number>;
  /** The loops people drawn are dancing: the clip with the most weight in each crossfade, by the loop it times (its `of`), sorted. */
  clips: string[];
}

const EMPTY_VIEW: CrowdView = {
  crowd: null,
  people: 0,
  total: 0,
  density: 1,
  safeguard: 1,
  near: 0,
  far: 0,
  drawCalls: 0,
  facingAway: 0,
  pairedUp: 0,
  lookingAside: 0,
  murmuring: 0,
  walking: 0,
  handsUp: 0,
  smiling: 0,
  frowning: 0,
  booing: 0,
  jumping: 0,
  nodding: 0,
  swaying: 0,
  phones: 0,
  lighters: 0,
  surfing: 0,
  onFloor: 0,
  offFloor: 0,
  children: 0,
  older: 0,
  headphones: 0,
  uv: 0,
  glowing: 0,
  glowingNear: 0,
  glowingFar: 0,
  shouting: false,
  halfTime: 0,
  doubleTime: 0,
  beat: null,
  moment: null,
  reacting: 0,
  clapping: 0,
  crouching: 0,
  cheering: 0,
  danceStyle: null,
  styles: { club: 0, skank: 0, footwork: 0, stomp: 0, conga: 0 },
  clips: [],
};

export const emptyCrowdView = (): CrowdView => ({ ...EMPTY_VIEW, styles: { ...EMPTY_VIEW.styles }, clips: [] });

export const crowdView: { current: CrowdView } = { current: emptyCrowdView() };

/**
 * Empties the view as a crowd goes, unless the crowd swapped in has already
 * drawn a frame: React can run the old crowd's cleanup after that frame.
 */
export function clearCrowdView(crowd: NonNullable<CrowdView['crowd']>): void {
  if (crowdView.current.crowd === crowd) crowdView.current = emptyCrowdView();
}

/**
 * Beats into the Lead Deck's Track, or a steady 120 BPM pulse when nothing
 * leads. The fraction is how far through the beat the music is.
 */
export function leadBeats(seconds: number): number {
  const lead = game.getSnapshot()?.leadDeck;
  const deck = lead ? engine.getSnapshot().decks[lead] : null;
  if (deck?.beatGrid && deck.playing) return beatPosition(deck.beatGrid, deck.positionSeconds);
  return seconds * 2;
}

/** The time through the Lead Deck's beat, 0 to 1, or a steady 120 BPM pulse when nothing leads. */
export function leadBeat(seconds: number): number {
  const beats = leadBeats(seconds);
  return beats - Math.floor(beats);
}

export interface CrowdProps {
  /** Where the Venue's crowd stands, and the height of its dance floor. */
  area?: CrowdArea;
  floor?: number;
  /** What people wear. */
  clothes?: readonly string[];
  /** Clothes that glow under the Venue's blacklight, with any fluorescent colours worn besides `clothes` (#165). */
  uvClothing?: UvClothing | null;
  /** How this Venue's crowd moves and what it holds up (PRD §6.4). */
  behaviour?: CrowdBehaviour;
  /** Requests are shouted here: a guest walks up to the Booth to shout one (PRD §7.1, the wedding). */
  shoutedRequests?: boolean;
  /** The share of the crowd the Graphics Preset draws, before the FPS safeguard thins it further. */
  density?: number;
  /** The high preset's shadows: the crowd casts them onto the dance floor. */
  shadows?: boolean;
}

/**
 * The Mannequin Crowd (PRD §6.3, §6.4): a few hundred people on the dance
 * floor facing the Booth, drawn as instanced meshes (bodies, heads, faces and
 * two arms each), so the whole crowd costs a handful of draw calls. Their
 * poses come from the game snapshot every frame. The Venue says where they
 * stand, what they wear and how they move: who jumps, sways, holds up phones
 * and lighters, surfs the crowd or sits out until the right tune, and
 * whether they wear glowing headphones, and whose clothes glow under its
 * blacklight. The Graphics Preset says how many are drawn.
 */
export function Crowd({
  area = CROWD_AREA,
  floor = DANCE_FLOOR_HEIGHT,
  clothes: venueClothes = CLOTHES,
  uvClothing = null,
  behaviour = DEFAULT_CROWD_BEHAVIOUR,
  shoutedRequests = false,
  density = 1,
  shadows = false,
}: CrowdProps) {
  const people = useMemo(() => crowdLayout(area), [area]);
  const roles = useMemo(() => people.map((person) => personRole(person, behaviour)), [people, behaviour]);
  // What people wear here, and how it glows under the blacklight (#165): a body is the top, its arms the sleeves.
  const clothes = useMemo(() => wardrobe(venueClothes, uvClothing), [venueClothes, uvClothing]);
  const clothesGlow = useMemo(() => {
    const glows = wardrobeGlow(clothes, uvClothing);
    return people.map((person): ClothesGlow => {
      const top = glows[person.clothes % clothes.length]!;
      return [top, top, 0];
    });
  }, [people, clothes, uvClothing]);
  const uv = useMemo(() => new UvUniform(), []);
  const clothMaterials = useMemo(() => ({ body: mannequinUvMaterial(new MeshLambertMaterial(), uv), arm: mannequinUvMaterial(new MeshLambertMaterial(), uv) }), [uv]);
  useLayoutEffect(() => () => Object.values(clothMaterials).forEach((material) => material.dispose()), [clothMaterials]);
  const bodies = useRef<InstancedMesh>(null);
  const heads = useRef<InstancedMesh>(null);
  const faces = useRef<InstancedMesh>(null);
  const arms = useRef<InstancedMesh>(null);
  const phones = useRef<InstancedMesh>(null);
  const flames = useRef<InstancedMesh>(null);
  const headphones = useRef<InstancedMesh>(null);
  const feel = useRef<CrowdFeel>({ energy: DEFAULT_GAME_PARAMS.energy.start, boo: 0, uneasy: 0 });
  const yaws = useMemo(() => new Float32Array(people.length), [people]);
  // 0 on the floor, 1 at the side; 0 on their feet, 1 on the crowd's hands.
  const offFloor = useMemo(() => new Float32Array(people.length), [people]);
  const surfing = useMemo(() => new Float32Array(people.length), [people]);
  // The first frame places everyone where they belong, rather than walking them there.
  const settled = useRef(false);
  const surferOrder = useMemo(() => new Set(crowdSurfers(people, behaviour.crowdSurfers, 1)), [people, behaviour.crowdSurfers]);
  const safeguard = useMemo(() => new CrowdSafeguard(), []);
  // Who holds what: instance slots for phones and lighters.
  const propSlots = useMemo(() => {
    const phone: number[] = [];
    const lighter: number[] = [];
    roles.forEach((role, index) => {
      if (role.prop === 'phone') phone.push(index);
      if (role.prop === 'lighter') lighter.push(index);
    });
    return { phone, lighter };
  }, [roles]);
  // Where each prop holder's right hand is, and how high it's held, filled in each frame.
  const hands = useMemo(() => ({ matrix: people.map(() => new Matrix4()), holdUp: new Float32Array(people.length) }), [people]);
  const shout = useRef<{ index: number; startedAt: number | null; walk: number }>({ index: -1, startedAt: null, walk: 0 });

  // A Venue with no crowd in the room (a Stream) shows none.
  useEffect(() => () => clearCrowdView('mannequins'), []);

  // A shouted Request brings a guest from the crowd up to the Booth.
  useEffect(() => {
    if (!shoutedRequests) return;
    return game.onEvent((event) => {
      if (event.type !== 'RequestMade') return;
      // Someone always drawn, however thin the crowd.
      const eligible = Math.max(1, Math.floor(people.length * ALWAYS_DRAWN_SHARE));
      const index = Math.min(eligible - 1, Math.floor(Math.abs(event.seed) * eligible));
      shout.current = { index, startedAt: null, walk: shout.current.index === index ? shout.current.walk : 0 };
    });
  }, [shoutedRequests, people]);

  const geometry = useMemo(() => {
    const arm = new BoxGeometry(0.08, 0.56, 0.08);
    // Arms hang from the shoulder.
    arm.translate(0, -0.28, 0);
    const phone = new BoxGeometry(0.075, 0.14, 0.012);
    const flame = new ConeGeometry(0.022, 0.08, 6);
    flame.translate(0, 0.04, 0);
    const cup = new SphereGeometry(0.05, 8, 6);
    cup.scale(0.55, 1, 1);
    return {
      // Low-poly: a few hundred people must stay cheap, even on software WebGL.
      body: new CapsuleGeometry(0.16, 0.6, 2, 8),
      head: new SphereGeometry(0.115, 8, 6),
      // Fine enough that the features drawn on it (mannequin-face.ts) sit on a rounded face.
      face: new SphereGeometry(0.1, 14, 10),
      arm,
      phone,
      flame,
      cup,
    };
  }, []);
  useLayoutEffect(() => () => Object.values(geometry).forEach((part) => part.dispose()), [geometry]);

  // Faces: the clock their blinks keep, their material, and each face's expression and own features (mannequin-face.ts).
  const faceLook = useMemo(() => {
    const clock = new FaceClock();
    return { clock, material: mannequinFaceMaterial(clock) };
  }, []);
  useLayoutEffect(() => () => faceLook.material.dispose(), [faceLook]);
  const faceMood = useRef<InstancedBufferAttribute | null>(null);
  useLayoutEffect(() => {
    const mood = new InstancedBufferAttribute(new Float32Array(people.length * 3), 3);
    faceMood.current = mood;
    const features = new Float32Array(people.length * 3);
    people.forEach((_, index) => {
      const { iris, seed, brows } = faceFeatures(index, visitSkinRoll(index));
      features.set([iris, seed, brows], index * 3);
    });
    geometry.face.setAttribute('faceFeatures', new InstancedBufferAttribute(features, 3));
    geometry.face.setAttribute('faceMood', mood);
  }, [geometry, people]);

  // Colours once: clothes (sleeves a shade darker), hair and skin, and how the clothes glow under the blacklight.
  useLayoutEffect(() => {
    const color = new Color();
    const bodyGlow = new Float32Array(people.length);
    const armGlow = new Float32Array(people.length * 2);
    clothesGlow.forEach(([top], index) => {
      bodyGlow[index] = top;
      armGlow[index * 2] = top;
      armGlow[index * 2 + 1] = top;
    });
    bodies.current?.geometry.setAttribute('uvGlow', new InstancedBufferAttribute(bodyGlow, 1));
    arms.current?.geometry.setAttribute('uvGlow', new InstancedBufferAttribute(armGlow, 1));
    people.forEach((person, index) => {
      bodies.current?.setColorAt(index, color.set(clothes[person.clothes % clothes.length]!));
      arms.current?.setColorAt(index * 2, color.multiplyScalar(0.8));
      arms.current?.setColorAt(index * 2 + 1, color);
      const hair = roles[index]!.age === 'older' ? GREY_HAIR : HAIR;
      heads.current?.setColorAt(index, color.set(hair[person.hair % hair.length]!));
      faces.current?.setColorAt(index, color.set(crowdSkinTone(index)));
    });
    for (const mesh of [bodies, heads, faces, arms]) if (mesh.current?.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [people, clothes, roles, clothesGlow]);

  const scratch = useMemo(
    () => ({
      root: new Matrix4(),
      part: new Matrix4(),
      local: new Matrix4(),
      head: new Matrix4(),
      arm: new Matrix4(),
      hidden: new Matrix4().makeScale(0, 0, 0),
      quaternion: new Quaternion(),
      euler: new Euler(),
      position: new Vector3(),
      scale: new Vector3(),
      colour: new Color(),
      headphoneColours: (behaviour.headphones?.colours ?? []).map((hex) => new Color(hex)),
    }),
    [behaviour.headphones],
  );

  useFrame((state, delta) => {
    const { root, part, local, head, arm, hidden, quaternion, euler, position, scale, colour, headphoneColours } = scratch;
    const snapshot = game.getSnapshot();
    const params = DEFAULT_GAME_PARAMS.crowd;
    const dt = Math.min(delta, 0.1);
    const current = feel.current;
    if (snapshot) {
      current.energy = approach(current.energy, snapshot.crowdEnergy, ENERGY_EASE, dt);
      current.boo = approach(current.boo, snapshot.crowd.booing ? 1 : 0, BOO_EASE, dt);
      current.uneasy = approach(current.uneasy, snapshot.crowd.uneasy ? 1 : 0, UNEASY_EASE, dt);
    }
    const seconds = state.clock.elapsedTime;
    const uvLevel = uv.update();
    const beats = leadBeats(seconds);
    const beat = beats - Math.floor(beats);
    const levels = danceLevels(current.energy, params);
    const share = floorShare(behaviour, snapshot?.genreFit.favoured ?? false);
    // The Lead Deck's Music Moment, and the game's cheer, which comes first (ADR-0060).
    const moment = updateLeadMoment();
    const cheer = cheerLevel();
    const surfLive = levels.jump >= 0.8 && current.boo < 0.5;
    // The shouting guest: walks up, shouts for a few seconds, walks back.
    const shouter = shout.current;
    if (shouter.index >= 0) {
      if (shouter.startedAt === null) shouter.startedAt = seconds;
      const shouting = seconds - shouter.startedAt < SHOUT_SECONDS;
      shouter.walk = approach(shouter.walk, shouting ? 1 : 0, SHOUT_WALK_RATE, dt);
      if (!shouting && shouter.walk === 0) shout.current = { index: -1, startedAt: null, walk: 0 };
    }
    // The FPS safeguard: draw only the first `shown` people when frames are slow.
    if (safeguard.frame(delta)) console.info(`Crowd thinned to ${safeguard.density * 100}% to keep the frame rate up`);
    const presetDensity = Math.min(1, Math.max(0, density));
    const shown = Math.round(people.length * presetDensity * safeguard.density);
    for (const mesh of [bodies, heads, faces]) if (mesh.current) mesh.current.count = shown;
    faceLook.clock.set(seconds);
    if (arms.current) arms.current.count = shown * 2;
    if (headphones.current) headphones.current.count = shown * 2;
    // Bodies, heads, faces (with their features drawn on) and arms, and the phones, lighters and headphones this Venue's crowd holds up or wears.
    const drawCalls = 4 + (propSlots.phone.length > 0 ? 1 : 0) + (propSlots.lighter.length > 0 ? 1 : 0) + (behaviour.headphones ? 1 : 0);
    const view: CrowdView = { ...EMPTY_VIEW, crowd: 'mannequins', people: shown, total: people.length, density: presetDensity, safeguard: safeguard.density, drawCalls, uv: uvLevel, shouting: shout.current.index >= 0 && shout.current.index < shown && shout.current.walk > 0.9, moment: moment.current ? { kind: moment.current.kind, source: moment.current.source } : null };

    // Builds a matrix from a position, Euler angles (radians) and a uniform or per-axis scale.
    const compose = (target: Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx) =>
      target.compose(position.set(x, y, z), quaternion.setFromEuler(euler.set(rx, ry, rz, 'YXZ')), scale.set(sx, sy, sz));

    hands.holdUp.fill(0);
    people.forEach((person, index) => {
      if (index >= shown) return;
      const role = roles[index]!;
      const isShouter = index === shout.current.index;
      const walk = isShouter ? shout.current.walk : 0;
      const away = snapshot && !isShouter ? isTurnedAway(person, snapshot.crowd.turnedAway, snapshot.crowd.turnAwaySeed) : false;
      yaws[index] = approach(yaws[index]!, away ? Math.PI : 0, TURN_RATE, dt);
      const floorTarget = isOnFloor(person, share) || isShouter ? 0 : 1;
      offFloor[index] = settled.current ? approach(offFloor[index]!, floorTarget, FLOOR_RATE, dt) : floorTarget;
      surfing[index] = approach(surfing[index]!, surfLive && surferOrder.has(index) && !isShouter ? 1 : 0, SURF_RATE, dt);
      const pose = personPose(person, current, beat, seconds, params, away, { behaviour, beats, offFloor: Math.max(offFloor[index]!, surfing[index]!) });
      // A Music Moment blends over the dance, where the game's reactions leave room for it.
      const lookingAside = current.uneasy > 0 && person.keen < 0.45 && !away ? current.uneasy : 0;
      const keenCheer = person.keen > 0.25 && !away ? cheer * (1 - current.boo) : 0;
      const room = momentRoom({ boo: current.boo, away: Math.min(1, yaws[index]! / Math.PI), uneasy: lookingAside, cheer: keenCheer, offFloor: Math.max(offFloor[index]!, surfing[index]!, walk) });
      const jumper = person.keen > 0.2 && behaviour.jump * AGE_GROUPS[role.age].energy >= 0.5;
      const weights = room > 0 && (moment.current || moment.next || moment.switched) ? personMoment(person, moment, { energy: current.energy, behaviour, role, jumper }) : [];
      const reaction = weights.length > 0 ? momentPose(weights, beats - momentLag(person), role.prop !== null) : null;
      const mix = reaction ? reaction.weight * room : 0;
      if (reaction && mix > 0) {
        const blend = (from: number, to: number) => from + (to - from) * mix;
        pose.lift = blend(pose.lift, reaction.lift);
        pose.lean = blend(pose.lean, reaction.lean);
        pose.sway = blend(pose.sway, reaction.sway);
        pose.armRaise = blend(pose.armRaise, reaction.armRaise);
        pose.jumping = blend(pose.jumping, reaction.jumping);
        pose.swaying = blend(pose.swaying, reaction.swaying);
        pose.holdUp = blend(pose.holdUp, reaction.holdUp);
        if (mix > 0.5) view.reacting += 1;
        if (mix * reaction.clapping > 0.5) view.clapping += 1;
        if (mix * reaction.crouching > 0.5) view.crouching += 1;
      }
      // The game's cheer: the keenest throw their hands up for a moment.
      if (keenCheer > 0) pose.armRaise = Math.max(pose.armRaise, keenCheer);
      if (keenCheer > 0.5) view.cheering += 1;
      const s = person.height * AGE_GROUPS[role.age].scale;

      // Where they stand: their place on the floor, at the side, on the crowd's hands, or at the front shouting.
      let x = person.x;
      let z = person.z;
      let y = floor + pose.lift;
      let lean = pose.lean;
      const side = offFloor[index]!;
      if (side > 0) {
        const place = sidePlace(person, area);
        x += (place.x - x) * side;
        z += (place.z - z) * side;
      }
      const surf = surfing[index]!;
      if (surf > 0) {
        const place = surferPlace(person, area, seconds);
        x += (place.x - x) * surf;
        z += (place.z - z) * surf;
        y += place.lift * surf;
        // Lying back on the crowd's hands, feet towards the Booth.
        lean += (-Math.PI / 2 - lean) * surf;
      }
      if (walk > 0) {
        x += (Math.max(-1.6, Math.min(1.6, person.x * 0.3)) - x) * walk;
        z += (area.front + 0.35 - z) * walk;
      }

      // The person's feet, turned and leaning; every part hangs off this.
      compose(root, x, y, z, lean, yaws[index]!, pose.sway, 1);
      bodies.current?.setMatrixAt(index, part.multiplyMatrices(root, compose(local, 0, 0.46 * s, 0, 0, 0, 0, s)));
      head.multiplyMatrices(root, compose(local, 0, 1.06 * s, 0, pose.headNod, pose.headTurn, 0, s));
      heads.current?.setMatrixAt(index, head);
      // The face is on the front of the head, so it shows who faces the Booth.
      faces.current?.setMatrixAt(index, part.multiplyMatrices(head, compose(local, 0, -0.012, 0.072, 0, 0, 0, 0.82, 0.88, 0.5)));
      // Their expression: a smile, wider and deeper the more they're enjoying it, or a frown, open and round as they boo.
      const face = mannequinFace({
        nod: Math.min(1, pose.nodding),
        jump: Math.min(1, pose.jumping),
        boo: current.boo,
        away: Math.min(1, yaws[index]! / Math.PI),
        uneasy: current.uneasy > 0 && person.keen < 0.45 && !away ? current.uneasy : 0,
      });
      faceMood.current?.setXYZ(index, face.smile, face.grin, face.shout);
      if (isSmiling(face)) view.smiling += 1;
      if (isFrowning(face)) view.frowning += 1;
      // Glowing headphones: an ear cup each side of the head, in the colour of their channel, pulsing with the beat.
      if (headphones.current && headphoneColours.length > 0) {
        for (const sideOf of [-1, 1] as const) {
          headphones.current.setMatrixAt(index * 2 + (sideOf < 0 ? 0 : 1), part.multiplyMatrices(head, compose(local, sideOf * 0.118, 0, 0, 0, 0, 0, 1)));
          const channel = headphoneColours[Math.floor(person.rolls.channel * headphoneColours.length)]!;
          headphones.current.setColorAt(index * 2 + (sideOf < 0 ? 0 : 1), colour.copy(channel).multiplyScalar(0.75 + 0.6 * (1 - beat) ** 2));
        }
        view.headphones += 1;
      }
      const shoutWave = walk > 0.9 ? 0.75 + 0.25 * Math.sin(seconds * 9) : 0;
      for (const sideOf of [-1, 1] as const) {
        // A phone or lighter is held up in the right hand.
        const holding = sideOf > 0 ? pose.holdUp : 0;
        const raiseBy = Math.max(pose.armRaise, holding * 0.92, shoutWave);
        const raise = sideOf * (0.12 + raiseBy * (Math.PI - 0.5));
        const forward = -1.25 * pose.armForward - holding * 0.35;
        arm.multiplyMatrices(root, compose(local, sideOf * 0.165 * s, 0.84 * s, 0, forward, 0, raise, s));
        arms.current?.setMatrixAt(index * 2 + (sideOf < 0 ? 0 : 1), arm);
        if (sideOf > 0 && role.prop) {
          hands.matrix[index]!.multiplyMatrices(arm, compose(local, 0, -0.6, 0, 0, 0, Math.PI, 1));
          hands.holdUp[index] = pose.holdUp;
        }
      }

      if (yaws[index]! > Math.PI / 2) view.facingAway += 1;
      if (pose.armRaise > 0.6) view.handsUp += 1;
      if (pose.armForward > 0.5) view.booing += 1;
      if (current.uneasy > 0.5 && person.keen < 0.45 && !away && side < 0.5) view.lookingAside += 1;
      if (pose.jumping > 0.5) view.jumping += 1;
      if (pose.nodding > 0.5) view.nodding += 1;
      if (pose.swaying > 0.5) view.swaying += 1;
      if (pose.holdUp > 0.5 && role.prop === 'phone') view.phones += 1;
      if (pose.holdUp > 0.5 && role.prop === 'lighter') view.lighters += 1;
      if (surf > 0.5) view.surfing += 1;
      if (side > 0.5) view.offFloor += 1;
      else view.onFloor += 1;
      if (role.age === 'child') view.children += 1;
      if (role.age === 'older') view.older += 1;
      // The Mannequin Crowd has one level of detail, counted as neither near nor far.
      if (isGlowing(clothesGlow[index]!, uvLevel)) view.glowing += 1;
    });

    // Phones and lighters, only while held up: someone not drawn, or with their hand down, hides theirs.
    for (const [mesh, slots] of [
      [phones.current, propSlots.phone],
      [flames.current, propSlots.lighter],
    ] as const) {
      if (!mesh) continue;
      for (let slot = 0; slot < slots.length; slot += 1) {
        const index = slots[slot]!;
        mesh.setMatrixAt(slot, index < shown && hands.holdUp[index]! > 0.3 ? hands.matrix[index]! : hidden);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    settled.current = true;
    for (const mesh of [bodies, heads, faces, arms, headphones]) if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
    if (faceMood.current) faceMood.current.needsUpdate = true;
    if (headphones.current?.instanceColor) headphones.current.instanceColor.needsUpdate = true;
    crowdView.current = view;
  });

  const count = people.length;
  return (
    <group name="crowd">
      <instancedMesh ref={bodies} args={[geometry.body, clothMaterials.body, count]} frustumCulled={false} castShadow={shadows} />
      <instancedMesh ref={heads} args={[geometry.head, undefined, count]} frustumCulled={false} castShadow={shadows}>
        <meshLambertMaterial />
      </instancedMesh>
      <instancedMesh ref={faces} name="crowd-faces" args={[geometry.face, faceLook.material, count]} frustumCulled={false} />
      <instancedMesh ref={arms} args={[geometry.arm, clothMaterials.arm, count * 2]} frustumCulled={false} castShadow={shadows} />
      {propSlots.phone.length > 0 && (
        <instancedMesh ref={phones} name="crowd-phones" args={[geometry.phone, undefined, propSlots.phone.length]} frustumCulled={false}>
          {/* A lit screen: drawn at full colour, never shaded. */}
          <meshBasicMaterial color="#cfe4ff" toneMapped={false} />
        </instancedMesh>
      )}
      {propSlots.lighter.length > 0 && (
        <instancedMesh ref={flames} name="crowd-lighters" args={[geometry.flame, undefined, propSlots.lighter.length]} frustumCulled={false}>
          <meshBasicMaterial color="#ffb347" toneMapped={false} transparent blending={AdditiveBlending} depthWrite={false} />
        </instancedMesh>
      )}
      {behaviour.headphones && (
        <instancedMesh ref={headphones} name="crowd-headphones" args={[geometry.cup, undefined, count * 2]} frustumCulled={false}>
          <meshBasicMaterial toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  );
}
