/**
 * The Venue's ambience (PRD §4.6): the sound of the room itself, under the
 * music and the crowd. Room tone (air handling and the low rumble of a
 * building full of people), people chatting at the bar and the odd clink of
 * glasses; and, where a Venue has them, waves on the beach, wind outdoors,
 * traffic far below, a space station's hum and the neighbour banging on the
 * wall. The Venue sets how much of each; the crowd volume setting scales it
 * all. Synthesised, so there's nothing to license.
 */
import { createRng } from '@dj-experience/game';
import type { VenueAudio } from '../venue/config.ts';
import { createBabble, noiseBuffer } from './voices.ts';

/** Each layer's level at its loudest, before the ambience's overall level. */
const LAYER_GAINS = { roomTone: 0.35, hiss: 0.04, chatter: 0.25, glasses: 0.06, waves: 0.3, wind: 0.22, traffic: 0.25, hum: 0.12, knocks: 0.5 };
/** Clinks per second with the glasses layer fully up. */
const CLINKS_PER_SECOND = 0.6;
/** The neighbour bangs on the wall this often with the knocks layer fully up: about every eight seconds. */
const KNOCK_BOUTS_PER_SECOND = 0.12;
/** Cars passing far below, a second, with the traffic layer fully up. */
const CARS_PER_SECOND = 0.25;

export interface Ambience {
  /** Everything the ambience plays passes through this node. Its gain is the ambience's overall level. */
  readonly output: GainNode;
  /** Clinks so far, for the browser tests. */
  readonly clinks: number;
  /** Times the neighbour has banged on the wall, for the browser tests. */
  readonly knocks: number;
  /** The neighbour bangs on the wall now, as they do at random when the knocks layer is up (for the browser tests). */
  knock(): void;
  /** Sets the overall level and the mix of the layers. */
  set(level: number, mix: Omit<VenueAudio['ambience'], 'level'>): void;
  stop(): void;
}

declare global {
  interface Window {
    /** The Venue's ambience, for the browser tests. */
    djAmbience?: Ambience;
  }
}

export function createAmbience(context: BaseAudioContext, destination: AudioNode): Ambience {
  const output = context.createGain();
  output.gain.value = 0;
  output.connect(destination);
  const noise = noiseBuffer(context, 4, 21);

  // Room tone: rumble and a little air-conditioning hiss.
  const tone = context.createBufferSource();
  tone.buffer = noise;
  tone.loop = true;
  const rumble = context.createBiquadFilter();
  rumble.type = 'lowpass';
  rumble.frequency.value = 140;
  rumble.Q.value = 0.7;
  const rumbleLevel = context.createGain();
  rumbleLevel.gain.value = 0;
  tone.connect(rumble).connect(rumbleLevel).connect(output);
  const hiss = context.createBiquadFilter();
  hiss.type = 'bandpass';
  hiss.frequency.value = 3500;
  hiss.Q.value = 0.4;
  const hissLevel = context.createGain();
  hissLevel.gain.value = 0;
  tone.connect(hiss).connect(hissLevel).connect(output);
  tone.start();

  // Chat at the bar, further off than the crowd: duller and quieter.
  const distance = context.createBiquadFilter();
  distance.type = 'lowpass';
  distance.frequency.value = 1800;
  distance.connect(output);
  const chatter = createBabble(context, distance, noise, { voices: 6, formants: [300, 2000], syllables: [3, 5.5], q: 5, seed: 22 });

  /** A layer of noise through a filter, at a level the mix sets. */
  const noiseLayer = (type: BiquadFilterType, frequency: number, q: number) => {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    // Each layer starts at a different point in the noise, so they don't move together.
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = context.createGain();
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(output);
    source.start(0, Math.random() * 3);
    return { source, filter, level };
  };
  /** A slow wobble on a parameter: `depth` either side, `hz` times a second. */
  const wobble = (param: AudioParam, hz: number, depth: number) => {
    const lfo = context.createOscillator();
    lfo.frequency.value = hz;
    const amount = context.createGain();
    amount.gain.value = depth;
    lfo.connect(amount).connect(param);
    lfo.start();
    return lfo;
  };

  // Waves: low surf swelling and falling back, every twelve seconds or so.
  const waves = noiseLayer('lowpass', 700, 0.5);
  const swell = context.createGain();
  swell.gain.value = 0.55;
  waves.filter.disconnect();
  waves.filter.connect(swell).connect(waves.level);
  const waveLfo = wobble(swell.gain, 0.085, 0.45);
  // Wind: a band of noise whose pitch and strength wander.
  const wind = noiseLayer('bandpass', 420, 1.1);
  const windLfos = [wobble(wind.filter.frequency, 0.05, 220), wobble(wind.filter.Q, 0.03, 0.4)];
  // Traffic: a city's low rumble, and now and then a car swishing past.
  const traffic = noiseLayer('lowpass', 220, 0.6);
  const cars = context.createGain();
  cars.gain.value = 0;
  cars.connect(output);
  // A space station's hum: a few low tones beating slowly against each other.
  const hum = context.createGain();
  hum.gain.value = 0;
  const humFilter = context.createBiquadFilter();
  humFilter.type = 'lowpass';
  humFilter.frequency.value = 500;
  hum.connect(humFilter).connect(output);
  const humTones = [
    [55, 'sine', 1],
    [110.6, 'sine', 0.5],
    [165.3, 'triangle', 0.18],
  ].map(([frequency, type, level]) => {
    const humTone = context.createOscillator();
    humTone.type = type as OscillatorType;
    humTone.frequency.value = frequency as number;
    const gain = context.createGain();
    gain.gain.value = level as number;
    humTone.connect(gain).connect(hum);
    humTone.start();
    return humTone;
  });
  // The neighbour: bangs on the wall in bouts of three or four, through the wall, so low and dull.
  const knocksOut = context.createGain();
  knocksOut.gain.value = 0;
  const throughWall = context.createBiquadFilter();
  throughWall.type = 'lowpass';
  throughWall.frequency.value = 320;
  knocksOut.connect(throughWall).connect(output);

  // Glasses: short high pings at random.
  const glasses = context.createGain();
  glasses.gain.value = 0;
  glasses.connect(output);
  const random = createRng(23);
  let clinks = 0;
  let glassesMix = 0;
  const clink = () => {
    clinks += 1;
    const start = context.currentTime + 0.02;
    const pitch = 2600 + random() * 2600;
    for (const [ratio, level] of [
      [1, 1],
      [2.76, 0.4],
    ] as const) {
      const ping = context.createOscillator();
      ping.frequency.value = pitch * ratio;
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(level, start);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      ping.connect(envelope).connect(glasses);
      ping.start(start);
      ping.stop(start + 0.4);
      ping.addEventListener('ended', () => envelope.disconnect());
    }
  };
  let knocks = 0;
  let knocksMix = 0;
  let trafficMix = 0;
  const bang = () => {
    knocks += 1;
    const start = context.currentTime + 0.02;
    const bangs = 3 + Math.floor(random() * 2);
    for (let hit = 0; hit < bangs; hit += 1) {
      const at = start + hit * (0.28 + random() * 0.08);
      const thud = context.createOscillator();
      thud.frequency.setValueAtTime(85, at);
      thud.frequency.exponentialRampToValueAtTime(42, at + 0.14);
      const envelope = context.createGain();
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(1, at + 0.005);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      thud.connect(envelope).connect(knocksOut);
      thud.start(at);
      thud.stop(at + 0.2);
      thud.addEventListener('ended', () => envelope.disconnect());
    }
  };
  const car = () => {
    const start = context.currentTime + 0.02;
    const seconds = 2.5 + random() * 2;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(380, start);
    filter.frequency.linearRampToValueAtTime(900, start + seconds / 2);
    filter.frequency.linearRampToValueAtTime(300, start + seconds);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(1, start + seconds / 2);
    envelope.gain.linearRampToValueAtTime(0, start + seconds);
    source.connect(filter).connect(envelope).connect(cars);
    source.start(start, random() * 2, seconds);
    source.addEventListener('ended', () => envelope.disconnect());
  };
  const TICK_SECONDS = 0.25;
  const timer = setInterval(() => {
    if (context.state !== 'running') return;
    if (random() < glassesMix * CLINKS_PER_SECOND * TICK_SECONDS) clink();
    if (random() < knocksMix * KNOCK_BOUTS_PER_SECOND * TICK_SECONDS) bang();
    if (random() < trafficMix * CARS_PER_SECOND * TICK_SECONDS) car();
  }, TICK_SECONDS * 1000);

  return {
    output,
    get clinks() {
      return clinks;
    },
    get knocks() {
      return knocks;
    },
    knock: bang,
    set(level, mix) {
      const now = context.currentTime;
      output.gain.setTargetAtTime(Math.max(0, level), now, 0.2);
      rumbleLevel.gain.setTargetAtTime(mix.roomTone * LAYER_GAINS.roomTone, now, 0.2);
      hissLevel.gain.setTargetAtTime(mix.roomTone * LAYER_GAINS.hiss, now, 0.2);
      chatter.level.gain.setTargetAtTime(mix.chatter * LAYER_GAINS.chatter, now, 0.2);
      glasses.gain.setTargetAtTime(LAYER_GAINS.glasses, now, 0.2);
      glassesMix = mix.glasses;
      waves.level.gain.setTargetAtTime(mix.waves * LAYER_GAINS.waves, now, 0.2);
      wind.level.gain.setTargetAtTime(mix.wind * LAYER_GAINS.wind, now, 0.2);
      traffic.level.gain.setTargetAtTime(mix.traffic * LAYER_GAINS.traffic, now, 0.2);
      cars.gain.setTargetAtTime(mix.traffic * LAYER_GAINS.traffic * 0.6, now, 0.2);
      trafficMix = mix.traffic;
      hum.gain.setTargetAtTime(mix.hum * LAYER_GAINS.hum, now, 0.2);
      knocksOut.gain.setTargetAtTime(mix.knocks * LAYER_GAINS.knocks, now, 0.2);
      knocksMix = mix.knocks;
    },
    stop() {
      clearInterval(timer);
      tone.stop();
      chatter.stop();
      for (const layer of [waves, wind, traffic]) layer.source.stop();
      for (const oscillator of [waveLfo, ...windLfos, ...humTones]) oscillator.stop();
      output.disconnect();
    },
  };
}
