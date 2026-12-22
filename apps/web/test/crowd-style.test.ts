import { DEFAULT_GAME_PARAMS, GENRES } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import type { CrowdClip } from '../src/app/assets/manifest.ts';
import { clipFor, hasStyle } from '../src/app/booth3d/crowd-dance.ts';
import { crowdLayout } from '../src/app/booth3d/crowd-pose.ts';
import { DANCE_STYLES, danceStyle, GENRE_STYLES, isDanceStyle, STYLE_SPREAD_BEATS, StyleShift, switchBeat } from '../src/app/booth3d/crowd-style.ts';
import { danceTarget, handsUpIn, type PersonState } from '../src/app/booth3d/people-crowd.ts';
import { DEFAULT_CROWD_BEHAVIOUR } from '../src/app/venue/config.ts';

// Genre-specific Dance Styles (#164, ADR-0054): the Lead Deck's Genre picks
// the crowd's style, the style's loops take the place of the general club
// loops in the nodding, dancing and jumping Energy Groups, and people switch
// over a few beats.

const clip = (id: string, group: string, beats: number, row: number, extra: Partial<CrowdClip> = {}): CrowdClip => ({ id, group, beats, bpm: 120, row, frames: beats * 8, ...extra });

/** The general club loops, one drum and bass style's own loops with their timings, and a reaction. */
const CLIPS: Record<string, CrowdClip> = Object.fromEntries(
  [
    clip('idle-wait', 'idle', 8, 0),
    clip('groove-nod', 'groove', 4, 64),
    clip('dance-111', 'dance', 8, 96),
    clip('dance-111-half-time', 'dance', 16, 96, { bpm: 240, timing: 'half-time', of: 'dance-111' }),
    clip('jump-pogo', 'jump', 4, 160),
    clip('jump-hands-up', 'jump', 4, 192),
    clip('boo', 'reaction', 4, 224),
    clip('skank-groove-nod', 'groove', 4, 256, { style: 'skank' }),
    clip('skank-dance-skank', 'dance', 4, 288, { style: 'skank' }),
    clip('skank-dance-skank-half-time', 'dance', 8, 288, { bpm: 240, style: 'skank', timing: 'half-time', of: 'skank-dance-skank' }),
    clip('skank-dance-shuffle', 'dance', 4, 320, { style: 'skank' }),
    clip('skank-jump-gun-fingers', 'jump', 4, 352, { style: 'skank' }),
    clip('skank-jump-hands-up', 'jump', 4, 384, { style: 'skank' }),
  ].map((entry) => [entry.id, entry]),
);
const animations = { clips: CLIPS };
const people = crowdLayout();
const thresholds = DEFAULT_GAME_PARAMS.crowd;
/** Someone at a jumping Crowd Energy where the whole crowd jumps and raises its hands. */
const state = (changes: Partial<PersonState> = {}): PersonState => ({
  feel: { energy: 99, boo: 0, uneasy: 0 },
  role: { age: 'adult', prop: null },
  behaviour: { ...DEFAULT_CROWD_BEHAVIOUR, handsUp: 1, jump: 1 },
  thresholds,
  turnedAway: false,
  ...changes,
});

describe('the Dance Style for the Lead Deck’s Genre', () => {
  it('gives drum and bass the skank, house footwork, techno stomping and disco the wedding conga', () => {
    expect(danceStyle('Drum & Bass')).toBe('skank');
    expect(danceStyle('House')).toBe('footwork');
    expect(danceStyle('Techno')).toBe('stomp');
    expect(danceStyle('Disco')).toBe('conga');
  });

  it('dances neighbouring Genres in the same style, and keeps the general club style for the rest', () => {
    expect(danceStyle('Breakbeat')).toBe('skank');
    expect(danceStyle('Tech House')).toBe('footwork');
    expect(danceStyle('UK Garage')).toBe('footwork');
    expect(danceStyle('Trance')).toBe('stomp');
    expect(danceStyle('Hip-Hop')).toBe('club');
    expect(danceStyle('Downtempo')).toBe('club');
  });

  it('keeps the general club style for a Track with no Genre, or nothing on the Lead Deck', () => {
    expect(danceStyle(null)).toBe('club');
    expect(danceStyle(undefined)).toBe('club');
  });

  it('has a style for every Genre, and every style but club for at least one Genre', () => {
    for (const genre of GENRES) expect(isDanceStyle(GENRE_STYLES[genre]), genre).toBe(true);
    for (const style of DANCE_STYLES.filter((s) => s !== 'club')) expect(Object.values(GENRE_STYLES), style).toContain(style);
    expect(isDanceStyle('polka')).toBe(false);
  });
});

describe('a style’s loops in the Energy Groups', () => {
  it('picks each person’s loop from the style’s own loops in the nodding, dancing and jumping groups', () => {
    for (const person of people.slice(0, 40)) {
      expect(clipFor('groove', person, animations, null, undefined, 'skank')!.id).toBe('skank-groove-nod');
      expect(['skank-dance-skank', 'skank-dance-shuffle']).toContain(clipFor('dance', person, animations, null, undefined, 'skank')!.id);
      expect(['skank-jump-gun-fingers', 'skank-jump-hands-up']).toContain(clipFor('jump', person, animations, null, undefined, 'skank')!.id);
    }
  });

  it('spreads the crowd over the style’s loops', () => {
    const picks = new Set(people.map((person) => clipFor('dance', person, animations, null, undefined, 'skank')!.id));
    expect(picks).toEqual(new Set(['skank-dance-skank', 'skank-dance-shuffle']));
  });

  it('never picks a style’s loops in the general club style', () => {
    for (const person of people) {
      for (const group of ['idle', 'groove', 'dance', 'jump']) expect(clipFor(group, person, animations)!.style, group).toBeUndefined();
    }
  });

  it('keeps the shared idle sway and reactions, and the general loops for a style the assets lack', () => {
    const person = people[0]!;
    expect(clipFor('idle', person, animations, null, undefined, 'skank')!.id).toBe('idle-wait');
    expect(clipFor('boo', person, animations, null, undefined, 'skank')!.id).toBe('boo');
    expect(clipFor('groove', person, animations, null, undefined, 'stomp')!.id).toBe('groove-nod');
    expect(hasStyle(animations, 'skank')).toBe(true);
    expect(hasStyle(animations, 'stomp')).toBe(false);
    expect(hasStyle(animations, 'club')).toBe(true);
  });

  it('plays a style’s half-time versions for a very fast Track, as the general loops do', () => {
    const person = people.find((p) => clipFor('dance', p, animations, null, undefined, 'skank')!.id === 'skank-dance-skank')!;
    expect(clipFor('dance', person, animations, 'half-time', undefined, 'skank')!.id).toBe('skank-dance-skank-half-time');
  });

  it('keeps hands up for those who raise them, from the style’s own hands-up jump', () => {
    let handsUp = 0;
    let jumping = 0;
    for (const person of people) {
      const target = danceTarget(person, state({ style: 'skank' }), animations, null);
      // Those who don't jump cheer, a clip these assets leave out.
      const top = target[0]?.clip;
      if (top?.kind !== 'jump') continue;
      jumping += 1;
      expect(top.clip.style).toBe('skank');
      if (handsUpIn(top)) handsUp += 1;
    }
    expect(jumping).toBeGreaterThan(people.length / 2);
    expect(handsUp).toBeGreaterThan(0);
    expect(handsUp).toBeLessThan(jumping);
  });

  it('dances the general club loops with no style given', () => {
    const target = danceTarget(people[0]!, { feel: { energy: 60, boo: 0, uneasy: 0 }, role: { age: 'adult', prop: null }, behaviour: DEFAULT_CROWD_BEHAVIOUR, thresholds, turnedAway: false }, animations, null);
    for (const { clip: played } of target) expect(played.clip.style).toBeUndefined();
  });
});

describe('moving the crowd into a new style', () => {
  it('starts in the general club style', () => {
    const shift = new StyleShift();
    expect(shift.style).toBe('club');
    for (const person of people) expect(shift.styleOf(person, 0)).toBe('club');
  });

  it('switches each person on a whole beat of their own, everyone within a few beats', () => {
    const shift = new StyleShift();
    shift.set('skank', 10.4);
    const switched = (beats: number) => people.filter((person) => shift.styleOf(person, beats) === 'skank').length;
    // Nobody switches before the next whole beat.
    expect(switched(10.9)).toBe(0);
    // A share of the floor switches on each beat after it, and everyone within STYLE_SPREAD_BEATS.
    const counts = [11, 12, 13, 14].map((beat) => switched(beat + 0.01));
    for (let n = 1; n < counts.length; n += 1) expect(counts[n]!).toBeGreaterThan(counts[n - 1]!);
    expect(counts[0]!).toBeGreaterThan(0);
    expect(switched(11 + STYLE_SPREAD_BEATS)).toBe(people.length);
    expect(shift.settled(11 + STYLE_SPREAD_BEATS)).toBe(true);
    expect(shift.settled(13)).toBe(false);
  });

  it('gives neighbours different beats to switch on', () => {
    const beats = new Set(people.slice(0, 20).map(switchBeat));
    expect(beats.size).toBe(STYLE_SPREAD_BEATS);
    for (const person of people) {
      expect(switchBeat(person)).toBeGreaterThanOrEqual(0);
      expect(switchBeat(person)).toBeLessThan(STYLE_SPREAD_BEATS);
    }
  });

  it('shifts again from the style it was moving into when the Lead Deck’s Genre changes mid-shift', () => {
    const shift = new StyleShift();
    shift.set('skank', 0);
    shift.set('stomp', 2);
    for (const person of people) expect(['skank', 'stomp']).toContain(shift.styleOf(person, 2.5));
    for (const person of people) expect(shift.styleOf(person, 2 + STYLE_SPREAD_BEATS)).toBe('stomp');
  });

  it('does nothing when the style stays the same', () => {
    const shift = new StyleShift();
    shift.set('conga', 0);
    shift.set('conga', 3);
    for (const person of people) expect(shift.styleOf(person, STYLE_SPREAD_BEATS)).toBe('conga');
  });
});
