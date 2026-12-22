import { BEATS_PER_BAR, type BeatGrid } from '@dj-experience/audio-engine';
import { afterEach, describe, expect, it } from 'vitest';
import { CLUB_LIGHTS } from '../src/app/lighting/club-lights.ts';
import { createCueScheduler } from '../src/app/lighting/cues.ts';
import {
  LASER_ANGLE_SCENES,
  LASER_SHOW_FADE_SECONDS,
  LASER_SHOW_ROOM_LEVEL,
  laserAngleScene,
  laserShowAngle,
  laserShowFade,
  laserShowOn,
  onLaserShowChange,
  setLaserShow,
  toggleLaserShow,
} from '../src/app/lighting/laser-show.ts';
import { createLightingOutput, maxFlashesPerSecond } from '../src/app/lighting/output.ts';
import { createLightShow, FIXTURE_MOTION } from '../src/app/lighting/program.ts';
import { matchShortcut } from '../src/app/input/keyboard.ts';
import { parseVenueConfig, type VenueLightShow } from '../src/app/venue/config.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };
import warehouse from '../src/app/venue/venues/warehouse.json' with { type: 'json' };
import beachBar from '../src/app/venue/venues/beach-bar.json' with { type: 'json' };
import pirateRadio from '../src/app/venue/venues/pirate-radio.json' with { type: 'json' };
import silentDisco from '../src/app/venue/venues/silent-disco.json' with { type: 'json' };
import wedding from '../src/app/venue/venues/wedding.json' with { type: 'json' };

const showOf = (json: unknown): VenueLightShow => {
  const result = parseVenueConfig(json);
  if (!result.ok) throw new Error(result.message);
  return result.venue.lightShow;
};

/** Plays a light show at 128 BPM with the Laser Show switched on between `from` and `until` seconds. */
function playLaserShow(show: VenueLightShow, { crowdEnergy = 40, from = 2, until = Infinity, seconds = 12, music = true } = {}) {
  const output = createLightingOutput();
  const lights = createLightShow(show, output);
  const scheduler = createCueScheduler();
  const grid: BeatGrid = { bpm: 128, firstDownbeatSeconds: 0, beatsPerBar: BEATS_PER_BAR, confidence: 1, edited: false };
  const frames: { seconds: number; levels: number[]; room: number; dark: number; yaw: number[]; pitch: number[]; fixtures: number[] }[] = [];
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    const time = frame / 60;
    const cues = scheduler.update({
      contextTime: time,
      latencySeconds: 0,
      displaySeconds: 0,
      lead: music ? { deck: 'left', grid, positionSeconds: time, rate: 1, playing: true, drops: [] } : null,
    });
    lights.update({ cues, crowdEnergy, safety: { reducedFlash: true, strobes: true }, frameSeconds: 1 / 60, seconds: time, spectrum: null, laserShow: time >= from && time < until });
    output.commit(time, { reducedFlash: true });
    frames.push({
      seconds: time,
      levels: Array.from({ length: output.reader.size }, (_, channel) => output.reader.brightness(channel)),
      room: lights.motion.room,
      dark: lights.motion.laserShow,
      yaw: [...lights.motion.lasers.yaw],
      pitch: [...lights.motion.lasers.pitch],
      fixtures: [...lights.motion.fixtures],
    });
  }
  const at = (moment: number) => frames[Math.min(frames.length - 1, Math.round(moment * 60))]!;
  return { lights, frames, at, channels: lights.channels };
}

afterEach(() => setLaserShow(false));

describe('Laser Angles', () => {
  it('moves to a new scene every bar, round all six in turn', () => {
    expect(LASER_ANGLE_SCENES).toHaveLength(6);
    expect(Array.from({ length: 7 }, (_, bar) => laserAngleScene(bar))).toEqual([...LASER_ANGLE_SCENES, LASER_ANGLE_SCENES[0]]);
    expect(laserAngleScene(-1)).toBe(LASER_ANGLE_SCENES.at(-1));
  });

  it('gives every laser in a rig an angle of its own, in every scene', () => {
    for (const count of [2, 3, 6, 11]) {
      for (let bar = 0; bar < LASER_ANGLE_SCENES.length; bar += 1) {
        const angles = Array.from({ length: count }, (_, index) => laserShowAngle(index, count, bar, 0.1));
        const distinct = new Set(angles.map((angle) => `${angle.yaw.toFixed(3)},${angle.pitch.toFixed(3)}`));
        expect(distinct.size, `${count} lasers, ${laserAngleScene(bar)}`).toBe(count);
        for (const angle of angles) {
          expect(Math.abs(angle.yaw)).toBeLessThan(1.2);
          expect(Math.abs(angle.pitch)).toBeLessThan(0.7);
        }
      }
    }
  });

  it('points them up in the ceiling scene and down over the crowd in the crowd scene', () => {
    const ceiling = LASER_ANGLE_SCENES.indexOf('ceiling');
    const crowd = LASER_ANGLE_SCENES.indexOf('crowd');
    for (let index = 0; index < 6; index += 1) {
      expect(laserShowAngle(index, 6, ceiling).pitch).toBeGreaterThan(0.2);
      expect(laserShowAngle(index, 6, crowd).pitch).toBeLessThan(-0.2);
    }
    // Crossed: the leftmost laser aims right and the rightmost left.
    const cross = LASER_ANGLE_SCENES.indexOf('cross');
    expect(laserShowAngle(0, 6, cross).yaw).toBeGreaterThan(0);
    expect(laserShowAngle(5, 6, cross).yaw).toBeLessThan(0);
  });

  it('fades the room over a moment either way, never in a jump', () => {
    expect(laserShowFade(0, true, LASER_SHOW_FADE_SECONDS / 2)).toBeCloseTo(0.5);
    expect(laserShowFade(0.9, true, 1)).toBe(1);
    expect(laserShowFade(0.1, false, 1)).toBe(0);
    expect(laserShowFade(0.5, false, -1)).toBe(0.5);
  });
});

describe('the Laser Show switch', () => {
  it('turns on and off, and tells its listeners', () => {
    const heard: boolean[] = [];
    const stop = onLaserShowChange(() => heard.push(laserShowOn()));
    toggleLaserShow();
    setLaserShow(true);
    toggleLaserShow();
    stop();
    toggleLaserShow();
    expect(heard).toEqual([true, false]);
    expect(laserShowOn()).toBe(true);
  });

  it('is on Shift+L, leaving L to load a Track', () => {
    const key = { code: 'KeyL', key: 'L', altKey: false, ctrlKey: false, metaKey: false };
    expect(matchShortcut({ ...key, shiftKey: true })?.run).toEqual({ kind: 'laserShow' });
    expect(matchShortcut({ ...key, key: 'l', shiftKey: false })?.run).toMatchObject({ kind: 'button', actions: ['load'] });
  });
});

describe('the Laser Show in the light show', () => {
  it('takes the room dark and fires every laser, even with a quiet crowd', () => {
    const show = showOf(club);
    const run = playLaserShow(show, { crowdEnergy: 20, from: 2, seconds: 8 });
    const before = run.at(1.9);
    const during = run.at(7);
    // Lasers stay off for a quiet crowd until the show starts…
    expect(before.levels[run.channels.lasers.start]).toBe(0);
    expect(before.room).toBe(1);
    // …then every one fires while the room goes dark.
    for (let laser = 0; laser < show.lasers.length; laser += 1) expect(during.levels[run.channels.lasers.start + laser]).toBeGreaterThan(0.5);
    expect(during.dark).toBe(1);
    expect(during.room).toBeCloseTo(LASER_SHOW_ROOM_LEVEL);
    // The moving heads, LED walls, pixel bars and other Club Lights go out; the haze stays up for the rays.
    const out = [run.channels.heads, ...run.channels.ledWalls, ...run.channels.pixelBars, ...run.channels.clubLights.filter((_, index) => CLUB_LIGHTS[show.clubLights[index]!.kind].behaviour !== 'laser')];
    for (const block of out) for (let channel = block.start; channel < block.start + block.count; channel += 1) expect(during.levels[channel]).toBeLessThan(0.01);
    expect(during.levels[run.channels.haze.start]).toBeGreaterThan(0.5);
  });

  it('aims each laser at its own angle, and moves them to a new one each bar', () => {
    const show = showOf(club);
    const run = playLaserShow(show, { crowdEnergy: 80, from: 0, seconds: 12 });
    const barSeconds = (BEATS_PER_BAR * 60) / 128;
    const angles = (seconds: number) => run.at(seconds).yaw.map((yaw, index) => `${yaw.toFixed(2)},${run.at(seconds).pitch[index]!.toFixed(2)}`);
    // Late in a bar, when the lasers have swung to their angle.
    const first = angles(barSeconds * 3 - 0.05);
    const next = angles(barSeconds * 4 - 0.05);
    expect(new Set(first).size).toBe(show.lasers.length);
    expect(new Set(next).size).toBe(show.lasers.length);
    expect(next).not.toEqual(first);
  });

  it('turns the laser Club Lights to angles of their own too', () => {
    const show = showOf(warehouse);
    const lasers = show.clubLights.map((fixture, index) => ({ fixture, index })).filter(({ fixture }) => CLUB_LIGHTS[fixture.kind].behaviour === 'laser');
    expect(lasers.length).toBeGreaterThan(1);
    const run = playLaserShow(show, { crowdEnergy: 30, from: 0, seconds: 6 });
    const frame = run.at(5.9);
    const aims = lasers.map(({ index }) => `${frame.fixtures[index * FIXTURE_MOTION]!.toFixed(2)},${frame.fixtures[index * FIXTURE_MOTION + 1]!.toFixed(2)}`);
    expect(new Set(aims).size).toBe(lasers.length);
    for (const { index } of lasers) expect(frame.levels[run.channels.clubLights[index]!.start]).toBeGreaterThan(0.5);
  });

  it('brings the lights back when it ends, and the lasers back to their normal aim', () => {
    const show = showOf(club);
    const run = playLaserShow(show, { crowdEnergy: 20, from: 1, until: 4, seconds: 8 });
    const after = run.at(7.5);
    expect(after.dark).toBe(0);
    expect(after.room).toBe(1);
    expect(after.levels[run.channels.lasers.start]).toBe(0);
    for (const yaw of after.yaw) expect(Math.abs(yaw)).toBeLessThan(0.01);
    expect(after.levels[run.channels.heads.start]).toBeGreaterThan(0.1);
  });

  it('runs without music too, and never flashes the room', () => {
    const show = showOf(club);
    const run = playLaserShow(show, { crowdEnergy: 50, from: 1, until: 5, seconds: 8, music: false });
    expect(run.at(4).levels[run.channels.lasers.start]).toBeGreaterThan(0.5);
    for (const block of [run.channels.heads, run.channels.haze, ...run.channels.ledWalls.slice(0, 1)]) {
      expect(maxFlashesPerSecond(run.frames.map((frame) => ({ seconds: frame.seconds, brightness: frame.levels[block.start]! })))).toBe(0);
    }
  });

  it('has lasers to show in every Venue that had none', () => {
    for (const json of [beachBar, pirateRadio, silentDisco, wedding]) {
      const show = showOf(json);
      const lasers = show.clubLights.filter((fixture) => CLUB_LIGHTS[fixture.kind].behaviour === 'laser');
      expect(lasers.length, (json as { id: string }).id).toBeGreaterThanOrEqual(2);
      // They stay off in a normal Set there, and fire in a Laser Show.
      const run = playLaserShow(show, { crowdEnergy: 60, from: 6, seconds: 9 });
      const index = show.clubLights.indexOf(lasers[0]!);
      expect(run.at(5.5).levels[run.channels.clubLights[index]!.start], (json as { id: string }).id).toBe(0);
      expect(run.at(8.5).levels[run.channels.clubLights[index]!.start], (json as { id: string }).id).toBeGreaterThan(0.5);
    }
  });
});
