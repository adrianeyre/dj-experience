# Gear assets are loaded by node name, from a pinned version, with primitives as the fallback

ADR-0024 puts compressed assets on their own site with a versioned manifest, and ADR-0047 builds gear assets from the gear manifests. This records the contract between an asset and the app (#98).

**Where assets come from.** The assets repo, `adrianeyre/dj-experience-assets`, builds and publishes them; Pages serves its `docs/` folder at `https://adrianeyre.github.io/dj-experience-assets/`. Each asset version is a folder, `v<n>/`, with a `manifest.json` listing each model's GLB (relative to the manifest), size, SHA-256, triangle count and named nodes. A published version never changes; the assets repo's CI fails a change to one. The app pins one version (`ASSET_VERSION` in `apps/web/src/app/assets/manifest.ts`) and refuses a manifest of any other.

**Where the app loads them from: its own site.** Players load assets from `https://dj-experience.adrianeyre.co.uk/gear-assets/v<n>/`, not from the assets repo's site. The app's build (`scripts/gear-assets.ts`) copies the pinned version from the assets site into the build, and the dev server serves the same copy. The copy checks every model against the SHA-256 in its manifest and caches it in `.asset-cache/`, so a version downloads once. Loading from one origin needs no CORS and no second domain, and the models still never enter the app repo's history. `DJ_ASSET_SOURCE` copies from another copy of the assets site, such as a local `docs/` while making assets. `DJ_ASSET_SITE` makes a build load from another site altogether.

**What an asset contains.** A gear manifest's `asset` names a model in the pinned manifest. Each control's `mesh` is still a parametric primitive (box, rounded box, cylinder or knob, ADR-0045), which is also the control's size, and may add `node`, the node in the asset that draws it. A bare `{ node }`, with no primitive, is no longer accepted. The asset has:

- `body`: everything that doesn't move, including the manifest's decorative parts, with its origin at the centre of the model's base, like the manifest's.
- one node per control, named by `mesh.node`, whose origin is where the primitive's centre would be. The node is a pivot; its mesh is a child, because quantisation writes a transform onto mesh nodes.
- for a jog, `<node>-top` as well: the platter top that turns with the Track.

Node names use lower-case letters, digits and dashes, which three.js keeps as they are (it strips dots, colons, slashes and brackets).

**How it's drawn.** Until the asset loads, if it fails, or for a model without one, the model is drawn from its parametric parts exactly as before. Once it loads, `GearModel` draws `body` in place of the body mesh and its parts, and each control draws a copy of its node with its own materials, so lighting one button doesn't light the rest. The pointer never hits the asset: each control keeps its primitive as a hidden hit area under the node, so the controls are grabbed and behave the same either way. The asset's own panel takes the printed legends on a transparent overlay, and its screen housing and fader slots replace the drawn ones. Asset materials reflect the same studio environment as the parametric gear. A missing node is logged and listed in `window.djAssets` for the browser tests, and that control stays a primitive.

**Formats.** Geometry is Meshopt-compressed and quantised; textures are KTX2: ETC1S for colour and data maps, UASTC for normal maps. The loaders are their own chunk, fetched with the asset manifest. The KTX2 transcoder ships with the app at `/basis/`, copied from the installed `three` at build time so it always matches the loader.

## Consequences

- The game works the same with the assets site down or offline, only plainer.
- Moving a control in a gear manifest moves its primitive at once, but the asset only after it is rebuilt and the app takes the new version. The asset-manifest tests and `window.djAssets.models[id].missingNodes` catch a renamed control.
- Taking new assets is a one-line change to `ASSET_VERSION`, reviewed like any other.
- The asset versions were reset once (December 2026): the assets repo removed versions 1–8 and renamed version 9 to version 1, so the app's pin moved from 9 to 1. The models didn't change. Version 1 published before the reset (the first two placeholder Decks) no longer exists.
- The browser tests draw gear from primitives (the `dj-experience:gear-assets` switch in local storage, set by `playwright.config.ts`), so they stay fast in software-rendered browsers. `e2e/assets.spec.ts` turns the assets on and checks they load from the app's own site, are played the same way, stay within budget, and fall back when they can't be fetched.
- The crowd's assets (ADR-0054) come through the same pinned manifest and the same copy: the crowd's model, and its bone animation texture, a file the crowd's catalogue lists beside the model with its own SHA-256, which the copy checks the same way. They load lazily with a Venue that has a crowd in the room, on the Medium and High presets only, once a session, with the Mannequin Crowd drawn until they arrive and if they fail (#158). The browser tests keep the mannequins too (`dj-experience:crowd-assets`), and `e2e/crowd-assets.spec.ts` turns the crowd's assets on.
- A build needs the assets site, or its `.asset-cache/`, to copy the pinned version from. A build that can't verify them fails rather than ship without them.

## Considered Options

- **Loading straight from the assets repo's own site**, on a sibling custom domain (`dj-experience-assets.adrianeyre.co.uk`, as ADR-0024 proposed) or at its github.io address: rejected. It needs a second domain, or a github.io URL baked into the app, and loading across origins. Copying the pinned version into the build costs a few hundred kB per deploy.

- **Draco instead of Meshopt**: rejected. Draco's decoder is a WebAssembly worker the app would have to host. Meshopt's decoder is a small module that ships with three.js and decodes faster, and it also handles animation and instancing data. Draco's smaller meshes matter less once Pages gzips the files.
- **Asset nodes found by convention, with no `node` in the manifest**: rejected. Naming the node keeps the manifest the one place that says what draws a control, and lets two controls share a node.
- **Hosting the transcoder on the assets site**: rejected. It must match the app's `three` version, not the asset version.
- **Always loading the newest asset version**: rejected, as ADR-0024 says. An asset release could break a deployed app.
