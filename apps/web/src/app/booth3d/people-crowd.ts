/**
 * Which crowd a Venue draws, and how the crowd drawn from the crowd's assets
 * (ADR-0054) dresses each person and picks the clip they play. Pure, so it's
 * unit-tested; `PeopleCrowd.tsx` applies it to instanced meshes.
 */
import type { GraphicsPresetId } from '../graphics/presets.ts';
import type { CrowdAnimations, CrowdBody, CrowdCatalogue, CrowdClip, CrowdLod } from '../assets/manifest.ts';
import type { Audience, CrowdBehaviour } from '../venue/config.ts';
import { clipFor, danceLevel, ENERGY_GROUPS, groupWeights, startBeat, styleSeed, type ClipMix, type DanceTiming, type EnergyGroup, type MixClip, type MixTarget } from './crowd-dance.ts';
import type { Face } from './crowd-face.ts';
import type { FaceFeatures } from './crowd-features.ts';
import { offsetFor, type MomentReaction, type MomentWeight } from './crowd-moments.ts';
import { AGE_GROUPS, type CrowdArea, type CrowdFeel, type CrowdPerson, type MoodThresholds, type PersonRole } from './crowd-pose.ts';
import type { DanceStyle } from './crowd-style.ts';

/** How the crowd's assets are getting on: `off` when the crowd assets switch was set when a Venue asked for them. */
export type CrowdAssetsStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'off';

export interface CrowdChoice {
  /** Whether this Venue and preset want the crowd's assets fetched. */
  fetch: boolean;
  /** What is drawn: the Mannequin Crowd, the crowd from the assets, or nobody (a Stream). */
  draw: 'mannequins' | 'people' | 'none';
}

/** The Graphics Presets that draw the crowd from its assets. Low keeps the Mannequin Crowd and never fetches them. */
export const PEOPLE_PRESETS: readonly GraphicsPresetId[] = ['medium', 'high'];

/**
 * The crowd a Venue draws (ADR-0054): nobody in a Stream, the Mannequin
 * Crowd on the Low preset, and otherwise the crowd from its assets once
 * they've loaded, with the mannequins until then and if they fail.
 */
export function crowdChoice(preset: GraphicsPresetId, audience: Audience, assets: CrowdAssetsStatus): CrowdChoice {
  if (audience !== 'room') return { fetch: false, draw: 'none' };
  if (!PEOPLE_PRESETS.includes(preset)) return { fetch: false, draw: 'mannequins' };
  return { fetch: true, draw: assets === 'ready' ? 'people' : 'mannequins' };
}

/** A part's node name, from the catalogue's patterns: `<body>-outfit-<cut>-<lod>` and the like. */
export function partNode(catalogue: Pick<CrowdCatalogue, 'nodes'>, part: 'body' | 'outfit' | 'hair', body: string, variant: string, lod: CrowdLod): string {
  return catalogue.nodes[part]
    .replace('<body>', body)
    .replace(part === 'outfit' ? '<cut>' : '<style>', variant)
    .replace('<lod>', lod);
}

export interface Dress {
  body: CrowdBody;
  outfit: string;
  hair: string;
}

/** Picks one of `items` from a whole number, the same every time. */
const pick = <T>(items: readonly T[], roll: number): T => items[Math.abs(Math.floor(roll)) % items.length]!;

/**
 * A person's body, outfit cut and hair style: a body of their age group
 * (children and older guests have their own), then one of that body's cuts
 * and styles. The same person always looks the same.
 */
export function dressPerson(person: Pick<CrowdPerson, 'clothes' | 'hair' | 'skin'>, age: PersonRole['age'], bodies: readonly CrowdBody[]): Dress {
  const ofAge = bodies.filter((body) => body.age === age);
  const body = pick(ofAge.length > 0 ? ofAge : bodies, person.skin * 7 + person.hair);
  return { body, outfit: pick(body.outfits, person.clothes * 3 + person.skin), hair: pick(body.hair, person.hair) };
}

/** People this far behind the front of the crowd, or nearer, are drawn at the near level of detail. */
export const NEAR_DEPTH = 2.5;

/** The level of detail a person is drawn at: near for the front rows, far behind. */
export function personLod(person: Pick<CrowdPerson, 'z'>, area: Pick<CrowdArea, 'front'>, depth = NEAR_DEPTH): CrowdLod {
  return person.z > area.front - depth ? 'near' : 'far';
}

/**
 * How big a person is drawn: their body's natural height, varied a little by
 * their place in the layout, as the mannequins are. Children and older guests
 * are already their own size.
 */
export function personScale(person: Pick<CrowdPerson, 'height'>, body: Pick<CrowdBody, 'scale'>): number {
  return body.scale * (1 + (person.height - 1) * 0.5);
}

/**
 * Where a person is and what that has them doing, whatever the mood: dancing
 * on the floor, walking on to or off it or up to the Booth, standing at the
 * side of a part-full floor, shouting a Request at the Booth, or lying back
 * on the crowd's hands.
 */
export type Activity = 'floor' | 'walk' | 'side' | 'shout' | 'surf';

/** What a person is doing, for picking their clip. */
export interface PersonState {
  feel: CrowdFeel;
  role: PersonRole;
  behaviour: CrowdBehaviour;
  thresholds: MoodThresholds;
  turnedAway: boolean;
  /** Where they are; dancing on the floor when absent. */
  activity?: Activity;
  /** 0 to 1: cheering with their hands up as the game cheers or roars, a game reaction that comes before a Music Moment. */
  cheer?: number;
  /**
   * Their reaction to the Lead Deck's Music Moment (ADR-0060), from
   * `personMoment`: layered under the game's reactions and over their dance.
   * `at` is the beat, from now, its clip's first beat lands on.
   */
  moment?: readonly MomentWeight[];
  /** The Dance Clock's beat now, which `at` counts from: when absent, moment clips start on the person's own beat. */
  clockBeats?: number;
  /** The Dance Style they dance their nodding, dancing and jumping loops in (#164); the general club style when absent. */
  style?: DanceStyle;
}

/** The kind of clip, for `crowdView`'s counts: an Energy Group, a reaction, or what someone off the floor does. */
export type ClipKind = EnergyGroup | 'boo' | 'turn-away' | 'look-aside' | 'murmur' | 'cheer' | 'phone' | 'lighter' | 'stand-side' | 'walk' | 'shout' | 'crowd-surf' | MomentClip;

/** The Music Moment clips (#211, ADR-0060), in the crowd's `moment` group. */
export const MOMENT_CLIPS = ['moment-hands-up', 'moment-clap', 'moment-crouch', 'moment-sway', 'moment-sway-phone', 'moment-sway-lighter'] as const;
export type MomentClip = (typeof MOMENT_CLIPS)[number];

/**
 * The clip each Music Moment reaction plays. A Drop's jump is the jump
 * Energy Group's own loop, and the fast claps of a Build's roll are the
 * clap clip one timing faster.
 */
export const REACTION_CLIPS: Record<MomentReaction, ClipKind> = {
  'hands-up': 'moment-hands-up',
  clap: 'moment-clap',
  'clap-fast': 'moment-clap',
  crouch: 'moment-crouch',
  sway: 'moment-sway',
  'sway-phone': 'moment-sway-phone',
  'sway-lighter': 'moment-sway-lighter',
  jump: 'jump',
};

export const isMomentClip = (kind: ClipKind): kind is MomentClip => (MOMENT_CLIPS as readonly string[]).includes(kind);

/** A kind of clip and how much of it a person plays. */
export interface KindWeight {
  kind: ClipKind;
  weight: number;
}

/** The clip each activity off the dance floor plays, in place of dancing and reacting. */
const ACTIVITY_CLIPS: Record<Exclude<Activity, 'floor'>, ClipKind> = { walk: 'walk', side: 'stand-side', shout: 'shout', surf: 'crowd-surf' };

/** The keenest people keep dancing through a boo, on the beat; the rest boo. */
export const KEEP_DANCING_KEEN = 0.85;
/** When the crowd is uneasy, the least keen look aside, and the next murmur among themselves. */
export const LOOK_ASIDE_KEEN = 0.45;
export const MURMUR_KEEN = 0.7;

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** How much of a reaction shows for an eased mood value (`CrowdFeel`), 0 to 1: it fades in and out with it. */
export function moodWeight(mood: number): number {
  return smoothstep(0.2, 0.8, mood);
}

/**
 * The reactions a person layers over their dancing (PRD §6.3, #162), in the
 * order they win: booing after a Trainwreck (all but the keenest, who keep
 * dancing), turned away in Dead Air (`isTurnedAway` decides who), and, when
 * a Clash makes the crowd uneasy, looking aside or murmuring. Each weighs as
 * much as its eased mood value, so it fades in and out with it.
 */
export function reactionWeights(person: Pick<CrowdPerson, 'keen'>, state: PersonState): KindWeight[] {
  const { feel } = state;
  const reactions: KindWeight[] = [];
  if (person.keen < KEEP_DANCING_KEEN && feel.boo > 0) reactions.push({ kind: 'boo', weight: moodWeight(feel.boo) });
  if (state.turnedAway) reactions.push({ kind: 'turn-away', weight: 1 });
  if (feel.uneasy > 0 && person.keen < MURMUR_KEEN) reactions.push({ kind: person.keen < LOOK_ASIDE_KEEN ? 'look-aside' : 'murmur', weight: moodWeight(feel.uneasy) });
  return reactions.filter((reaction) => reaction.weight > 0);
}

/** The reaction a person mostly shows, if any. */
export function reactionKind(person: Pick<CrowdPerson, 'keen' | 'turnRank'>, state: PersonState): ClipKind | null {
  const kinds = personKinds(person, state);
  const top = kinds[0]!;
  return ENERGY_GROUPS.includes(top.kind as EnergyGroup) || top.kind === 'phone' || top.kind === 'lighter' || top.kind === 'cheer' || isMomentClip(top.kind) ? null : top.kind;
}

/** True when a person jumps at the top of the Energy Groups: not an older guest, nor where the Venue's crowd hardly jumps, nor the least keen. */
export function jumps(person: Pick<CrowdPerson, 'keen'>, role: PersonRole, behaviour: CrowdBehaviour): boolean {
  return behaviour.jump * AGE_GROUPS[role.age].energy >= 0.5 && person.keen > 0.2;
}

/** The share of the crowd that puts its hands up at high Crowd Energy where the Venue's `handsUp` is 1. */
export const HANDS_UP_SHARE = 0.75;

/** How much more Crowd Energy (past the jumping threshold) it takes for people who don't jump to cheer with their hands up. */
export const CHEER_LATER = 10;

/** A person's own roll for putting their hands up, 0 to 1, the same every time. */
export function handsUpRoll(person: Pick<CrowdPerson, 'turnRank' | 'keen'>): number {
  return (styleSeed(person) % 10007) / 10007;
}

/** True when a person puts their hands up once the crowd is jumping: as many as the Venue's `handsUp` asks. */
export function raisesHands(person: Pick<CrowdPerson, 'turnRank' | 'keen'>, behaviour: CrowdBehaviour): boolean {
  return handsUpRoll(person) < behaviour.handsUp * HANDS_UP_SHARE;
}

/** The jumping loops with both hands up, for `crowdView.handsUp`. */
export const HANDS_UP_LOOP = /hands-up/;

/**
 * How likely a person in a Venue's crowd is to pick a loop in its Energy
 * Group (#163): its Crowd Behaviour weights the nodding loops by `nod`, the
 * two-steps, twists and swaying loops by `sway` and the pogo by `jump`.
 * Hands-up loops are decided by `raisesHands`, so `handsUp` counts them.
 */
export function loopWeight(clip: Pick<CrowdClip, 'id'>, behaviour: CrowdBehaviour, handsUp: boolean): number {
  if (HANDS_UP_LOOP.test(clip.id)) return handsUp ? 1 : 0;
  if (handsUp && clip.id.startsWith('jump')) return 0;
  if (/nod/.test(clip.id)) return Math.max(0.05, behaviour.nod);
  if (/two-step|twist|sway|shift/.test(clip.id)) return 0.3 + behaviour.sway;
  if (/pogo/.test(clip.id)) return Math.max(0.05, behaviour.jump);
  return 1;
}

/**
 * What a dancing person plays, by Crowd Energy: their blend of the Energy
 * Groups (`danceLevel`), heaviest first. Someone with a phone holds it up in
 * place of jumping, and someone with a lighter holds it up in place of
 * nodding. At the top, people who don't jump (an older guest, or a Venue
 * whose crowd hardly jumps) cheer with their hands up if they raise them,
 * and dance if not.
 */
export function danceKinds(person: Pick<CrowdPerson, 'keen' | 'turnRank'>, state: PersonState): KindWeight[] {
  const { role, behaviour } = state;
  const jumper = role.prop === 'phone' || jumps(person, role, behaviour);
  const cheers = !jumper && raisesHands(person, behaviour);
  const energy = state.feel.energy;
  // Those who don't jump only put their hands up once the crowd is well past jumping.
  const level = cheers
    ? Math.min(2, danceLevel(energy, state.thresholds, person, role.age, false)) + Math.max(0, danceLevel(energy - CHEER_LATER, state.thresholds, person, role.age, true) - 2)
    : danceLevel(energy, state.thresholds, person, role.age, jumper);
  const weights = groupWeights(level);
  const kinds = new Map<ClipKind, number>();
  for (const group of ENERGY_GROUPS) {
    if (weights[group] <= 0) continue;
    const kind: ClipKind = group === 'jump' ? (role.prop === 'phone' ? 'phone' : jumper ? 'jump' : 'cheer') : group === 'groove' && role.prop === 'lighter' ? 'lighter' : group;
    kinds.set(kind, (kinds.get(kind) ?? 0) + weights[group]);
  }
  return [...kinds].map(([kind, weight]) => ({ kind, weight })).toSorted((x, y) => y.weight - x.weight);
}

/**
 * Everything a person plays and how much of each, heaviest first and adding
 * up to 1: what their activity off the floor has them do, or their reactions
 * layered over their dancing, each taking its weight of what's left. Only
 * two clips play at once (`stepMix`), so it keeps the heaviest two.
 */
export function personKinds(person: Pick<CrowdPerson, 'keen' | 'turnRank'>, state: PersonState): KindWeight[] {
  const activity = state.activity ?? 'floor';
  if (activity !== 'floor') return [{ kind: ACTIVITY_CLIPS[activity], weight: 1 }];
  const layers: KindWeight[] = [];
  let left = 1;
  // The game's reactions first, then its cheer, then the Music Moment, then the dance.
  const reactions = [...reactionWeights(person, state), ...(state.cheer && state.cheer > 0 ? [{ kind: 'cheer' as const, weight: state.cheer }] : [])];
  for (const reaction of reactions) {
    const weight = left * reaction.weight;
    layers.push({ kind: reaction.kind, weight });
    left -= weight;
  }
  const moment = momentKinds(state);
  const momentTotal = moment.reduce((sum, layer) => sum + layer.weight, 0);
  if (momentTotal > 0 && left > 0) {
    for (const layer of moment) layers.push({ kind: layer.kind, weight: layer.weight * left });
    left *= 1 - Math.min(1, momentTotal);
  }
  if (left > 0) for (const dance of danceKinds(person, state)) layers.push({ kind: dance.kind, weight: dance.weight * left });
  const top = layers.filter((layer) => layer.weight > 1e-6).toSorted((x, y) => y.weight - x.weight).slice(0, 2);
  const total = top.reduce((sum, layer) => sum + layer.weight, 0);
  return top.map((layer) => ({ kind: layer.kind, weight: layer.weight / total }));
}

/** A person's Music Moment reactions as clip kinds, the same clip merged. */
function momentKinds(state: PersonState): KindWeight[] {
  const kinds = new Map<ClipKind, number>();
  for (const { reaction, weight } of state.moment ?? []) {
    let kind = REACTION_CLIPS[reaction];
    // The Drop's jump is the jumper's own: their phone or a cheer, as in the jump Energy Group.
    if (kind === 'jump' && state.role.prop === 'phone') kind = 'phone';
    kinds.set(kind, (kinds.get(kind) ?? 0) + weight);
  }
  return [...kinds].map(([kind, weight]) => ({ kind, weight }));
}

/** The timing one step faster: the roll of claps before a Drop. */
const FASTER: Record<NonNullable<DanceTiming> | 'normal', DanceTiming> = { 'half-time': null, normal: 'double-time', 'double-time': 'double-time' };

/**
 * The beat a person starts a Music Moment clip on, so its first beat lands
 * on the moment's downbeat (hands at the top, claps on the beat, the spring
 * on the Drop), a beat later for those behind the beat. Without the Dance
 * Clock, their own beat, as for a dance loop.
 */
function momentOffset(person: Pick<CrowdPerson, 'phase'>, kind: ClipKind, clip: CrowdClip, state: PersonState): number {
  const weights = state.moment ?? [];
  const from = weights.find((weight) => REACTION_CLIPS[weight.reaction] === kind);
  if (!from || state.clockBeats === undefined) return startBeat(person, clip);
  // Moments land on whole beats of the Dance Clock (rounding keeps the clip the same from frame to frame), and
  // those behind the beat start on the next one, so everyone moves on a beat of their own.
  return offsetFor(clip.beats, Math.round(state.clockBeats + from.at) + Math.ceil(from.lag));
}

/** The one thing a person is mostly doing: their activity, reaction, or heaviest Energy Group. */
export function clipKind(person: Pick<CrowdPerson, 'keen' | 'turnRank'>, state: PersonState): ClipKind {
  return personKinds(person, state)[0]!.kind;
}

/** A clip as a person plays it: the clip, the beat they start it on, and what kind of clip it is. */
export interface PlayedClip extends MixClip {
  clip: CrowdClip;
  offset: number;
  kind: ClipKind;
}

/**
 * The clips a person should be playing, and how much of each: their
 * activity's clip, or their reactions over their blend of the Energy Groups,
 * each their own loop of the group in their Dance Style, weighted by the
 * Venue's Crowd Behaviour, in the timing the Track's tempo asks for, started
 * on their own beat.
 */
export function danceTarget(person: Pick<CrowdPerson, 'keen' | 'phase' | 'turnRank'>, state: PersonState, animations: Pick<CrowdAnimations, 'clips'>, timing: DanceTiming): MixTarget<PlayedClip> {
  const handsUp = raisesHands(person, state.behaviour);
  const weigh = (clip: CrowdClip) => loopWeight(clip, state.behaviour, handsUp);
  const rolling = state.moment?.some((weight) => weight.reaction === 'clap-fast' && weight.weight > 0.5) ?? false;
  return personKinds(person, state).flatMap(({ kind, weight }) => {
    const clip = clipFor(kind, person, animations, kind === 'moment-clap' && rolling ? FASTER[timing ?? 'normal'] : timing, weigh, state.style);
    if (!clip) return [];
    const offset = isMomentClip(kind) ? momentOffset(person, kind, clip, state) : startBeat(person, clip);
    // A moment clip started on a different beat is a different clip to crossfade to, so the crowd moves into it smoothly.
    const id = isMomentClip(kind) ? `${clip.id}@${offset}` : clip.id;
    return [{ clip: { id, clip, offset, kind }, weight }];
  });
}

/** True when a played clip has both hands up: a hands-up jump, a cheer, or a Music Moment's hands up. */
export function handsUpIn(played: Pick<PlayedClip, 'kind' | 'id'>): boolean {
  return played.kind === 'cheer' || played.kind === 'moment-hands-up' || (played.kind === 'jump' && HANDS_UP_LOOP.test(played.id));
}

/** A colour as linear RGB, 0 to 1. */
export type Rgb = readonly [number, number, number];

/** A person's colours: their skin, hair, eye whites, top, bottoms and shoes. */
export interface PersonColours {
  skin: Rgb;
  hair: Rgb;
  eyes: Rgb;
  top: Rgb;
  bottoms: Rgb;
  shoes: Rgb;
}

/**
 * The three tints a part is coloured with, by the kind of part (#156's
 * shading notes): a body is skin, with brows of the hair colour and the eye
 * whites; an outfit is its top, bottoms and shoes; hair is its colour.
 */
export function partTints(kind: 'skin' | 'cloth' | 'hair', colours: PersonColours): readonly [Rgb, Rgb, Rgb] {
  if (kind === 'skin') return [colours.skin, colours.hair, colours.eyes];
  if (kind === 'cloth') return [colours.top, colours.bottoms, colours.shoes];
  return [colours.hair, colours.hair, colours.hair];
}

/**
 * Each person in a batch of the crowd (every part of one kind at one level
 * of detail, drawn in one call) has this many RGBA float texels in the
 * batch's person texture: the two clips they crossfade between, the
 * crossfade, then the part's three tints.
 */
export const PERSON_TEXELS = 6;
// Each tint texel's alpha is that tint's glow under a blacklight (#165), or, on a body, the face (`packFace`).
/** The person texture's width in texels: a whole number of people a row. */
export const PERSON_TEXTURE_WIDTH = 240;
/** Where each of a person's texels is. */
export const TEXEL = { clipA: 0, clipB: 1, mix: 2, tints: 3 } as const;

/** The size of a batch's person texture for this many people. */
export function personTextureSize(people: number): { width: number; height: number } {
  return { width: PERSON_TEXTURE_WIDTH, height: Math.max(1, Math.ceil((people * PERSON_TEXELS) / PERSON_TEXTURE_WIDTH)) };
}

/**
 * Writes one of the two clips a person plays into their slot (`a` or `b`):
 * its first row in the bone animation texture, its frames and beats, and the
 * whole beat the person starts it on. The vertex shader reads it back as
 * `vec4(row, frames, beats, offset)` and plays it `(beats + offset) mod
 * clip beats` into the Dance Clock (`clipFrame`).
 */
export function packClip(data: Float32Array, slot: number, clip: Pick<CrowdClip, 'row' | 'frames' | 'beats'>, offset: number, which: 'a' | 'b' = 'a'): void {
  data.set([clip.row, clip.frames, clip.beats, offset], (slot * PERSON_TEXELS + (which === 'a' ? TEXEL.clipA : TEXEL.clipB)) * 4);
}

/** Writes a person's mix: clip `a`, crossfading to clip `b` by `w`. Without `b`, only `a` plays. */
export function packMix(data: Float32Array, slot: number, mix: ClipMix<PlayedClip>): void {
  if (mix.a) packClip(data, slot, mix.a.clip, mix.a.offset, 'a');
  if (mix.b) packClip(data, slot, mix.b.clip, mix.b.offset, 'b');
  data[(slot * PERSON_TEXELS + TEXEL.mix) * 4] = mix.b ? mix.w : 0;
}

/**
 * Writes a person's own features into their skin's slot, after the
 * crossfade in the mix texel: their iris, the seed for their blinks and gaze,
 * and how full their brows are (`crowd-features.ts`).
 */
export function packFeatures(data: Float32Array, slot: number, features: FaceFeatures): void {
  data.set([features.iris, features.seed, features.brows], (slot * PERSON_TEXELS + TEXEL.mix) * 4 + 1);
}

/**
 * Writes a part's three tints into a person's slot, after their clips, each
 * with how strongly it glows under a blacklight in its alpha (#165): only
 * clothes glow, so skin and hair leave it 0.
 */
export function packTints(data: Float32Array, slot: number, tints: readonly [Rgb, Rgb, Rgb], glows: readonly [number, number, number] = [0, 0, 0]): void {
  tints.forEach((tint, which) => data.set([tint[0], tint[1], tint[2], glows[which]!], (slot * PERSON_TEXELS + TEXEL.tints + which) * 4));
}

/**
 * Writes a person's face into their skin's slot: a body's tints never glow,
 * so their three alphas carry the face's smile, grin and shout, which the
 * fragment shader draws over the face map's mouth and brows.
 */
export function packFace(data: Float32Array, slot: number, face: Face): void {
  const at = (slot * PERSON_TEXELS + TEXEL.tints) * 4 + 3;
  data[at] = face.smile;
  data[at + 4] = face.grin;
  data[at + 8] = face.shout;
}

/** One person's part in a batch: the part's node, and where they stand. */
export interface BatchEntry {
  person: number;
  node: string;
}

/** Every part of one kind at one level of detail, drawn in one call. */
export interface CrowdBatch {
  lod: CrowdLod;
  kind: 'skin' | 'cloth' | 'hair';
  /** Front row first, so each batch draws front to back and hides less behind it. */
  entries: BatchEntry[];
}

/**
 * Groups the crowd's parts into batches: one for each kind of part at each
 * level of detail, so the whole crowd is six draw calls however many bodies,
 * outfits and hair styles people wear. A person's parts are all at their own
 * level of detail, which depends only on where they stand, so nobody ever
 * switches between them.
 */
export function crowdBatches(
  people: readonly Pick<CrowdPerson, 'z'>[],
  parts: readonly { lod: CrowdLod; nodes: readonly string[] }[],
  kindOf: (node: string) => CrowdBatch['kind'] | null,
): CrowdBatch[] {
  const batches = new Map<string, CrowdBatch>();
  const order = people.map((_, index) => index).toSorted((a, b) => people[b]!.z - people[a]!.z || a - b);
  for (const person of order) {
    const { lod, nodes } = parts[person]!;
    for (const node of nodes) {
      const kind = kindOf(node);
      if (!kind) continue;
      const key = `${lod}-${kind}`;
      const batch = batches.get(key) ?? { lod, kind, entries: [] };
      batch.entries.push({ person, node });
      batches.set(key, batch);
    }
  }
  return [...batches.values()];
}
