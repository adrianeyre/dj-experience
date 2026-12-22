/**
 * The light show player (PRD §7.2, ADR-0015): plays a Venue's light show
 * program on its rig. The Beat Grid's cues time it and Crowd Energy scales it,
 * from slow washes when the crowd is quiet to full chaos on the Drop.
 *
 * It owns no light of its own. It asks the output stage for colours, and the
 * output stage's flash limiter decides what reaches the screen (ADR-0016).
 * What it works out besides colours is movement: where the moving heads point
 * and what shape the lasers draw.
 *
 * Pure TypeScript with no randomness, so the same music and Crowd Energy give
 * the same show every time, and Vitest plays it without a browser.
 */
import { BEATS_PER_BAR } from '@dj-experience/audio-engine';
import {
  LASER_LOOKS,
  type LaserLook,
  type LedChase,
  type LightShowProgram,
  type MovementPattern,
  type VenueLightShow,
} from '../venue/config.ts';
import { CLUB_LIGHTS, FIXED_COLOURS, fixtureChannels, fixtureLevel, fixtureMove, paletteStep, type FixtureContext } from './club-lights.ts';
import { BEATS_PER_PHRASE, type Cue, type CueFrame } from './cues.ts';
import { LASER_SHOW_HAZE, LASER_SHOW_ROOM_LEVEL, laserShowAngle, laserShowFade } from './laser-show.ts';
import { patternAim } from './pattern.ts';

export { patternAim };
import type { LightChannels, LightingOutput, LightRequests, LightSafety } from './output.ts';

/** How the show is scaled by Crowd Energy. */
export interface ShowLevels {
  /** How bright everything is, 0 to 1. Never zero: a quiet crowd still gets a wash. */
  intensity: number;
  /** How wild it is, 0 to 1: 0 is slow washes, 1 is full chaos. */
  chaos: number;
}

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The show's intensity and chaos at a Crowd Energy (0 to 100). */
export function showLevels(crowdEnergy: number, program: Pick<LightShowProgram, 'washBelow' | 'fullFrom'>): ShowLevels {
  return {
    intensity: 0.3 + 0.7 * smoothstep(0, program.fullFrom, crowdEnergy),
    chaos: smoothstep(program.washBelow, program.fullFrom, crowdEnergy),
  };
}

/** Beats per pattern cycle: the program's at full chaos, twice as long while building and four times in a wash. */
export function cycleBeats(program: LightShowProgram, chaos: number): number {
  const base = program.movingHeads.beatsPerCycle;
  if (chaos >= 0.66) return base;
  if (chaos > 0) return base * 2;
  return base * 4;
}

/** Where the moving heads and lasers are, for the 3D fixtures. Updated in place every frame. */
export interface ShowMotion {
  /** Pan and tilt per moving head, in radians: [pan0, tilt0, pan1, tilt1, …]. */
  heads: Float32Array;
  /**
   * Per laser: which look it's drawing (an index into `LASER_LOOKS`), how far
   * it's turned and how wide it spreads, and in a Laser Show its own angle
   * away from its normal aim (yaw and pitch, radians).
   */
  lasers: { look: Uint8Array; turn: Float32Array; spread: Float32Array; yaw: Float32Array; pitch: Float32Array };
  /** How far into a Laser Show the room is, 0 (lights on) to 1 (dark, lasers only). */
  laserShow: number;
  /** How bright the room's own light is, the baked Venue and its fill lights: 1, down to `LASER_SHOW_ROOM_LEVEL` in a Laser Show. */
  room: number;
  /** The LED walls' current chase, or 'spectrum', or 'wash' when quiet. */
  chase: LedChase | 'spectrum' | 'wash';
  /** The movement pattern the heads are in. */
  pattern: MovementPattern;
  /** Per Club Light (ADR-0061): pan, tilt, spin, lift and zoom, `FIXTURE_MOTION` floats each. */
  fixtures: Float32Array;
}

/** Floats per Club Light in `ShowMotion.fixtures`: pan, tilt, spin, lift, zoom. */
export const FIXTURE_MOTION = 5;

/** The channels the rig's fixtures use, so the 3D fixtures can read them. */
export interface RigChannels {
  heads: LightChannels;
  lasers: LightChannels;
  strobes: LightChannels;
  blinders: LightChannels;
  /** The real-time light the strobes and blinders throw onto the crowd. */
  crowdFlash: LightChannels;
  /** A full-screen glare when the blinders and strobes light up the room. */
  glare: LightChannels;
  /** The haze's glow and the high preset's shadow light. */
  haze: LightChannels;
  shadow: LightChannels;
  /** One block per LED wall (columns × rows, row by row from the bottom) and per pixel bar. */
  ledWalls: LightChannels[];
  pixelBars: LightChannels[];
  /** One per pyro jet: how high its flame is. A flame lights up a stage like a blinder, so it shares their flash allowance. */
  pyro: LightChannels;
  /**
   * The blacklight's level (#165), one channel, or none without a blacklight:
   * the UV state the crowd's clothes glow under. It lights up the whole crowd,
   * so it's a large area sharing the flashing lights' allowance.
   */
  blacklight: LightChannels;
  /** One block per Club Light (ADR-0061): a channel per cell for a pixel fixture, else one. Flashing kinds share the room's allowance. */
  clubLights: LightChannels[];
}

/** Every flashing light that lights up a room shares one flash allowance, so they can't flicker out of step. */
const FLASH_GROUP = 'room flash';

/** Builds the rig's channels on the output stage. Only the lighting system does this; a Venue only says where fixtures hang. */
export function addRigChannels(output: LightingOutput, show: VenueLightShow): RigChannels {
  return {
    heads: output.addChannels(show.beams.length, { area: 'small' }),
    lasers: output.addChannels(show.lasers.length, { area: 'small' }),
    strobes: output.addChannels(show.strobes.length, { area: 'small', group: FLASH_GROUP }),
    blinders: output.addChannels(show.blinders.length, { area: 'large', group: FLASH_GROUP }),
    crowdFlash: output.addChannels(1, { area: 'large', group: FLASH_GROUP }),
    glare: output.addChannels(1, { area: 'large', group: FLASH_GROUP }),
    haze: output.addChannels(1, { area: 'large' }),
    shadow: output.addChannels(1, { area: 'large' }),
    ledWalls: show.ledWalls.map((wall) => output.addChannels(wall.columns * wall.rows, { area: 'large' })),
    pixelBars: show.pixelBars.map((bar) => output.addChannels(bar.pixels, { area: 'small' })),
    pyro: output.addChannels(show.pyro.length, { area: 'large', group: FLASH_GROUP }),
    blacklight: output.addChannels(show.blacklight ? 1 : 0, { area: 'large', group: FLASH_GROUP }),
    clubLights: show.clubLights.map((fixture) => {
      const spec = CLUB_LIGHTS[fixture.kind];
      return output.addChannels(fixtureChannels(spec), spec.flash ? { area: spec.area, group: FLASH_GROUP } : { area: spec.area });
    }),
  };
}

/** The blacklight's level when it's on, steady. */
export const BLACKLIGHT_LEVEL = 0.8;
/** How far it rises on each beat when it pulses at full chaos (outside reduced-flash mode). */
export const BLACKLIGHT_PULSE = 0.2;
/** How fast the tubes warm up and die away: the share of full a second. */
const BLACKLIGHT_FADE_PER_SECOND = 1.5;

/**
 * Whether the blacklight is on (#165): in the wash, if the Venue runs it
 * there, and on one Phrase in every `everyPhrases`, from the first.
 */
export function blacklightOn(blacklight: NonNullable<VenueLightShow['blacklight']>, clock: CueFrame['clock'], chaos: number): boolean {
  const wash = !clock || chaos <= 0;
  if (wash) return blacklight.inWash;
  if (blacklight.everyPhrases <= 0) return false;
  return ((clock.phrase % blacklight.everyPhrases) + blacklight.everyPhrases) % blacklight.everyPhrases === 0;
}

/**
 * The blacklight's level when on: steady, or on a Phrase as the show builds,
 * a gentle swell on each beat. Reduced-flash mode keeps it steady, and the
 * flash limiter holds any pulse to its rules whatever this asks (ADR-0016).
 */
export function blacklightLevel(clock: CueFrame['clock'], chaos: number, reducedFlash: boolean): number {
  if (!clock || chaos <= 0 || reducedFlash) return BLACKLIGHT_LEVEL;
  return BLACKLIGHT_LEVEL + BLACKLIGHT_PULSE * chaos * (1 - clock.beatPhase) ** 2;
}

/** What the show reads each frame. */
export interface ShowInput {
  cues: CueFrame;
  /** Crowd Energy, 0 to 100, eased so the lights don't jump with it. */
  crowdEnergy: number;
  safety: LightSafety;
  /** Seconds since the last frame, on the render clock. */
  frameSeconds: number;
  /** Seconds on the render clock, for slow drifts when no music is playing. */
  seconds: number;
  /** The master's spectrum, one level (0 to 1) per band, when spectrum bars are on; else null. */
  spectrum: Float32Array | null;
  /** Whether the player has the Laser Show on: the room's lights go off and the lasers take over. */
  laserShow?: boolean;
}

export interface LightShow {
  readonly channels: RigChannels;
  readonly motion: ShowMotion;
  /** Plays one frame: requests every channel's colour and moves the fixtures. */
  update(input: ShowInput): void;
  /** The last few cues it played, newest last, for the browser tests. */
  readonly recentCues: readonly Cue[];
}

type Rgb = [number, number, number];

function hexToLinear(hex: string): Rgb {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

const WHITE: Rgb = [1, 1, 1];
/** Blinders are warm tungsten. */
const BLINDER: Rgb = hexToLinear('#ffd29a');
/** Pyro is flame. */
const FLAME: Rgb = hexToLinear('#ff9a3c');
/** The haze's glow and the shadow light are tinted by the Venue elsewhere; here they're only a level. */
const LEVEL: Rgb = [1, 1, 1];
/** Strobe flash length within a flash period when reduced-flash is off. */
const STROBE_DUTY = 0.3;
/** In reduced-flash mode a strobe burst pulses at most this often, well under the limiter's 3 a second. */
const REDUCED_PULSES_PER_SECOND = 2;
const RECENT_CUES = 16;

/** Creates the light show player for a Venue's light show, with its channels on `output`. */
export function createLightShow(show: VenueLightShow, output: LightingOutput): LightShow {
  const { program } = show;
  const channels = addRigChannels(output, show);
  const requests: LightRequests = output.requests;
  const palette = show.palette.map(hexToLinear);
  const colourAt = (index: number): Rgb => palette[((index % palette.length) + palette.length) % palette.length]!;
  const motion: ShowMotion = {
    heads: new Float32Array(show.beams.length * 2),
    lasers: {
      look: new Uint8Array(show.lasers.length),
      turn: new Float32Array(show.lasers.length),
      spread: new Float32Array(show.lasers.length),
      yaw: new Float32Array(show.lasers.length),
      pitch: new Float32Array(show.lasers.length),
    },
    laserShow: 0,
    room: 1,
    chase: 'wash',
    pattern: program.movingHeads.patterns[0]!,
    fixtures: new Float32Array(show.clubLights.length * FIXTURE_MOTION),
  };
  // Each Club Light's place among its kind, so a row of them chases and fans across the rig.
  const kindCounts = new Map<string, number>();
  const kindIndex = show.clubLights.map((fixture) => {
    const index = kindCounts.get(fixture.kind) ?? 0;
    kindCounts.set(fixture.kind, index + 1);
    return index;
  });
  // Every laser in the rig, the Venue's own then its laser Club Lights, has a place of its own in a Laser Show.
  const laserClubLights = show.clubLights.map((fixture) => CLUB_LIGHTS[fixture.kind].behaviour === 'laser');
  const laserPlace = show.clubLights.map((_, index) => show.lasers.length + laserClubLights.slice(0, index).filter(Boolean).length);
  const laserTotal = show.lasers.length + laserClubLights.filter(Boolean).length;
  const fixedColours = new Map(Object.entries(FIXED_COLOURS).map(([name, hex]) => [name, hexToLinear(hex)]));
  /** CO2 and sparks fire on a Drop only with the crowd this hot: the pyro threshold, or 70 without pyro. */
  const dropBurstFrom = program.pyro.onDrop ? program.pyro.minEnergy : 70;
  show.clubLights.forEach((_, index) => (motion.fixtures[index * FIXTURE_MOTION + 4] = 1));
  // Start every head at its pattern's rest position.
  show.beams.forEach((beam, index) => {
    const aim = patternAim(motion.pattern, 0, index, show.beams.length, beam.position[0]);
    motion.heads[index * 2] = aim.pan;
    motion.heads[index * 2 + 1] = aim.tilt;
  });
  const recentCues: Cue[] = [];
  const state = {
    phrase: 0,
    bar: 0,
    /** The heads' pattern cycle position, 0 to 1, advanced by beats so a change of speed never jumps. */
    cycle: 0,
    lastBeatPosition: null as number | null,
    laser: { look: 'fan' as LaserLook, from: -Infinity, until: -Infinity },
    drop: { at: -Infinity, beatSeconds: 0.5 },
    /** When the last pyro fired: a Drop that landed with the crowd hot enough. */
    pyro: -Infinity,
    /** How far the blacklight's tubes are warmed up, 0 to 1. */
    blacklight: 0,
    /** Whether the last Drop landed with the crowd hot enough for CO2 and sparks. */
    dropHot: false,
    /** How far into a Laser Show the room is, 0 to 1, fading either way. */
    laserShow: 0,
  };

  /** How much of the room's lights a Laser Show leaves on this frame: every light but the lasers and the haze is scaled by it. */
  let keep = 1;
  const request = (channel: number, colour: Rgb, level: number) => requests.request(channel, colour[0] * level, colour[1] * level, colour[2] * level);
  const dimmed = (channel: number, colour: Rgb, level: number) => request(channel, colour, level * keep);

  function onCue(cue: Cue, energy: number, beatSeconds: number, time: number) {
    // A cue due within the next half frame starts its effects on this frame, the nearest to it.
    if (cue.at > time) cue = { ...cue, at: time };
    recentCues.push(cue);
    if (recentCues.length > RECENT_CUES) recentCues.shift();
    const barSeconds = beatSeconds * BEATS_PER_BAR;
    if (cue.type === 'phrase') {
      state.phrase = Math.floor(cue.beat / BEATS_PER_PHRASE);
      if (energy >= program.lasers.minEnergy) {
        const looks = program.lasers.looks;
        state.laser = { look: looks[((state.phrase % looks.length) + looks.length) % looks.length]!, from: cue.at, until: cue.at + program.lasers.holdBars * barSeconds };
      }
    } else if (cue.type === 'drop') {
      state.drop = { at: cue.at, beatSeconds };
      state.dropHot = energy >= dropBurstFrom;
      if (program.pyro.onDrop && energy >= program.pyro.minEnergy) state.pyro = cue.at;
      if (energy >= program.lasers.minEnergy) {
        state.laser = { look: program.lasers.dropLook, from: cue.at, until: cue.at + program.lasers.holdBars * barSeconds };
      }
    }
  }

  return {
    channels,
    motion,
    recentCues,
    update({ cues, crowdEnergy, safety, frameSeconds, seconds, spectrum, laserShow = false }) {
      const { intensity, chaos } = showLevels(crowdEnergy, program);
      // The Laser Show: the room fades to dark and the lasers take over, fading back when it ends.
      state.laserShow = laserShowFade(state.laserShow, laserShow, frameSeconds);
      const dark = state.laserShow;
      keep = 1 - dark;
      motion.laserShow = dark;
      motion.room = 1 - (1 - LASER_SHOW_ROOM_LEVEL) * dark;
      const clock = cues.clock;
      const time = cues.time;
      const beatLength = clock?.beatSeconds ?? 0.5;
      for (const cue of cues.cues) onCue(cue, crowdEnergy, beatLength, time);
      // Lasers go out if the crowd cools off.
      if (crowdEnergy < program.lasers.minEnergy - 10) state.laser.until = Math.min(state.laser.until, time);

      // Moving heads: a pattern per phrase, cycling with the beat, slower when the crowd is quiet.
      const patterns = program.movingHeads.patterns;
      const pattern = clock ? patterns[((clock.phrase % patterns.length) + patterns.length) % patterns.length]! : patterns[0]!;
      motion.pattern = pattern;
      const beats = clock ? clock.position : seconds * 0.5;
      const step = state.lastBeatPosition === null ? 0 : beats - state.lastBeatPosition;
      state.lastBeatPosition = beats;
      // A jump (seek, loop) or a stall moves the pattern on by no more than a beat.
      state.cycle = (state.cycle + Math.min(1, Math.max(0, step)) / cycleBeats(program, clock ? chaos : 0)) % 1;
      // Locked to the bar at full chaos, so every cycle starts on a downbeat.
      const phase = clock && chaos >= 0.66 ? (clock.position / cycleBeats(program, chaos)) % 1 : state.cycle;
      // Heads have weight: they swing to where the pattern says over a few frames rather than snapping.
      const follow = Math.min(1, frameSeconds * (3 + 9 * chaos));
      const beatPulse = clock ? (1 - clock.beatPhase) ** 3 * 0.35 * chaos : 0;
      const bar = clock?.bar ?? Math.floor(seconds / 8);
      for (let index = 0; index < show.beams.length; index += 1) {
        const beam = show.beams[index]!;
        const aim = patternAim(pattern, phase, index, show.beams.length, beam.position[0]);
        motion.heads[index * 2] = motion.heads[index * 2]! + (aim.pan - motion.heads[index * 2]!) * follow;
        motion.heads[index * 2 + 1] = motion.heads[index * 2 + 1]! + (aim.tilt - motion.heads[index * 2 + 1]!) * follow;
        // Colours turn with the bar at full chaos; quiet washes keep the rig's own.
        const colour = colourAt(beam.colour + (chaos >= 0.66 ? bar : 0));
        dimmed(channels.heads.start + index, colour, 0.15 + 0.5 * intensity + beatPulse);
      }

      // Lasers: on for a few bars from a phrase or Drop cue, at high Crowd Energy.
      const laserOn = time >= state.laser.from && time < state.laser.until;
      const cueLaser = laserOn ? Math.min(1, (time - state.laser.from) / 0.08, (state.laser.until - time) / 0.3) * (0.55 + 0.45 * intensity) : 0;
      // In a Laser Show every laser is on, whatever the crowd, at its own angle; the look changes with the bar.
      const laserLevel = Math.max(cueLaser, dark * (0.75 + 0.25 * intensity));
      const look = dark > 0 && cueLaser === 0 ? LASER_LOOKS[((bar % LASER_LOOKS.length) + LASER_LOOKS.length) % LASER_LOOKS.length]! : state.laser.look;
      const lookIndex = LASER_LOOKS.indexOf(look);
      // The scene sways through the bar, so the lasers never stand still.
      const sway = 0.25 * Math.sin((beats * Math.PI) / 2);
      for (let index = 0; index < show.lasers.length; index += 1) {
        motion.lasers.look[index] = lookIndex;
        motion.lasers.turn[index] = beats * (look === 'tunnel' ? Math.PI / 4 : Math.PI / 16) + index * 0.9;
        motion.lasers.spread[index] = 0.45 + 0.3 * Math.sin((beats * Math.PI) / 4 + index);
        const angle = laserShowAngle(index, laserTotal, bar, sway);
        // The lasers swing to their angle with the heads' weight, and back to their normal aim as the show ends.
        motion.lasers.yaw[index] = motion.lasers.yaw[index]! + (angle.yaw * dark - motion.lasers.yaw[index]!) * follow;
        motion.lasers.pitch[index] = motion.lasers.pitch[index]! + (angle.pitch * dark - motion.lasers.pitch[index]!) * follow;
        request(channels.lasers.start + index, colourAt(show.lasers[index]!.colour), laserLevel);
      }

      // Strobes and blinders: a burst when a Drop lands, lighting the crowd in flashes.
      const sinceDrop = time - state.drop.at;
      const dropBeat = state.drop.beatSeconds;
      const strobeLength = program.strobes.beats * dropBeat * (0.5 + 0.5 * chaos);
      let strobe = 0;
      if (program.strobes.onDrop && safety.strobes !== false && sinceDrop >= 0 && sinceDrop < strobeLength) {
        if (safety.reducedFlash) {
          // The same moment, as a slower, softer pulse: whole beats apart and no more than twice a second.
          const period = dropBeat * Math.max(1, Math.ceil(1 / (REDUCED_PULSES_PER_SECOND * dropBeat)));
          const through = (sinceDrop % period) / period;
          strobe = 0.7 * Math.sin(Math.PI * through) ** 2;
        } else {
          const period = dropBeat / program.strobes.flashesPerBeat;
          strobe = (sinceDrop % period) / period < STROBE_DUTY ? 1 : 0;
        }
      }
      for (let index = 0; index < show.strobes.length; index += 1) dimmed(channels.strobes.start + index, WHITE, strobe * (0.6 + 0.4 * intensity));

      const blinderLength = program.blinders.beats * dropBeat;
      let blinder = 0;
      if (program.blinders.onDrop && sinceDrop >= 0 && sinceDrop < blinderLength) {
        // A hit on each beat, fading through it; reduced-flash smooths this into one swell (the limiter slows large areas).
        blinder = safety.reducedFlash ? 0.8 * (1 - sinceDrop / blinderLength) : (1 - (sinceDrop % dropBeat) / dropBeat) ** 2;
      }
      for (let index = 0; index < show.blinders.length; index += 1) dimmed(channels.blinders.start + index, BLINDER, blinder);
      // Pyro: a jet of flame on each of the first few beats of the Drop, each dying down through its beat.
      const sincePyro = time - state.pyro;
      let flame = 0;
      if (sincePyro >= 0 && sincePyro < program.pyro.beats * dropBeat) {
        // Reduced-flash: one long burn rather than bursts (the limiter would hold them back anyway).
        flame = safety.reducedFlash ? 0.75 * (1 - sincePyro / (program.pyro.beats * dropBeat)) : (1 - (sincePyro % dropBeat) / dropBeat) ** 1.5;
      }
      for (let index = 0; index < show.pyro.length; index += 1) dimmed(channels.pyro.start + index, FLAME, flame);
      dimmed(channels.crowdFlash.start, WHITE, Math.max(strobe, blinder, flame * 0.6));
      dimmed(channels.glare.start, WHITE, Math.min(1, blinder * 0.5 + strobe * 0.25));

      // The blacklight: tubes that warm up and die away over a moment, pulsing on the beat when the show builds.
      if (show.blacklight) {
        const on = blacklightOn(show.blacklight, clock, chaos);
        const fade = Math.min(1, frameSeconds * BLACKLIGHT_FADE_PER_SECOND);
        state.blacklight = on ? Math.min(1, state.blacklight + fade) : Math.max(0, state.blacklight - fade);
        dimmed(channels.blacklight.start, LEVEL, state.blacklight * blacklightLevel(clock, chaos, safety.reducedFlash));
      }

      // Club Lights (ADR-0061): each kind's behaviour on the beat and its movement.
      if (show.clubLights.length > 0) {
        const context: FixtureContext = {
          clock,
          intensity,
          chaos,
          seconds,
          sinceDrop: Number.isFinite(state.drop.at) ? sinceDrop : Infinity,
          dropBeat,
          laser: laserLevel,
          dropHot: state.dropHot,
          reducedFlash: safety.reducedFlash,
          strobes: safety.strobes !== false,
          index: 0,
          count: 1,
          cell: 0,
          cells: 1,
        };
        show.clubLights.forEach((fixture, fixtureIndex) => {
          const spec = CLUB_LIGHTS[fixture.kind];
          const block = channels.clubLights[fixtureIndex]!;
          context.index = kindIndex[fixtureIndex]!;
          context.count = kindCounts.get(fixture.kind)!;
          context.cells = block.count;
          for (let cell = 0; cell < block.count; cell += 1) {
            context.cell = cell;
            const fixed = fixedColours.get(spec.colour);
            // A 'multi' fixture's lenses and beams are tinted per beam as it's drawn; its channel carries white.
            const colour = fixed ?? (spec.colour === 'multi' ? WHITE : colourAt(paletteStep(spec.colour, fixture.colour, clock, chaos, context.index, cell)));
            // In a Laser Show the laser Club Lights fire with the Venue's lasers; everything else goes dark.
            const level = fixtureLevel(spec.behaviour, context);
            if (laserClubLights[fixtureIndex]) request(block.start + cell, colour, level);
            else dimmed(block.start + cell, colour, level);
          }
          const at = fixtureIndex * FIXTURE_MOTION;
          const move = fixtureMove(spec.motion, {
            clock,
            chaos,
            seconds,
            beats,
            step: Math.min(1, Math.max(0, step)),
            pattern,
            phase,
            index: context.index,
            count: context.count,
            x: fixture.position[0],
            speed: spec.speed,
            spin: motion.fixtures[at + 2]!,
          });
          if (laserClubLights[fixtureIndex] && dark > 0) {
            // A laser Club Light in a Laser Show: tilted off its axis by its own angle, and turned round to it.
            const angle = laserShowAngle(laserPlace[fixtureIndex]!, laserTotal, bar, sway);
            move.tilt += (Math.hypot(angle.yaw, angle.pitch) - move.tilt) * dark;
            move.pan += (Math.atan2(angle.yaw, angle.pitch) - move.pan) * dark;
          }
          // Like the heads, everything that pans and tilts has weight.
          motion.fixtures[at] = motion.fixtures[at]! + (move.pan - motion.fixtures[at]!) * follow;
          motion.fixtures[at + 1] = motion.fixtures[at + 1]! + (move.tilt - motion.fixtures[at + 1]!) * follow;
          motion.fixtures[at + 2] = move.spin % (Math.PI * 2000);
          motion.fixtures[at + 3] = motion.fixtures[at + 3]! + (move.lift - motion.fixtures[at + 3]!) * Math.min(1, frameSeconds * 2);
          motion.fixtures[at + 4] = motion.fixtures[at + 4]! + (move.zoom - motion.fixtures[at + 4]!) * Math.min(1, frameSeconds * 12);
        });
      }

      // The haze stays up in a Laser Show, so the rays have something to light.
      const haze = (0.7 + 0.5 * intensity) / 1.2;
      request(channels.haze.start, LEVEL, haze + (LASER_SHOW_HAZE - haze) * dark);
      dimmed(channels.shadow.start, LEVEL, 0.6 + 0.4 * intensity);

      // LED walls and pixel bars: a chase per phrase, stepped by the beat; a slow wash when quiet or without music.
      const chases: (LedChase | 'spectrum')[] = program.ledWalls.spectrum && spectrum ? [...program.ledWalls.chases, 'spectrum'] : [...program.ledWalls.chases];
      const chase: ShowMotion['chase'] = clock && chaos > 0 ? chases[((clock.phrase % chases.length) + chases.length) % chases.length]! : 'wash';
      motion.chase = chase;
      show.ledWalls.forEach((wall, wallIndex) => {
        const block = channels.ledWalls[wallIndex]!;
        for (let row = 0; row < wall.rows; row += 1) {
          for (let column = 0; column < wall.columns; column += 1) {
            const [colour, level] = ledPixel(chase, column, row, wall.columns, wall.rows, clock, seconds, spectrum, colourAt);
            dimmed(block.start + row * wall.columns + column, colour, level * (0.35 + 0.65 * intensity));
          }
        }
      });
      show.pixelBars.forEach((pixelBar, barIndex) => {
        const block = channels.pixelBars[barIndex]!;
        for (let pixel = 0; pixel < pixelBar.pixels; pixel += 1) {
          const [colour, level] = barPixel(pixel, pixelBar.pixels, barIndex, clock, chaos, seconds, colourAt);
          dimmed(block.start + pixel, colour, level * (0.35 + 0.65 * intensity));
        }
      });
    },
  };
}

/** One LED wall pixel's colour and level. Columns run left to right, rows bottom to top. */
export function ledPixel(
  chase: ShowMotion['chase'],
  column: number,
  row: number,
  columns: number,
  rows: number,
  clock: CueFrame['clock'],
  seconds: number,
  spectrum: Float32Array | null,
  colourAt: (index: number) => Rgb,
): [Rgb, number] {
  if (!clock || chase === 'wash') {
    // A slow drift through the palette, for a quiet room.
    const drift = column / columns + seconds * 0.03;
    const index = Math.floor(drift * 2);
    return [colourAt(index), 0.25 + 0.1 * Math.sin(seconds * 0.4 + row * 0.3)];
  }
  const beat = Math.floor(clock.position);
  switch (chase) {
    case 'sweep': {
      // A band of light crossing the wall once a bar.
      const band = clock.barPhase * columns;
      const distance = Math.min(Math.abs(column - band), columns - Math.abs(column - band));
      return [colourAt(clock.bar), Math.max(0.08, 1 - distance / 3)];
    }
    case 'pulse':
      return [colourAt(clock.bar), 0.15 + 0.85 * (1 - clock.beatPhase) ** 2];
    case 'checker':
      return [colourAt(clock.bar + ((column + row) % 2)), (column + row + beat) % 2 === 0 ? 1 : 0.12];
    case 'rainbow': {
      const band = Math.floor((column / columns) * 4);
      return [colourAt(band + beat), 0.85];
    }
    case 'spectrum': {
      const level = spectrum?.[Math.min(spectrum.length - 1, Math.floor((column / columns) * (spectrum?.length ?? 1)))] ?? 0;
      const lit = (row + 0.5) / rows <= level;
      return [colourAt(Math.floor((row / rows) * 3)), lit ? 1 : 0.05];
    }
  }
}

/** One pixel bar pixel's colour and level: a dot chasing along the bar once a beat, or slow breathing when quiet. */
export function barPixel(pixel: number, pixels: number, bar: number, clock: CueFrame['clock'], chaos: number, seconds: number, colourAt: (index: number) => Rgb): [Rgb, number] {
  if (!clock || chaos <= 0) return [colourAt(bar), 0.2 + 0.15 * Math.sin(seconds * 0.8 + bar)];
  const head = clock.beatPhase * pixels;
  // Alternate bars run opposite ways.
  const along = bar % 2 === 0 ? pixel : pixels - 1 - pixel;
  const behind = (head - along + pixels) % pixels;
  const tail = Math.max(0, 1 - behind / (pixels * 0.25));
  return [colourAt(clock.bar + bar), Math.max(0.06, tail)];
}

