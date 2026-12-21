import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_PARAMS } from '../src/params.ts';
import { replay } from '../src/simulation.ts';
import { Scenario } from './scenario.ts';
import type { Genre } from '../src/genre.ts';

const { favouredPerSecond } = DEFAULT_GAME_PARAMS.genreFit;

/** Ten seconds of one Track on the left Deck, with its Genre, at a Venue that favours Techno. */
function energyAfter(genre: Genre | null, { favouredGenres = ['Techno'] as Genre[], gain = 1, seconds = 10 } = {}) {
  const scenario = new Scenario({ favouredGenres });
  scenario.set('left', { trackName: 'track.wav', genre });
  scenario.play('left', null, { gain });
  scenario.loadedGenres = genre ? [genre] : [];
  // No Requests in the way: the first comes after the gap.
  scenario.run(seconds);
  return scenario;
}

describe('Venue Genre fit (PRD §6.6)', () => {
  it('gives a Crowd Energy bonus while a favoured Genre is on the Lead Deck', () => {
    const favoured = energyAfter('Techno').simulation.getSnapshot();
    const other = energyAfter('House').simulation.getSnapshot();
    expect(favoured.crowdEnergy - other.crowdEnergy).toBeCloseTo(favouredPerSecond * 10, 1);
    expect(favoured.genreFit).toEqual({ favouredGenres: ['Techno'], leadGenre: 'Techno', favoured: true });
    expect(other.genreFit.favoured).toBe(false);
  });

  it('gives a Track with no Genre no bonus and no penalty', () => {
    const none = energyAfter(null).simulation.getSnapshot();
    const unfavoured = energyAfter('House').simulation.getSnapshot();
    expect(none.crowdEnergy).toBe(unfavoured.crowdEnergy);
    expect(none.crowdEnergy).toBe(DEFAULT_GAME_PARAMS.energy.start);
    expect(none.genreFit).toMatchObject({ leadGenre: null, favoured: false });
  });

  it('gives no bonus at a Venue with no favoured Genres', () => {
    expect(energyAfter('Techno', { favouredGenres: [] }).simulation.getSnapshot().crowdEnergy).toBe(DEFAULT_GAME_PARAMS.energy.start);
  });

  it('counts only the Lead Deck, heard on the master', () => {
    // A favoured Track on the quieter Deck adds nothing.
    const scenario = new Scenario({ favouredGenres: ['Techno'] });
    scenario.set('left', { trackName: 'house.wav', genre: 'House' }).play('left', null, { gain: 1 });
    scenario.set('right', { trackName: 'techno.wav', genre: 'Techno' }).play('right', null, { gain: 0.05 });
    scenario.loadedGenres = ['House', 'Techno'];
    const snapshot = scenario.run(5);
    expect(snapshot.leadDeck).toBe('left');
    expect(snapshot.genreFit.favoured).toBe(false);
    // Barely audible on the master: no bonus either.
    expect(energyAfter('Techno', { gain: 0.05 }).simulation.getSnapshot().genreFit.favoured).toBe(false);
  });

  it('takes the favoured Genres from a command when the Venue arrives after the Set starts, and replays', () => {
    const scenario = new Scenario();
    scenario.set('left', { trackName: 'track.wav', genre: 'Techno' }).play('left', null, { gain: 1 });
    scenario.loadedGenres = ['Techno'];
    scenario.run(2);
    expect(scenario.simulation.getSnapshot().genreFit.favoured).toBe(false);
    scenario.command({ type: 'game.setFavouredGenres', genres: ['Techno', 'House'] });
    const snapshot = scenario.run(2);
    expect(snapshot.genreFit).toMatchObject({ favouredGenres: ['House', 'Techno'], favoured: true });
    expect(replay(scenario.recording()).at(-1)).toEqual(snapshot);
  });
});
