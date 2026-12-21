/**
 * A loaded Venue in 3D: its baked environment, its few real-time lights, the
 * beam rig and haze, and the high preset's shadows (PRD §7.1–7.3, §9.4).
 * Graphics Presets decide how much of the rig and haze is drawn.
 *
 * The lighting system drives the rig (ADR-0015): it times the light show
 * from the Lead Deck's Beat Grid, scales it with Crowd Energy and sends every
 * light through the flash limiter (ADR-0016). The fixtures only draw what it
 * says.
 */
import { DEFAULT_GAME_PARAMS } from '@dj-experience/game';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, type DirectionalLight, type HemisphereLight, type MeshBasicMaterial, type SpotLight, type Sprite, type SpriteMaterial } from 'three';
import { getSettings } from '../settings/settings.ts';
import { backend, engine } from '../engine.ts';
import { game } from '../game.ts';
import { GraphicsSafeguard, renderScale, type GraphicsPreset, type GraphicsPresetId } from '../graphics/presets.ts';
import { setGraphicsSuggestion } from '../graphics/suggestion.ts';
import { clearUvLight, setUvLight } from '../lighting/blacklight.ts';
import { catalogueRig } from '../lighting/club-lights.ts';
import { CLUB_LIGHT_BUDGETS, ClubLights } from '../lighting/ClubLights.tsx';
import { laserShowOn } from '../lighting/laser-show.ts';
import { FlashFixtures, glowTexture, Lasers, LedWalls, MovingHeads, PixelBars, Pyro, ScreenGlare } from '../lighting/LightingRig.tsx';
import { listenToMaster, type MasterSpectrum } from '../lighting/spectrum.ts';
import { createLightingSystem, type LightingSystem, type LightingView } from '../lighting/system.ts';
import { powerCut } from '../random-events/power.ts';
import type { VenueLightShow } from './config.ts';
import type { LoadedVenue } from './load.ts';

/** Whether the browser tests' render scale is on (ADR-0055), where the frame rate says nothing about a player's graphics. */
const SCALED_FOR_TESTS = renderScale() < 1;

/** What's drawn, for the browser tests and the FPS captures. */
export interface VenueView {
  beams: number;
  lasers: number;
  hazeSprites: number;
  shadows: boolean;
  /** Pyro jets on the stage. */
  pyro: number;
  /** Club Lights drawn (ADR-0061), and how many kinds of them. */
  clubLights: number;
  clubLightKinds: number;
}

export const venueView: { current: VenueView } = { current: { beams: 0, lasers: 0, hazeSprites: 0, shadows: false, pyro: 0, clubLights: 0, clubLightKinds: 0 } };

declare global {
  interface Window {
    /** The graphics FPS safeguard, so a browser test can feed it slow frames. */
    djGraphics?: { simulateFrames(frameSeconds: number, count: number): void };
    /** The lighting system, for the browser tests. */
    djLighting?: { view(): LightingView };
  }
}

/** The lighting system for a Venue, reading the app's engine, game and settings. */
function useLightingSystem(venue: LoadedVenue, show: VenueLightShow): LightingSystem {
  const system = useMemo(() => {
    let spectrum: MasterSpectrum | null = null;
    return createLightingSystem(show, {
      engine: () => engine.getSnapshot(),
      crowdEnergy: () => game.getSnapshot()?.crowdEnergy ?? DEFAULT_GAME_PARAMS.energy.start,
      safety: () => ({ reducedFlash: getSettings().reducedFlash, strobes: getSettings().strobes }),
      // A power cut (#118) takes the rig dark, through the flash limiter.
      power: () => (powerCut() ? 0 : 1),
      laserShow: laserShowOn,
      spectrum: () => {
        if (!show.program.ledWalls.spectrum || !backend.context) return null;
        if (!spectrum) {
          try {
            spectrum = listenToMaster(backend.mixerOutput());
          } catch {
            return null; // The Mixer isn't built yet.
          }
        }
        return spectrum.read();
      },
    });
  }, [show]);
  useEffect(() => {
    window.djLighting = { view: () => system.view() };
    return () => {
      delete window.djLighting;
    };
  }, [system]);
  return system;
}

/**
 * Runs the lighting system once a frame, before any fixture or the crowd
 * draws, and leaves the blacklight's limited level where the crowd reads it
 * (#165).
 */
function LightingDirector({ system, venue }: { system: LightingSystem; venue: LoadedVenue }) {
  const blacklight = venue.config.lightShow.blacklight;
  const colour = useMemo(() => (blacklight ? (new Color(blacklight.colour).toArray() as [number, number, number]) : null), [blacklight]);
  useEffect(() => (colour ? () => clearUvLight(colour) : undefined), [colour]);
  useFrame((state, delta) => {
    system.frame(state.clock.elapsedTime, Math.min(delta, 0.1));
    if (colour) setUvLight(system.reader.brightness(system.channels.blacklight.start), colour);
  }, -1);
  return null;
}

/** How much of the gear's and crowd's fill light a dark room keeps, so the player can still see the Decks in a Laser Show. */
const FILL_IN_THE_DARK = 0.35;

function Environment({ venue, system }: { venue: LoadedVenue; system: LightingSystem }) {
  const { environment } = venue.config;
  const hemisphere = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const baked = useRef<MeshBasicMaterial>(null);
  // The room's own light dims in a Laser Show (the lighting system fades it, so it never flashes).
  useFrame(() => {
    const room = system.motion.room;
    const fill = FILL_IN_THE_DARK + (1 - FILL_IN_THE_DARK) * room;
    if (hemisphere.current) hemisphere.current.intensity = environment.liveLights.hemisphere * fill;
    if (key.current) key.current.intensity = environment.liveLights.key.intensity * fill;
    if (baked.current) baked.current.color.setScalar(room);
  });
  return (
    <>
      {/* The few real-time lights: for the gear and the crowd, which can't be baked. */}
      <hemisphereLight ref={hemisphere} args={[environment.liveLights.sky, environment.liveLights.ground, environment.liveLights.hemisphere]} />
      <directionalLight ref={key} position={environment.liveLights.key.position} intensity={environment.liveLights.key.intensity} />
      {/* Everything else: one mesh, its lighting baked into its vertex colours. */}
      <mesh name="venue-environment" geometry={venue.environment}>
        <meshBasicMaterial ref={baked} vertexColors />
      </mesh>
    </>
  );
}

const SHADOW_LIGHT_INTENSITY = 18;

/** The high preset's one shadow-casting light, over the dance floor, and the floor that shows its shadows. */
function ShadowLight({ venue, system }: { venue: LoadedVenue; system: LightingSystem }) {
  const light = useRef<SpotLight>(null);
  useFrame(() => {
    if (light.current) light.current.intensity = SHADOW_LIGHT_INTENSITY * system.reader.brightness(system.channels.shadow.start);
  });
  const [x, y, z] = venue.config.lightShow.shadowLight;
  const floor = venue.config.crowd.floor;
  useLayoutEffect(() => {
    const spot = light.current;
    if (!spot) return;
    spot.target.position.set(x, floor, z);
    spot.target.updateMatrixWorld();
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 0.5;
    spot.shadow.camera.far = y - floor + 2;
  }, [x, y, z, floor]);
  return (
    <>
      <spotLight ref={light} position={[x, y, z]} angle={0.95} penumbra={0.7} intensity={0} distance={14} color="#d8d2ff" castShadow />
      <mesh position={[0, floor + 0.004, (venue.config.crowd.area.front + venue.config.crowd.area.back) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[venue.config.crowd.area.halfWidth * 2 + 3, venue.config.crowd.area.front - venue.config.crowd.area.back + 3]} />
        <shadowMaterial opacity={0.5} />
      </mesh>
    </>
  );
}

/** A soft puff of haze, drawn once into a canvas. */
const hazeTexture = glowTexture;

/** Haze puffs per layer. */
const HAZE_PER_LAYER = 6;

/** Haze: layers of soft, drifting puffs filling the air over the dance floor, so the beams show. */
function Haze({ venue, system, layers, opacity }: { venue: LoadedVenue; system: LightingSystem; layers: number; opacity: number }) {
  const texture = useMemo(() => hazeTexture(), []);
  useEffect(() => () => texture?.dispose(), [texture]);
  const sprites = useRef<(Sprite | null)[]>([]);
  const { area, floor } = venue.config.crowd;
  const { colour, height } = venue.config.lightShow.haze;
  const blacklight = venue.config.lightShow.blacklight;
  const tints = useMemo(() => ({ haze: new Color(colour), uv: new Color(blacklight?.colour ?? colour), now: new Color() }), [colour, blacklight]);
  const puffs = useMemo(
    () =>
      Array.from({ length: layers * HAZE_PER_LAYER }, (_, index) => {
        const layer = Math.floor(index / HAZE_PER_LAYER);
        const slot = index % HAZE_PER_LAYER;
        return {
          x: -area.halfWidth + ((slot + 0.5) / HAZE_PER_LAYER) * area.halfWidth * 2,
          y: floor + ((layer + 0.6) / layers) * height,
          z: area.back + ((slot * 7 + layer * 3) % 10) / 10 * (area.front - area.back),
          phase: index * 1.37,
        };
      }),
    [layers, area, floor, height],
  );
  useFrame((state) => {
    // The haze glows brighter as the show does (its channel is limited like every light).
    const level = system.reader.brightness(system.channels.haze.start) * 1.2;
    // Under the blacklight the haze takes on its violet (#165).
    const uv = blacklight ? system.reader.brightness(system.channels.blacklight.start) : 0;
    tints.now.copy(tints.haze).lerp(tints.uv, Math.min(1, uv) * 0.7);
    const seconds = state.clock.elapsedTime;
    puffs.forEach((puff, index) => {
      const sprite = sprites.current[index];
      if (!sprite) return;
      sprite.position.set(puff.x + Math.sin(seconds * 0.07 + puff.phase) * 1.2, puff.y, puff.z + Math.cos(seconds * 0.05 + puff.phase) * 0.8);
      const material = sprite.material as SpriteMaterial;
      material.opacity = opacity * level;
      material.color.copy(tints.now);
    });
  });
  if (!texture) return null;
  return (
    <group name="haze">
      {puffs.map((puff, index) => (
        <sprite
          key={index}
          ref={(sprite) => {
            sprites.current[index] = sprite;
          }}
          position={[puff.x, puff.y, puff.z]}
          scale={[7, 4.5, 1]}
        >
          <spriteMaterial map={texture} color={colour} transparent opacity={opacity} blending={AdditiveBlending} depthWrite={false} fog={false} />
        </sprite>
      ))}
    </group>
  );
}

/**
 * The graphics FPS safeguard (PRD §12.6): measures frames while the Venue
 * renders and, if the frame rate stays low, suggests a lower preset.
 */
function GraphicsWatch({ preset }: { preset: GraphicsPresetId }) {
  const safeguard = useMemo(() => new GraphicsSafeguard(), []);
  const watching = useRef(preset);
  const feed = useRef((_seconds: number) => {});
  // The latest preset, every render: a new preset starts the watch again, and clears an old suggestion.
  useLayoutEffect(() => {
    feed.current = (seconds) => {
      if (watching.current !== preset) {
        watching.current = preset;
        safeguard.reset();
        setGraphicsSuggestion(null);
      }
      const lower = safeguard.frame(seconds, preset);
      if (lower) setGraphicsSuggestion({ preset: lower, from: preset, fps: Math.round(safeguard.lastFps) });
    };
  });
  useFrame((_, delta) => {
    // The browser tests draw on a slow CPU: a suggestion would cover the gear they're about to click. They simulate slow frames instead.
    if (!SCALED_FOR_TESTS) feed.current(delta);
  });
  useEffect(() => {
    window.djGraphics = {
      simulateFrames(frameSeconds, count) {
        for (let i = 0; i < count; i += 1) feed.current(frameSeconds);
      },
    };
    return () => {
      delete window.djGraphics;
    };
  }, []);
  return null;
}

/** Keeps `venueView` up to date for the browser tests. */
function View({ view }: { view: VenueView }) {
  useEffect(() => {
    venueView.current = view;
  }, [view]);
  return null;
}

/**
 * The Venue's light show, or in dev builds with `?lights=catalogue` in the
 * address, its show with one of every Club Light hung over the dance floor
 * in place of its own (ADR-0061), for looking at each kind; `?lights=none`
 * hangs none.
 */
function useLightShow(venue: LoadedVenue): VenueLightShow {
  return useMemo(() => {
    const show = venue.config.lightShow;
    const lights = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lights') : null;
    // `?lights=none` hangs none, to compare the room with and without them.
    if (lights === 'none') return { ...show, clubLights: [] };
    if (lights !== 'catalogue') return show;
    const { area, floor } = venue.config.crowd;
    const height = Math.max(floor + 3, show.shadowLight[1] - 0.4);
    return { ...show, clubLights: catalogueRig(area, floor, height) };
  }, [venue]);
}

export function VenueScene({ venue, preset }: { venue: LoadedVenue; preset: GraphicsPreset }) {
  const hazeLayers = preset.haze.layers;
  const show = useLightShow(venue);
  const system = useLightingSystem(venue, show);
  const view = useMemo<VenueView>(
    () => ({
      beams: Math.min(preset.beams, show.beams.length),
      lasers: Math.min(preset.lasers.count, show.lasers.length),
      hazeSprites: hazeLayers * HAZE_PER_LAYER,
      shadows: preset.shadows,
      pyro: show.pyro.length,
      clubLights: Math.min(CLUB_LIGHT_BUDGETS[preset.id].fixtures, show.clubLights.length),
      clubLightKinds: new Set(show.clubLights.slice(0, CLUB_LIGHT_BUDGETS[preset.id].fixtures).map((fixture) => fixture.kind)).size,
    }),
    [preset, hazeLayers, show],
  );
  const { area, floor } = venue.config.crowd;
  const crowdCentre = useMemo<[number, number, number]>(() => [0, floor + 1, (area.front + area.back) / 2], [area, floor]);
  const { environment } = venue.config;
  return (
    <>
      {/*
        The sky (or the room's darkness) and the fog belong to the scene, so
        they sit outside the Venue's group: inside it they'd attach to the
        group, where three.js never reads them. VenueScene is a direct child
        of the Canvas, so these attach to the scene.
      */}
      <color attach="background" args={[environment.background]} />
      <fog attach="fog" args={[environment.fog.colour, environment.fog.near, environment.fog.far]} />
      <group name={`venue:${venue.config.id}`}>
        <LightingDirector system={system} venue={venue} />
        <Environment venue={venue} system={system} />
        {preset.shadows && <ShadowLight venue={venue} system={system} />}
        <MovingHeads show={show} system={system} count={preset.beams} hazy={hazeLayers > 0} />
        <Lasers show={show} system={system} count={preset.lasers.count} rays={preset.lasers.rays} />
        <FlashFixtures show={show} system={system} crowdCentre={crowdCentre} />
        <LedWalls show={show} system={system} />
        <PixelBars show={show} system={system} />
        <Pyro show={show} system={system} />
        <ClubLights show={show} system={system} preset={preset.id} hazy={hazeLayers > 0} crowdCentre={crowdCentre} floor={floor} />
        <ScreenGlare system={system} />
        {hazeLayers > 0 && <Haze venue={venue} system={system} layers={hazeLayers} opacity={preset.haze.opacity} />}
        <GraphicsWatch preset={preset.id} />
        <View view={view} />
      </group>
    </>
  );
}
