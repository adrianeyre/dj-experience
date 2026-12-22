# Rehearsal notes

The info page's Stageshow demos (ADR-0059), and how they were checked before they shipped, as the skill's `references/verify.md` asks.

## Starting points

| Demo | Gold copied | What changed |
|---|---|---|
| `HeroMix` | `dark-hero`, framed as the wide hero (`linear`) | The game's Decks: two scrolling waveforms with Beat Grids under one playhead, a tempo fader, the crossfader and the pads; Crowd Energy as a satellite on the window's left edge (in the window's foot on a phone) |
| `LibraryTile` | `upload` | The Track picker's Your Library table; no drag, since the story is what the browser works out, not a gesture |
| `KeysTile`, `RecordTile` | `bento` (pinned bottom bleed) | Stills of the shortcuts overlay and the recorder |

## Filmed

- The hero's whole run at 1280 and at 390, with `film.mjs --gate`: `rehearsal passed` at both widths, and `--states` at 390.
- Stills of each tile at 1280 and the whole page at 390, in dark and light, with reduced motion.
- Reduced motion: each demo shows its finished poster; the hero's Replay button is hidden.

## Lines left standing, and why

- `jump:` on the waveform strip: it wraps every 32 beats onto an identical drawing, so nothing visible moves (`data-snap` on the strip).
- `clipped:` / `uneven:` on a lane's SVG: the lane is a deliberate window onto a long strip (`data-crop`).
- `settle snap` and `handoff shift` inside the kit's `Count` and `Roll`: the kit's own digit strips, as in its gold examples.
- `near aligned` between Record and the Stop recording button's label: the button's box lines up with the title; its label sits inside the button's padding.

## Not checked

- Firefox locally (it doesn't launch on this machine); CI runs it.
- Touch on a real tablet or phone, and frame rates on a slow device. The waveforms stop their animation frames offscreen, but were only timed on a laptop.
- A separate fresh-eye review (`references/review.md`).
