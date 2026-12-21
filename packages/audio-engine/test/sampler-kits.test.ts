/**
 * The Sampler Kits (#174, ADR-0049): 16 synthesised sounds per kit. Each new
 * sound is checked for what it contains (ADR-0025): its pitch, its envelope
 * and where its energy sits in the spectrum.
 */
import { describe, expect, it } from 'vitest';
import { DRUM_VOICES } from '../src/sampler/drums.ts';
import { isSamplerSound, KIT_PADS, renderSamplerSound, SAMPLER_KIT_NAMES, SAMPLER_KITS, SAMPLER_SOUNDS, SOUND_TIMING, soundKey, type SamplerSound } from '../src/sampler/kits.ts';
import { PAD_TIMING, SAMPLE_PADS } from '../src/sampler/pads.ts';
import {
  ALARM_HZ,
  BLEEP_HZ,
  CHOP_HZ,
  CLAVE_HZ,
  CONGA_HZ,
  COWBELL_HZ,
  EXTRA_SOUNDS,
  renderExtraSound,
  SIREN_HZ,
  SNARE_HZ,
  STAB_NOTES,
  TOM_HZ,
  type ExtraSound,
} from '../src/sampler/sounds.ts';
import type { RenderedSound } from '../src/sampler/synth.ts';

const RATE = 48_000;
/** One beat at 120 BPM. */
const BEAT = 0.5;

const cache = new Map<ExtraSound, RenderedSound>();
const render = (sound: ExtraSound) => {
  let rendered = cache.get(sound);
  if (!rendered) {
    rendered = renderExtraSound(sound, RATE, BEAT);
    cache.set(sound, rendered);
  }
  return rendered;
};
const left = (sound: ExtraSound) => render(sound).channels[0]!;

/** The energy of a signal at one frequency (Goertzel), per sample. */
function energyAt(samples: Float32Array, frequency: number): number {
  const coefficient = 2 * Math.cos((2 * Math.PI * frequency) / RATE);
  let s1 = 0;
  let s2 = 0;
  for (const sample of samples) {
    const s0 = sample + coefficient * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return (s1 * s1 + s2 * s2 - coefficient * s1 * s2) / samples.length ** 2;
}

/** Zero crossings per second: a rough measure of how bright a stretch of sound is. */
function brightness(samples: Float32Array): number {
  let crossings = 0;
  for (let i = 1; i < samples.length; i += 1) if (samples[i - 1]! < 0 !== samples[i]! < 0) crossings += 1;
  return (crossings / samples.length) * RATE;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/** A stretch of a sound, from and to fractions of its length. */
const part = (samples: Float32Array, from: number, to: number) => samples.subarray(Math.floor(samples.length * from), Math.floor(samples.length * to));
/** A stretch of a sound, in seconds. */
const window = (samples: Float32Array, from: number, to: number) => samples.subarray(Math.round(from * RATE), Math.round(to * RATE));

/** The strongest of some candidate pitches. */
function strongest(samples: Float32Array, candidates: readonly number[]): number {
  return candidates.reduce((best, hz) => (energyAt(samples, hz) > energyAt(samples, best) ? hz : best));
}

/** Candidate pitches round a target, a semitone or more apart, to check a sound's pitch is the target and not a neighbour. */
const around = (hz: number) => [hz / 1.5, hz / 1.26, hz / 1.12, hz, hz * 1.12, hz * 1.26, hz * 1.5];

describe('the Sampler Kits', () => {
  it('has three preset kits of 16 different sounds each', () => {
    expect(SAMPLER_KIT_NAMES).toEqual(['drums', 'fx', 'hype']);
    for (const kit of SAMPLER_KIT_NAMES) {
      expect(SAMPLER_KITS[kit]).toHaveLength(KIT_PADS);
      expect(new Set(SAMPLER_KITS[kit]).size).toBe(KIT_PADS);
      expect(SAMPLER_KITS[kit].every(isSamplerSound)).toBe(true);
    }
  });

  it('keeps today’s drum voices in the Drums kit and today’s pads in the FX kit', () => {
    for (const voice of DRUM_VOICES) expect(SAMPLER_KITS.drums).toContain(voice);
    for (const pad of SAMPLE_PADS) expect(SAMPLER_KITS.fx).toContain(pad);
    // And every new sound is on a pad of some kit.
    for (const sound of EXTRA_SOUNDS)
      expect(
        SAMPLER_KIT_NAMES.some((kit) => (SAMPLER_KITS[kit] as readonly SamplerSound[]).includes(sound)),
        sound,
      ).toBe(true);
  });

  it('defines each sound’s moment, so the game can judge when it lands', () => {
    for (const sound of SAMPLER_SOUNDS) {
      const { lengthBeats, landsInBeats } = SOUND_TIMING[sound];
      expect(landsInBeats).toBeGreaterThanOrEqual(0);
      // A synced build-up lands within its length; an unsynced sound lands at once.
      if (lengthBeats === null) expect(landsInBeats, sound).toBe(0);
      else expect(landsInBeats, sound).toBeLessThanOrEqual(lengthBeats);
    }
    for (const pad of SAMPLE_PADS) expect(SOUND_TIMING[pad]).toEqual(PAD_TIMING[pad]);
    expect(SOUND_TIMING.sweepUp).toEqual({ lengthBeats: 4, landsInBeats: 4 });
    expect(SOUND_TIMING.reverseCymbal).toEqual({ lengthBeats: 4, landsInBeats: 4 });
    expect(SOUND_TIMING.snareRoll).toEqual({ lengthBeats: 4, landsInBeats: 4 });
    expect(SOUND_TIMING.whoosh).toEqual({ lengthBeats: 2, landsInBeats: 2 });
    expect(SOUND_TIMING.sweepDown).toEqual({ lengthBeats: 2, landsInBeats: 0 });
  });

  it('renders every sound through one function, and keeps synced sounds apart by tempo', () => {
    for (const sound of SAMPLER_SOUNDS) expect(renderSamplerSound(sound, 8000, BEAT).channels[0]!.length, sound).toBeGreaterThan(0);
    expect(soundKey('kick', 0.5)).toBe(soundKey('kick', 0.4));
    expect(soundKey('sweepUp', 0.5)).not.toBe(soundKey('sweepUp', 0.4));
  });
});

describe('the new synthesised sounds', () => {
  it('are clean: finite, fading in and out, and peaking at their level', () => {
    for (const sound of EXTRA_SOUNDS) {
      const { channels } = render(sound);
      const peak = Math.max(...channels.map((samples) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)));
      expect(peak, sound).toBeGreaterThan(0.15);
      expect(peak, sound).toBeLessThanOrEqual(0.8 + 1e-6);
      for (const samples of channels) {
        expect(samples.every(Number.isFinite), sound).toBe(true);
        expect(Math.abs(samples[0]!), sound).toBeLessThan(0.01);
        expect(Math.abs(samples.at(-1)!), sound).toBeLessThan(0.01);
      }
    }
  });

  it('renders the build-ups to a whole number of beats at the tempo, so they land on a beat', () => {
    for (const sound of ['sweepUp', 'sweepDown', 'reverseCymbal', 'whoosh', 'snareRoll'] as const) {
      const beats = SOUND_TIMING[sound].lengthBeats!;
      for (const beat of [0.5, 60 / 128]) {
        expect(renderExtraSound(sound, RATE, beat).channels[0]!.length / RATE, sound).toBeCloseTo(beats * beat, 3);
      }
    }
  });

  describe('drums', () => {
    it('tunes the toms low to high, each at its pitch', () => {
      for (const tom of ['lowTom', 'midTom', 'highTom'] as const) {
        // After the stick's glide, the body rings at the tom's pitch.
        expect(strongest(window(left(tom), 0.06, 0.3), around(TOM_HZ[tom])), tom).toBe(TOM_HZ[tom]);
      }
      expect(TOM_HZ.lowTom).toBeLessThan(TOM_HZ.midTom);
      expect(TOM_HZ.midTom).toBeLessThan(TOM_HZ.highTom);
    });

    it('pitches the conga, clave and snare’s body', () => {
      expect(strongest(window(left('conga'), 0.02, 0.2), around(CONGA_HZ))).toBe(CONGA_HZ);
      expect(strongest(window(left('clave'), 0, 0.06), around(CLAVE_HZ))).toBe(CLAVE_HZ);
      expect(strongest(window(left('snare'), 0.025, 0.08), around(SNARE_HZ))).toBe(SNARE_HZ);
    });

    it('rings the cowbell on its two notes', () => {
      const bell = window(left('cowbell'), 0, 0.2);
      for (const hz of COWBELL_HZ) expect(energyAt(bell, hz)).toBeGreaterThan(5 * energyAt(bell, 300));
    });

    it('keeps the sub kick deep and long, and the rim and clave short', () => {
      const sub = left('subKick');
      expect(energyAt(window(sub, 0.06, 0.4), 45)).toBeGreaterThan(20 * energyAt(window(sub, 0.06, 0.4), 400));
      expect(rms(window(sub, 0.5, 0.6))).toBeGreaterThan(0.02);
      for (const short of ['rim', 'clave'] as const) expect(rms(part(left(short), 0.75, 1)), short).toBeLessThan(0.05 * rms(part(left(short), 0, 0.25)));
    });

    it('makes the shaker, crash and ride bright, and the crash ring longer than the shaker', () => {
      for (const metal of ['shaker', 'crash', 'ride', 'snare'] as const) expect(brightness(left(metal)), metal).toBeGreaterThan(4000);
      expect(brightness(left('lowTom'))).toBeLessThan(1000);
      // Still ringing a second in.
      expect(rms(window(left('crash'), 1, 1.1))).toBeGreaterThan(0.01);
      expect(left('shaker').length / RATE).toBeLessThan(0.2);
      // The shaker swells before it dies away.
      const shaker = left('shaker');
      expect(rms(window(shaker, 0.02, 0.035))).toBeGreaterThan(rms(window(shaker, 0, 0.008)));
    });
  });

  describe('FX', () => {
    it('swings the siren between its two notes', () => {
      const siren = left('siren');
      // The swing is lowest at the start of each cycle (0.8 s) and highest halfway.
      const low = window(siren, 0.74, 0.86);
      const high = window(siren, 0.34, 0.46);
      expect(energyAt(low, SIREN_HZ[0])).toBeGreaterThan(energyAt(low, SIREN_HZ[1]));
      expect(energyAt(high, SIREN_HZ[1])).toBeGreaterThan(energyAt(high, SIREN_HZ[0]));
    });

    it('alternates the alarm’s two tones every eighth of a second', () => {
      const alarm = left('alarm');
      const first = window(alarm, 0.02, 0.11);
      const second = window(alarm, 0.145, 0.235);
      expect(energyAt(first, ALARM_HZ[0])).toBeGreaterThan(10 * energyAt(first, ALARM_HZ[1]));
      expect(energyAt(second, ALARM_HZ[1])).toBeGreaterThan(10 * energyAt(second, ALARM_HZ[0]));
    });

    it('beeps three times at the bleep’s pitch', () => {
      const bleep = left('bleep');
      expect(strongest(window(bleep, 0, 0.07), around(BLEEP_HZ))).toBe(BLEEP_HZ);
      for (const gap of [0.09, 0.21, 0.33]) expect(rms(window(bleep, gap, gap + 0.02))).toBe(0);
      for (const beep of [0.03, 0.15, 0.27]) expect(rms(window(bleep, beep, beep + 0.02))).toBeGreaterThan(0.1);
    });

    it('dives the laser, zap and sub drop from high to low', () => {
      for (const [sound, early, late] of [
        ['laser', [0, 0.04], [0.2, 0.25]],
        ['zap', [0, 0.02], [0.08, 0.1]],
        ['subDrop', [0.02, 0.2], [1.3, 1.6]],
      ] as const) {
        const samples = left(sound);
        expect(brightness(window(samples, early[0], early[1])), sound).toBeGreaterThan(1.5 * brightness(window(samples, late[0], late[1])));
      }
      expect(energyAt(window(left('subDrop'), 0, 1), 60)).toBeGreaterThan(20 * energyAt(window(left('subDrop'), 0, 1), 600));
    });

    it('builds the sweep up, reverse cymbal, whoosh and snare roll to their end, and lets the sweep down fall away', () => {
      for (const sound of ['sweepUp', 'reverseCymbal', 'whoosh', 'snareRoll'] as const) {
        const samples = left(sound);
        expect(rms(part(samples, 0.8, 0.98)), sound).toBeGreaterThan(3 * rms(part(samples, 0.05, 0.25)));
      }
      const down = left('sweepDown');
      expect(rms(part(down, 0.05, 0.25))).toBeGreaterThan(3 * rms(part(down, 0.8, 0.98)));
      // The sweeps move through the spectrum: up gets brighter, down darker.
      expect(brightness(part(left('sweepUp'), 0.8, 1))).toBeGreaterThan(3 * brightness(part(left('sweepUp'), 0, 0.2)));
      expect(brightness(part(down, 0, 0.2))).toBeGreaterThan(3 * brightness(part(down, 0.8, 1)));
    });

    it('pans the whoosh from left to right', () => {
      const [l, r] = render('whoosh').channels;
      expect(rms(part(l!, 0.4, 0.5)) / rms(part(r!, 0.4, 0.5))).toBeGreaterThan(rms(part(l!, 0.9, 1)) / rms(part(r!, 0.9, 1)));
    });

    it('rolls the snare faster in its last beat', () => {
      const roll = left('snareRoll');
      const beat = roll.length / RATE / 4;
      /** Whether a hit starts at `t` seconds: louder just after than just before. */
      const hitAt = (t: number) => rms(window(roll, t, t + 0.004)) > 1.3 * rms(window(roll, t - 0.004, t));
      // Sixteenths for three beats, then thirty-seconds: a hit on each odd thirty-second only in the last beat.
      for (let n = 1; n < 32; n += 2) expect(hitAt(n * (beat / 8)), `thirty-second ${n}`).toBe(n >= 24);
      for (let n = 1; n < 16; n += 1) expect(hitAt(n * (beat / 4)), `sixteenth ${n}`).toBe(true);
    });

    it('scratches back and forth: the level comes and goes with the hand', () => {
      const scratch = left('scratch');
      // The hand stops each eighth of a second, at each change of direction.
      expect(rms(window(scratch, 0.12, 0.13))).toBeLessThan(0.3 * rms(window(scratch, 0.055, 0.07)));
      expect(rms(window(scratch, 0.245, 0.255))).toBeLessThan(0.3 * rms(window(scratch, 0.18, 0.195)));
    });
  });

  describe('Hype', () => {
    it('sings the vocal chops at their pitch, in their vowels', () => {
      for (const chop of ['chopAh', 'chopOh', 'chopEe'] as const) {
        expect(strongest(window(left(chop), 0.03, 0.2), around(CHOP_HZ)), chop).toBe(CHOP_HZ);
      }
      // "Ah" has its first formant high (about 800 Hz) and "ee" low (about 300 Hz), so the vowels differ where the formants sit.
      const ah = window(left('chopAh'), 0.03, 0.2);
      const ee = window(left('chopEe'), 0.03, 0.2);
      expect(energyAt(ah, 880) / energyAt(ah, 440)).toBeGreaterThan(energyAt(ee, 880) / energyAt(ee, 440));
      // "Oh" has its first formant at about 600 Hz, so its third harmonic is far stronger against the pitch than in "ee".
      const oh = window(left('chopOh'), 0.03, 0.2);
      expect(energyAt(oh, 660) / energyAt(oh, 220)).toBeGreaterThan(10 * (energyAt(ee, 660) / energyAt(ee, 220)));
      // Chops are short and cut sharply.
      expect(left('chopAh').length / RATE).toBeLessThan(0.3);
    });

    it('rises an octave in the “woo”', () => {
      const woo = left('chopWoo');
      expect(strongest(window(woo, 0.01, 0.06), [CHOP_HZ, CHOP_HZ * 2])).toBe(CHOP_HZ);
      expect(strongest(window(woo, 0.25, 0.4), [CHOP_HZ, CHOP_HZ * 2])).toBe(CHOP_HZ * 2);
    });

    it('plays each stab’s chord, not the notes beside it', () => {
      for (const stab of ['stabMinor', 'stabMajor', 'stabSeventh', 'organStab', 'brassStab', 'pluck'] as const) {
        const samples = window(left(stab), 0.02, 0.25);
        for (const note of STAB_NOTES[stab]) {
          // A semitone either side of every note is quieter than the note.
          expect(energyAt(samples, note), `${stab} at ${note}`).toBeGreaterThan(3 * energyAt(samples, note * 1.0595));
          expect(energyAt(samples, note), `${stab} at ${note}`).toBeGreaterThan(3 * energyAt(samples, note / 1.0595));
        }
      }
      // A minor chord has the minor third (C over A); a major chord's root has its major third (E over C).
      const minor = window(left('stabMinor'), 0.02, 0.25);
      expect(energyAt(minor, 261.63)).toBeGreaterThan(5 * energyAt(minor, 277.18));
    });

    it('closes the stabs’ filter: bright at first, darker after', () => {
      for (const stab of ['stabMinor', 'pluck', 'bassStab'] as const) {
        const samples = left(stab);
        expect(brightness(window(samples, 0, 0.03)), stab).toBeGreaterThan(brightness(window(samples, 0.35, 0.45)));
      }
      // The brass swells open before it closes.
      const brass = left('brassStab');
      expect(rms(window(brass, 0.05, 0.1))).toBeGreaterThan(rms(window(brass, 0, 0.01)));
    });

    it('keeps the organ steady and the pluck short', () => {
      const organ = left('organStab');
      expect(rms(window(organ, 0.4, 0.5))).toBeGreaterThan(0.8 * rms(window(organ, 0.05, 0.15)));
      const pluck = left('pluck');
      expect(rms(window(pluck, 0.4, 0.5))).toBeLessThan(0.2 * rms(window(pluck, 0.01, 0.1)));
    });

    it('puts the bass stab and hoover low, and dives the hoover into its note', () => {
      const bass = window(left('bassStab'), 0.02, 0.3);
      expect(energyAt(bass, 55) + energyAt(bass, 110)).toBeGreaterThan(10 * energyAt(bass, 880));
      const hoover = left('hoover');
      // It starts a quarter below its note and settles on it.
      expect(strongest(window(hoover, 0.3, 0.6), around(110))).toBe(110);
      const share = (samples: Float32Array) => energyAt(samples, 110) / rms(samples) ** 2;
      expect(share(window(hoover, 0, 0.03))).toBeLessThan(share(window(hoover, 0.3, 0.33)));
    });
  });
});
