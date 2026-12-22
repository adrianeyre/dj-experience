import { describe, expect, it } from 'vitest';
import { CROWD_AREA, crowdLayout } from '../src/app/booth3d/crowd-pose.ts';
import {
  crowdBatches,
  NEAR_DEPTH,
  packClip,
  packMix,
  packTints,
  partTints,
  PERSON_TEXELS,
  PERSON_TEXTURE_WIDTH,
  personLod,
  personTextureSize,
  TEXEL,
  type PersonColours,
  type PlayedClip,
} from '../src/app/booth3d/people-crowd.ts';

// The instanced crowd renderer (#159, ADR-0054): which level of detail each
// person is drawn at, how the crowd is grouped into a handful of draw calls,
// and how each person's clip, time and tints are packed for the shader.

const COLOURS: PersonColours = { skin: [0.9, 0.7, 0.6], hair: [0.1, 0.05, 0.02], eyes: [0.95, 0.93, 0.9], top: [0.2, 0.3, 0.4], bottoms: [0.1, 0.1, 0.1], shoes: [0.9, 0.9, 0.85] };

/** A person's texels, read back as the shader reads them. */
const texels = (data: Float32Array, slot: number) => Array.from({ length: PERSON_TEXELS }, (_, texel) => Array.from(data.subarray((slot * PERSON_TEXELS + texel) * 4, (slot * PERSON_TEXELS + texel + 1) * 4)));

describe('the level of detail each person is drawn at', () => {
  const people = crowdLayout();

  it('draws the Club’s front rows near and the rest far, by where they stand', () => {
    const near = people.filter((person) => personLod(person, CROWD_AREA) === 'near');
    const far = people.filter((person) => personLod(person, CROWD_AREA) === 'far');
    expect(near.length + far.length).toBe(people.length);
    for (const person of near) expect(person.z).toBeGreaterThan(CROWD_AREA.front - NEAR_DEPTH);
    for (const person of far) expect(person.z).toBeLessThanOrEqual(CROWD_AREA.front - NEAR_DEPTH);
    // About the front third, as the spike drew (100 near of 280).
    expect(near.length / people.length).toBeGreaterThan(0.25);
    expect(near.length / people.length).toBeLessThan(0.5);
  });

  it('never changes a person’s level of detail, so nobody pops between them', () => {
    // It depends only on the spot they stand on, not on the camera, the crowd’s density or what they’re doing.
    const first = people.map((person) => personLod(person, CROWD_AREA));
    const again = crowdLayout().map((person) => personLod(person, CROWD_AREA));
    expect(again).toEqual(first);
  });
});

describe('batching the crowd into a handful of draw calls', () => {
  const people = crowdLayout();
  const kinds = { body: 'skin', outfit: 'cloth', hair: 'hair' } as const;
  const kindOf = (node: string) => kinds[node.split('-')[2] as keyof typeof kinds] ?? null;
  // Every person wears their own body, outfit and hair: up to 16 bodies, 4 outfits and 6 styles each, as the catalogue has.
  const parts = people.map((person) => {
    const lod = personLod(person, CROWD_AREA);
    const body = `adult-${String(1 + (person.skin % 16)).padStart(2, '0')}`;
    return { lod, nodes: [`${body}-body-${lod}`, `${body}-outfit-${person.clothes % 4}-${lod}`, `${body}-hair-${person.hair % 6}-${lod}`] };
  });

  it('draws the whole crowd in six batches, one for each kind of part at each level of detail', () => {
    const batches = crowdBatches(people, parts, kindOf);
    expect(batches.map((batch) => `${batch.lod}-${batch.kind}`).toSorted()).toEqual(['far-cloth', 'far-hair', 'far-skin', 'near-cloth', 'near-hair', 'near-skin']);
    // Yet it holds every distinct part people wear.
    const nodes = new Set(batches.flatMap((batch) => batch.entries.map((entry) => entry.node)));
    expect(nodes.size).toBeGreaterThan(100);
  });

  it('puts each person once in each kind’s batch at their own level of detail', () => {
    const batches = crowdBatches(people, parts, kindOf);
    for (const batch of batches) {
      const wearers = batch.entries.map((entry) => entry.person);
      expect(new Set(wearers).size).toBe(wearers.length);
      for (const { person, node } of batch.entries) {
        expect(parts[person]!.lod).toBe(batch.lod);
        expect(parts[person]!.nodes).toContain(node);
        expect(kindOf(node)).toBe(batch.kind);
      }
    }
    const near = people.filter((person) => personLod(person, CROWD_AREA) === 'near').length;
    expect(batches.find((batch) => batch.lod === 'near' && batch.kind === 'skin')!.entries).toHaveLength(near);
    expect(batches.find((batch) => batch.lod === 'far' && batch.kind === 'skin')!.entries).toHaveLength(people.length - near);
  });

  it('lists each batch front row first, so it draws front to back', () => {
    for (const batch of crowdBatches(people, parts, kindOf)) {
      const z = batch.entries.map((entry) => people[entry.person]!.z);
      expect(z).toEqual(z.toSorted((a, b) => b - a));
    }
  });

  it('leaves out parts the model doesn’t have', () => {
    const batches = crowdBatches(people, parts, (node) => (node.includes('-hair-') ? null : kindOf(node)));
    expect(batches.some((batch) => batch.kind === 'hair')).toBe(false);
    expect(batches).toHaveLength(4);
  });
});

/** A clip as a person plays it. */
const played = (id: string, row: number, frames: number, beats: number, offset: number): PlayedClip => ({ id, clip: { id, group: 'dance', bpm: 120, row, frames, beats }, offset, kind: 'dance' });

describe('packing each person for the shader', () => {
  it('sizes the person texture for six texels a person, a whole number of people a row', () => {
    expect(PERSON_TEXELS).toBe(6);
    expect(PERSON_TEXTURE_WIDTH % PERSON_TEXELS).toBe(0);
    const perRow = PERSON_TEXTURE_WIDTH / PERSON_TEXELS;
    expect(personTextureSize(1)).toEqual({ width: PERSON_TEXTURE_WIDTH, height: 1 });
    expect(personTextureSize(perRow)).toEqual({ width: PERSON_TEXTURE_WIDTH, height: 1 });
    expect(personTextureSize(perRow + 1)).toEqual({ width: PERSON_TEXTURE_WIDTH, height: 2 });
    expect(personTextureSize(280)).toEqual({ width: PERSON_TEXTURE_WIDTH, height: 7 });
    expect(personTextureSize(0).height).toBe(1);
  });

  it('packs a clip as its first row, frames, beats and the whole beat the person starts it on', () => {
    const data = new Float32Array(personTextureSize(3).width * personTextureSize(3).height * 4);
    packClip(data, 1, { row: 288, frames: 64, beats: 8 }, 2);
    expect(texels(data, 1)[TEXEL.clipA]).toEqual([288, 64, 8, 2]);
    packClip(data, 1, { row: 544, frames: 32, beats: 4 }, 3, 'b');
    expect(texels(data, 1)[TEXEL.clipB]).toEqual([544, 32, 4, 3]);
    // Nobody else's slot is touched.
    expect(texels(data, 0).flat().every((value) => value === 0)).toBe(true);
    expect(texels(data, 2).flat().every((value) => value === 0)).toBe(true);
  });

  it('packs a crossfade as both clips and how far it is from the first to the second, keeping the tints', () => {
    const data = new Float32Array(PERSON_TEXTURE_WIDTH * 4);
    packTints(data, 1, partTints('cloth', COLOURS), [0, 0, 1]);
    const dance = played('dance-111', 288, 64, 8, 5);
    const jump = played('jump-pogo', 608, 32, 4, 1);
    packMix(data, 1, { a: dance, b: jump, w: 0.25 });
    expect(texels(data, 1)).toEqual(
      [
        [288, 64, 8, 5],
        [608, 32, 4, 1],
        [0.25, 0, 0, 0],
        [0.2, 0.3, 0.4, 0],
        [0.1, 0.1, 0.1, 0],
        [0.9, 0.9, 0.85, 1],
      ].map((texel) => texel.map((value) => Math.fround(value))),
    );
    // Settled on one clip, the second plays no part.
    packMix(data, 1, { a: jump, b: null, w: 0 });
    expect(texels(data, 1)[TEXEL.clipA]).toEqual([608, 32, 4, 1]);
    expect(texels(data, 1)[TEXEL.mix]).toEqual([0, 0, 0, 0]);
  });

  it('tints a body with skin, brows of the hair colour and eye whites; an outfit with its top, bottoms and shoes; hair with its colour', () => {
    expect(partTints('skin', COLOURS)).toEqual([COLOURS.skin, COLOURS.hair, COLOURS.eyes]);
    expect(partTints('cloth', COLOURS)).toEqual([COLOURS.top, COLOURS.bottoms, COLOURS.shoes]);
    expect(partTints('hair', COLOURS)).toEqual([COLOURS.hair, COLOURS.hair, COLOURS.hair]);
  });

  it('packs each tint after the clips and the crossfade, one texel each, with its glow under a blacklight in the alpha (#165)', () => {
    const data = new Float32Array(PERSON_TEXTURE_WIDTH * 4);
    // Skin doesn't glow: its glows are left at 0.
    packTints(data, 2, partTints('skin', COLOURS));
    const slot = texels(data, 2);
    expect(slot.slice(0, TEXEL.tints).flat().every((value) => value === 0)).toBe(true);
    expect(slot[TEXEL.tints]).toEqual([...COLOURS.skin, 0].map((value) => Math.fround(value)));
    expect(slot[TEXEL.tints + 1]).toEqual([...COLOURS.hair, 0].map((value) => Math.fround(value)));
    expect(slot[TEXEL.tints + 2]).toEqual([...COLOURS.eyes, 0].map((value) => Math.fround(value)));
    // An outfit's top, bottoms and shoes each carry their own glow.
    packTints(data, 3, partTints('cloth', COLOURS), [0.25, 0, 1]);
    expect(texels(data, 3).slice(TEXEL.tints).map((texel) => texel[3])).toEqual([0.25, 0, 1]);
  });
});
