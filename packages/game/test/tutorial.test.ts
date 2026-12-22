/**
 * The Tutorial (#82, PRD §8.5): each step checks the engine and the game
 * before moving on, and the Tutorial sets the Booth up, and shows the player
 * how, through the command API.
 */
import type { BeatGrid, EngineCommand } from '@dj-experience/audio-engine';
import { describe, expect, it } from 'vitest';
import {
  advanceTutorial,
  startTutorial,
  TUTORIAL_STEP_IDS,
  TUTORIAL_STEPS,
  tutorialSetup,
  type GameSnapshot,
  type TutorialInput,
  type TutorialSnapshot,
  type TutorialTracks,
} from '../src/index.ts';

const TRACKS: TutorialTracks = {
  first: { id: 'last-train-home', name: 'DJ Experience – Last Train Home', title: 'Last Train Home' },
  second: { id: 'sunday-organ', name: 'DJ Experience – Sunday Organ', title: 'Sunday Organ' },
};
const grid = (bpm: number): BeatGrid => ({ bpm, firstDownbeatSeconds: 0, beatsPerBar: 4, confidence: 1, edited: false });

interface DeckState {
  track: string | null;
  grid: BeatGrid | null;
  playing: boolean;
  positionSeconds: number;
  tempoRate: number;
  gain: number;
  cue: boolean;
  eq: number[];
}

const deckInput = (state: DeckState) => ({
  track: state.track ? { fileName: state.track, durationSeconds: 120 } : null,
  beatGrid: state.grid,
  playing: state.playing,
  positionSeconds: state.positionSeconds,
  rate: state.playing ? state.tempoRate : 0,
  bpm: state.grid ? state.grid.bpm * state.tempoRate : null,
  tempo: { fader: 0, range: 10 as const, rate: state.tempoRate },
});
const channelInput = (state: DeckState) => ({ audibleGain: state.gain, cue: state.cue, eq: [...state.eq] });

/** A Booth as the Tutorial reads it, with only what it checks. */
class Booth {
  decks: Record<'left' | 'right', DeckState> = {
    left: { track: null, grid: null, playing: false, positionSeconds: 0, tempoRate: 1, gain: 1, cue: false, eq: [0, 0, 0] },
    right: { track: null, grid: null, playing: false, positionSeconds: 0, tempoRate: 1, gain: 0, cue: false, eq: [0, 0, 0] },
  };
  crossfader = 0;
  game: GameSnapshot | null = null;

  input(): TutorialInput {
    return {
      engine: {
        decks: { left: deckInput(this.decks.left), right: deckInput(this.decks.right) },
        mixer: {
          eqBands: ['low', 'mid', 'high'],
          channels: { left: channelInput(this.decks.left), right: channelInput(this.decks.right) },
          crossfader: { position: this.crossfader },
        },
      } as unknown as TutorialInput['engine'],
      game: this.game,
    };
  }
}

const gameWith = (changes: { musicStarted?: boolean; cleanTransitions?: number; leadDeck?: 'left' | 'right' | null }): GameSnapshot =>
  ({ musicStarted: changes.musicStarted ?? true, leadDeck: changes.leadDeck ?? 'left', counts: { cleanTransitions: changes.cleanTransitions ?? 0 } }) as unknown as GameSnapshot;

/** Checks the Booth for `seconds` at the game's 20 ticks a second. */
function run(tutorial: TutorialSnapshot, booth: Booth, seconds: number): TutorialSnapshot {
  let state = tutorial;
  for (let tick = 0; tick < Math.round(seconds * 20); tick += 1) {
    state = advanceTutorial(state, booth.input(), TRACKS, 0.05);
    for (const deck of Object.values(booth.decks)) if (deck.playing) deck.positionSeconds += deck.tempoRate * 0.05;
  }
  return state;
}

describe('The Tutorial’s steps', () => {
  it('cover loading a Track, playing, cueing the second in headphones, matching tempo, nudging into phase, and blending with EQ and the crossfader', () => {
    expect(TUTORIAL_STEP_IDS).toEqual(['load-first', 'play-first', 'load-second', 'cue-second', 'match-tempo', 'nudge-phase', 'blend']);
    expect(TUTORIAL_STEPS.map((step) => step.title)).toEqual([
      'Load a Track',
      'Play it to the crowd',
      'Load the next Track',
      'Cue it in your headphones',
      'Match the tempo',
      'Nudge it into phase',
      'Blend it in',
    ]);
    expect(TUTORIAL_STEPS[0]!.instruction(TRACKS)).toContain('Last Train Home');
    expect(TUTORIAL_STEPS[2]!.instruction(TRACKS)).toContain('Sunday Organ');
  });

  it('move on only when the engine and the game say the step is done', () => {
    const booth = new Booth();
    let tutorial = startTutorial();
    expect(tutorial).toMatchObject({ step: 0, stepId: 'load-first', finished: false });

    // A different Track doesn't count, and nor does the right one before its analysis.
    booth.decks.left.track = 'Something else';
    booth.decks.left.grid = grid(124);
    tutorial = run(tutorial, booth, 1);
    expect(tutorial.stepId).toBe('load-first');
    booth.decks.left = { ...booth.decks.left, track: TRACKS.first.name, grid: null };
    tutorial = run(tutorial, booth, 1);
    expect(tutorial.stepId).toBe('load-first');
    booth.decks.left.grid = grid(124);
    tutorial = run(tutorial, booth, 0.05);
    expect(tutorial.stepId).toBe('play-first');

    // Playing with the Channel fader down isn't heard; the game must have heard the music start too.
    booth.decks.left.playing = true;
    booth.decks.left.gain = 0;
    tutorial = run(tutorial, booth, 2);
    expect(tutorial.stepId).toBe('play-first');
    booth.decks.left.gain = 1;
    tutorial = run(tutorial, booth, 2);
    expect(tutorial.stepId).toBe('play-first');
    booth.game = gameWith({ musicStarted: true });
    tutorial = run(tutorial, booth, 0.5);
    expect(tutorial.stepId).toBe('play-first');
    tutorial = run(tutorial, booth, 0.6);
    expect(tutorial.stepId).toBe('load-second');

    booth.decks.right = { ...booth.decks.right, track: TRACKS.second.name, grid: grid(122) };
    tutorial = run(tutorial, booth, 0.05);
    expect(tutorial.stepId).toBe('cue-second');

    // Cued and playing, but with the Channel fader up the crowd hears it: not yet.
    booth.decks.right = { ...booth.decks.right, cue: true, playing: true, gain: 0.8 };
    tutorial = run(tutorial, booth, 1);
    expect(tutorial.stepId).toBe('cue-second');
    booth.decks.right.gain = 0;
    tutorial = run(tutorial, booth, 0.6);
    expect(tutorial.stepId).toBe('match-tempo');

    // 122 against 124 BPM: a tempo fader near, but not on, the BPM isn't a match.
    booth.decks.right.tempoRate = 123.5 / 122;
    tutorial = run(tutorial, booth, 2);
    expect(tutorial.stepId).toBe('match-tempo');
    booth.decks.right.tempoRate = 124 / 122;
    tutorial = run(tutorial, booth, 1.1);
    expect(tutorial.stepId).toBe('nudge-phase');

    // Matched but half a beat out: nudge it into phase, and hold it there.
    // In phase when the Right Deck's beats (at 122 BPM in the Track) line up with the Left's (124).
    booth.decks.right.positionSeconds = (booth.decks.left.positionSeconds + 0.24) * (124 / 122);
    tutorial = run(tutorial, booth, 3);
    expect(tutorial.stepId).toBe('nudge-phase');
    booth.decks.right.positionSeconds = booth.decks.left.positionSeconds * (124 / 122);
    tutorial = run(tutorial, booth, 1.6);
    expect(tutorial.stepId).toBe('blend');

    // A clean Transition alone isn't enough: the EQ must have been used and the crossfader taken across.
    booth.game = gameWith({ cleanTransitions: 1, leadDeck: 'right' });
    booth.crossfader = 1;
    tutorial = run(tutorial, booth, 0.5);
    expect(tutorial.stepId).toBe('blend');
    booth.game = gameWith({ cleanTransitions: 1, leadDeck: 'left' });
    booth.crossfader = 0;
    booth.decks.right = { ...booth.decks.right, gain: 0.8, eq: [-1, 0, 0] };
    tutorial = run(tutorial, booth, 0.5);
    expect(tutorial.memory.eqCut).toBe(true);
    booth.decks.right.eq = [0, 0, 0];
    booth.decks.left.gain = 0;
    booth.crossfader = 1;
    booth.game = gameWith({ cleanTransitions: 2, leadDeck: 'right' });
    tutorial = run(tutorial, booth, 0.05);
    expect(tutorial).toMatchObject({ finished: true, stepId: null, step: TUTORIAL_STEPS.length });
  });

  it('starts a held check again when it stops holding', () => {
    const booth = new Booth();
    booth.decks.left = { ...booth.decks.left, track: TRACKS.first.name, grid: grid(124), playing: true };
    booth.game = gameWith({ musicStarted: true });
    let tutorial = run(startTutorial(), booth, 0.05);
    tutorial = run(tutorial, booth, 0.6);
    expect(tutorial.heldSeconds).toBeGreaterThan(0.5);
    booth.decks.left.playing = false;
    tutorial = run(tutorial, booth, 0.05);
    expect(tutorial).toMatchObject({ stepId: 'play-first', heldSeconds: 0 });
  });
});

describe('Scripted through the command API', () => {
  it('sets the Booth up: Decks stopped, Left Channel up, Right down, crossfader centred, EQ flat, nothing cued', () => {
    const booth = new Booth();
    booth.decks.left.playing = true;
    const commands = tutorialSetup(booth.input().engine);
    expect(commands).toContainEqual({ type: 'deck.pause', deck: 'left' });
    expect(commands).not.toContainEqual({ type: 'deck.pause', deck: 'right' });
    expect(commands).toContainEqual({ type: 'mixer.setFader', deck: 'left', position: 1 });
    expect(commands).toContainEqual({ type: 'mixer.setFader', deck: 'right', position: 0 });
    expect(commands).toContainEqual({ type: 'mixer.setCrossfader', position: 0 });
    expect(commands).toContainEqual({ type: 'mixer.setEq', deck: 'right', band: 'low', value: 0 });
    expect(commands).toContainEqual({ type: 'mixer.setCue', deck: 'right', enabled: false });
  });

  it('shows the player how with commands where one go can do it', () => {
    const booth = new Booth();
    booth.decks.left = { ...booth.decks.left, grid: grid(124), playing: true };
    booth.decks.right = { ...booth.decks.right, grid: grid(122) };
    const assist = (id: string): EngineCommand[] | null => TUTORIAL_STEPS.find((step) => step.id === id)!.assist(booth.input());
    expect(assist('load-first')).toBeNull();
    expect(assist('play-first')).toContainEqual({ type: 'deck.play', deck: 'left' });
    expect(assist('cue-second')).toEqual([
      { type: 'mixer.setFader', deck: 'right', position: 0 },
      { type: 'mixer.setCue', deck: 'right', enabled: true },
      { type: 'deck.play', deck: 'right' },
    ]);
    // 124 / 122 is a 1.64% rise: 0.164 of the ±10% tempo fader.
    const [tempo] = assist('match-tempo')!;
    expect(tempo).toMatchObject({ type: 'deck.setTempo', deck: 'right' });
    expect((tempo as { fader: number }).fader).toBeCloseTo((124 / 122 - 1) / 0.1, 9);
    expect(assist('nudge-phase')).toEqual([{ type: 'deck.sync', deck: 'right' }]);
    expect(assist('blend')).toBeNull();
  });
});
