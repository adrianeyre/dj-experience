/** The Tutorial's Tracks (PRD §8.5, #82): which bundled Tracks it uses, and which Deck each goes on. */
import type { DeckId } from '@dj-experience/audio-engine';
import type { TutorialStepId, TutorialTrack, TutorialTracks } from '@dj-experience/game';

/**
 * The Tutorial's two bundled Tracks: both House, at 124 and 122 BPM, so
 * matching their tempo is a real step. Named as the Track picker names them
 * on a Deck (checked against the bundled Tracks' manifest by a unit test).
 */
export const TUTORIAL_TRACKS: TutorialTracks = {
  first: { id: 'last-train-home', title: 'Last Train Home', name: 'DJ Experience – Last Train Home' },
  second: { id: 'sunday-organ', title: 'Sunday Organ', name: 'DJ Experience – Sunday Organ' },
};

/** Which Deck each Tutorial step loads a Track onto, for "Load it for me". */
export const TUTORIAL_LOADS: Partial<Record<TutorialStepId, { deck: DeckId; track: TutorialTrack }>> = {
  'load-first': { deck: 'left', track: TUTORIAL_TRACKS.first },
  'load-second': { deck: 'right', track: TUTORIAL_TRACKS.second },
};

