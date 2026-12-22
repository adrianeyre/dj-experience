/**
 * The Sampler Kits (#174): 16 synthesised sounds for a Sampler Model's 16
 * pads. Every sound the Sampler can make is one `SamplerSound`, whatever
 * kernel renders it (the Sample Pads, the Drum Machine's voices, the MC's
 * shouts and the extra sounds), each with its moment (`SOUND_TIMING`) so the
 * game can judge when it lands. The Drum Machine's patterns are the Step
 * Sequencer's presets on the Drums kit.
 */
import { DRUM_PATTERN_NAMES, DRUM_PATTERNS, DRUM_STEPS, DRUM_VOICES, renderDrum, type DrumPattern, type DrumVoice } from './drums.ts';
import { MC_SHOUTS, renderShout, type McShout } from './mc.ts';
import { PAD_TIMING, renderPad, SAMPLE_PADS, type SamplePad } from './pads.ts';
import { EXTRA_SOUNDS, EXTRA_TIMING, renderExtraSound, type ExtraSound } from './sounds.ts';
import type { RenderedSound } from './synth.ts';

export const SAMPLER_SOUNDS = [...SAMPLE_PADS, ...DRUM_VOICES, ...MC_SHOUTS, ...EXTRA_SOUNDS] as const;
export type SamplerSound = (typeof SAMPLER_SOUNDS)[number];

export const isSamplerSound = (value: unknown): value is SamplerSound => SAMPLER_SOUNDS.some((sound) => sound === value);

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T => list.some((item) => item === value);

/** Pads per Sampler Kit, and steps per pad in the Step Sequencer: one bar of sixteenths. */
export const KIT_PADS = 16;
export const SEQUENCER_STEPS = DRUM_STEPS;

export interface SoundTiming {
  /** Its length in beats when it's synced to the tempo, else null. */
  lengthBeats: number | null;
  /** How many beats after it's pressed its moment lands: a build-up at its end, everything else at once. */
  landsInBeats: number;
}

/** Every sound's moment, as `PAD_TIMING` is for the Sample Pads, so the game can judge when it lands. */
export const SOUND_TIMING: Readonly<Record<SamplerSound, SoundTiming>> = Object.fromEntries(
  SAMPLER_SOUNDS.map((sound): [SamplerSound, SoundTiming] => {
    if (isOneOf<SamplePad>(SAMPLE_PADS, sound)) return [sound, PAD_TIMING[sound]];
    if (isOneOf<ExtraSound>(EXTRA_SOUNDS, sound)) return [sound, EXTRA_TIMING[sound]];
    return [sound, { lengthBeats: null, landsInBeats: 0 }];
  }),
) as Record<SamplerSound, SoundTiming>;

/** The preset kits, 16 pads each, in pad order (top left first). */
export const SAMPLER_KITS = {
  drums: ['kick', 'clap', 'closedHat', 'openHat', 'snare', 'rim', 'shaker', 'cowbell', 'lowTom', 'midTom', 'highTom', 'conga', 'crash', 'ride', 'clave', 'subKick'],
  fx: ['airhorn', 'riser', 'downlifter', 'impact', 'siren', 'laser', 'zap', 'alarm', 'sweepUp', 'sweepDown', 'reverseCymbal', 'whoosh', 'snareRoll', 'subDrop', 'scratch', 'bleep'],
  hype: [
    'hey',
    'yeah',
    'hoHo',
    'airhorn',
    'chopAh',
    'chopOh',
    'chopEe',
    'chopWoo',
    'stabMinor',
    'stabMajor',
    'stabSeventh',
    'organStab',
    'brassStab',
    'hoover',
    'bassStab',
    'pluck',
  ],
} as const satisfies Record<string, readonly SamplerSound[]>;
export type SamplerKit = keyof typeof SAMPLER_KITS;
export const SAMPLER_KIT_NAMES = Object.keys(SAMPLER_KITS) as SamplerKit[];

export const isSamplerKit = (value: unknown): value is SamplerKit => typeof value === 'string' && Object.hasOwn(SAMPLER_KITS, value);

/** What each kit is called, for screens and pickers. */
export const SAMPLER_KIT_LABELS: Readonly<Record<SamplerKit, string>> = { drums: 'Drums', fx: 'FX', hype: 'Hype' };

/**
 * The Step Sequencer's presets: the Drum Machine's patterns (ADR-0049), one
 * row per pad of the Drums kit (`x` plays the step, `.` rests). Pads the
 * pattern doesn't use are empty.
 */
export const SEQUENCER_PRESETS: Readonly<Record<DrumPattern, readonly string[]>> = Object.fromEntries(
  DRUM_PATTERN_NAMES.map((pattern) => [
    pattern,
    SAMPLER_KITS.drums.map((sound): string => (isOneOf<DrumVoice>(DRUM_VOICES, sound) ? DRUM_PATTERNS[pattern][sound] : '.'.repeat(SEQUENCER_STEPS))),
  ]),
) as unknown as Record<DrumPattern, readonly string[]>;

/** The kit a preset plays on. */
export const SEQUENCER_PRESET_KIT: SamplerKit = 'drums';

/** An empty pattern: 16 pads of 16 rests. */
export const EMPTY_STEPS: readonly string[] = Array.from({ length: KIT_PADS }, () => '.'.repeat(SEQUENCER_STEPS));

/** Renders any Sampler sound. `beatSeconds` is one beat at the tempo it syncs to; only sounds with a `lengthBeats` use it. */
export function renderSamplerSound(sound: SamplerSound, sampleRate: number, beatSeconds: number): RenderedSound {
  if (isOneOf<SamplePad>(SAMPLE_PADS, sound)) return renderPad(sound, sampleRate, beatSeconds);
  if (isOneOf<DrumVoice>(DRUM_VOICES, sound)) return renderDrum(sound, sampleRate);
  if (isOneOf<McShout>(MC_SHOUTS, sound)) return renderShout(sound, sampleRate);
  return renderExtraSound(sound, sampleRate, beatSeconds);
}

/** The key a rendered sound is kept under: synced sounds again for each tempo, to the nearest millisecond of beat. */
export function soundKey(sound: SamplerSound, beatSeconds: number): string {
  return SOUND_TIMING[sound].lengthBeats === null ? `sound:${sound}` : `sound:${sound}:${beatSeconds.toFixed(3)}`;
}
