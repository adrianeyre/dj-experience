# Gear assets come from procedural Blender scripts built from the gear manifests

PRD §9.2 left open where the 3D models come from. The sourcing spike (#97) built the same Deck Model, the placeholder digital Deck, through the two routes it could produce, and compared them with the others on visual quality, size after compression, and cost or time. The production gear (ADR-0045) has since replaced the placeholders with parametric models; the route chosen here builds assets for them.

**Decision:** Deck Models and Mixer Models are built by procedural Blender Python scripts in the assets repo (ADR-0024), one builder per kind of gear (`blender/deck.py` first). A builder reads the model's gear manifest from this repo (ADR-0011) and models the chassis, top panel, screen housing, the manifest's decorative parts, slots and collars, and every control at the position, size, colour and finish the manifest gives it. Each control's node is named after it (see ADR-0048). Materials are procedural: generated brushed-metal, grain and rubber maps, a few hundred pixels square, that tile. CC0 scanned textures (ambientCG, Poly Haven) may replace a generated map where they look clearly better within the budget. That fits large, worn surfaces such as Venue floors and walls, not gear.

## What the spike measured

Both routes used the same geometry: 41,324 triangles, bevelled, with knurled knobs and jog edge, chrome collars and a gloss screen housing. Renders, under one lighting set-up, and the numbers are in the assets repo's `docs/spike/`.

| Route | Compressed GLB | Gzipped | Textures | Cost | Time |
| --- | ---: | ---: | --- | --- | --- |
| A: procedural script, generated maps | 1.01 MB | 0.75 MB | 8, 128–512² | none | about 2 s to rebuild |
| B: same geometry, CC0 scanned maps | 3.70 MB | 3.44 MB | 9, 1024² | none (CC0) | about 2 s, plus fetching the scans |
| Freelance artist | not produced | | | a paid commission per model | days per model, and again for every layout change |
| Bought or licensed model | not produced | | | | |
| Adi modelling by hand in Blender | not produced | | | Adi's time | days per model |

- **A** reads as real gear from the Booth: a brushed panel, a radially brushed platter, soft rubber pads, metal that reflects. Its weakest points are surfaces seen up close, which are clean and even, and the absence of printed legends and wear. The app prints the legends over the panel, and the screen is drawn live.
- **B** has more convincing moulded plastic and rubber up close. But the scanned metal carries smudges and wear that look dirty rather than used, and planar mapping loses the platter's radial brushing. It is 3.7 times the size for the same geometry.
- **Bought models**: no CC0 Deck exists (Poly Haven and ambientCG have none). Sketchfab's free Decks are CC-BY replicas of real Pioneer and Technics gear, which ADR-0023 rules out, and their control layouts don't match our manifests. Using one would mean remodelling it anyway. Paid marketplace Decks have the same branding problem.
- **A freelancer or Adi by hand** would raise the ceiling on fine detail. But every manifest change (a control moved, a Deck Model added) becomes rework, where a script rebuilds in seconds. Neither was commissioned for the spike.

## Budgets

Every model has a budget, checked when the assets are built. A model over budget fails the build. Hero gear's triangles match the app's per-model budget for digital Decks (ADR-0045), and the app's browser tests hold a Deck drawn from its asset to that budget too.

| Kind | Triangles | Largest texture | Textures | Compressed size |
| --- | ---: | ---: | ---: | ---: |
| Hero gear (Decks, Mixers) | 30,000 | 1024² | 10 | 2 MB |
| Venue (whole room) | 150,000 | 2048² | 24 | 15 MB |
| Crowd member (instanced, LOD0) | 3,000 (amended by ADR-0054: 4,000–6,000 near, 600–800 far) | 512² | 3 | 250 kB |
| Prop | 5,000 | 512² | 3 | 300 kB |

Asset version 2, the flagship and compact digital Decks, uses 27,432 triangles and under 0.5 MB per Deck. These budgets keep a Booth (two Decks and a Mixer) to about 6 MB and a Venue with its crowd under about 20 MB, well inside PRD §12.3's "low hundreds of MB" for the whole game.

## Consequences

- A gear manifest change and its model can't drift apart: rebuild the model and publish a new asset version.
- The vinyl Decks and the Mixers each need a builder before they get an asset. Until then they stay as parametric parts (ADR-0045).
- The quality ceiling is a script's. If playtesting shows the gear needs printed wear or fine detail, the next step is an artist refining the script's output, not replacing the route.
- The procedural maps cost almost nothing to download, which leaves budget for Venues.

## Considered Options

- **CC0 scanned textures on gear** (route B): rejected for gear for the size and the dirty metal; kept for large surfaces.
- **Buying or licensing models**: rejected; no unbranded Deck that matches the manifests exists, and branded replicas break ADR-0023.
- **Commissioning a freelancer, or modelling by hand**: deferred. Kept as the way to raise detail later, on top of the scripts' output.
