import { DEFAULT_GAME_PARAMS, topPriorities, UNLOCKS } from '@dj-experience/game';
import { describe, expect, it } from 'vitest';
import { crowdLayout, crowdSurfers, floorShare, isOnFloor, personPose, personRole, sidePlace, surferPlace, SURF_FROM_JUMP, type CrowdFeel } from '../src/app/booth3d/crowd-pose.ts';
import { GRAPHICS } from '../src/app/graphics/presets.ts';
import { requestCaller, requestShout } from '../src/app/hud/request.ts';
import { chatLineFor, CHAT_LINES_SHOWN, idleChatLine, pushChatLine, viewerCount } from '../src/app/hud/stream-chat.ts';
import { DEFAULT_CROWD_BEHAVIOUR, parseVenueConfig, type CrowdBehaviour, type VenueConfig } from '../src/app/venue/config.ts';
import { buildPart, radialSegmentsFor } from '../src/app/venue/load.ts';
import { VENUE_BLURBS, VENUE_NAMES, VENUES, type VenueId } from '../src/app/venue/venues.ts';
import { venueChoices } from '../src/app/set-setup.ts';
import { GEAR_MANIFESTS, type BoothGear } from '../src/app/gear/booth.ts';
import { GEAR_DEPTH, gearExtent } from '../src/app/gear/booth-layout.ts';
import { behaviourCatalogue } from '../src/app/gear/behaviours.ts';
import { validateManifest, type GearManifest } from '../src/app/gear/manifest.ts';
import club from '../src/app/venue/venues/club.json' with { type: 'json' };

/** Phase 6: more Venues (#95, #106, #107), each a configuration with its own crowd behaviour, light show and room audio. */

const ids = Object.keys(VENUES) as VenueId[];
const configs = new Map<VenueId, VenueConfig>();
for (const id of ids) {
  const result = parseVenueConfig(await VENUES[id]());
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  configs.set(id, result.venue);
}
const venue = (id: VenueId) => configs.get(id)!;
const thresholds = DEFAULT_GAME_PARAMS.crowd;
const fingerprint = (config: VenueConfig) =>
  JSON.stringify([config.environment.background, config.lightShow.palette, config.audio.room, config.audio.ambience, config.genreFit.favouredGenres]);
/** The Club's configuration with one change, and what the parser says is wrong with it. */
const broken = (change: (json: Record<string, any>) => void) => {
  const json = structuredClone(club) as Record<string, any>;
  change(json);
  const result = parseVenueConfig(json);
  return result.ok ? null : result.message;
};
const feel = (energy: number): CrowdFeel => ({ energy, boo: 0, uneasy: 0 });

describe('every Venue from the PRD (§7.1)', () => {
  it("has the twenty Venues: the Club, the three first new ones, the seven others and the nine after them, and the Seasonal New Year's Eve Venue (#119)", () => {
    expect(ids.toSorted()).toEqual(
      [
        'arena',
        'beach-bar',
        'club',
        'festival',
        'house-party',
        'pirate-radio',
        'rooftop',
        'silent-disco',
        'space-station',
        'warehouse',
        'wedding',
        'new-years-eve',
        'jazz-cellar',
        'roller-disco',
        'river-boat',
        'casino-lounge',
        'car-park',
        'forest-rave',
        'aquarium',
        'ski-lodge',
        'desert-rave',
      ].toSorted(),
    );
  });

  it.each(ids)('%s: a valid configuration whose id and name match the registry, with an Unlock', (id) => {
    const config = venue(id);
    expect(config.id).toBe(id);
    expect(config.name).toBe(VENUE_NAMES[id]);
    expect(UNLOCKS.find((unlock) => unlock.id === id)).toMatchObject({ kind: 'venue', name: config.name });
    // The Booth table the gear stands on is in every Venue, where the gear expects it.
    expect(config.environment.parts.find((part) => part.name.startsWith('Booth table'))).toMatchObject({ position: [0, 0.45, -0.05], size: [2.3, 0.9, 0.62] });
    expect(config.crowd.area.front).toBeGreaterThan(config.crowd.area.back);
    expect(topPriorities(config.reputation).length).toBeGreaterThan(0);
  });

  it('fits the widest Booth (two Sampler Models outside two turntables) on every Booth table, clear of the rest of the Venue (#175)', () => {
    const models = GEAR_MANIFESTS.map((manifest) => validateManifest(manifest, behaviourCatalogue));
    const of = <Kind extends GearManifest['kind']>(kind: Kind) => models.filter((model): model is Extract<GearManifest, { kind: Kind }> => model.kind === kind);
    const widest = { left: 0, right: 0 };
    for (const left of of('deck'))
      for (const right of of('deck'))
        for (const mixer of of('mixer'))
          for (const sampler of of('sampler')) {
            const extent = gearExtent({ decks: { left, right }, mixer, samplers: { left: sampler, right: sampler } } as BoothGear);
            widest.left = Math.max(widest.left, extent.left);
            widest.right = Math.max(widest.right, extent.right);
          }
    // Wider than a Booth of turntables and the club Mixer with no samplers, about 1.28 m.
    expect(widest.left + widest.right).toBeGreaterThan(2);
    const depth = Math.max(...models.map((model) => model.body.size[2]));
    const height = Math.max(...models.map((model) => model.body.size[1])) + 0.06;
    for (const id of ids) {
      const parts = venue(id).environment.parts;
      const table = parts.find((part) => part.name.startsWith('Booth table'))!;
      // The gear stands on the table's top (the Booth's TABLE_HEIGHT, 0.9 m).
      const top = table.position[1] + table.size[1] / 2;
      expect(top).toBeCloseTo(0.9, 9);
      const gear = { x: [-widest.left, widest.right], y: [top, top + height], z: [GEAR_DEPTH - depth / 2, GEAR_DEPTH + depth / 2] };
      const span = (part: (typeof parts)[number], axis: 0 | 1 | 2) => [part.position[axis] - part.size[axis] / 2, part.position[axis] + part.size[axis] / 2];
      // Nothing overhangs the table's ends or its front and back.
      expect(span(table, 0)[0], `${id}: left end`).toBeLessThanOrEqual(gear.x[0]! - 0.02);
      expect(span(table, 0)[1], `${id}: right end`).toBeGreaterThanOrEqual(gear.x[1]! + 0.02);
      expect(span(table, 2)[0], `${id}: back`).toBeLessThanOrEqual(gear.z[0]!);
      expect(span(table, 2)[1], `${id}: front`).toBeGreaterThanOrEqual(gear.z[1]!);
      // And no other part of the Venue cuts into the gear.
      for (const part of parts) {
        if (part === table) continue;
        const overlaps = ([0, 1, 2] as const).every((axis) => {
          const [from, to] = span(part, axis);
          const [gearFrom, gearTo] = [gear.x, gear.y, gear.z][axis]!;
          return from! < gearTo! && to! > gearFrom!;
        });
        expect(overlaps, `${id}: ${part.name} clips the gear`).toBe(false);
      }
    }
  });

  it('gives each Venue its own environment, light show, room audio and favoured Genres', () => {
    expect(new Set(ids.map((id) => fingerprint(venue(id)))).size).toBe(ids.length);
    for (const id of ids.filter((other) => other !== 'pirate-radio')) expect(venue(id).genreFit.favouredGenres.length, id).toBeGreaterThan(0);
  });

  it('names and describes every Venue in the menu, ladder first', () => {
    const choices = venueChoices();
    expect(choices.map((choice) => choice.id).toSorted()).toEqual(ids.toSorted());
    expect(choices.filter((choice) => choice.rung !== null).map((choice) => choice.id)).toEqual(['house-party', 'club', 'warehouse', 'festival']);
    for (const choice of choices) expect(choice.blurb, choice.id).toBeTruthy();
    for (const id of ids.filter((other) => !['house-party', 'club', 'warehouse', 'festival'].includes(other))) expect(VENUE_BLURBS[id], id).toBeTruthy();
  });

  it('keeps each Venue within the medium preset’s budget: what it draws is capped by the preset', () => {
    for (const id of ids) {
      const config = venue(id);
      const people = crowdLayout(config.crowd.area).length;
      // The busiest Venue's crowd is the most the frame loop poses; the preset draws 80% of it at medium.
      expect(Math.round(people * GRAPHICS.medium.crowdDensity), id).toBeLessThan(1600);
      expect(config.environment.parts.length, id).toBeLessThan(200);
    }
  });
});

describe('crowd behaviour per Venue (PRD §6.4)', () => {
  const people = crowdLayout(venue('club').crowd.area);
  /** The share of the crowd doing something at a Crowd Energy, sampled over a beat. */
  const share = (behaviour: CrowdBehaviour, energy: number, pick: (pose: ReturnType<typeof personPose>) => boolean) => {
    let count = 0;
    for (const person of people) {
      if ([0, 0.25, 0.5, 0.75].some((beat) => pick(personPose(person, feel(energy), beat, 3, thresholds, false, { behaviour, beats: 10 + beat })))) count += 1;
    }
    return count / people.length;
  };

  it('the festival jumps, holds up phones and lighters, sings along and surfs the crowd', () => {
    const { behaviour } = venue('festival').crowd;
    expect(share(behaviour, 95, (pose) => pose.jumping > 0.5)).toBeGreaterThan(share(DEFAULT_CROWD_BEHAVIOUR, 95, (pose) => pose.jumping > 0.5) - 0.01);
    expect(share(behaviour, 95, (pose) => pose.holdUp > 0.5)).toBeGreaterThan(0.1);
    // Lighters come out in the calmer, swaying stretches; phones once it's jumping.
    const roles = people.map((person) => personRole(person, behaviour));
    expect(roles.some((role) => role.prop === 'lighter')).toBe(true);
    expect(roles.some((role) => role.prop === 'phone')).toBe(true);
    expect(behaviour.singAlong).toBeGreaterThan(0);
    expect(crowdSurfers(people, behaviour.crowdSurfers, 1)).toHaveLength(behaviour.crowdSurfers);
    expect(crowdSurfers(people, behaviour.crowdSurfers, SURF_FROM_JUMP - 0.1)).toEqual([]);
    const surfer = surferPlace(people[0]!, venue('festival').crowd.area, 3);
    expect(surfer.lift).toBeGreaterThan(1.5);
  });

  it('the warehouse sways, locked into the groove, more than it jumps', () => {
    const { behaviour } = venue('warehouse').crowd;
    expect(share(behaviour, 70, (pose) => pose.swaying > 0.5)).toBeGreaterThan(0.8);
    expect(share(DEFAULT_CROWD_BEHAVIOUR, 70, (pose) => pose.swaying > 0.5)).toBe(0);
    expect(share(behaviour, 95, (pose) => pose.jumping > 0.5)).toBeLessThan(share(venue('festival').crowd.behaviour, 95, (pose) => pose.jumping > 0.5));
  });

  it('the wedding has mixed ages, and its dance floor fills with the right tune', () => {
    const { behaviour } = venue('wedding').crowd;
    const roles = people.map((person) => personRole(person, behaviour));
    expect(roles.filter((role) => role.age === 'child').length).toBeGreaterThan(0);
    expect(roles.filter((role) => role.age === 'older').length).toBeGreaterThan(0);
    const onFloor = (favoured: boolean) => people.filter((person) => isOnFloor(person, floorShare(behaviour, favoured))).length / people.length;
    expect(onFloor(false)).toBeLessThan(0.5);
    expect(onFloor(true)).toBeGreaterThan(0.85);
    // Nobody already dancing leaves when the floor fills.
    for (const person of people) if (isOnFloor(person, floorShare(behaviour, false))) expect(isOnFloor(person, floorShare(behaviour, true))).toBe(true);
    // People off the floor stand at its side, and don't dance.
    const area = venue('wedding').crowd.area;
    for (const person of people.slice(0, 20)) expect(Math.abs(sidePlace(person, area).x)).toBeGreaterThan(area.halfWidth);
    expect(personPose(people[0]!, feel(95), 0.5, 3, thresholds, false, { behaviour, offFloor: 1 }).jumping).toBe(0);
    // A Venue with no floor fill keeps everyone on the floor.
    expect(floorShare(DEFAULT_CROWD_BEHAVIOUR, false)).toBe(1);
  });

  it('the wedding’s Requests are shouted by a named guest, in their own words', () => {
    const { requests } = venue('wedding');
    expect(requests.shouted).toBe(true);
    expect(requestShout('Disco', 0, requests)).toBe('Play some Disco for the bride!');
    expect(requestCaller(0, requests)).toMatch(/ shouts$/);
    expect(requestCaller(0, venue('club').requests)).toBeNull();
    expect(requestShout('Disco', 0, venue('club').requests)).toBe('Play some Disco!');
  });

  it('the silent disco wears glowing headphones in its channels’ colours', () => {
    expect(venue('silent-disco').crowd.behaviour.headphones?.colours).toHaveLength(3);
    for (const id of ids.filter((other) => other !== 'silent-disco')) expect(venue(id).crowd.behaviour.headphones, id).toBeNull();
  });

  it('the pirate radio is a Stream: no crowd in the room, and Requests come in the chat', () => {
    const config = venue('pirate-radio');
    expect(config.crowd.audience).toBe('stream');
    expect(config.audio.crowd.level).toBe(0);
    expect(requestCaller(0.3, config.requests, 'stream')).toBe('In the chat');
    for (const id of ids.filter((other) => other !== 'pirate-radio')) expect(venue(id).crowd.audience, id).toBe('room');
  });

  it('the Club’s crowd moves as it did before', () => {
    expect(venue('club').crowd.behaviour).toEqual(DEFAULT_CROWD_BEHAVIOUR);
    const person = people[0]!;
    const before = personPose(person, feel(90), 0.5, 3, thresholds);
    expect(personPose(person, feel(90), 0.5, 3, thresholds, false, { behaviour: DEFAULT_CROWD_BEHAVIOUR })).toEqual(before);
  });
});

describe('light shows and room audio per Venue (PRD §7.2)', () => {
  it('the warehouse is strobes and lasers; the beach bar warm washes and string lights', () => {
    const warehouse = venue('warehouse').lightShow;
    expect(warehouse.lasers.length).toBeGreaterThanOrEqual(6);
    expect(warehouse.strobes.length).toBeGreaterThanOrEqual(8);
    expect(warehouse.program.strobes.onDrop).toBe(true);
    const beach = venue('beach-bar').lightShow;
    expect(beach.lasers).toEqual([]);
    expect(beach.program.strobes.onDrop).toBe(false);
    expect(beach.pixelBars.length).toBeGreaterThanOrEqual(3);
  });

  it('the arena and the festival fire pyro on big Drops; the arena has giant LED screens', () => {
    for (const id of ['arena', 'festival'] as const) {
      expect(venue(id).lightShow.pyro.length, id).toBeGreaterThan(0);
      expect(venue(id).lightShow.program.pyro.onDrop, id).toBe(true);
    }
    expect(venue('arena').lightShow.ledWalls.some((wall) => wall.size[0] >= 20)).toBe(true);
    expect(venue('club').lightShow.pyro).toEqual([]);
    expect(venue('club').lightShow.program.pyro.onDrop).toBe(false);
  });

  it('each outdoor or special room has its own sound', () => {
    expect(venue('beach-bar').audio.ambience.waves).toBeGreaterThan(0.5);
    expect(venue('festival').audio.ambience.wind).toBeGreaterThan(0.3);
    expect(venue('rooftop').audio.ambience.traffic).toBeGreaterThan(0.3);
    expect(venue('space-station').audio.ambience.hum).toBeGreaterThan(0.5);
    expect(venue('house-party').audio.ambience.knocks).toBeGreaterThan(0.5);
    expect(venue('club').audio.ambience).toMatchObject({ waves: 0, wind: 0, traffic: 0, hum: 0, knocks: 0 });
    // The warehouse rings; the bedroom stream is dry.
    expect(venue('warehouse').audio.room.decaySeconds).toBeGreaterThan(venue('pirate-radio').audio.room.decaySeconds * 5);
  });
});

describe('the Venue format’s additions', () => {
  it('checks crowd behaviour, Requests, pyro, part shapes and extra ambience', () => {
    expect(broken((json) => (json['crowd'].behaviour = { jump: 3 }))).toBe('venue.crowd.behaviour.jump must be between 0 and 1.5');
    expect(broken((json) => (json['crowd'].behaviour = { dance: 1 }))).toMatch(/^venue\.crowd\.behaviour\.dance is not a crowd behaviour/);
    expect(broken((json) => (json['crowd'].behaviour = { phones: 0.7, lighters: 0.6 }))).toBe('venue.crowd.behaviour.lighters and phones must add up to no more than 1');
    expect(broken((json) => (json['crowd'].behaviour = { floorFill: { base: 0.8, favoured: 0.5 } }))).toBe('venue.crowd.behaviour.floorFill.favoured must be between 0.8 and 1');
    expect(broken((json) => (json['crowd'].audience = 'radio'))).toBe('venue.crowd.audience must be one of room, stream');
    expect(broken((json) => (json['requests'] = { shouted: true, shouts: ['Play anything!'] }))).toBe('venue.requests.shouts[0] must say {genre} where the Genre goes');
    expect(broken((json) => (json['lightShow'].pyro = [{ position: [0, 0] }]))).toBe('venue.lightShow.pyro[0].position must have at least 3 items');
    expect(broken((json) => (json['environment'].parts[0].shape = 'cone'))).toBe('venue.environment.parts[0].shape must be one of box, cylinder, sphere');
    expect(broken((json) => (json['audio'].ambience.waves = 2))).toBe('venue.audio.ambience.waves must be between 0 and 1');
  });

  it('builds round parts, stretched to their size, with baked colours', () => {
    const lighting = { ambient: { colour: '#ffffff', intensity: 0.5 }, lights: [], occlusion: 0, floor: -1 };
    const geometry = buildPart({ name: 'planet', position: [1, 2, 3], size: [4, 2, 4], colour: '#ff0000', shape: 'sphere' }, lighting);
    geometry.computeBoundingBox();
    // A tessellated sphere stretched to 4 × 2 × 4 about (1, 2, 3).
    [-1, 1, 1].forEach((value, axis) => expect(geometry.boundingBox!.min.getComponent(axis)).toBeCloseTo(value, 1));
    [3, 3, 5].forEach((value, axis) => expect(geometry.boundingBox!.max.getComponent(axis)).toBeCloseTo(value, 1));
    expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
    expect(radialSegmentsFor(0.1)).toBe(12);
    expect(radialSegmentsFor(100)).toBe(48);
  });
});

describe('the Stream chat', () => {
  it('has more viewers as Crowd Energy rises', () => {
    expect(viewerCount(0)).toBe(8);
    expect(viewerCount(100)).toBeGreaterThan(300);
    expect(viewerCount(80)).toBeGreaterThan(viewerCount(40));
  });

  it('reacts to the Set as a crowd would, and asks for Requests', () => {
    expect(chatLineFor({ type: 'RequestMade', genre: 'Techno', seed: 0 }, 0, 1)).toMatchObject({ kind: 'request', text: 'Play some Techno!' });
    expect(chatLineFor({ type: 'CrowdCheered', seed: 0.2 }, 0.2, 2)?.kind).toBe('cheer');
    expect(chatLineFor({ type: 'CrowdBooed', seed: 0.2 }, 0.2, 3)?.kind).toBe('boo');
    expect(chatLineFor({ type: 'CrowdRoared', seed: 0.2 }, 0.2, 4)?.kind).toBe('roar');
    expect(chatLineFor({ type: 'TransitionStarted' }, 0.2, 5)).toBeNull();
    expect(idleChatLine(0.5, 6)).toEqual(idleChatLine(0.5, 6));
  });

  it('keeps only the newest lines', () => {
    let lines = [] as ReturnType<typeof pushChatLine>;
    for (let id = 0; id < 10; id += 1) lines = pushChatLine(lines, idleChatLine(0.1, id));
    expect(lines).toHaveLength(CHAT_LINES_SHOWN);
    expect(lines.at(-1)!.id).toBe(9);
  });
});
