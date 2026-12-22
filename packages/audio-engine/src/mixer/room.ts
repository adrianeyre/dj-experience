/**
 * The Venue's room effect (PRD §4.6, ADR-0035): pure maths for a reverb that
 * colours what the room hears. The audio graph puts the finished master
 * through it on the way to the speakers, alongside the room's own sounds (the
 * crowd and ambience). The cue bus never goes through it, and neither do the
 * master meter, recordings or Audible Gain, which read the dry master.
 */

/** How a Venue's room sounds, as plain data in the Venue's configuration. */
export interface RoomSettings {
  /** How much reverb: 0 is a dry room, 1 all reverb. The dry and wet levels keep the same total power. */
  reverb: number;
  /** RT60: how long the reverb takes to fall by 60 dB. */
  decaySeconds: number;
  /** The gap before the first reflection, which makes a room sound bigger. */
  preDelaySeconds: number;
  /** How much faster the highs die away than the lows: 0 is bright, 1 dull (soft furnishings, a packed crowd). */
  damping: number;
}

/** The engine's room before a Venue sets one: no reverb at all. */
export const DRY_ROOM: RoomSettings = { reverb: 0, decaySeconds: 1, preDelaySeconds: 0, damping: 0.5 };

export const ROOM_DECAY_RANGE = [0.1, 8] as const;
export const ROOM_PRE_DELAY_RANGE = [0, 0.25] as const;

const inRange = (value: unknown, [min, max]: readonly [number, number]): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/** Checks room settings from untyped sources (a Venue configuration file). Returns why they're invalid, or null. */
export function validateRoomSettings(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'room must be an object';
  const room = value as Record<string, unknown>;
  if (!inRange(room['reverb'], [0, 1])) return 'room.reverb must be between 0 and 1';
  if (!inRange(room['decaySeconds'], ROOM_DECAY_RANGE)) return `room.decaySeconds must be between ${ROOM_DECAY_RANGE[0]} and ${ROOM_DECAY_RANGE[1]}`;
  if (!inRange(room['preDelaySeconds'], ROOM_PRE_DELAY_RANGE)) {
    return `room.preDelaySeconds must be between ${ROOM_PRE_DELAY_RANGE[0]} and ${ROOM_PRE_DELAY_RANGE[1]}`;
  }
  if (!inRange(room['damping'], [0, 1])) return 'room.damping must be between 0 and 1';
  return null;
}

/** The dry and wet levels for an amount of reverb, keeping their total power at 1. */
export function roomGains(reverb: number): { dry: number; wet: number } {
  const wet = Math.min(1, Math.max(0, reverb));
  return { dry: Math.sqrt(1 - wet * wet), wet };
}

/** The settings that change the impulse response. The reverb amount only moves gains. */
export type RoomShape = Pick<RoomSettings, 'decaySeconds' | 'preDelaySeconds' | 'damping'>;

export const sameRoomShape = (a: RoomShape, b: RoomShape) => a.decaySeconds === b.decaySeconds && a.preDelaySeconds === b.preDelaySeconds && a.damping === b.damping;

/** A small seeded generator (mulberry32), so the same room always gets the same impulse response. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Early reflections off nearby walls: delays after the pre-delay, in seconds, and their levels. */
const EARLY_REFLECTIONS = [
  { seconds: 0.007, level: 0.55 },
  { seconds: 0.013, level: 0.42 },
  { seconds: 0.021, level: 0.35 },
  { seconds: 0.034, level: 0.27 },
  { seconds: 0.047, level: 0.2 },
];

/**
 * A stereo impulse response for a room: early reflections, then decorrelated
 * noise in each ear that falls by 60 dB over `decaySeconds` and loses its
 * highs faster the more `damping` there is. Normalised to unit energy, so the
 * wet level alone sets how loud the reverb is.
 */
export function roomImpulse(shape: RoomShape, sampleRate: number, seed = 1): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const preDelay = Math.round(shape.preDelaySeconds * sampleRate);
  const tail = Math.max(1, Math.round(shape.decaySeconds * sampleRate));
  const length = preDelay + tail;
  const ears = [new Float32Array(length), new Float32Array(length)] as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  ears.forEach((samples, ear) => {
    const random = noise(seed * 2 + ear);
    let smoothed = 0;
    for (let i = 0; i < tail; i += 1) {
      const t = i / tail;
      // -60 dB at the end of the tail.
      const envelope = 10 ** (-3 * t);
      // A one-pole low-pass that closes as the tail goes on: the highs die first.
      const closing = Math.min(0.97, shape.damping * (0.6 + 0.37 * t));
      smoothed += (1 - closing) * (random() - smoothed);
      samples[preDelay + i] = smoothed * envelope;
    }
    // The early reflections land on alternate sides.
    EARLY_REFLECTIONS.forEach(({ seconds, level }, index) => {
      const at = preDelay + Math.round(seconds * sampleRate * (ear === index % 2 ? 1 : 1.13));
      if (at < length) samples[at] = samples[at]! + level * (index % 2 === 0 ? 1 : -1);
    });
  });
  let energy = 0;
  for (const samples of ears) for (const sample of samples) energy += sample * sample;
  const scale = energy > 0 ? 1 / Math.sqrt(energy / 2) : 0;
  for (const samples of ears) for (let i = 0; i < samples.length; i += 1) samples[i] = samples[i]! * scale;
  return ears;
}
