# Venues as data configurations, lazy-loaded with baked lighting

Each Venue is one JSON configuration (`apps/web/src/app/venue/venues/<id>.json`), checked at load by `parseVenueConfig`, like gear manifests (ADR-0011). It covers:

- **Environment:** placeholder geometry (boxes until Phase 6 assets), fog, the baked lights and the few real-time lights for the gear and crowd.
- **Light show:** the palette, the beam rig's positions (most important first, so Graphics Presets can draw the first few), haze and where the high preset's shadow light hangs.
- **Crowd:** where it stands, the floor height and what people wear.
- **Room audio:** the room effect (ADR-0035), the ambience mix and the crowd's level.

Each configuration is its own chunk, fetched only when the player enters the Venue. Loading then builds every part and bakes the fixed lights into vertex colours (Lambert by distance, with occlusion near the floor), merging the whole environment into one unlit mesh. A loading screen shows each step and its progress. So the environment's lighting costs one draw call and nothing per frame, and real-time lights are kept for things that move.

## Consequences

- A new Venue is a new JSON file plus an entry in `venues.ts`, not new code, until it needs something the format can't say.
- Baking is per vertex, so large surfaces are subdivided about every half metre. Phase 6 assets will bring lightmaps baked in Blender instead, and the `bakedLights` list then becomes optional.
- The lighting system (#55) reads the light show section; it doesn't own where fixtures hang.

## Considered Options

- **Venues as React components**: rejected, because every Venue would be code and couldn't be validated or swapped as data.
- **Real-time lights for the room**: rejected for performance (PRD §7.3). A dozen point lights over the room would miss the M1 MacBook Air target.
