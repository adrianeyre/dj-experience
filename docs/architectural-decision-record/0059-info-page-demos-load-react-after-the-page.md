# The info page's demos are Stageshow stages that load React after the page

The info page was overhauled to show the game working instead of describing it: a hero where two Decks are beat matched and mixed and Crowd Energy climbs, and feature tiles for the Library, the keyboard shortcuts and the recorder. They are built with Stageshow (https://github.com/benjitaylor/skills, MIT), a skill and React kit for faux product UI: real-looking screens, simplified, framed and animated. ADR-0006 keeps React off the info page so it stays fast, and the Lighthouse check holds it to that, so the demos needed a way in that didn't cost the page its first load.

**Decision:**

- **The page loads first exactly as before**, as static HTML and CSS with a small script. Its first load is still checked against a forbidden list that includes React, and its budget goes from 20 kB to 24 kB: the extra is Vite's preload helper (about 4 kB), which the lazy import below needs.
- **The demos come later, as one chunk.** After the window's `load` event, once a demo slot is within 600 px of the viewport and the browser is idle, `main.ts` imports `demos/mount.tsx`, which mounts each demo into the `[data-demo]` slot the HTML reserves for it. The build checks that chunk and what it imports separately: React is allowed there; Three.js, React Three Fiber, the audio engine, the game and any app code are not. It has its own budget of 300 kB uncompressed (about 80 kB gzipped).
- **The slots reserve each stage's size**, by aspect ratio and, for the hero's phone design, a fixed height, so nothing shifts when a stage arrives.
- **The demos are illustrations.** Each slot is `inert` and `aria-hidden`, so nothing drawn in it takes focus or is read out, and what each one shows is said in the page's own text beside it. They play once as they come into view and hold their result. Under reduced motion each shows its finished still. The hero has a real Replay button in the page, hidden until there's something to replay and under reduced motion. Nothing flashes.
- **Stageshow's kit is vendored**, in `apps/web/src/info/stageshow/kit/` from upstream commit `299140f`, with its MIT licence beside it. Its brand logo artwork, which carries other licences and isn't used, is left out. It is patched only to typecheck under this repo's stricter settings (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Oxlint skips it as third-party code; TypeScript still checks it. It needs `lucide-react` (ISC, ADR-0001) for its `Icon`. The demos import its parts one file at a time (`demos/kit.ts`), so only the CSS they use is bundled.
- **The demos wear the game's look**: its colours, from `app.css`, mapped onto the kit's tokens (`demos/look.css`), its real strings (Track picker columns, Crowd Energy moods, shortcut names) and its Bundled Tracks.

## Consequences

- With scripts off, or if the chunk fails to load, the demo slots fold away and the page reads as it did.
- The first page load is unchanged in kind (no React, no 3D, no audio). React is downloaded on the info page now, after load; it is the same React the app uses, so a visitor going on to the app may find it cached.
- Updating Stageshow means copying the kit again and re-applying the type fixes.
- Demos that measure and animate run their own work only while on screen (the stage pauses offscreen, and the waveforms stop their animation frames).

## Considered Options

- **Render the stages to static HTML at build time**: rejected. The posters alone would show, with no motion, and the kit measures the live page to place its cursor and overlays.
- **Screen recordings (video or animated images) of the demos**: rejected. They are heavy, blurry at any size but one, can't follow the page's light and dark themes or reduced motion, and the words in them can't be read by assistive technology or search.
- **Load React with the page**: rejected. It would break ADR-0006's guarantee for what the page needs before anything shows.
