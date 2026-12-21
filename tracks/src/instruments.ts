/**
 * Synthesised instruments for the bundled Tracks: drums, basses, keys, pads,
 * leads and effects. Each renders one hit or note into a stereo bus at a time
 * in seconds. Drum noise comes from the generator passed in, so renders are
 * repeatable.
 */
import { adsr, midiToHz, OnePole, panGains, pulse, releaseTail, SAMPLE_RATE, saturate, saw, sine, Svf, triangle, type Bus, type Random } from './dsp.ts';

/** Renders `seconds` of a mono voice into `bus` at `time`, panned. */
function voice(bus: Bus, time: number, seconds: number, pan: number, sample: (t: number, i: number) => number): void {
  const start = Math.round(time * SAMPLE_RATE);
  const length = Math.min(Math.round(seconds * SAMPLE_RATE), bus.l.length - start);
  const [gainL, gainR] = panGains(pan);
  for (let i = 0; i < length; i += 1) {
    const value = sample(i / SAMPLE_RATE, i);
    bus.l[start + i]! += value * gainL;
    bus.r[start + i]! += value * gainR;
  }
}

// ---------------------------------------------------------------------------
// Drums
// ---------------------------------------------------------------------------

export interface KickPatch {
  startHz: number;
  endHz: number;
  /** How fast the pitch falls, in seconds. */
  pitchDecay: number;
  /** How fast the level falls, in seconds. */
  decay: number;
  /** How long the body holds at full level before decaying. */
  hold: number;
  click: number;
  drive: number;
}

export const KICKS = {
  // Each kick's sweep starts low enough to be in the low end from its first
  // cycle, so its attack is the steepest rise there (ADR-0034); the click on
  // top gives it its snap.
  house: { startHz: 140, endHz: 50, pitchDecay: 0.03, decay: 0.2, hold: 0.03, click: 0.5, drive: 1.6 },
  techno: { startHz: 150, endHz: 46, pitchDecay: 0.03, decay: 0.16, hold: 0.04, click: 0.6, drive: 2.4 },
  trance: { startHz: 145, endHz: 52, pitchDecay: 0.025, decay: 0.18, hold: 0.03, click: 0.6, drive: 2 },
  punchy: { startHz: 150, endHz: 56, pitchDecay: 0.022, decay: 0.15, hold: 0.025, click: 0.7, drive: 2.2 },
  disco: { startHz: 130, endHz: 56, pitchDecay: 0.035, decay: 0.17, hold: 0.02, click: 0.4, drive: 1.3 },
  soft: { startHz: 120, endHz: 52, pitchDecay: 0.035, decay: 0.2, hold: 0.02, click: 0.3, drive: 1.2 },
} satisfies Record<string, KickPatch>;

/**
 * One kick, cut off (with a short fade) after `maxSeconds`. Like a drum
 * machine's kick, each one chokes the last: a tail ringing into the next kick
 * would partly cancel its attack and blur where the beat starts.
 */
export function kick(bus: Bus, time: number, velocity: number, patch: KickPatch, maxSeconds = Infinity): void {
  const ratio = patch.startHz / patch.endHz;
  let phase = 0;
  // The saturated body is low-passed so its edges stay out of the highs: only
  // the click marks the beat there, as a sharp onset the Beat Grid detector can use.
  const bodyFilter = [new Svf(450, 0), new Svf(450, 0), new Svf(450, 0)];
  const length = Math.min(patch.hold + patch.decay * 6, maxSeconds);
  const fadeOut = 0.015;
  voice(bus, time, length, 0, (t) => {
    const hz = patch.endHz * (1 + (ratio - 1) * Math.exp(-t / patch.pitchDecay));
    phase += hz / SAMPLE_RATE;
    const level = t < patch.hold ? 1 : Math.exp(-(t - patch.hold) / patch.decay);
    // A 1 ms fade-in keeps the attack sharp without a click at the very first sample.
    const fade = Math.min(1, t / 0.001);
    const body = bodyFilter[2]!.lowPass(bodyFilter[1]!.lowPass(bodyFilter[0]!.lowPass(saturate(Math.sin(2 * Math.PI * phase) * level, patch.drive))));
    // A decaying tone rather than noise, so the click's energy only ever falls after it starts.
    const click = (Math.sin(2 * Math.PI * 2900 * t) + 0.5 * Math.sin(2 * Math.PI * 6100 * t)) * Math.exp(-t / 0.0025) * patch.click;
    const choke = Math.min(1, (length - t) / fadeOut);
    return (body + click) * velocity * fade * choke;
  });
}

/** An 808-style long boom tuned to a note, for hip-hop. */
export function boom(bus: Bus, time: number, note: number, velocity: number, seconds: number): void {
  const hz = midiToHz(note);
  let phase = 0;
  voice(bus, time, seconds + 0.08, 0, (t) => {
    const bend = 1 + 1.5 * Math.exp(-t / 0.018);
    phase += (hz * bend) / SAMPLE_RATE;
    const level = (t < seconds ? Math.exp(-t / (seconds * 0.9)) : Math.exp(-seconds / (seconds * 0.9)) * Math.exp(-(t - seconds) / 0.015)) * Math.min(1, t / 0.001);
    return saturate(Math.sin(2 * Math.PI * phase) * level, 2.2) * velocity;
  });
}

export function snare(bus: Bus, time: number, velocity: number, random: Random, { tone = 185, decay = 0.12, pan = 0, body = 0.7 } = {}): void {
  const noiseFilter = new Svf(5200, 0.1);
  const noiseHigh = new Svf(1200, 0);
  let phaseA = 0;
  let phaseB = 0;
  voice(bus, time, decay * 6, pan, (t) => {
    const pitch = 1 + 0.6 * Math.exp(-t / 0.01);
    phaseA += (tone * pitch) / SAMPLE_RATE;
    phaseB += (tone * 1.78 * pitch) / SAMPLE_RATE;
    const shell = (Math.sin(2 * Math.PI * phaseA) * 0.7 + Math.sin(2 * Math.PI * phaseB) * 0.3) * Math.exp(-t / 0.05);
    const noise = noiseHigh.highPass(noiseFilter.lowPass(random() * 2 - 1)) * Math.exp(-t / decay);
    return (shell * body + noise * 1.1) * velocity * Math.min(1, t / 0.0005);
  });
}

export function clap(bus: Bus, time: number, velocity: number, random: Random, { pan = 0, decay = 0.1 } = {}): void {
  const band = new Svf(1300, 0.45);
  const high = new Svf(700, 0);
  // The flam is kept tight (within about 12 ms) so the clap reads as one onset.
  const bursts = [0, 0.004, 0.008];
  voice(bus, time, 0.02 + decay * 6, pan, (t) => {
    let level = 0;
    for (const at of bursts) if (t >= at && t < at + 0.004) level = Math.max(level, Math.exp(-(t - at) / 0.003));
    if (t >= 0.011) level = Math.max(level, Math.exp(-(t - 0.011) / decay) * 0.85);
    return high.highPass(band.bandPass(random() * 2 - 1)) * level * velocity * 2.6;
  });
}

/** Six square waves at inharmonic ratios, the classic analogue metallic source. */
function metallic(frequencies: readonly number[]): (t: number) => number {
  const phases = frequencies.map(() => 0);
  return () => {
    let sum = 0;
    for (let k = 0; k < frequencies.length; k += 1) {
      phases[k] = (phases[k]! + frequencies[k]! / SAMPLE_RATE) % 1;
      sum += phases[k]! < 0.5 ? 1 : -1;
    }
    return sum / frequencies.length;
  };
}

const HAT_RATIOS = [205.3, 304.4, 369.6, 522.7, 540, 800];

export function hat(bus: Bus, time: number, velocity: number, random: Random, { open = false, pan = 0.15, tone = 1, decay }: { open?: boolean; pan?: number; tone?: number; decay?: number } = {}): void {
  const metal = metallic(HAT_RATIOS.map((hz) => hz * 1.7 * tone));
  const band = new Svf(10_000 * tone, 0.3);
  const high = new Svf(7000 * tone, 0.1);
  const length = decay ?? (open ? 0.22 : 0.035);
  voice(bus, time, length * 6, pan, (t) => {
    // Mostly metallic partials: a steady tone decays smoothly, where noise would flicker.
    const source = metal(t) * 0.85 + (random() * 2 - 1) * 0.22;
    return high.highPass(band.bandPass(source)) * Math.exp(-t / length) * velocity * 1.9;
  });
}

export function ride(bus: Bus, time: number, velocity: number, random: Random, { pan = -0.25 } = {}): void {
  const metal = metallic(HAT_RATIOS.map((hz) => hz * 2.9));
  const band = new Svf(7500, 0.5);
  const high = new Svf(4500, 0.1);
  voice(bus, time, 1.6, pan, (t) => {
    const source = metal(t) * 0.9 + (random() * 2 - 1) * 0.1;
    return high.highPass(band.bandPass(source)) * (Math.exp(-t / 0.35) * 0.8 + Math.exp(-t / 0.012) * 0.6) * velocity;
  });
}

export function shaker(bus: Bus, time: number, velocity: number, random: Random, { pan = 0.35 } = {}): void {
  const band = new Svf(6500, 0.35);
  voice(bus, time, 0.12, pan, (t) => {
    const level = t < 0.006 ? t / 0.006 : Math.exp(-(t - 0.006) / 0.03);
    return band.bandPass(random() * 2 - 1) * level * velocity * 1.4;
  });
}

export function crash(bus: Bus, time: number, velocity: number, random: Random): void {
  const metalL = metallic(HAT_RATIOS.map((hz) => hz * 2.2));
  const highL = new Svf(3800, 0.1);
  const highR = new Svf(4100, 0.1);
  const start = Math.round(time * SAMPLE_RATE);
  const length = Math.min(Math.round(2.6 * SAMPLE_RATE), bus.l.length - start);
  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const level = Math.exp(-t / 0.45) * velocity * Math.min(1, t / 0.0008);
    const metal = metalL(t) * 0.8;
    bus.l[start + i]! += highL.highPass(metal + (random() * 2 - 1) * 0.35) * level * 0.6;
    bus.r[start + i]! += highR.highPass(metal + (random() * 2 - 1) * 0.35) * level * 0.6;
  }
}

export function rim(bus: Bus, time: number, velocity: number, random: Random, { pan = -0.3 } = {}): void {
  const band = new Svf(2200, 0.6);
  let phase = 0;
  voice(bus, time, 0.08, pan, (t) => {
    phase += 1650 / SAMPLE_RATE;
    return (Math.sin(2 * Math.PI * phase) * 0.6 + band.bandPass(random() * 2 - 1) * 0.8) * Math.exp(-t / 0.012) * velocity;
  });
}

/** A conga or tom: a sine with a falling pitch. */
export function tom(bus: Bus, time: number, velocity: number, hz: number, { pan = 0.3, decay = 0.16 } = {}): void {
  let phase = 0;
  voice(bus, time, decay * 6, pan, (t) => {
    phase += (hz * (1 + 0.35 * Math.exp(-t / 0.02))) / SAMPLE_RATE;
    return Math.sin(2 * Math.PI * phase) * Math.exp(-t / decay) * velocity * Math.min(1, t / 0.0005);
  });
}

// ---------------------------------------------------------------------------
// Tonal instruments
// ---------------------------------------------------------------------------

export interface Note {
  /** Start, in seconds. */
  time: number;
  /** How long the note is held, in seconds. */
  duration: number;
  /** MIDI note number. */
  note: number;
  velocity: number;
}

/**
 * Bass notes fade in over this long. A softer start than the kick's keeps the
 * kick the steepest rise in the low end, which is where the Beat Grid
 * detector places each beat (ADR-0034).
 */
export const BASS_ATTACK = 0.012;

export type Patch =
  | { kind: 'sub'; release?: number }
  | { kind: 'saw-bass'; cutoff: number; envelope: number; decay: number; resonance: number; sub?: number }
  | { kind: 'reese'; cutoff: number; detune: number }
  | { kind: 'acid'; cutoff: number; envelope: number; resonance: number; decay: number }
  | { kind: 'organ'; drawbars: readonly number[]; click?: number }
  | { kind: 'rhodes'; brightness: number; decay: number }
  | { kind: 'pad'; cutoff: number; voices: number; detune: number; attack: number; release: number }
  | { kind: 'strings'; cutoff: number; attack: number; release: number }
  | { kind: 'stab'; cutoff: number; envelope: number; decay: number; resonance: number }
  | { kind: 'pluck'; cutoff: number; envelope: number; decay: number; square?: boolean }
  | { kind: 'supersaw'; cutoff: number; voices: number; detune: number; attack: number; release: number }
  | { kind: 'bell'; ratio: number; index: number; decay: number }
  | { kind: 'square-lead'; cutoff: number; width: number; vibrato: number; attack: number; release: number }
  | { kind: 'flute'; vibrato: number; breath: number };

/** Detuned copies of an oscillator, spread across the stereo field. */
function unison(count: number, detuneCents: number, random: Random) {
  return Array.from({ length: count }, (_, k) => {
    const spread = count === 1 ? 0 : (k / (count - 1)) * 2 - 1;
    return { ratio: 2 ** ((spread * detuneCents) / 1200), pan: spread * 0.8, phase: random() };
  });
}

/** Renders one note of a tonal patch into `bus`. */
export function play(bus: Bus, note: Note, patch: Patch, random: Random, pan = 0): void {
  const hz = midiToHz(note.note);
  const increment = hz / SAMPLE_RATE;
  const v = note.velocity;
  const held = note.duration;

  switch (patch.kind) {
    case 'sub': {
      const release = patch.release ?? 0.03;
      let phase = 0;
      voice(bus, note.time, held + releaseTail(release), 0, (t) => {
        phase = (phase + increment) % 1;
        const env = adsr(t, held, BASS_ATTACK, 1, 1, release);
        return saturate(sine(phase) + 0.12 * sine((phase * 2) % 1), 1.4) * env * v;
      });
      return;
    }
    case 'saw-bass': {
      let phase = random();
      let subPhase = 0;
      const filter = new Svf(patch.cutoff, patch.resonance);
      voice(bus, note.time, held + releaseTail(0.02), 0, (t, i) => {
        phase = (phase + increment) % 1;
        subPhase = (subPhase + increment / 2) % 1;
        if (i % 16 === 0) filter.set(patch.cutoff + patch.envelope * Math.exp(-t / patch.decay) * v, patch.resonance);
        const env = adsr(t, held, BASS_ATTACK, 0.4, 0.85, 0.02);
        return (filter.lowPass(saw(phase, increment)) * 0.8 + sine(subPhase) * (patch.sub ?? 0)) * env * v;
      });
      return;
    }
    case 'reese': {
      const oscillators = unison(2, patch.detune, random);
      const filterL = new Svf(patch.cutoff, 0.15);
      const filterR = new Svf(patch.cutoff, 0.15);
      // The detuned saws beat against each other. Kept above the sub, that
      // movement never reads as a stream of attacks in the low end, where the
      // Beat Grid detector listens for kicks (ADR-0034).
      const highL = [new Svf(380, 0), new Svf(380, 0)];
      const highR = [new Svf(380, 0), new Svf(380, 0)];
      let subPhase = 0;
      const start = Math.round(note.time * SAMPLE_RATE);
      const length = Math.min(Math.round((held + 0.15) * SAMPLE_RATE), bus.l.length - start);
      for (let i = 0; i < length; i += 1) {
        const t = i / SAMPLE_RATE;
        if (i % 16 === 0) {
          const wobble = patch.cutoff * (1 + 0.5 * Math.sin(2 * Math.PI * 0.35 * (note.time + t)));
          filterL.set(wobble, 0.15);
          filterR.set(wobble * 1.1, 0.15);
        }
        const env = adsr(t, held, BASS_ATTACK, 1, 1, 0.02) * v;
        const [a, b] = oscillators.map((osc) => {
          osc.phase = (osc.phase + increment * osc.ratio) % 1;
          return saw(osc.phase, increment * osc.ratio);
        }) as [number, number];
        subPhase = (subPhase + increment) % 1;
        const sub = sine(subPhase) * 0.6;
        const left = highL[1]!.highPass(highL[0]!.highPass(saturate(filterL.lowPass(a + b * 0.6), 1.8)));
        const right = highR[1]!.highPass(highR[0]!.highPass(saturate(filterR.lowPass(b + a * 0.6), 1.8)));
        bus.l[start + i]! += (left * 0.6 + sub) * env;
        bus.r[start + i]! += (right * 0.6 + sub) * env;
      }
      return;
    }
    case 'acid': {
      let phase = random();
      const filter = new Svf(patch.cutoff, patch.resonance);
      voice(bus, note.time, held + releaseTail(0.015), pan, (t, i) => {
        phase = (phase + increment) % 1;
        if (i % 8 === 0) filter.set(patch.cutoff + patch.envelope * v * Math.exp(-t / patch.decay), patch.resonance);
        const env = adsr(t, held, 0.002, 0.3, 0.8, 0.015);
        return saturate(filter.lowPass(saw(phase, increment)) * 1.3, 2.2) * env * v * 0.7;
      });
      return;
    }
    case 'organ': {
      const phases = patch.drawbars.map(() => 0);
      const harmonics = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8];
      voice(bus, note.time, held + releaseTail(0.03), pan, (t) => {
        let sum = 0;
        for (let k = 0; k < patch.drawbars.length; k += 1) {
          const ratio = harmonics[k] ?? k + 1;
          phases[k] = (phases[k]! + increment * ratio) % 1;
          sum += sine(phases[k]!) * patch.drawbars[k]!;
        }
        const click = (patch.click ?? 0.4) * Math.exp(-t / 0.004) * sine((t * 2200) % 1);
        return (sum * 0.35 + click * 0.3) * adsr(t, held, 0.004, 0.25, 0.85, 0.03) * v;
      });
      return;
    }
    case 'rhodes': {
      let carrier = random();
      let modulator = random();
      let tine = 0;
      const [tremL, tremR] = [0, Math.PI];
      const start = Math.round(note.time * SAMPLE_RATE);
      const length = Math.min(Math.round((held + releaseTail(0.12)) * SAMPLE_RATE), bus.l.length - start);
      for (let i = 0; i < length; i += 1) {
        const t = i / SAMPLE_RATE;
        modulator = (modulator + increment) % 1;
        const index = (patch.brightness * Math.exp(-t / 0.25) + 0.25) * (0.6 + 0.4 * v);
        carrier = (carrier + increment) % 1;
        tine = (tine + increment * 14) % 1;
        const tone = Math.sin(2 * Math.PI * carrier + index * Math.sin(2 * Math.PI * modulator)) + 0.25 * sine(tine) * Math.exp(-t / 0.03);
        const env = adsr(t, held, 0.002, patch.decay, 0.15, 0.12) * v * Math.min(1, t / 0.0008);
        const tremolo = 2 * Math.PI * 4.5 * (note.time + t);
        bus.l[start + i]! += tone * env * (0.85 + 0.15 * Math.sin(tremolo + tremL)) * 0.45;
        bus.r[start + i]! += tone * env * (0.85 + 0.15 * Math.sin(tremolo + tremR)) * 0.45;
      }
      return;
    }
    case 'pad':
    case 'supersaw': {
      const oscillators = unison(patch.voices, patch.detune, random);
      const filterL = new Svf(patch.cutoff, 0.1);
      const filterR = new Svf(patch.cutoff, 0.1);
      const gain = (patch.kind === 'pad' ? 0.55 : 0.75) / Math.sqrt(patch.voices);
      const start = Math.round(note.time * SAMPLE_RATE);
      const length = Math.min(Math.round((held + releaseTail(patch.release)) * SAMPLE_RATE), bus.l.length - start);
      const gains = oscillators.map((osc) => panGains(osc.pan));
      for (let i = 0; i < length; i += 1) {
        const t = i / SAMPLE_RATE;
        let left = 0;
        let right = 0;
        for (let k = 0; k < oscillators.length; k += 1) {
          const osc = oscillators[k]!;
          osc.phase = (osc.phase + increment * osc.ratio) % 1;
          const value = saw(osc.phase, increment * osc.ratio);
          left += value * gains[k]![0];
          right += value * gains[k]![1];
        }
        const env = adsr(t, held, patch.attack, 1, 1, patch.release) * v * gain;
        bus.l[start + i]! += filterL.lowPass(left) * env;
        bus.r[start + i]! += filterR.lowPass(right) * env;
      }
      return;
    }
    case 'strings': {
      const oscillators = unison(3, 9, random);
      const filter = new Svf(patch.cutoff, 0.05);
      voice(bus, note.time, held + releaseTail(patch.release), pan, (t) => {
        const vibrato = 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.4);
        let sum = 0;
        for (const osc of oscillators) {
          osc.phase = (osc.phase + increment * osc.ratio * vibrato) % 1;
          sum += saw(osc.phase, increment * osc.ratio);
        }
        return filter.lowPass(sum / 3) * adsr(t, held, patch.attack, 1, 1, patch.release) * v * 0.6;
      });
      return;
    }
    case 'stab': {
      const oscillators = unison(3, 12, random);
      const filter = new Svf(patch.cutoff, patch.resonance);
      voice(bus, note.time, held + releaseTail(0.05), pan, (t, i) => {
        if (i % 16 === 0) filter.set(patch.cutoff + patch.envelope * Math.exp(-t / patch.decay), patch.resonance);
        let sum = 0;
        for (const osc of oscillators) {
          osc.phase = (osc.phase + increment * osc.ratio) % 1;
          sum += saw(osc.phase, increment * osc.ratio);
        }
        return filter.lowPass(sum / 3) * adsr(t, held, 0.002, patch.decay * 2, 0.4, 0.05) * v * 0.7;
      });
      return;
    }
    case 'pluck': {
      let phase = random();
      const filter = new Svf(patch.cutoff, 0.25);
      voice(bus, note.time, held + releaseTail(0.08), pan, (t, i) => {
        phase = (phase + increment) % 1;
        if (i % 16 === 0) filter.set(patch.cutoff + patch.envelope * Math.exp(-t / patch.decay), 0.25);
        const source = patch.square ? pulse(phase, increment, 0.35) : saw(phase, increment);
        return filter.lowPass(source) * adsr(t, held, 0.002, patch.decay * 1.6, 0.05, 0.08) * v * 0.6;
      });
      return;
    }
    case 'bell': {
      let carrier = random();
      let modulator = 0;
      voice(bus, note.time, held + releaseTail(patch.decay / 3), pan, (t) => {
        carrier = (carrier + increment) % 1;
        modulator = (modulator + increment * patch.ratio) % 1;
        const index = patch.index * Math.exp(-t / (patch.decay * 0.4));
        const env = Math.exp(-t / patch.decay) * Math.min(1, t / 0.002) * (t < held ? 1 : Math.exp(-(t - held) / (patch.decay / 3)));
        return Math.sin(2 * Math.PI * carrier + index * Math.sin(2 * Math.PI * modulator)) * env * v * 0.5;
      });
      return;
    }
    case 'square-lead': {
      let phase = random();
      const filter = new Svf(patch.cutoff, 0.2);
      voice(bus, note.time, held + releaseTail(patch.release), pan, (t) => {
        const vibrato = 1 + patch.vibrato * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.25);
        phase = (phase + increment * vibrato) % 1;
        return filter.lowPass(pulse(phase, increment, patch.width)) * adsr(t, held, patch.attack, 0.3, 0.75, patch.release) * v * 0.45;
      });
      return;
    }
    case 'flute': {
      let phase = random();
      const breath = new Svf(hz * 2, 0.6);
      const soften = new OnePole(hz * 4);
      voice(bus, note.time, held + releaseTail(0.08), pan, (t) => {
        const vibrato = 1 + patch.vibrato * Math.sin(2 * Math.PI * 5 * t) * Math.min(1, t / 0.3);
        phase = (phase + increment * vibrato) % 1;
        const tone = soften.process(triangle(phase) * 0.7 + sine(phase) * 0.5);
        const air = breath.bandPass(random() * 2 - 1) * patch.breath;
        return (tone + air) * adsr(t, held, 0.05, 0.3, 0.8, 0.08) * v * 0.55;
      });
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/**
 * A synth riser building into a Drop: detuned saws gliding up two octaves
 * through an opening filter. It's tonal rather than noise, so its level climbs
 * smoothly instead of flickering through the Beat Grid detector's high band.
 */
export function riser(bus: Bus, time: number, seconds: number, velocity: number, random: Random, note = 48): void {
  const oscillators = [-0.12, 0, 0.12].map((cents) => ({ ratio: 2 ** (cents / 12), phase: random() }));
  const filter = [new Svf(400, 0.3), new Svf(400, 0.3)];
  const start = Math.round(time * SAMPLE_RATE);
  const length = Math.min(Math.round(seconds * SAMPLE_RATE), bus.l.length - start);
  for (let i = 0; i < length; i += 1) {
    const progress = i / length;
    const hz = midiToHz(note + 24 * progress ** 1.5);
    if (i % 32 === 0) {
      filter[0]!.set(400 * 2 ** (progress * 4), 0.3);
      filter[1]!.set(400 * 2 ** (progress * 4) * 1.06, 0.3);
    }
    const level = progress ** 2 * velocity * 0.4;
    const [a, b, c] = oscillators.map((osc) => {
      osc.phase = (osc.phase + (hz * osc.ratio) / SAMPLE_RATE) % 1;
      return saw(osc.phase, (hz * osc.ratio) / SAMPLE_RATE);
    }) as [number, number, number];
    bus.l[start + i]! += filter[0]!.lowPass(a + b * 0.7) * level;
    bus.r[start + i]! += filter[1]!.lowPass(c + b * 0.7) * level;
  }
}
