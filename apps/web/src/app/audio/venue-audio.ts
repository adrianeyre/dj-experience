/**
 * The Venue's sound (PRD §4.6): the room effect, the ambience and the crowd's
 * voice, set up from the Venue's configuration and the crowd volume setting.
 *
 * - The room effect goes to the engine (`mixer.setRoom`), which puts the
 *   master through it on the way to the speakers but leaves the cue dry
 *   (ADR-0035).
 * - The crowd and the ambience go into the engine's room-sounds input, so
 *   they're in the same room, but never in the master or the cue.
 *
 * The crowd starts with the engine on any page; the ambience and room only
 * once a Venue has loaded. Leaving a Set for the "Start the night" screen
 * silences both until the next Set starts.
 */
import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { getSettings, subscribeSettings } from '../settings/settings.ts';
import { backend, engine } from '../engine.ts';
import { game } from '../game.ts';
import type { VenueAudio, VenueCrowd } from '../venue/config.ts';
import { createAmbience, type Ambience } from './ambience.ts';
import { createCrowdAudio, type CrowdAudio } from './crowd-audio.ts';
import { ambienceLevel, crowdLevel } from './levels.ts';

/** The crowd's level on a page with no Venue (the debug page). */
const NO_VENUE_CROWD_LEVEL = 0.8;

export interface VenueAudioState {
  /** The Venue whose sound is playing, or null before one loads. */
  venue: string | null;
  crowdLevel: number;
  ambienceLevel: number;
}

declare global {
  interface Window {
    /** The Venue's sound levels, for the browser tests. */
    djVenueAudio?: { state(): VenueAudioState };
  }
}

let venue: { id: string; audio: VenueAudio; singAlong: number } | null = null;
let shoutedRequests = false;
let crowdAudio: CrowdAudio | null = null;
let ambience: Ambience | null = null;
let connected = false;
/** True once the player has left a Set for the "Start the night" screen: the room goes quiet until the next Set. */
let leftSet = false;

function levels(): { crowd: number; ambience: number } {
  if (leftSet) return { crowd: 0, ambience: 0 };
  const { crowdVolume } = getSettings();
  return {
    crowd: crowdLevel(venue?.audio.crowd.level ?? NO_VENUE_CROWD_LEVEL, crowdVolume),
    ambience: venue ? ambienceLevel(venue.audio.ambience.level, crowdVolume) : 0,
  };
}

function applyLevels(): void {
  const { crowd, ambience: ambient } = levels();
  crowdAudio?.setLevel(crowd);
  if (ambience && venue) {
    const { level: _level, ...mix } = venue.audio.ambience;
    ambience.set(ambient, mix);
  }
}

function startSounds(): void {
  const context = backend.context;
  if (!context || crowdAudio) return;
  const room = backend.roomSoundsInput();
  crowdAudio = createCrowdAudio(context, room, levels().crowd);
  ambience = createAmbience(context, room);
  window.djCrowdAudio = crowdAudio;
  window.djAmbience = ambience;
  applyLevels();
}

/** Plays a Venue's sound: its room effect, ambience and crowd level, and how its crowd sings and shouts. Call it when the Venue has loaded or is entered again. */
export function setVenueAudio(id: string, audio: VenueAudio, crowd?: Pick<VenueCrowd, 'behaviour'>, requests?: { shouted: boolean }): void {
  venue = { id, audio, singAlong: crowd?.behaviour.singAlong ?? 0 };
  shoutedRequests = requests?.shouted ?? false;
  // Sent before or after "Start the night": the engine keeps it and builds the room when audio starts.
  engine.send({ type: 'mixer.setRoom', room: audio.room });
  applyLevels();
}

/** Gives the crowd its voice and the Venue its sound, once "Start the night" has made an AudioContext. */
export function connectVenueAudio(): void {
  if (connected) return;
  connected = true;
  engine.subscribe((event) => {
    if (event.type === 'EngineStarted') startSounds();
  });
  subscribeSettings(applyLevels);
  // Home (or leaving the Set Summary) stops the music, and the room falls quiet with it; the next Set brings it back.
  let phase = game.getSet().phase;
  game.subscribeSet(() => {
    const next = game.getSet().phase;
    if (next === phase) return;
    if (next === 'menu' && phase !== 'menu') leftSet = true;
    if (next === 'playing') leftSet = false;
    phase = next;
    applyLevels();
  });
  game.subscribe(() => {
    const snapshot = game.getSnapshot();
    if (!snapshot || !crowdAudio) return;
    crowdAudio.follow(
      { energy: snapshot.crowdEnergy, uneasy: snapshot.crowd.uneasy ? 1 : 0, boo: snapshot.crowd.booing ? 1 : 0, singAlong: venue?.singAlong ?? 0 },
      DEFAULT_GAME_PARAMS.crowd,
    );
  });
  game.onEvent((event) => {
    if (event.type === 'CrowdBooed') crowdAudio?.boo(event.seed);
    else if (event.type === 'CrowdCheered') crowdAudio?.cheer(event.seed);
    else if (event.type === 'CrowdRoared') crowdAudio?.roar(event.seed);
    else if (event.type === 'RequestMade') crowdAudio?.request(event.seed, { shouted: shoutedRequests });
  });
  window.djVenueAudio = {
    state: () => ({ venue: venue?.id ?? null, crowdLevel: levels().crowd, ambienceLevel: levels().ambience }),
  };
}
