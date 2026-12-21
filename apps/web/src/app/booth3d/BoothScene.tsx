import { DECK_IDS, SAMPLER_IDS, type DeckId, type MusicMomentKind, type SamplerId } from '@dj-experience/audio-engine';
import { Canvas, useThree } from '@react-three/fiber';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Box3, Color, Vector3, type Mesh, type PlaneGeometry } from 'three';
import { droppedFile, pickAudioFile, supportsFilePicker } from '../pick-file.ts';
import { loadOntoDeck } from '../library/connect.ts';
import { engine } from '../engine.ts';
import { createBoothUi, flashPadsOnHits } from '../gear/booth-ui.ts';
import type { BoothGear } from '../gear/booth.ts';
import { applyBoothToEngine } from '../gear/engine-capabilities.ts';
import { boothIds, buildBooth } from '../gear/load.ts';
import { useEngineEvents, useEngineSnapshot } from '../use-engine.ts';
import { canvasPixelRatio, drawEvery, GRAPHICS, renderScale, type GraphicsPresetId } from '../graphics/presets.ts';
import { setGraphicsSuggestion, useGraphicsSuggestion } from '../graphics/suggestion.ts';
import { useSetState } from '../game.ts';
import { ChallengeDisplay } from '../hud/ChallengeDisplay.tsx';
import { CrowdEnergyMeter } from '../hud/CrowdEnergyMeter.tsx';
import { ExtrasPanel } from '../hud/ExtrasPanel.tsx';
import { HomeButton } from '../hud/HomeButton.tsx';
import { LaserShowButton } from '../hud/LaserShowButton.tsx';
import { AchievementToast } from '../hud/AchievementToast.tsx';
import { PowerCutShade, RandomEventDisplay } from '../hud/RandomEventDisplay.tsx';
import { RequestDisplay } from '../hud/RequestDisplay.tsx';
import { StreamChat } from '../hud/StreamChat.tsx';
import { ScoreDisplay } from '../hud/ScoreDisplay.tsx';
import { SetTracksPanel } from '../hud/SetTracksPanel.tsx';
import { ShowHudButton, ViewControls } from '../hud/ViewControls.tsx';
import { useView } from '../hud/view.ts';
import { loadMusicFile, MUSIC_FILE_DRAG_TYPE, musicFolder } from '../library/music-folder.ts';
import { SetSummaryScreen } from '../hud/SetSummaryScreen.tsx';
import { CaptureCorner, RecordingPanel } from '../hud/RecordingPanel.tsx';
import { SetMenu } from '../menu/SetMenu.tsx';
import { playedBooth, useSetSetup } from '../set-setup.ts';
import { TutorialPanel } from '../tutorial/TutorialPanel.tsx';
import { VENUE_NAMES, type LoadedVenue } from '../venue/load.ts';
import { useVenue } from '../venue/use-venue.ts';
import { VenueLoadingScreen } from '../venue/VenueLoadingScreen.tsx';
import { VenueScene, venueView, type VenueView } from '../venue/VenueScene.tsx';
import { CaptureRig } from './CaptureRig.tsx';
import { controlRegistry, toScreen, type Slot } from './controls/interaction.ts';
import { PhotoMode, PhotoModeButton } from './PhotoMode.tsx';
import { usePhotoMode } from './photo-mode.ts';
import { crowdView, type CrowdView } from './Crowd.tsx';
import type { GatedMoment } from './crowd-moments.ts';
import { forceMoment, leadMoment } from './lead-moment.ts';
import { VenueCrowd } from './VenueCrowd.tsx';
import { screenModels } from './DeckScreen.tsx';
import type { SamplerScreenModel } from './sampler-screen.ts';
import { samplerScreenModels } from './SamplerScreen.tsx';
import { Cosmetics, cosmeticsView, type CosmeticsView } from './Cosmetics.tsx';
import { DrawLessOften } from './DrawLessOften.tsx';
import type { ShotVenue } from './drop-camera.ts';
import { dropCameraState, EYE_POSITION, FirstPersonCamera, fovState, lookState, stepState, type DropCameraView } from './FirstPersonCamera.tsx';
import { boothFraming, DEFAULT_FRAMING } from './framing.ts';
import { FOV_DEGREES } from './look.ts';
import { RandomEventProps, randomEventView, type RandomEventView } from './RandomEventProps.tsx';
import { enterXr, useXrStatus, xrStatus, type XrStatus } from './xr.ts';
import { XrControllers, xrHands } from './XrControllers.tsx';
import { GearModel } from './GearModel.tsx';
import { gearStats, type GearStats } from './gear-stats.ts';
import { GEAR_DEPTH, gearLayout, SAMPLER_SLOTS } from '../gear/booth-layout.ts';
import { useBoothRenderPaused } from './render-pause.ts';
import { SettingsPanel } from '../settings/SettingsPanel.tsx';
import { createBoothInput } from '../input/booth-input.ts';
import { BoothInputLayer } from '../input/BoothInputLayer.tsx';
import { deckFocus } from '../input/deck-focus.ts';
import { updateSettings, useSettings } from '../settings/settings.ts';

/** The baked-animation crowd spike (#155): dev builds only, with `?crowdSpike=<variant>` in the URL. Throwaway. */
const SpikeCrowd = DJ_DEV_TOOLS ? lazy(() => import('../dev/crowd-spike/SpikeCrowd.tsx')) : null;
const crowdSpike = DJ_DEV_TOOLS && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('crowdSpike') ? window.location.search : null;

/** Milliseconds between pictures: 0, every frame, outside the browser tests. */
const DRAW_EVERY = drawEvery();

/** The top of the Booth's table (the table itself is part of the Venue). */
export const TABLE_HEIGHT = 0.9;
const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

/** The Deck whose half of the Booth a drag is over. */
const deckAt = (event: DragEvent<HTMLElement>): DeckId => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
};
/** Whether a drag carries a file: one from the desktop, or one from the Music Folder. */
const carriesFile = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes('Files') || event.dataTransfer.types.includes(MUSIC_FILE_DRAG_TYPE);

/** The Track picker and the bundled Tracks' manifest load the first time a Deck's LOAD button is pressed. */
const TrackPicker = lazy(() => import('../tracks/TrackPicker.tsx'));

export interface BoothTestHook {
  /** Every mounted control's key, such as `left/play` or `mixer/left.fader`. */
  controls(): string[];
  /** Where a control is on screen, in CSS pixels. */
  screenPoint(key: string): { x: number; y: number };
  /** Where a control is in the scene, in metres, for aiming a WebXR controller at it (#123). */
  worldPoint(key: string): { x: number; y: number; z: number };
  /** How big a control is on screen, in CSS pixels: its bounding box, projected. For touch target sizes (#122). */
  screenSize(key: string): { width: number; height: number };
  /** Where a point on a model's top panel (manifest coordinates) is on screen. */
  panelPoint(slot: Slot, x: number, z: number): { x: number; y: number };
  /** Where a pixel of a Deck screen's canvas (768 × 384, y down) is on screen, for pressing and dragging its waveform. */
  screenPixel(deck: DeckId, x: number, y: number): { x: number; y: number };
  state(key: string): { hovered: boolean; grabbed: boolean; zone: 'top' | 'edge' | null };
  value(key: string): number | boolean;
  look(): { yaw: number; pitch: number };
  /** How far the DJ has stepped along the Booth from the middle, in metres (positive is to their right). */
  step(): number;
  /** The camera's vertical field of view in degrees, which a pinch narrows (#122). */
  fov(): number;
  /** The WebXR Booth (#123): whether a headset session is running, and what each controller points at and holds. */
  xr(): { status: XrStatus; pointing: (string | null)[]; holding: (string | null)[] };
  screen(deck: DeckId): unknown;
  /** What a Sampler Model's screen showed on its last frame, by unit, or null when none is drawn (#176). */
  samplerScreen(sampler: SamplerId): SamplerScreenModel | null;
  /** What the crowd is doing on screen. */
  crowd(): CrowdView;
  /** The Lead Deck's Music Moment as the crowd sees it, after the Mixer gates it (ADR-0060). */
  moment(): GatedMoment;
  /** Starts a Music Moment on the Lead Deck's next downbeat, or stops a forced one with null. */
  forceMoment(kind: MusicMomentKind | null): void;
  /** The Graphics Preset in use and what it draws, and the Venue's sky colour and fog on the scene. */
  graphics(): VenueView & { preset: GraphicsPresetId; pixelRatio: number; background: string | null; fog: string | null };
  /** The Deck Model on each Deck, the Mixer Model and any Sampler Models, by manifest id, as built in the scene. */
  gear(): ReturnType<typeof boothIds>;
  /** What the gear in a slot costs to draw, for its budget (#99). */
  gearStats(slot: Slot): GearStats;
  /** The spilled drink and the stage invader, as drawn (#118). */
  randomEvents(): RandomEventView;
  /** The Cosmetics drawn (#120). */
  cosmetics(): CosmeticsView;
  /** What the Drop camera is doing, and where the camera is (#121). */
  camera(): DropCameraView & { position: [number, number, number] };
}

declare global {
  interface Window {
    /** The 3D Booth, for the browser tests. */
    djBooth?: BoothTestHook;
  }
}

function TestHook({ preset, gear }: { preset: GraphicsPresetId; gear: BoothGear }) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    const handle = (key: string) => {
      const control = controlRegistry.get(key);
      if (!control) throw new Error(`No control "${key}"; there are ${[...controlRegistry.keys()].join(', ')}`);
      return control;
    };
    window.djBooth = {
      controls: () => [...controlRegistry.keys()].toSorted(),
      screenPoint: (key) => toScreen(handle(key).object.getWorldPosition(new Vector3()), camera, canvas),
      worldPoint: (key) => {
        const { x, y, z } = handle(key).object.getWorldPosition(new Vector3());
        return { x, y, z };
      },
      screenSize: (key) => {
        const box = new Box3().setFromObject(handle(key).object);
        const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
          toScreen(new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z), camera, canvas),
        );
        const xs = corners.map((corner) => corner.x);
        const ys = corners.map((corner) => corner.y);
        return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
      },
      panelPoint: (slot, x, z) => {
        const model = scene.getObjectByName(`gear:${slot}`);
        const panel = model?.children[1];
        if (!panel) throw new Error(`No gear in the ${slot} slot`);
        panel.updateWorldMatrix(true, false);
        return toScreen(panel.localToWorld(new Vector3(x, 0, z)), camera, canvas);
      },
      screenPixel: (deck, x, y) => {
        const screen = scene.getObjectByName(`${deck}/screen`) as Mesh | undefined;
        if (!screen) throw new Error(`No screen on the ${deck} Deck`);
        const { width, height } = (screen.geometry as PlaneGeometry).parameters;
        screen.updateWorldMatrix(true, false);
        return toScreen(screen.localToWorld(new Vector3((x / 768 - 0.5) * width, (0.5 - y / 384) * height, 0)), camera, canvas);
      },
      state: (key) => ({ ...handle(key).state }),
      value: (key) => handle(key).value(),
      look: () => ({ ...lookState.current }),
      step: () => stepState.current,
      fov: () => fovState.current,
      xr: () => ({ status: xrStatus(), ...xrHands.current }),
      screen: (deck) => screenModels.get(deck) ?? null,
      samplerScreen: (sampler) => samplerScreenModels.get(sampler) ?? null,
      crowd: () => ({ ...crowdView.current }),
      moment: () => leadMoment.current,
      forceMoment,
      graphics: () => ({
        ...venueView.current,
        preset,
        pixelRatio: gl.getPixelRatio(),
        background: scene.background instanceof Color ? `#${scene.background.getHexString()}` : null,
        fog: scene.fog ? `#${scene.fog.color.getHexString()}` : null,
      }),
      gear: () => boothIds(gear),
      gearStats: (slot) => {
        const model = scene.getObjectByName(`gear:${slot}`);
        if (!model) throw new Error(`No gear in the ${slot} slot`);
        return gearStats(model);
      },
      randomEvents: () => ({ ...randomEventView.current }),
      cosmetics: () => ({ ...cosmeticsView.current, worn: [...cosmeticsView.current.worn] }),
      camera: () => ({ ...dropCameraState.current, position: camera.position.toArray() }),
    };
    return () => {
      delete window.djBooth;
    };
  }, [camera, canvas, scene, gl, preset, gear]);
  return null;
}

/** A touch screen is the main pointer (#122), so the hint describes fingers rather than a mouse. */
const COARSE_POINTER = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

/** Enters the Booth in a VR headset (#123). Only shown when the browser has one. */
function EnterVrButton() {
  const status = useXrStatus();
  const [error, setError] = useState<string | null>(null);
  if (status === 'unsupported') return null;
  return (
    <p className="booth3d-xr">
      <button
        type="button"
        disabled={status !== 'available'}
        onClick={() => {
          setError(null);
          enterXr(EYE_POSITION).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
        }}
      >
        {status === 'presenting' ? 'In VR' : status === 'entering' ? 'Entering VR…' : 'Enter VR (preview)'}
      </button>
      {error && <span role="alert"> VR couldn't start: {error}</span>}
    </p>
  );
}

/** The Booth's UI state, shared by the scene and the page around it. */
const boothUi = createBoothUi();
// A Sampler Model's pads light as they're hit, from any input (#176).
flashPadsOnHits(engine, boothUi);

/** The gear in the Booth now, for keyboard shortcuts and MIDI. */
let currentGear: BoothGear | null = null;
/** Keyboard shortcuts and MIDI work the Booth's controls through this (ADR-0051). */
const boothInput = createBoothInput({ engine, ui: boothUi, gear: () => currentGear, focus: () => deckFocus.get() });

function Gear({ gear }: { gear: BoothGear }) {
  const ui = boothUi;
  const layout = gearLayout(gear);
  const at = (slot: Slot): [number, number, number] => [layout[slot] ?? 0, TABLE_HEIGHT, GEAR_DEPTH];
  return (
    <>
      {DECK_IDS.map((deck) => (
        <GearModel key={`${deck}:${gear.decks[deck].id}`} model={gear.decks[deck]} slot={deck} engine={engine} ui={ui} position={at(deck)} />
      ))}
      <GearModel key={`mixer:${gear.mixer.id}`} model={gear.mixer} slot="mixer" engine={engine} ui={ui} position={at('mixer')} />
      {/* A Sampler Model either side, outside its Deck (ADR-0056). */}
      {SAMPLER_IDS.map((side) => {
        const model = gear.samplers?.[side];
        const slot = SAMPLER_SLOTS[side];
        return model ? <GearModel key={`${slot}:${model.id}`} model={model} slot={slot} engine={engine} ui={ui} position={at(slot)} /> : null;
      })}
    </>
  );
}

/** The FPS safeguard's suggestion of a lower Graphics Preset (PRD §12.6): the player decides. */
function GraphicsSuggestion() {
  const suggestion = useGraphicsSuggestion();
  if (!suggestion) return null;
  return (
    <div className="notice graphics-suggestion" role="status">
      <p>
        The frame rate has stayed low ({suggestion.fps} fps). Switch graphics to {GRAPHICS[suggestion.preset].label}?
      </p>
      <button
        type="button"
        className="primary"
        onClick={() => {
          setGraphicsSuggestion(null);
          updateSettings({ graphics: suggestion.preset });
        }}
      >
        Switch to {GRAPHICS[suggestion.preset].label}
      </button>{' '}
      <button type="button" onClick={() => setGraphicsSuggestion(null)}>
        Keep {GRAPHICS[suggestion.from].label}
      </button>
    </div>
  );
}

/**
 * The 3D Booth (PRD §10, ADR-0005): a first-person view of two Decks and a
 * Mixer built from the gear manifests the player picked in the Booth builder,
 * standing in the Venue they picked (PRD §3.1, §7.1). The Venue loads lazily
 * behind a loading screen. Nothing plays until "Start the night".
 */
export function BoothScene() {
  const { venue: venueId } = playedBooth(useSetSetup());
  const venue = useVenue(venueId);
  if (venue.status === 'loading') {
    return <VenueLoadingScreen venueName={VENUE_NAMES[venueId]} fraction={venue.progress.fraction} step={venue.progress.step} />;
  }
  if (venue.status === 'failed') {
    return (
      <section className="booth3d-error">
        <h1>{VENUE_NAMES[venueId]} couldn't be loaded</h1>
        <pre role="alert">{venue.message}</pre>
      </section>
    );
  }
  return <Booth venue={venue.venue} />;
}

function Booth({ venue }: { venue: LoadedVenue }) {
  const snapshot = useEngineSnapshot(engine, { everyFrame: false });
  const paused = useBoothRenderPaused();
  const photo = usePhotoMode();
  // A frozen Photo Mode shot stops the frame loop too; Photo Mode draws each frame as the player frames it.
  const stopped = paused || (photo.active && photo.frozen);
  const settings = useSettings();
  const preset = GRAPHICS[settings.graphics];
  const pixelRatio = canvasPixelRatio(preset, window.devicePixelRatio) * renderScale();
  const started = snapshot.sampleRate !== null;
  const { phase } = useSetState();
  const { booth: choice } = playedBooth(useSetSetup());
  const boothLoad = useMemo(() => buildBooth(choice), [choice]);
  // The default framing widens to fit Sampler Models either side of the Decks (ADR-0056).
  const framing = useMemo(() => (boothLoad.ok ? boothFraming(boothLoad.gear, TABLE_HEIGHT) : DEFAULT_FRAMING), [boothLoad]);
  // Where the Drop camera's shots go in this Venue (#121).
  const shotVenue = useMemo<ShotVenue>(
    () => ({ area: venue.config.crowd.area, floor: venue.config.crowd.floor, roomCrowd: venue.config.crowd.audience === 'room' }),
    [venue],
  );
  const inputs = useRef<Record<DeckId, HTMLInputElement | null>>({ left: null, right: null });
  const [errors, setErrors] = useState<Partial<Record<DeckId, string>>>({});
  /** The Deck a file being dragged over the Booth would load onto. */
  const [dropDeck, setDropDeck] = useState<DeckId | null>(null);
  const { hudHidden } = useView();
  // The Deck whose LOAD button opened the Track picker, if it's open.
  const [picking, setPicking] = useState<DeckId | null>(null);

  useEffect(() => boothUi.onLoadRequest(setPicking), []);
  // The engine follows the gear: a Deck Model's capabilities, the Mixer Model's EQ and effects section (ADR-0011).
  useEffect(() => {
    if (boothLoad.ok) applyBoothToEngine(engine, boothLoad.gear);
    currentGear = boothLoad.ok ? boothLoad.gear : null;
    return () => {
      currentGear = null;
    };
  }, [boothLoad]);

  /** The player's own file, from the File System Access API where there is one, else the file input. */
  const chooseOwnFile = useCallback((deck: DeckId) => {
    if (!supportsFilePicker()) {
      inputs.current[deck]?.click();
      return;
    }
    void pickAudioFile().then((picked) => picked && loadOntoDeck(engine, deck, picked.file, { fileName: picked.file.name, handle: picked.handle }));
  }, []);

  useEngineEvents(engine, (event) => {
    if (event.type === 'TrackLoading' || event.type === 'TrackLoaded') setErrors((current) => ({ ...current, [event.deck]: undefined }));
    if (event.type === 'TrackLoadFailed') setErrors((current) => ({ ...current, [event.deck]: event.message }));
  });

  // Drop a file on the left or right half of the Booth to load it onto that Deck:
  // one of the player's own from the desktop, or one dragged from the Music Folder.
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!started || !carriesFile(event)) return;
    event.dataTransfer.dropEffect = 'copy';
    const deck = deckAt(event);
    if (deck !== dropDeck) setDropDeck(deck);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    // Only when the drag leaves the Booth, not when it moves between the Booth's own elements.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropDeck(null);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropDeck(null);
    if (!started) return;
    const deck = deckAt(event);
    const path = event.dataTransfer.getData(MUSIC_FILE_DRAG_TYPE);
    if (path) {
      const music = musicFolder.find(path);
      if (music) {
        loadMusicFile(engine, deck, music).catch(() =>
          setErrors((current) => ({ ...current, [deck]: `“${music.name}” couldn't be read. It may have been moved or deleted: refresh the Music Folder.` })),
        );
      }
      return;
    }
    void droppedFile(event.dataTransfer).then((picked) => picked && loadOntoDeck(engine, deck, picked.file, { fileName: picked.file.name, handle: picked.handle }));
  };

  const scene = useMemo(
    () =>
      boothLoad.ok ? (
        <Canvas
          className="booth3d-canvas"
          frameloop={stopped ? 'never' : 'always'}
          dpr={pixelRatio}
          shadows
          camera={{ fov: FOV_DEGREES, near: 0.02, far: 40, position: EYE_POSITION }}
          gl={{ antialias: true }}
          role="img"
          aria-label={`The Booth in 3D, in ${venue.config.name}`}
        >
          <VenueScene venue={venue} preset={preset} />
          {venue.config.crowd.audience === 'room' && SpikeCrowd && crowdSpike && (
            <Suspense fallback={null}>
              <SpikeCrowd
                search={crowdSpike}
                area={venue.config.crowd.area}
                floor={venue.config.crowd.floor}
                clothes={venue.config.crowd.clothes}
                behaviour={venue.config.crowd.behaviour}
                density={preset.crowdDensity}
                shadows={preset.shadows}
              />
            </Suspense>
          )}
          {!crowdSpike && (
            <VenueCrowd
              preset={preset.id}
              audience={venue.config.crowd.audience}
              area={venue.config.crowd.area}
              floor={venue.config.crowd.floor}
              clothes={venue.config.crowd.clothes}
              uvClothing={venue.config.crowd.uvClothing}
              behaviour={venue.config.crowd.behaviour}
              shoutedRequests={venue.config.requests.shouted}
              density={preset.crowdDensity}
              shadows={preset.shadows}
            />
          )}
          <Gear gear={boothLoad.gear} />
          <RandomEventProps gear={boothLoad.gear} tableHeight={TABLE_HEIGHT} />
          <Cosmetics tableHeight={TABLE_HEIGHT} area={venue.config.crowd.area} floor={venue.config.crowd.floor} />
          <FirstPersonCamera venue={shotVenue} framing={framing} />
          <XrControllers />
          <TestHook preset={preset.id} gear={boothLoad.gear} />
          <CaptureRig />
          {DRAW_EVERY > 0 && <DrawLessOften interval={DRAW_EVERY} />}
        </Canvas>
      ) : null,
    [stopped, pixelRatio, preset, venue, boothLoad, shotVenue, framing],
  );

  if (!boothLoad.ok) {
    return (
      <section className="booth3d-error">
        <h1>The Booth couldn't be built</h1>
        <pre role="alert">{boothLoad.message}</pre>
      </section>
    );
  }

  return (
    <section
      className="booth3d"
      aria-label="Booth"
      data-audio={snapshot.audio}
      data-venue={venue.config.id}
      data-photo={photo.active ? (photo.hudHidden ? 'hud-hidden' : 'on') : undefined}
      data-hud={hudHidden && phase === 'playing' ? 'hidden' : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {scene}
      {dropDeck && (
        <div className="booth3d-drop-zones" aria-hidden="true">
          {DECK_IDS.map((deck) => (
            <div key={deck} className="booth3d-drop-zone" data-deck={deck} data-active={deck === dropDeck}>
              <span>Load onto the {DECK_NAMES[deck]}</span>
            </div>
          ))}
        </div>
      )}
      <PowerCutShade />
      <PhotoMode venueName={venue.config.name} />
      <div className="booth3d-hud">
        <h1 className="visually-hidden">The Booth</h1>
        <HomeButton />
        <ViewControls />
        <LaserShowButton />
        <p className="booth3d-hint">
          {COARSE_POINTER
            ? "Drag off the gear to look around, pinch to zoom in. Drag knobs and faders, tap buttons. Hold the jog's centre or the record to scratch, the outer ring or platter edge to nudge. Drag the tonearm to drop the needle."
            : "Left-drag off the controls to step left and right along the Booth, right-drag to look around, scroll to zoom. Drag knobs and faders, click buttons. Grab the jog's centre or the record to scratch, the outer ring or platter edge to nudge. Drag the tonearm to drop the needle. Click or drag a Deck's waveform to move through the Track. Shift-click a hot cue to clear it. Or play with the keyboard: press ? for the shortcuts."}
        </p>
        <EnterVrButton />
        <BoothInputLayer input={boothInput} />
        <CrowdEnergyMeter />
        <ScoreDisplay />
        <ChallengeDisplay />
        <TutorialPanel />
        <RequestDisplay venueName={venue.config.name} requests={venue.config.requests} audience={venue.config.crowd.audience} />
        {venue.config.crowd.audience === 'stream' && <StreamChat />}
        <SetTracksPanel />
        <SettingsPanel />
        <GraphicsSuggestion />
      </div>
      {started && snapshot.audio !== 'running' && (
        <p className="notice booth3d-notice" role="status">
          Audio is {snapshot.audio}.{' '}
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      )}
      <div className="booth3d-errors">
        {DECK_IDS.map((deck) =>
          errors[deck] ? (
            <p key={deck} className="deck-error" role="alert">
              {DECK_NAMES[deck]}: {errors[deck]}
            </p>
          ) : null,
        )}
      </div>
      {DECK_IDS.map((deck) => (
        <input
          key={deck}
          ref={(input) => {
            inputs.current[deck] = input;
          }}
          className="visually-hidden"
          type="file"
          tabIndex={-1}
          accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus"
          aria-label={`Load a Track onto the ${DECK_NAMES[deck]}`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) loadOntoDeck(engine, deck, file, { fileName: file.name });
            event.currentTarget.value = '';
          }}
        />
      ))}
      {picking && (
        <Suspense fallback={null}>
          <TrackPicker
            deck={picking}
            engine={engine}
            onClose={() => setPicking(null)}
            onChooseFile={() => {
              setPicking(null);
              chooseOwnFile(picking);
            }}
          />
        </Suspense>
      )}
      {/* With a Sampler Model placed, the unit is the Sampler: the HUD keeps only the MC button (#177) and Own samples (#184). */}
      <ExtrasPanel mcOnly={Object.keys(boothLoad.gear.samplers ?? {}).length > 0} samplers={SAMPLER_IDS.filter((side) => boothLoad.gear.samplers?.[side])} />
      <RandomEventDisplay />
      <CaptureCorner>
        <PhotoModeButton />
        <RecordingPanel />
      </CaptureCorner>
      <SetSummaryScreen />
      <AchievementToast />
      {!photo.active && <ShowHudButton />}
      {phase === 'menu' && (
        <div className="booth3d-start night-page">
          <SetMenu starting={snapshot.audio === 'starting'} />
        </div>
      )}
    </section>
  );
}
