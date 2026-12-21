import { describe, expect, it } from 'vitest';
import { formatCountdown, genreFitLine, requestModel, requestOutcome, requestShout } from '../src/app/hud/request.ts';

/** What the HUD shows for Requests (#73) and Venue Genre fit (#74). */

describe('the Request in the HUD', () => {
  it('shows nothing with no open Request', () => {
    expect(requestModel({ request: null })).toBeNull();
  });

  it('shows the Genre and the time left, urgent near the end', () => {
    expect(requestModel({ request: { genre: 'Techno', seconds: 30.2, windowSeconds: 120, seed: 0.3 } })).toEqual({
      genre: 'Techno',
      secondsLeft: 90,
      fractionLeft: expect.closeTo(89.8 / 120, 5),
      urgent: false,
    });
    expect(requestModel({ request: { genre: 'Techno', seconds: 110, windowSeconds: 120, seed: 0.3 } })?.urgent).toBe(true);
    expect(formatCountdown(90)).toBe('1:30');
    expect(formatCountdown(4.2)).toBe('0:05');
  });

  it('words the crowd member’s shout from the seed, naming the Genre', () => {
    expect(requestShout('Disco', 0)).toBe('Play some Disco!');
    expect(requestShout('Disco', 0.99)).toBe('Disco, please!');
    expect(requestShout('Disco', 0.4)).toBe(requestShout('Disco', 0.4));
  });

  it('says when a Request is met, missed or dropped', () => {
    expect(requestOutcome({ type: 'RequestMet', genre: 'House', seconds: 10 })?.kind).toBe('met');
    expect(requestOutcome({ type: 'RequestMissed', genre: 'House' })?.text).toContain('House');
    expect(requestOutcome({ type: 'RequestWithdrawn', genre: 'House' })?.kind).toBe('withdrawn');
    expect(requestOutcome({ type: 'TransitionStarted' })).toBeNull();
  });
});

describe('Venue Genre fit in the HUD', () => {
  it('names the favoured Genres, and says when the crowd is enjoying one', () => {
    expect(genreFitLine({ genreFit: { favouredGenres: ['House', 'Tech House', 'Techno'], leadGenre: null, favoured: false } }, 'the Club')).toEqual({
      favoured: false,
      text: 'The Club loves House, Tech House and Techno',
    });
    expect(genreFitLine({ genreFit: { favouredGenres: ['House', 'Techno'], leadGenre: 'Techno', favoured: true } }, 'the Club')).toEqual({ favoured: true, text: 'The Club loves Techno' });
    expect(genreFitLine({ genreFit: { favouredGenres: [], leadGenre: 'Techno', favoured: false } }, 'the Club')).toBeNull();
  });
});
