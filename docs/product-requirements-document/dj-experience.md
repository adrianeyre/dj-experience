# DJ Experience: Product Requirements Document

- **Status:** Draft v3 (static-only, no backend; aligned with ADR-0001 to ADR-0026)
- **Date:** 17 December 2026 (phases revised for issue planning)
- **Owner:** Adi
- **Stack:** TypeScript, React (React Three Fiber), Vite, in a pnpm workspace. Fully static, hosted on GitHub Pages (no backend or database).
- **URL:** https://dj-experience.adrianeyre.co.uk
- **Repo:** `adrianeyre/dj-experience` (to be renamed from `temp` once coding is done)

Capitalised domain terms (Booth, Deck, Venue, Set, Trainwreck…) are defined in [`GLOSSARY.md`](../../GLOSSARY.md). Architecture decisions are recorded in [`docs/architectural-decision-record/`](../architectural-decision-record/) and cited here as ADR-NNNN.

## 1. Overview

DJ Experience is a web app that puts you behind the decks in a first-person 3D view, playing to a live crowd. You load your own music, mix it on realistic DJ equipment (CDJ-style players, vinyl turntables and mixers), and the crowd reacts to how well you play: cheering when you mix cleanly, booing when you Trainwreck.

It is a fun toy first, not a practice tool. The goal is the feeling of playing a gig, backed by light gamification and a strong visual and audio atmosphere.

### 1.1 Vision

Make anyone feel like a headline DJ for ten minutes, with equipment that behaves like the real thing, a crowd that responds, and a club that looks and sounds the part.

### 1.2 Goals

- A first-person 3D Booth with realistic, fully interactive DJ equipment.
- Play your own music through the Decks with believable mixing, scratching and effects.
- A responsive crowd driven by Crowd Energy, including booing for Trainwrecks.
- Multiple Venues (club, festival and more) with proper lighting, strobes and lasers.
- Light gamification: career progression, challenges, Score, unlocks.
- Fully static and free to host on GitHub Pages: no backend, no database, no accounts.

### 1.3 Non-goals

- Multiplayer (back-to-back, spectators).
- A professional DJ practice or performance tool.
- Streaming-service integration (Spotify, Apple Music, etc.), because DRM prevents it (ADR-0017).
- Native mobile apps. Phones are a later stretch at best.
- A backend, database or accounts in v1. Cloud saves, global leaderboards and shareable set links are out of scope (see section 12.7, ADR-0002).
- 3D model production in the initial build (see section 9).

### 1.4 Target users

- Casual users who want to play at being a DJ.
- Music fans and hobbyist DJs who enjoy realistic gear without owning it.
- Players who enjoy score-chasing and progression.

## 2. Experience summary

1. Land on the site's info page, then launch the app.
2. A "Start the night" screen satisfies browser audio autoplay rules. The photosensitivity warning is on the Settings page, and reduced-flash mode stays on until it is acknowledged.
3. Choose a Mode and a Venue, and build a Booth (two Deck Models and a Mixer Model).
4. Load Tracks from your own files or the Library, or use the bundled royalty-free Tracks.
5. Mix: beat match, EQ, filter, loop, cue, scratch, use effects and sample pads.
6. Crowd Energy rises and falls with your performance; lights and visuals respond.
7. Complete set challenges, earn XP and unlock new gear, Venues and cosmetics.
8. Optionally record your Set and download it.

## 3. Equipment

### 3.1 Booth builder

Before a Set, the player builds a Booth:

- Two Decks, each holding any Deck Model, digital or vinyl, in any combination (for example CDJs on one side and a turntable on the other).
- One Mixer Model.
- A Venue (limited by progression, or all unlocked in Free Play).

Every Deck runs on the same playback engine (ADR-0007), so any combination works. Deck Models and Mixer Models are data manifests over shared control components and engine capability flags. Adding a model means new data plus a 3D model, not new code (ADR-0011).

### 3.2 Digital Deck Models (CDJ-style)

Several Pioneer-style digital players, for example inspired by:

- CDJ-3000
- XDJ-RX3 (all-in-one style)
- Further models as the asset library grows

Controls, starting with a core set and adding depth per model:

- Play/pause, cue, loop in/out, loop halve/double, hot cues.
- Jog wheel with vinyl mode and platter touch, pitch bend and scratching.
- Tempo fader with range selection, master tempo (key lock), sync and beat jump.
- Track browse/load, scrolling waveform and overview, BPM, time and key display. The key comes from the file's tag and is editable in the Library; there is no key detection.
- Reverse and slip behaviour where the model supports it (capability flags).

### 3.3 Vinyl Deck Models (turntables)

Models inspired by:

- Technics (SL-1200 style)
- Vestax PDX-D3

Controls and behaviour:

- The platter acts as the playhead: dragging it maps to variable-rate playback through the same playhead as the jog wheels (ADR-0007).
- Start/stop with brake, 33/45 speed, pitch fader with range options, pitch reset, and a reverse switch where the model has one.
- Tonearm and needle drop: dropping the needle at a position on the record sets the playback position (a cue mechanic).
- Visual slipmat, record and tonearm animation.
- "Digital vinyl": the audio file drives the visual record, similar to timecode vinyl.

### 3.4 Mixer Models

- Club-style, inspired by Pioneer DJM units (for example DJM-900NXS2 or DJM-V10 style): channel faders, 3-band or 4-band EQ, filter, trim, headphone cue and an effects section.
- Battle-style, for scratching: a crisp crossfader with curve control.
- At least one of each when the full gear set launches.

### 3.5 Interaction

- Every control can be clicked or dragged in 3D, with clear hover and grab states.
- Knobs, faders and buttons share consistent, reusable behaviour.
- The platter and jog wheel clearly distinguish "grab to scratch" from "nudge to bend".
- Desktop-first with mouse and keyboard. Touch works on tablets (ADR-0053); phones are not a target.
- Optional keyboard shortcuts for key actions.

### 3.6 Branding and trademarks

Pioneer, Technics and Vestax are trademarks and their product designs are protected. Every Deck Model and Mixer Model is an "inspired-by" design with original names, logos and styling. Revisit only if licensing is ever pursued (ADR-0023).

### 3.7 Hardware controllers

- Web MIDI support so a physical controller can drive the 3D Decks.
- Configurable MIDI mapping in settings. Mappings send the same commands as the 3D UI (ADR-0010).

## 4. Audio engine

The engine is the hardest part of the product. It lives in `packages/audio-engine` as plain TypeScript and AudioWorklets, with no dependency on React (ADR-0004).

- **Commands in:** one typed command API. The 3D UI, the Phase 1 2D UI, keyboard, MIDI, tutorial scripts and tests all use it.
- **Events and snapshots out:** the engine publishes discrete events and a state snapshot. The game simulation reads the snapshot on each tick, and the UI mirrors it for display (ADR-0010).
- **Messaging:** the main thread and the worklets communicate over `MessagePort` only, because GitHub Pages cannot enable SharedArrayBuffer. Worklets report state about 60 times a second, and readers estimate positions between reports using `AudioContext.currentTime` (ADR-0003).
- **DSP code:** pure TypeScript kernels wrapped in thin worklets, so they can be unit-tested (ADR-0025).

### 4.1 Core capabilities

- Decode and play local audio files on two Decks.
- Cue points, hot cues, loops (including halve and double) and beat jump.
- Channel faders, a crossfader with selectable curve, trim, 3-band or 4-band EQ, and a per-channel filter.
- Master output and the headphone cue (section 4.5).

### 4.2 The playhead, jog wheels and scratching

- One variable-rate playhead AudioWorklet per Deck, which every way of moving playback goes through: jog, platter, scratch, needle drop, pitch bend, tempo, reverse, brake and slip (ADR-0007).
- Vinyl mode (platter touch controls the playhead), pitch bend and scratching.
- The feel needs tuning, so expect iteration.
- Browser audio latency will make scratching slightly less tight than hardware. That is accepted.

### 4.3 Tempo, sync and key lock

- A tempo fader with selectable range.
- Master tempo (key lock) uses Signalsmith Stretch (MIT, WebAssembly) inside the playhead worklet (ADR-0008). Key lock is bypassed while the platter or jog is touched, so scratches give raw vinyl-style pitch. Quality is fine for a toy, though extreme tempo changes may produce artefacts.
- BPM and Beat Grid detection on load, using our own constant-tempo detector (ADR-0009). Accuracy is good on typical dance music and weaker on live drums or tempo changes. Every Beat Grid in v1 is constant-tempo.
- Sync between Decks, plus manual tap tempo, nudge and grid correction as fallbacks when detection is wrong. These are core features, because Clash detection and lighting both depend on correct Beat Grids.

### 4.4 Effects and extras

- Effects: echo, reverb, flanger, sweep filter and similar. Depth varies per model.
- A standalone sampler and drum machine.
- Sample pads: airhorns, risers and transition sound effects.
- MC and mic: a hype-man button that shouts to the crowd.

### 4.5 Headphone cueing

- Pre-listen to the next Track while the master plays to the room. This is central to beat matching, so it is a core feature rather than polish.
- A single output device: a **Cue Mix** knob blends cue and master in the headphones, and a **Split Cue** mode puts master in one ear and cue in the other (ADR-0012).
- A second output device (`setSinkId`) is deferred.

### 4.6 Venue audio

- Room reverb and ambience that change per Venue.
- Crowd noise: murmurs, cheers, boos, sing-alongs and roars on drops.

### 4.7 Waveforms and analysis

- Scrolling waveform and overview on the Decks.
- Beat Grid overlay.
- Analysis (BPM, Beat Grid, waveform) cached per Track (section 12.5).

### 4.8 Browser constraints

- Audio cannot start until a user gesture. The "Start the night" screen handles this.
- Test across Chrome, Firefox, Safari and Edge, because latency and AudioWorklet behaviour differ. Logic is unit-tested in Vitest, and a Playwright suite covers Chromium, Firefox and WebKit (ADR-0025).
- No library that needs SharedArrayBuffer or cross-origin isolation (ADR-0003).

## 5. Music sources and Library

- **Your own files only.** Streaming services use DRM and cannot be played through the Decks. The UI and info page say so clearly (ADR-0017).
- **Local file loading** via file picker and drag and drop, using the File System Access API where available (Chromium), with a fallback.
- **Bundled Tracks:** about 12 royalty-free clips of about 2 minutes each, compressed (Opus/AAC, about 2 MB each). First-time visitors can play immediately, and the Daily Challenge draws from them (ADR-0022). They must be properly licensed for web redistribution, with their licences recorded.
- **Track identity:** a Track is identified by the SHA-256 hash of its raw file bytes, so a renamed copy is the same Track and a re-encoded file is a new one (ADR-0018).
- **Library:** loaded Tracks and their analysis are kept for fast reloads. Chromium stores a file handle (the player re-grants permission on reload); other browsers store the file in IndexedDB. The app requests persistent storage, shows storage usage in settings, and lets the player remove Tracks (ADR-0019).
- **Genre:** read from the file's tag when loaded, mapped onto a small fixed list of Genres, and editable in the Library. There is no automatic genre detection (ADR-0021).
- **Privacy:** audio files never leave the player's device. Everything is processed locally in the browser.

## 6. Crowd, energy and reactions

### 6.1 Crowd Energy

Crowd Energy is the central game loop: a value from 0 to 100 that exists only during a Set. It rises with good performance and falls with poor performance. It runs in every Mode, including Free Play.

It increases from:

- Tight beat matching and smooth blends.
- Well-timed Transitions and Drops (section 6.2).
- Meeting Requests.
- Combo streaks of clean Transitions.
- Good use of effects and sample pads.

It decreases from:

- Clashes and Trainwrecks.
- Dead air or silent gaps.
- Ignoring Requests.
- Long periods at the same energy with no variation.

### 6.2 Detecting Clashes and Trainwrecks

Detection uses engine state, not analysis of the output audio (ADR-0013):

- A **Transition** is any period when both Decks are audible on the master. Audibility comes from channel fader × crossfader × EQ.
- During a Transition, the beat phase of both Decks is compared using their Beat Grids, effective playback rates and positions.
- Drift beyond a small tolerance is a **Clash**.
- A Clash that lasts past the grace period is a **Trainwreck**.
- Only drift audible on the master counts. Beat matching in the headphones is never punished.
- Tolerance and the grace period scale with the difficulty setting.

**Drops** are found by the analysis Worker: a sharp jump in low-frequency energy after a quieter section, snapped to a phrase boundary on the Beat Grid (every 16 or 32 beats). They're cached with the Track's analysis, and the player can add, move or delete Drop markers. The Track editor edits Drops and Music Moments together, saved in the Library (#221). A Drop lands when the playhead of the Lead Deck crosses a Drop marker (ADR-0027).

### 6.3 Graded crowd reactions

| Situation | Reaction |
|---|---|
| Tight mix, rising energy | Cheering, jumping, hands in the air |
| Clash | Murmurs, some heads turn |
| Trainwreck | Boos |
| Dead air or long gap | People turn away, the crowd thins |
| Big Drop at high energy | Roar, lasers, confetti or pyrotechnics |

### 6.4 Crowd behaviour per Venue

- Festival: jumping, singing along, crowd surfing, phones and lighters held up.
- Warehouse: swaying, locked into the groove.
- Wedding: mixed ages; the dance floor fills with the right tune.

Crowd behaviour comes from the Venue's configuration and Crowd Energy.

From Phase 8 the crowd is realistic people (ADR-0054). They dance in time to the Lead Deck: each Dance Loop is retimed to the Track's BPM, half-time or double-time for very slow or very fast Tracks, and people move between Energy Groups as Crowd Energy rises, from idle sway to nodding and two-stepping, full dancing, and jumping with hands up. They don't stand on fixed spots: each drifts within about 0.4 m of their place and turns slowly, and at middling Crowd Energy about a fifth pair up or form small groups facing each other. When a Drop lands, or Crowd Energy is high, everyone turns back to the Booth. Every graded reaction in §6.3 stays as readable as before: booing with arms out, turning away during Dead Air, heads turning in a Clash, hands up. Every Venue's Crowd Behaviour works on the new bodies, with no change to the Venue files. They dance in the style of what's playing: the Lead Deck's Genre picks a Dance Style (the drum and bass skank, house footwork, techno stomping or the wedding conga for disco), and people move into it over a few beats; every other Genre, and a Track with no Genre, keeps the general club style. The Low Graphics Preset keeps the Mannequin Crowd.

### 6.5 Requests

- A crowd member asks for a Genre.
- A Request is met when a Track of that Genre becomes the Lead Deck's Track within a time window (for example 3 minutes, scaled by difficulty).
- Requests are drawn only from Genres in the Tracks the player has loaded for the Set, so they can always be met (ADR-0021).
- Meeting a Request gives bonus energy. Ignoring it costs energy.

### 6.6 Genre fit

Some Venues reward certain Genres (for example techno in the warehouse, crowd-pleasers at the wedding). A Track's Genre comes from its tag or the player's choice (section 5). A Track with no Genre gets no bonus and no penalty.

## 7. Venues and lighting

### 7.1 Venues

Launch with two or three Venues and add more over time:

- **Club:** a classic dance club.
- **Festival:** a big outdoor stage with a large crowd.
- **Underground warehouse:** dark, strobes, smoke, a packed and sweaty crowd.
- **Beach bar or sunset terrace:** a chilled crowd, golden light, slower tempos.
- **Rooftop party:** a city skyline at night, a smaller stylish crowd.
- **Arena or stadium:** a huge crowd, pyrotechnics, giant LED screens.
- **House party or student flat:** tiny, cosy, fairy lights, a neighbour banging on the wall.
- **Wedding reception:** mixed ages, a dance floor that fills with the right tune, shouted Requests.
- **Pirate radio or bedroom stream:** just you, a webcam and chat. Doubles as a relaxed practice Venue.
- **Silent disco:** glowing headphones in the crowd.
- **Space station or sci-fi club:** pure fantasy.
- **Seasonal events:** for example a New Year's Eve Venue.

Each Venue is reusable assets plus lighting, crowd and audio settings, so new Venues are cheap once the engine exists.

### 7.2 Club lighting

Proper club lighting is a requirement, not polish:

- Moving heads and sweeping beams, with haze so the beams are visible.
- Lasers: fans, tunnels and patterns.
- Strobes and blinders, fired on Drops and lighting the crowd in flashes.
- LED walls and pixel bars with colour chases and patterns.
- Everything is timed from the Beat Grid and the engine clock and scaled by Crowd Energy: slow washes at low energy, full chaos on the drop. Lights are not driven by real-time FFT; FFT is used only for optional extras such as spectrum bars on LED walls (ADR-0015).
- Light shows differ per Venue: the warehouse is strobes and lasers, the beach bar is warm washes and string lights.
- A Venue can hang a Blacklight: UV tubes that come on in the wash and on chosen Phrases. Where its crowd wears UV-Reactive Clothing, light and fluorescent clothes glow under it, on the near and far crowd and the Mannequin Crowd alike. Both are optional in a Venue's configuration; the warehouse and the space station have them (#165, ADR-0058).

### 7.3 Lighting performance

- Fake most lighting with additive-blended beam meshes, sprites and baked lighting, using only a few real-time lights.
- Graphics presets (low, medium, high) so weaker machines stay playable.

### 7.4 Safety and accessibility

- A photosensitivity warning on first launch, because flashing lights can trigger seizures in some people. Reduced-flash mode is on by default until the player acknowledges the warning.
- Reduced-flash mode keeps the lights but caps every light source at 3 flashes per second (WCAG 2.3.1) and limits how fast large areas of the screen change brightness.
- This is enforced at the lowest level of the lighting system, so no Venue's light show can get around it (ADR-0016).
- A strobe toggle in settings.

## 8. Gamification

All Modes run on one deterministic, fixed-tick game simulation (about 20 Hz) in `packages/game`, with seeded randomness and no dependency on the render loop or audio thread (ADR-0014).

### 8.1 Modes

- **Career:** start at a house party, build Reputation and unlock bigger Venues, up to the festival headline slot.
- **Challenge:** set challenges, for example "Keep Crowd Energy above 70% for 20 minutes" or "Do a three-track blend with no Trainwrecks".
- **Free Play:** a sandbox. Score, XP and Reputation are switched off, but Crowd Energy still runs so the crowd and lights react.
- **Daily Challenge:** a pair of Tracks chosen from the bundled Tracks by a date-based seed, so everyone gets the same one. Best Scores are local only, with no global ranking (ADR-0022).
- **Tutorial:** see section 8.5.

### 8.2 Score and progression

Four separate quantities:

- **Crowd Energy:** live, 0–100, during a Set only. It drives the crowd and lights, and a full room increases the Score rate.
- **Score:** points earned during a Set for beat-match accuracy, smooth EQ Transitions, drop timing and Requests, multiplied by a combo for consecutive clean Transitions.
- **XP:** career-wide progress earned from Scores. Reaching thresholds unlocks Deck Models, Mixer Models, Venues, light shows, crowd types and cosmetics.
- **Reputation:** the player's standing with each Venue's crowd. Each crowd cares about different things.

Achievements, for example "First scratch", "Perfect blend", "Cleared the floor".

### 8.3 Random events

A power cut, a drink spilled on the mixer, a stage invader and similar surprises. These come from the seeded simulation, so they can be reproduced. Each is data with a way for the player to recover, they draw from their own seeded stream so they never change a Set's Requests, and they're off in the Tutorial (ADR-0050).

### 8.4 Difficulty

A setting from "forgiving" to "tough crowd", so the same game works as a relaxing toy or a challenge. It affects Clash tolerance, the Trainwreck grace period, energy decay and Request time windows. The default leans forgiving.

### 8.5 Tutorial

A guided "learn to beat match" Mode, important for onboarding because most players won't know how. Tutorial steps are scripted through the engine's command API (ADR-0010).

### 8.6 Photo mode and replays

- Photo mode to capture a screenshot of a big drop with lasers going.
- Auto-capture of highlights (big drops) as short clips.

Photo Mode freezes the 3D view while the music carries on, lets the player frame the shot by looking around and zooming, hides the HUD and saves a PNG. Highlight Clips keep the last few seconds of the 3D view and the master when a Drop lands at high Crowd Energy, from two staggered recorders, and are downloaded from the Set Summary (ADR-0050).

## 9. 3D assets

3D model production is not in the initial build. This PRD covers game design, the audio engine and architecture first. Assets are a later, separate phase.

### 9.1 Quality bar

All models must be high quality, high resolution, professional and realistic looking.

### 9.2 Sourcing options (decided: procedural Blender scripts, ADR-0047)

- Model in Blender, by Adi or a freelance 3D artist.
- Buy or license assets, checking the licence allows web redistribution (ADR-0001).
- Free CC0 PBR textures and HDRIs (for example Poly Haven, ambientCG) for materials and lighting.
- Crowd and environment assets from CC0 or licensed libraries rather than scripted ones. (For the crowd, decided otherwise: a script builds the bodies from a CC0 base, ADR-0054.)
- Procedural Blender Python scripts can generate hard-surface gear (chassis, platters, knobs, faders) with clean bevelled geometry and PBR materials. They won't match a professional artist for fine detail such as printed labels, screen UI and wear. Treat this as an option to evaluate with a test model, not a guarantee.

The sourcing spike (#97) chose procedural Blender scripts built from the Gear Manifests, with generated textures, for gear. CC0 scanned textures stay an option for large surfaces such as Venues, and an artist can refine the scripts' output later (ADR-0047).

### 9.3 Pipeline

1. Model in Blender.
2. Export glTF.
3. Compress geometry with Meshopt (ADR-0048).
4. Compress textures to KTX2.
5. Commit the compressed output to the separate assets repo, `adrianeyre/dj-experience-assets`, published to its own GitHub Pages site. The app pins an Asset Version through a versioned manifest, and its build copies that version to `/gear-assets/` on the app's own site (ADR-0024, ADR-0048).
6. Load in Three.js via React Three Fiber (ADR-0005).

### 9.4 Performance budget

- High resolution where the camera looks: Decks and Mixer.
- The crowd and Venue use instanced or lower-detail models, with LODs.
- Baked lighting and ambient occlusion.
- Lazy-load each Venue with a loading screen.
- Define polygon and texture budgets per model before production starts.
- Graphics presets (low, medium, high).

### 9.5 Parametric parts

Knobs, faders and buttons are reusable components, so controls are consistent and easy to animate. Gear manifests compose them (ADR-0011).

### 9.6 The crowd (Phase 8, ADR-0054)

- **Bodies:** a Blender script in the assets repo builds the crowd from MakeHuman's CC0 base mesh. It makes about 12 adults, 2 children and 2 older adults on one shared skeleton, each with 3–4 outfit cuts and 4–6 hair styles. Clothes, skin and hair are tinted per person, so the Venue's `clothes` palette still dresses its crowd. Skin tones are drawn afresh on each visit, anywhere from the palest to the darkest of the palette, so the same people stand in the same places but the crowd's mix is different every time.
- **Motion:** free motion capture (the CMU database and other CC0 sets) retargeted onto that skeleton and cut into Dance Loops, a whole number of beats long at a reference tempo, in four Energy Groups. Reactions that mocap libraries lack are keyed by hand, as are the Dance Styles' loops: each style has its own nodding, dancing and jumping loops, played in place of the general ones while a Track of its Genre leads (#164).
- **Baked and instanced:** every clip is baked into one bone animation texture, which every body shares and the vertex shader samples. The whole crowd is a few instanced draw calls.
- **Behaviour:** people dance in time to the Lead Deck, drift within about 0.4 m of their place and pair up, turn to the Booth when a Drop lands, and keep every graded reaction (§6.3) and Venue's Crowd Behaviour (§6.4) readable.
- **Levels of detail:** near (4,000–6,000 triangles) with physically based materials for the front rows, and far (600–800) with Lambert shading behind.
- **Budget:** about 270 people in the Club, and no more than about 3 MB gzipped for all bodies and animations. The spike (#155) found per-vertex animation textures tens of MB over it, and bone textures within it.
- **Fallback:** the Mannequin Crowd is drawn on the Low Graphics Preset, until the crowd's assets load, and if they fail.

## 10. Camera and UX

- First-person POV from the Booth, with the ability to look around.
- A crowd-view or cinematic camera for drops.
- Settings: controller mapping, camera sensitivity, graphics presets, strobe toggle and reduced-flash mode, volume controls, Cue Mix and Split Cue, Library storage usage, Highlight Clips on or off.
- Accessibility: keyboard controls, colour-blind-friendly meters, reduced-flash mode.
- Mobile: desktop-first. Touch works on the 3D Decks (spike #122, ADR-0053): one finger off the gear looks around, two pinch to zoom, and fingers work the controls, several at once. Tablets held sideways are playable; phones are not a target, as the controls are too small to hit without zooming. The info page says so.
- WebXR: a preview (spike #123, ADR-0053). In a headset's browser, "Enter VR (preview)" stands the player in the Booth, and the controllers' rays and triggers work the buttons, faders, knobs and jogs. The HUD, menus, Track picker and tonearm stay on the flat screen; bringing them into the headset is not planned.

## 11. Recording

- Record the master output with `MediaRecorder` by default. The format depends on the browser (WebM/Opus on Chromium and Firefox, MP4/AAC on Safari).
- Optional WAV capture: raw PCM from a worklet, lossless and the same in every browser, but large (about 100 MB for 10 minutes) (ADR-0026).
- Recordings are downloaded by the player. Sharing is manual (they can upload the file wherever they like). Nothing is uploaded by the app.
- A tracklist generated from the Tracks played: each Track once it leads the master, with the time it took over (ADR-0050).
- The recording stops when the Set ends, and the recording and its Tracklist stay downloadable on the Set Summary until the next Set starts.

## 12. Technical architecture

### 12.1 Stack and structure

- **Language:** TypeScript throughout.
- **Licence:** MIT. Only permissive dependencies (MIT, BSD, Apache-2.0, ISC, CC0) go in the shipped bundle; no GPL, AGPL or LGPL (ADR-0001).
- **Structure:** a pnpm workspace (ADR-0004):
  - `packages/audio-engine`: plain TypeScript and AudioWorklets, no React.
  - `packages/game`: the deterministic game simulation, no React.
  - `apps/web`: React, React Three Fiber (ADR-0005), the info page, built with Vite.
- **State:** a lightweight UI store (for example Zustand) that mirrors engine and game snapshots. The engine and game keep their own state.
- **Audio:** Web Audio API plus AudioWorklets, Signalsmith Stretch for key lock.
- **Background work:** a Web Worker for Track analysis and hashing.
- No backend, no database.

### 12.2 Hosting (static only)

- The info page and the app are one static site on GitHub Pages, served from the root of the custom domain `https://dj-experience.adrianeyre.co.uk`. Vite's `base` is `/`, and URLs don't depend on the repo name (ADR-0002).
- Built with Vite and deployed by a GitHub Actions workflow.
- Two entry points: a lightweight static info page at `/` that loads no 3D or audio code, and the app SPA at `/app/`, which uses hash routing so deep links always work on Pages (ADR-0006).
- Limits to design around: about 1 GB published site size, 100 MB per file (aim far below) and a soft bandwidth limit of about 100 GB per month.
- GitHub Pages cannot set custom response headers, so there is no COOP/COEP and no SharedArrayBuffer. The `coi-serviceworker` workaround is rejected (ADR-0003).

### 12.3 Asset budget on Pages

- After Draco or Meshopt geometry compression and KTX2 textures, a very detailed Deck or Mixer is typically a few MB to a few tens of MB. A full Venue may be tens of MB. The whole game should land in the low hundreds of MB.
- The real constraint is the player's download time, so lazy-load each Venue and show a proper loading screen.
- 3D assets live in a separate assets repo and Pages site, so large binaries never bloat the app repo's history. The assets repo's history can be squashed when needed (ADR-0024).
- Source `.blend` files and raw textures are never committed to either repo. No Git LFS.
- Bundled Tracks: about 12 compressed clips of about 2 minutes each (about 25 MB in total) (ADR-0022).

### 12.4 Persistence (local only)

- localStorage and IndexedDB hold settings, progress, unlocks, achievements, local best Scores, and the Library with its analysis. All of it sits behind a repository interface, the one seam left open for a future backend (ADR-0002).
- Every stored record and every JSON export carries a `schemaVersion`. Forward migrations run on load and on import, and data from a newer schema is rejected with a clear message (ADR-0020).
- Progress can be exported and imported as a JSON file to move between devices.
- The app warns that clearing browser data resets progress.

### 12.5 In-browser analysis

- BPM, Beat Grid and waveform summaries are computed in a Web Worker when a Track loads (ADR-0009).
- Results are cached in IndexedDB, keyed by the Track's SHA-256 hash (ADR-0018).

### 12.6 Performance and quality

- The audio engine and game simulation are decoupled from the render loop.
- Compressed assets, lazy loading, LODs, instancing and baked lighting.
- Graphics presets and an FPS safeguard.
- **Performance target:** at the medium preset in Chrome, during a drop in the busiest Venue, ≥ 60 fps average and ≥ 45 fps at the 5th percentile on the reference device, an M1 MacBook Air. Until one is available, development checks use the developer's MacBook Pro (M5 Max) with a stricter stand-in target of ≥ 120 fps average. A dev-only FPS overlay records the figures.
- **Workspace package names:** `@dj-experience/audio-engine`, `@dj-experience/game` and `@dj-experience/web`. All are private and never published; the scope is only a naming convention for imports.
- DSP as pure TypeScript kernels unit-tested in Vitest, plus a Playwright suite on Chromium, Firefox and WebKit (ADR-0025).

### 12.7 Out of scope without a backend

These would need a server and are not part of this version:

- Accounts and cloud saves.
- Global leaderboards and global Daily Challenge rankings.
- Shareable recorded-set links.
- Server-side Track analysis.

If wanted later, they can be added as a separate backend addendum, starting from the persistence repository interface.

## 13. Phased delivery

Each phase is a GitHub milestone, and work is tracked as issues with acceptance criteria. Every phase deploys to the live URL.

- **Phase 1: Core audio prototype.** Scaffold the pnpm workspace (latest Node, pnpm and TypeScript) with CI (lint, typecheck, Vitest, Playwright) and a placeholder site deployed by GitHub Actions to `dj-experience.adrianeyre.co.uk`. Script-generated synthetic audio fixtures with known BPM and phase. The `audio-engine` package: two Decks with the playhead worklet, a basic mixer, local file loading, play/cue/loops, jog and crossfader, EQ and filter, and a simple 2D UI driven through the command API. Spikes: scratch feel, and Signalsmith Stretch in a worklet. Goal: does scratching and mixing feel good?
- **Phase 2: 3D Booth and crowd.** A placeholder 3D Booth built from gear manifests (one placeholder digital Deck Model and one club Mixer Model, ADR-0011) with interactive controls and a POV camera. The 2D UI becomes a dev-only Engine Debug Panel. Track analysis in a Web Worker with the Beat Grid detector (ADR-0009), including a spike on its accuracy, plus waveforms, BPM, Beat Grid and sync. The `game` simulation with Crowd Energy, Clash and Trainwreck detection, a basic crowd and booing. Headphone cueing (Cue Mix and Split Cue). Sourcing and licensing the bundled Tracks.
- **Phase 3: Lighting and first Venue.** The Club Venue with moving heads, lasers, strobes, haze, Beat Grid-synced lighting, central strobe safety and reduced-flash mode, and crowd audio. The persistence repository interface with `schemaVersion` 1, used for settings, including the photosensitivity warning acknowledgement.
- **Phase 4: Gamification.** Score, combos, Requests, Genre read from file tags with a per-Set player override, Venue Genre fit, set challenges, XP and unlocks, Reputation, difficulty settings, the Tutorial and achievements. Progress saved locally.
- **Phase 5: Library, Daily Challenge and info page.** The Library with handles/Blobs, TrackId hashing and cached analysis, Genre saved in the Library, the seeded Daily Challenge with bundled Tracks and a local best Score, progress export and import with the first real schema migration, and the info page content.
- **Phase 6: Assets and gear expansion.** A spike evaluating a 3D test model to decide asset sourcing. High-quality models in the assets repo (see section 9), more Deck Models and Mixer Models, turntables and the battle mixer, more Venues, effects, sampler, sample pads and the MC button.
- **Phase 7: Polish and extras.** Record and download, photo mode and replays, Web MIDI, random events, seasonal events, cosmetics and an accessibility pass. Stretch goals: touch and mobile, WebXR.
- **Phase 8: Realistic crowd.** Rigged people generated from a CC0 base, dancing motion-captured Dance Loops baked into bone animation textures, in time to the Lead Deck. They drift and pair up, turn to the Booth on a Drop, and keep every graded reaction and Crowd Behaviour readable in every Venue. The Mannequin Crowd stays as the Low preset's crowd and the fallback (ADR-0054). Genre-specific Dance Styles (#164). Follow-up: UV-Reactive Clothing under a Blacklight (#165, ADR-0058).

## 14. Risks and open questions

| Risk or question | Notes |
|---|---|
| Scratching feel | Browser audio latency limits tightness. Prototype first (Phase 1) and tune the playhead (ADR-0007). |
| Beat Grid accuracy | Imperfect on live drums and tempo changes, and every Beat Grid is constant-tempo. Wrong grids cause false Clashes and off-beat lights, so tap tempo, nudge and grid correction are core (ADR-0009, ADR-0013, ADR-0015). |
| Key lock quality | Artefacts at extreme tempo shifts. Acceptable for a toy. |
| Trademarks | Inspired-by designs with original branding (ADR-0023). |
| Realistic 3D asset quality | Depends on sourcing. Evaluate a test model before committing. |
| Strobe safety | Enforced centrally, with a 3 Hz cap and reduced-flash on by default until the warning is acknowledged (ADR-0016). |
| Download size and Pages limits | About 1 GB site cap, 100 MB per file, soft bandwidth limit. Compress assets, lazy-load Venues, keep assets in a separate repo (ADR-0024). |
| No custom headers on GitHub Pages | No COOP/COEP, so no SharedArrayBuffer. MessagePort only (ADR-0003). |
| Dependency licences | Copyleft rules out Rubber Band, SoundTouch and Essentia. Check every new dependency (ADR-0001). |
| Progress lives in the browser | Clearing site data resets progress. Offer JSON export and import (ADR-0020). |
| Library storage usage | Stored Blobs can be large. Request persistent storage and show usage (ADR-0019). |
| Browser differences | Audio and AudioWorklet behaviour varies. Playwright on three engines (ADR-0025). |
| Performance on weaker devices | Graphics presets, baked lighting, instancing. |
| Punishment vs relaxation | Difficulty setting. The default leans forgiving. |
| Music licensing for bundled Tracks | Properly licensed royalty-free Tracks only, with licences recorded. About 12 are needed for Daily Challenge variety (ADR-0022). |

Resolved since v2: genre detection uses file tags plus player override, with no automatic detection (ADR-0021).

Resolved in Phase 7: Random Events draw from their own seeded stream, and Seasonal Venues and Cosmetics are data (ADR-0050).

Resolved in Phase 6: gear assets are built by procedural Blender scripts (ADR-0047), and players load them from the app's own domain, `dj-experience.adrianeyre.co.uk/gear-assets/` (ADR-0048).

## 15. Success measures

This is a fun project, so success is qualitative:

- Mixing and scratching feel convincing enough to be fun.
- Players reach a satisfying "big drop" moment within their first few minutes.
- The crowd's reactions are clearly tied to how the player is performing.
- It meets the performance target in section 12.6 on the reference device (an M1 MacBook Air) at medium settings.
