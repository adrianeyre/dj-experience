import { describe, expect, it } from 'vitest';
import { extraReaction, syncLine } from '../src/app/hud/extras.ts';

/** What the Extras panel says (#103, #104, #105): what the sampler follows, and how the crowd took an extra. */

describe('the Extras panel', () => {
  it('says what the sampler is locked to, and its tempo', () => {
    expect(syncLine({ syncDeck: 'left', bpm: 124.04 })).toBe('Locked to the Left Deck, 124.0 BPM');
    expect(syncLine({ syncDeck: null, bpm: 120 })).toBe('Free running, 120.0 BPM');
  });

  it('cheers a good pad, shout or effect, and warns of overuse', () => {
    expect(extraReaction({ type: 'ExtraUsed', extra: 'mc', name: 'hey', judgement: 'good' })).toEqual({ tone: 'good', text: '“Hey!” The crowd roars back' });
    expect(extraReaction({ type: 'ExtraUsed', extra: 'samplePad', name: 'airhorn', judgement: 'good' })).toEqual({ tone: 'good', text: 'The airhorn landed. The crowd loved it' });
    expect(extraReaction({ type: 'ExtraUsed', extra: 'effect', name: 'sweep', judgement: 'good' })?.text).toBe('The sweep filter landed. The crowd loved it');
    expect(extraReaction({ type: 'ExtraUsed', extra: 'samplePad', name: 'riser', judgement: 'overused' })).toEqual({ tone: 'bad', text: 'Too much! The crowd is tiring of it' });
    expect(extraReaction({ type: 'ExtraUsed', extra: 'effect', name: 'echo', judgement: 'overused' })?.text).toBe('The echo has been on too long. The crowd is tiring of it');
  });

  it('nudges towards better timing, and ignores other events', () => {
    expect(extraReaction({ type: 'ExtraUsed', extra: 'samplePad', name: 'impact', judgement: 'neutral' })).toEqual({ tone: 'neutral', text: 'The impact played. Time it to the next big moment' });
    expect(extraReaction({ type: 'ExtraUsed', extra: 'mc', name: 'hoHo', judgement: 'neutral' })?.text).toBe('“Ho! Ho!” Shout in the run-up to the next big moment');
    expect(extraReaction({ type: 'TransitionStarted' })).toBeNull();
  });
});
