# First-person look on a right-button drag, not pointer lock

In the 3D Booth the player looks around by holding the right (or middle) mouse button and moving the mouse. The left button always works the gear: it hovers, grabs and drags knobs, faders, buttons and the jog under the cursor. How fast the view turns is a camera sensitivity setting (PRD §10). The view turns up to 110° either way from the Mixer and from 75° down to 55° up, so the player can't lose the Booth. The look lives in a ref and is applied in the frame loop, so looking around never re-renders React (ADR-0005).

## Consequences

- The cursor stays free, so every control is reached by pointing at it, as with a real mixer. Grab-to-scratch and nudge-to-bend on the jog depend on where the cursor lands (PRD §3.5).
- The context menu is suppressed over the Booth.
- A trackpad needs a two-finger click-drag to look. That is clumsier than pointer lock, but DJing is desktop-first with a mouse (PRD §3.5).

## Considered Options

- **Pointer lock with a crosshair, like a shooter**: rejected. Every control would need aiming at with the screen centre, and fast moves like cutting the crossfader or catching a hot cue would be much slower than pointing.
- **Edge-of-screen panning**: rejected because it moves the view whenever the player reaches for a control near the edge.
