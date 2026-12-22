/**
 * The crowd's voice (PRD §4.6, §6.3). Continuous layers follow Crowd Energy:
 * chatter, cheering as the crowd gets going and whistles once it's jumping. A
 * Clash brings a low murmur, a Trainwreck a boo, a clean Transition a cheer
 * and a Drop landing at high energy a roar. A Request is one voice shouting
 * from the crowd. It's room sound, not part of the
 * DJ's mix, so it goes to the room (through the Venue's room effect) rather
 * than through the Mixer's master.
 *
 * Everything is synthesised (see `voices.ts`), so there's nothing to license.
 */
import { createRng, type GameParams } from '@dj-experience/game';
import { crowdLayerLevels, type CrowdLayerInput, type CrowdLayerLevels } from './levels.ts';
import { breath, createBabble, noiseBuffer, shout, VOWELS, vowelFilter, whistle } from './voices.ts';

/** How quickly the continuous layers follow the crowd's mood, in seconds (a time constant). */
const LAYER_SMOOTHING_SECONDS = 0.6;
/** Each layer's level at its loudest, before the crowd's overall level. */
const LAYER_GAINS: CrowdLayerLevels = { chatter: 0.5, cheer: 0.55, whistles: 0.12, murmur: 0.6, sing: 0.35 };
/** The sing-along's chord roots, in Hz, one every few seconds: a crowd singing a chorus round and round. */
const SING_ROOTS = [196, 147, 165, 131] as const;
const SING_CHORD_SECONDS = 3.2;
/** Whistles per second at the most. */
const WHISTLES_PER_SECOND = 1.6;

export interface CrowdAudio {
  /** Everything the crowd says passes through this node. Its gain is the crowd's overall level. */
  readonly output: GainNode;
  /** The one-off reactions (boos, cheers, roars) pass through this node, for the browser tests. */
  readonly reactions: GainNode;
  /** Reactions so far, for the browser tests. */
  readonly boos: number;
  readonly cheers: number;
  readonly roars: number;
  readonly requests: number;
  /** The continuous layers' latest levels, 0 to 1. */
  readonly layers: CrowdLayerLevels;
  /** Sets the crowd's overall level: the Venue's crowd level times the crowd volume setting. */
  setLevel(level: number): void;
  /** Moves the continuous layers to follow the crowd's mood. */
  follow(mood: CrowdLayerInput, thresholds: Pick<GameParams['crowd'], 'noddingAt' | 'jumpingAt'>): void;
  boo(seed: number): void;
  cheer(seed: number): void;
  roar(seed: number): void;
  /** One crowd member shouts a Request; a shouted one (the wedding) is a guest at the Booth, louder and longer. */
  request(seed: number, options?: { shouted?: boolean }): void;
  stop(): void;
}

declare global {
  interface Window {
    /** The crowd's sound, for the browser tests. */
    djCrowdAudio?: CrowdAudio;
  }
}

export function createCrowdAudio(context: BaseAudioContext, destination: AudioNode, level = 0.8): CrowdAudio {
  const output = context.createGain();
  output.gain.value = level;
  output.connect(destination);
  const reactions = context.createGain();
  reactions.gain.value = 0.45;
  reactions.connect(output);
  const noise = noiseBuffer(context, 3, 1);

  // The continuous layers.
  const chatter = createBabble(context, output, noise, { voices: 10, formants: [350, 2400], syllables: [3, 6], q: 5, seed: 11 });
  const cheerBabble = createBabble(context, output, noise, { voices: 12, formants: [650, 3200], syllables: [1, 3], q: 3, seed: 12 });
  const murmurVoice = vowelFilter(context, VOWELS.oh, 700);
  const murmur = createBabble(context, murmurVoice.input, noise, { voices: 10, formants: [220, 650], syllables: [1.5, 3], q: 4, seed: 13 });
  const murmurLevel = context.createGain();
  murmurLevel.gain.value = 0;
  murmurVoice.output.connect(murmurLevel).connect(output);
  murmur.level.gain.value = 1;
  const whistles = context.createGain();
  whistles.connect(output);
  let layers: CrowdLayerLevels = { chatter: 0, cheer: 0, whistles: 0, murmur: 0, sing: 0 };

  // The sing-along: a chorus of voices on a vowel, round a few chords, silent unless the Venue's crowd sings.
  const singVowel = vowelFilter(context, VOWELS.ah, 2400);
  const singLevel = context.createGain();
  singLevel.gain.value = 0;
  singVowel.output.connect(singLevel).connect(output);
  const singVoices = [1, 1.26, 1.5, 2, 2.52, 1.005].map((ratio, index) => {
    const voice = context.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.value = SING_ROOTS[0] * ratio;
    voice.detune.value = (index % 3) * 7 - 7;
    const voiceLevel = context.createGain();
    voiceLevel.gain.value = 0.12;
    voice.connect(voiceLevel).connect(singVowel.input);
    voice.start();
    return { voice, ratio };
  });
  let singChord = 0;
  let singChordAt = context.currentTime;
  const whistleRandom = createRng(14);
  let lastFollow = context.currentTime;

  // One vowel filter per reaction, shared by its voices.
  const booVowel = vowelFilter(context, VOWELS.oo);
  const cheerVowel = vowelFilter(context, VOWELS.ee, 3200);
  const roarVowel = vowelFilter(context, VOWELS.ah, 2600);
  const requestVowel = vowelFilter(context, VOWELS.ah, 2000);
  for (const vowel of [booVowel, cheerVowel, roarVowel, requestVowel]) vowel.output.connect(reactions);

  let boos = 0;
  let cheers = 0;
  let roars = 0;
  let requests = 0;
  return {
    output,
    reactions,
    get boos() {
      return boos;
    },
    get cheers() {
      return cheers;
    },
    get roars() {
      return roars;
    },
    get requests() {
      return requests;
    },
    get layers() {
      return { ...layers };
    },
    setLevel(value) {
      output.gain.setTargetAtTime(Math.max(0, value), context.currentTime, 0.05);
    },
    follow(mood, thresholds) {
      layers = crowdLayerLevels(mood, thresholds);
      const now = context.currentTime;
      chatter.level.gain.setTargetAtTime(layers.chatter * LAYER_GAINS.chatter, now, LAYER_SMOOTHING_SECONDS);
      cheerBabble.level.gain.setTargetAtTime(layers.cheer * LAYER_GAINS.cheer, now, LAYER_SMOOTHING_SECONDS);
      murmurLevel.gain.setTargetAtTime(layers.murmur * LAYER_GAINS.murmur, now, LAYER_SMOOTHING_SECONDS);
      singLevel.gain.setTargetAtTime(layers.sing * LAYER_GAINS.sing, now, LAYER_SMOOTHING_SECONDS);
      if (now - singChordAt >= SING_CHORD_SECONDS) {
        singChordAt = now;
        singChord = (singChord + 1) % SING_ROOTS.length;
        // Voices glide to the next chord, as a crowd does.
        for (const { voice, ratio } of singVoices) voice.frequency.setTargetAtTime(SING_ROOTS[singChord]! * ratio, now, 0.12);
      }
      // Whistles come at random, more often the more the crowd is jumping.
      const elapsed = Math.min(0.5, Math.max(0, now - lastFollow));
      lastFollow = now;
      if (whistleRandom() < layers.whistles * WHISTLES_PER_SECOND * elapsed) whistle(context, whistles, now + 0.02, whistleRandom, LAYER_GAINS.whistles);
    },
    boo(seed) {
      boos += 1;
      const now = context.currentTime + 0.02;
      shout(context, booVowel, now, { voices: 14, pitch: [100, 230], slide: 0.8, seconds: 2.8, attack: 0.2, level: 0.5, seed });
      breath(context, booVowel, noise, now, 2.8, 0.06);
    },
    cheer(seed) {
      cheers += 1;
      const now = context.currentTime + 0.02;
      // "Wooo!": voices sliding up.
      shout(context, cheerVowel, now, { voices: 12, pitch: [180, 420], slide: 1.35, seconds: 1.8, attack: 0.15, level: 0.45, seed });
      breath(context, cheerVowel, noise, now, 1.6, 0.08, 0.2);
      const random = createRng(seed + 1);
      for (let i = 0; i < 3; i += 1) whistle(context, reactions, now + random() * 0.8, random, 0.08);
    },
    roar(seed) {
      roars += 1;
      const now = context.currentTime + 0.02;
      // The whole room at once: many voices and a swell of noise, held, then falling away.
      shout(context, roarVowel, now, { voices: 26, pitch: [110, 380], slide: 1.1, seconds: 3.6, attack: 0.3, level: 0.75, seed });
      breath(context, roarVowel, noise, now, 3.6, 0.16, 0.5);
      const random = createRng(seed + 1);
      for (let i = 0; i < 6; i += 1) whistle(context, reactions, now + 0.2 + random() * 2.5, random, 0.09);
    },
    request(seed, { shouted = false } = {}) {
      requests += 1;
      const now = context.currentTime + 0.02;
      if (shouted) {
        // A guest right at the Booth, cupping their hands: three long, loud calls.
        for (let call = 0; call < 3; call += 1) {
          shout(context, requestVowel, now + call * 0.75, { voices: 1, pitch: [200 + call * 20, 300 + call * 20], slide: 1.3, seconds: 0.6, attack: 0.03, level: 0.9, seed: seed + call / 3 });
        }
        return;
      }
      // "Oi! Play some…": one or two voices, two short calls rising at the end.
      shout(context, requestVowel, now, { voices: 2, pitch: [220, 340], slide: 1.25, seconds: 0.45, attack: 0.03, level: 0.55, seed });
      shout(context, requestVowel, now + 0.55, { voices: 2, pitch: [240, 360], slide: 1.4, seconds: 0.6, attack: 0.04, level: 0.5, seed: seed + 0.5 });
    },
    stop() {
      for (const layer of [chatter, cheerBabble, murmur]) layer.stop();
      for (const { voice } of singVoices) voice.stop();
      output.disconnect();
    },
  };
}
