import { createEngine, type EngineEvent } from '@dj-experience/audio-engine';
import { createFakeBackend } from '@dj-experience/audio-engine/testing';
import { decodeWav, loadFixture } from '#fixtures';
import { describe, expect, it } from 'vitest';
import { isLandedDrop, leadDeck } from '../src/index.ts';

const gains = (left: number, right: number) => ({
  channels: { left: { audibleGain: left }, right: { audibleGain: right } },
}) as Parameters<typeof leadDeck>[0];

describe('leadDeck', () => {
  it('counts a Deck with no Track, or not playing, as silent when given the Decks', () => {
    const level = gains(1, 1);
    expect(leadDeck(level)).toBeNull();
    const track = { fileName: 'a.wav' };
    expect(leadDeck(level, { left: { track, playing: true }, right: { track: null, playing: false } })).toBe('left');
    expect(leadDeck(level, { left: { track, playing: false }, right: { track, playing: true } })).toBe('right');
    expect(leadDeck(level, { left: { track, playing: false }, right: { track, playing: false } })).toBeNull();
  });

  it('is the Deck with the highest Audible Gain', () => {
    expect(leadDeck(gains(1, 0.2))).toBe('left');
    expect(leadDeck(gains(0.1, 0.9))).toBe('right');
  });

  it('is nobody when both are silent or exactly level', () => {
    expect(leadDeck(gains(0, 0))).toBeNull();
    expect(leadDeck(gains(0.5, 0.5))).toBeNull();
    // The crossfader centre: cos and sin of π/4 can differ by an ulp.
    expect(leadDeck(gains(Math.SQRT1_2, Math.SQRT1_2 * (1 - Number.EPSILON)))).toBeNull();
  });
});

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function playDropOnBothDecks(crossfader: number) {
  const backend = createFakeBackend({
    sampleRate: 48_000,
    decode: async (data) => {
      const { sampleRate, samples } = decodeWav(new Uint8Array(data));
      return { sampleRate, channels: [samples] };
    },
  });
  const engine = createEngine({ backend });
  const landed: EngineEvent[] = [];
  const crossed: EngineEvent[] = [];
  engine.subscribe((event) => {
    if (event.type === 'DropCrossed') crossed.push(event);
    if (isLandedDrop(event, engine.getSnapshot())) landed.push(event);
  });
  engine.send({ type: 'engine.start' });
  await settle();
  const fixture = await loadFixture('drop-128');
  for (const deck of ['left', 'right'] as const) {
    engine.send({ type: 'deck.load', deck, file: new Blob([fixture.wav as Uint8Array<ArrayBuffer>]), fileName: 'drop-128.wav' });
  }
  await settle();
  backend.advance(0.01);
  engine.send({ type: 'mixer.setCrossfader', position: crossfader });
  for (const deck of ['left', 'right'] as const) {
    engine.send({ type: 'deck.seek', deck, seconds: fixture.truth.drops[0]!.time - 0.5 });
    engine.send({ type: 'deck.play', deck });
  }
  backend.advance(1);
  return { landed, crossed };
}

describe('landed Drops', () => {
  it('counts a Drop crossed by both Decks only once, on the Lead Deck', async () => {
    const { landed, crossed } = await playDropOnBothDecks(-1);
    expect(crossed.map((event) => 'deck' in event && event.deck).toSorted()).toEqual(['left', 'right']);
    expect(landed).toEqual([expect.objectContaining({ type: 'DropCrossed', deck: 'left' })]);
  });

  it('counts the right Deck when it leads', async () => {
    const { landed } = await playDropOnBothDecks(1);
    expect(landed).toEqual([expect.objectContaining({ deck: 'right' })]);
  });

  it('ignores every other event', () => {
    expect(isLandedDrop({ type: 'TrackEnded', deck: 'left' }, { mixer: gains(1, 0) as never })).toBe(false);
  });
});
