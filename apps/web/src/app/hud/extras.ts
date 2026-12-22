/**
 * What the Extras panel shows (PRD §4.4): names for the sample pads, every
 * Sampler Kit sound and the Drum Machine patterns, what the sampler is synced to, and a word on how the
 * crowd took the last effect, pad or MC shout (ADR-0049). Pure, so Vitest
 * checks the wording.
 */
import { MC_SHOUT_WORDS, type DeckId, type DrumPattern, type EffectType, type McShout, type SamplePad, type SamplerSnapshot, type SamplerSound, type SamplerSync } from '@dj-experience/audio-engine';
import type { GameEvent } from '@dj-experience/game';

/** Every sound a Sample Pad can play, by name (#174). */
export const SOUND_LABELS: Readonly<Record<SamplerSound, string>> = {
  airhorn: 'Airhorn',
  riser: 'Riser',
  downlifter: 'Downlifter',
  impact: 'Impact',
  kick: 'Kick',
  clap: 'Clap',
  closedHat: 'Closed hat',
  openHat: 'Open hat',
  hey: 'Hey!',
  yeah: 'Yeah!',
  hoHo: 'Ho! Ho!',
  snare: 'Snare',
  rim: 'Rim',
  lowTom: 'Low tom',
  midTom: 'Mid tom',
  highTom: 'High tom',
  shaker: 'Shaker',
  crash: 'Crash',
  ride: 'Ride',
  cowbell: 'Cowbell',
  clave: 'Clave',
  subKick: 'Sub kick',
  conga: 'Conga',
  siren: 'Siren',
  laser: 'Laser',
  sweepUp: 'Sweep up',
  sweepDown: 'Sweep down',
  reverseCymbal: 'Reverse cymbal',
  subDrop: 'Sub drop',
  zap: 'Zap',
  whoosh: 'Whoosh',
  scratch: 'Scratch',
  snareRoll: 'Snare roll',
  alarm: 'Alarm',
  bleep: 'Bleep',
  chopAh: 'Chop “ah”',
  chopOh: 'Chop “oh”',
  chopEe: 'Chop “ee”',
  chopWoo: 'Chop “woo”',
  stabMinor: 'Minor stab',
  stabMajor: 'Major stab',
  stabSeventh: 'Seventh stab',
  organStab: 'Organ stab',
  brassStab: 'Brass stab',
  hoover: 'Hoover',
  bassStab: 'Bass stab',
  pluck: 'Pluck',
};

export const PAD_LABELS: Readonly<Record<SamplePad, string>> = { airhorn: SOUND_LABELS.airhorn, riser: SOUND_LABELS.riser, downlifter: SOUND_LABELS.downlifter, impact: SOUND_LABELS.impact };

/** A Sampler Model's sync switch, as printed. */
export const SYNC_LABELS: Readonly<Record<SamplerSync, string>> = { auto: 'Auto', left: 'Left Deck', right: 'Right Deck', free: 'Free' };

export const PATTERN_LABELS: Readonly<Record<DrumPattern, string>> = {
  fourToTheFloor: 'Four to the floor',
  house: 'House',
  techno: 'Techno',
  breakbeat: 'Breakbeat',
};

const EFFECT_NAMES: Readonly<Record<EffectType, string>> = { echo: 'echo', reverb: 'reverb', flanger: 'flanger', sweep: 'sweep filter' };

const DECK_NAMES: Readonly<Record<DeckId, string>> = { left: 'Left Deck', right: 'Right Deck' };

/** What the sampler follows: the Deck it's locked to and the tempo. */
export function syncLine(sampler: Pick<SamplerSnapshot, 'syncDeck' | 'bpm'>): string {
  const bpm = `${sampler.bpm.toFixed(1)} BPM`;
  return sampler.syncDeck ? `Locked to the ${DECK_NAMES[sampler.syncDeck]}, ${bpm}` : `Free running, ${bpm}`;
}

/** How the crowd took an extra, as a short line, and whether it went well. */
export interface ExtraReaction {
  tone: 'good' | 'neutral' | 'bad';
  text: string;
}

/** The crowd's reaction to an effect, a pad or a shout, or null for other events and for an effect that earned nothing. */
export function extraReaction(event: GameEvent): ExtraReaction | null {
  if (event.type !== 'ExtraUsed') return null;
  const { extra, name, judgement } = event;
  const what =
    extra === 'mc'
      ? `“${MC_SHOUT_WORDS[name as McShout] ?? name}”`
      : extra === 'samplePad'
        ? `The ${(SOUND_LABELS[name as SamplerSound] ?? name).toLowerCase()}`
        : `The ${EFFECT_NAMES[name as EffectType] ?? name}`;
  switch (judgement) {
    case 'good':
      return { tone: 'good', text: extra === 'mc' ? `${what} The crowd roars back` : `${what} landed. The crowd loved it` };
    case 'overused':
      return { tone: 'bad', text: extra === 'effect' ? `${what} has been on too long. The crowd is tiring of it` : `Too much! The crowd is tiring of it` };
    default:
      if (extra === 'effect') return null;
      return { tone: 'neutral', text: extra === 'mc' ? `${what} Shout in the run-up to the next big moment` : `${what} played. Time it to the next big moment` };
  }
}

/** A beat length as a fraction, as an on-board effect's beats are shown: "1/4", "1/2", "3/4" or "1". */
export const beatsText = (beats: number): string => (beats === 1 ? '1' : beats === 0.75 ? '3/4' : `1/${Math.round(1 / beats)}`);
