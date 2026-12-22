# Production gear is built from parametric parts in its manifest, with per-model budgets

Phase 6 (#94) replaces the placeholder gear with six production models: two digital Deck Models (CDJ-3000- and XDJ-RX3-inspired), two vinyl Deck Models (SL-1200- and PDX-D3-inspired) and a club and a battle Mixer Model, under the invented brand "Kova" (ADR-0023). PRD §9.3 plans for gear modelled in Blender and loaded as glTF from the assets repo (ADR-0024), but that repo and its pipeline (#97, #98) don't exist yet. Rather than wait, each production model is built entirely from its Gear Manifest (ADR-0011):

- **The body** is a bevelled box with a finish (`matte`, `gloss`, `metal`, `chrome`, `rubber`) and a list of **parts**: rounded boxes, boxes, cylinders, rings and spheres for wells, trims, plates, the tonearm base and the like.
- **The panel print** (brand, model name, logo, section outlines and control labels) is drawn into one canvas texture per model at load.
- **Controls** use the shared parametric components (PRD §9.5) with richer primitives: rounded-box buttons, turned knobs with a cap, and finishes. A turntable's jog has a `platter` look (record, label and slipmat colours, strobe dots), and the new `tonearm` control type swings over it.
- All geometry is shared through a cache keyed by shape and size, and studio reflections come from one prefiltered environment map.

The manifest's `mesh: { node }` form stays, so a model can move to a glTF asset later, control by control, without changing its behaviours or its tests.

**Budgets** (PRD §9.4) are set per kind of model in `gear/budgets.ts`: triangles, draw calls and texture pixels. The Booth's test hook measures each model in the scene, and a browser test fails when one is over:

| Kind    | Triangles | Draw calls | Texture pixels |
| ------- | --------: | ---------: | -------------: |
| Digital |    30,000 |         64 |      2,500,000 |
| Vinyl   |    16,000 |         48 |      3,500,000 |
| Club    |    30,000 |        140 |      2,500,000 |
| Battle  |    22,000 |        110 |      2,000,000 |

At the time of writing the models use 8,400–19,000 triangles, 29–105 draw calls and 1.2–2.8 megapixels each. With either set of gear the Booth renders at about 600 fps uncapped in headless Chrome at the medium preset on the development machine, far above the 120 fps stand-in target (PRD §14).

**Layout**: the gear stands along the table at its own widths, the Mixer Model in the middle and each Deck 2 cm from its side, so a turntable (45 cm) and a CDJ-style Deck (31–33 cm) both fit. Every combination fits the Club's 1.3 m table.

## Consequences

- Models are data: a new one is a manifest, checked by the same validation and budget tests, and needs no art pipeline.
- The look is clean and stylised rather than photo-real. Fine detail a modeller would add (knurling, screws, moulded logos) waits for glTF assets.
- When #98 lands, a model can swap its body or a control for a glTF node. The budgets then cover the asset too, and should be revisited with real numbers.
- A control's mesh is still a primitive, so hover highlights, lit buttons and animation work the same on every model.

## Considered Options

- **Waiting for the assets pipeline (#97, #98)**: rejected; it would hold up gameplay that doesn't depend on how the gear is modelled.
- **Hand-written React components per model**: rejected; it breaks ADR-0011 (new models should be data) and couldn't be validated.
- **glTF files committed to this repo**: rejected by ADR-0024.
