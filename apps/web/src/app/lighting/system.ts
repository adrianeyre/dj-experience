/**
 * The lighting system (PRD §7.2–7.4): each frame it reads the engine and the
 * game, schedules Lighting Cues from the Lead Deck's Beat Grid, plays the
 * Venue's light show with Crowd Energy, and commits every light through the
 * output stage's flash limiter. The 3D fixtures only read the result.
 *
 * Its inputs are functions, so Vitest drives it with fixture Beat Grids and a
 * fake clock, and the app drives it with the real engine and game.
 */
import { DECK_IDS, type DeckId, type EngineSnapshot } from '@dj-experience/audio-engine';
import { leadDeck } from '@dj-experience/game';
import type { VenueLightShow } from '../venue/config.ts';
import { CLUB_LIGHTS } from './club-lights.ts';
import { createCueScheduler, type Cue, type CueFrame } from './cues.ts';
import { createLightingOutput, maxFlashesPerSecond, type LightReader, type LightSafety } from './output.ts';
import { createLightShow, type LightShow, type RigChannels, type ShowMotion } from './program.ts';

export interface LightingInputs {
  engine(): Pick<EngineSnapshot, 'contextTime' | 'outputLatency' | 'baseLatency' | 'decks' | 'mixer'>;
  /** Crowd Energy, 0 to 100. */
  crowdEnergy(): number;
  safety(): LightSafety;
  /** The master's spectrum, if the light show has spectrum bars and audio has started; else null. */
  spectrum(): Float32Array | null;
  /** How much power the rig has, 0 to 1: 0 in a power cut (#118). Full when left out. */
  power?(): number;
  /** Whether the player has the Laser Show on (see `laser-show.ts`). Off when left out. */
  laserShow?(): boolean;
}

/** What the browser tests and dev tools can see of the lights. */
export interface LightingView {
  reducedFlash: boolean;
  crowdEnergy: number;
  /** The Deck the lights follow (see `followedDeck`), or null when they're free-running. */
  following: DeckId | null;
  /** The most flashes in any second over the last few seconds, across the flashing channels. */
  maxFlashesPerSecond: number;
  /** The brightest a strobe, blinder, laser and pyro jet have been over the last few seconds. */
  peaks: { strobe: number; blinder: number; laser: number; pyro: number };
  /** The blacklight's level now, after the flash limiter: above 0, the Venue's lights are in their UV state (#165). */
  blacklight: number;
  /** How far into a Laser Show the room is, 0 (lights on) to 1 (dark, lasers only). */
  laserShow: number;
  /** How bright the room's own light is, 1 down to its Laser Show level. */
  room: number;
  /** Every laser's angle away from its normal aim in a Laser Show, yaw and pitch in radians: the Venue's own lasers, in order. */
  laserAngles: { yaw: number; pitch: number }[];
  chase: ShowMotion['chase'];
  pattern: ShowMotion['pattern'];
  recentCues: Cue[];
}

/** A Deck the lights can follow: playing forwards, with a Beat Grid, and heard on the master. */
const followable = (snapshot: Pick<EngineSnapshot, 'decks' | 'mixer'>, deck: DeckId) => {
  const state = snapshot.decks[deck];
  return state.playing && state.beatGrid !== null && snapshot.mixer.channels[deck].audibleGain > 0;
};

/**
 * The Deck whose Beat Grid times the lights: the Lead Deck (ADR-0013), or
 * when two Decks are level on the master (both faders up, the crossfader in
 * the middle), the loudest playing one (ADR-0038), staying with the one already
 * followed while they're level. So one Track playing with the crossfader in
 * the middle still drives the show.
 */
export function followedDeck(snapshot: Pick<EngineSnapshot, 'decks' | 'mixer'>, current: DeckId | null): DeckId | null {
  const lead = leadDeck(snapshot.mixer);
  if (lead) return followable(snapshot, lead) ? lead : null;
  const candidates = DECK_IDS.filter((deck) => followable(snapshot, deck));
  if (current && candidates.includes(current)) return current;
  return candidates.toSorted((a, b) => snapshot.mixer.channels[b].audibleGain - snapshot.mixer.channels[a].audibleGain)[0] ?? null;
}

export interface LightingSystem {
  readonly reader: LightReader;
  readonly channels: RigChannels;
  readonly motion: ShowMotion;
  /**
   * Runs one frame. `seconds` is the render clock and `frameSeconds` the time
   * since the last frame (also how far ahead the frame is drawn).
   */
  frame(seconds: number, frameSeconds: number): CueFrame;
  view(): LightingView;
}

/** Crowd Energy eases towards the game's value at this rate a second, so the lights don't jump with it. */
const ENERGY_EASE = 2;
/** Seconds of brightness history kept for the flash count. */
const HISTORY_SECONDS = 4;
const HISTORY_FRAMES = 1024;

export function createLightingSystem(show: VenueLightShow, inputs: LightingInputs): LightingSystem {
  const output = createLightingOutput();
  const lights: LightShow = createLightShow(show, output);
  const scheduler = createCueScheduler();
  const { channels } = lights;
  let energy: number | null = null;
  let following: DeckId | null = null;
  let reducedFlash = true;

  // The channels whose flashes the view counts: the first of each flashing fixture, the glare and an LED pixel.
  // Club Lights that flash (ADR-0061) are watched too.
  const clubFlashes = channels.clubLights.filter((_, index) => CLUB_LIGHTS[show.clubLights[index]!.kind].flash);
  const watched = [channels.strobes, channels.blinders, channels.crowdFlash, channels.glare, channels.heads, channels.lasers, channels.pyro, channels.blacklight, ...channels.ledWalls.slice(0, 1), ...channels.pixelBars.slice(0, 1), ...clubFlashes]
    .filter((block) => block.count > 0)
    .map((block) => block.start);
  const history = { seconds: new Float64Array(HISTORY_FRAMES), brightness: new Float32Array(HISTORY_FRAMES * watched.length), next: 0, length: 0 };

  function frame(seconds: number, frameSeconds: number): CueFrame {
    const snapshot = inputs.engine();
    const safety = inputs.safety();
    reducedFlash = safety.reducedFlash;
    const target = inputs.crowdEnergy();
    energy = energy === null ? target : energy + (target - energy) * Math.min(1, frameSeconds * ENERGY_EASE);
    const deck = followedDeck(snapshot, following);
    const lead = deck ? snapshot.decks[deck] : null;
    following = deck;
    const cues = scheduler.update({
      contextTime: snapshot.contextTime,
      latencySeconds: (snapshot.outputLatency ?? 0) + (snapshot.baseLatency ?? 0),
      displaySeconds: frameSeconds,
      lead:
        deck && lead?.beatGrid
          ? { deck, grid: lead.beatGrid, positionSeconds: lead.positionSeconds, rate: lead.rate, playing: lead.playing, drops: lead.drops }
          : null,
    });
    lights.update({ cues, crowdEnergy: energy, safety, frameSeconds, seconds, spectrum: inputs.spectrum(), laserShow: inputs.laserShow?.() ?? false });
    output.commit(seconds, safety, inputs.power?.() ?? 1);
    // Keep a short history of the watched channels for the view.
    const slot = history.next;
    history.seconds[slot] = seconds;
    watched.forEach((channel, index) => (history.brightness[slot * watched.length + index] = output.reader.brightness(channel)));
    history.next = (slot + 1) % HISTORY_FRAMES;
    history.length = Math.min(HISTORY_FRAMES, history.length + 1);
    return cues;
  }

  function samples(index: number): { seconds: number; brightness: number }[] {
    const latest = history.seconds[(history.next - 1 + HISTORY_FRAMES) % HISTORY_FRAMES]!;
    const result: { seconds: number; brightness: number }[] = [];
    for (let back = history.length; back >= 1; back -= 1) {
      const slot = (history.next - back + HISTORY_FRAMES) % HISTORY_FRAMES;
      if (history.seconds[slot]! < latest - HISTORY_SECONDS) continue;
      result.push({ seconds: history.seconds[slot]!, brightness: history.brightness[slot * watched.length + index]! });
    }
    return result;
  }

  const peak = (block: { start: number; count: number }) => {
    const index = block.count > 0 ? watched.indexOf(block.start) : -1;
    return index < 0 ? 0 : Math.max(0, ...samples(index).map((sample) => sample.brightness));
  };

  return {
    reader: output.reader,
    channels,
    motion: lights.motion,
    frame,
    view: () => ({
      reducedFlash,
      crowdEnergy: energy ?? 0,
      following,
      maxFlashesPerSecond: Math.max(0, ...watched.map((_, index) => maxFlashesPerSecond(samples(index)))),
      peaks: { strobe: peak(channels.strobes), blinder: peak(channels.blinders), laser: peak(channels.lasers), pyro: peak(channels.pyro) },
      blacklight: channels.blacklight.count > 0 ? output.reader.brightness(channels.blacklight.start) : 0,
      laserShow: lights.motion.laserShow,
      room: lights.motion.room,
      laserAngles: Array.from(lights.motion.lasers.yaw, (yaw, index) => ({ yaw, pitch: lights.motion.lasers.pitch[index]! })),
      chase: lights.motion.chase,
      pattern: lights.motion.pattern,
      recentCues: [...lights.recentCues],
    }),
  };
}
