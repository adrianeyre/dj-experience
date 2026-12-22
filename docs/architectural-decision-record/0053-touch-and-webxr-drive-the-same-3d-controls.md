# Touch and WebXR drive the same 3D controls; tablets yes, phones no, VR as a preview

PRD §10 left touch and WebXR as stretch goals. Two spikes tried them on the 3D Booth: touch and mobile play (#122) and the WebXR Booth (#123). Both came out of the same question: can input that isn't a mouse work the gear without a second set of controls?

**Decision:** Touch and VR controllers work the existing 3D controls, and the Booth has no separate touch or VR control scheme.

- **Touch** comes in as pointer events, as the mouse does, so a finger on a knob, fader, button, jog or tonearm already works it, with several fingers at once (R3F captures each pointer separately). The only new input is the look. A control that takes a press **claims** it (`claimPointer`). A finger whose press no control claimed drags the view (the scene follows the finger, as a photo does), and two such fingers pinch to zoom the field of view from 62° down to 24°. Mouse look on a right-drag (ADR-0031) is unchanged. With a mouse, the wheel zooms the same field of view over anything that isn't a control. A knob, fader or jog that takes the wheel claims it (`claimWheel`), so it turns the control and leaves the zoom alone.
- **VR controllers** can't send pointer events, so each control gets a ray input (`ControlInput`: press, drag, release with a ray) that the pointer handlers share. The WebXR layer casts each controller's ray at the controls, lights the one it hits as hovered, and pulls the trigger through that input. Buttons, faders, knobs and jogs have one; the tonearm doesn't yet.
- **Tablets** held sideways are a supported way to play. **Phones** are not a target: the game stays desktop-first (PRD §3.5, §10), and the info page says so. A short touch screen gets a compact layout, so the Booth fits and the HUD doesn't cover the Decks, but nothing more is done for phones.
- **WebXR** ships as a preview: "Enter VR (preview)" shows only where the browser has a headset. It stands the player at the Booth's eye position in a standing (`local-floor`) or seated (`local`) space. The HUD, menus and Track picker are HTML, so they stay on the flat screen. Bringing them into the headset is not planned.

## What the spikes measured

`pnpm --filter @dj-experience/web spike:touch` opens the Booth on emulated devices held sideways, with a Track playing on both Decks, gear drawn from the 3D assets, and Chromium's CPU slowed as Lighthouse slows it for mobile. The GPU can't be slowed. The hardware runs draw on this computer's GPU (Apple M5 Max), far faster than a phone's, so they are an upper bound. SwiftShader (the GPU drawn in software on the CPU) is slower than any phone and gives a lower bound. No real phone or headset was measured.

| Device (emulated) | Preset | 4× slower CPU, hardware GPU | 6× slower CPU, hardware GPU | 4× slower CPU, SwiftShader |
| --- | --- | ---: | ---: | ---: |
| Galaxy A55 (mid-range phone), 1040×480 @2.25 | Low | 60 / 60 | 48 / 30 | 3 / 2 |
| | Medium | 60 / 60 | 44 / 30 | 2 / 1 |
| | High | 60 / 60 | 41 / 30 | 2 / 1 |
| Galaxy Tab S9 (tablet), 1024×640 @2.5 | Low | 60 / 60 | 52 / 30 | 2 / 1 |
| | Medium | 60 / 60 | 51 / 30 | 3 / 2 |
| | High | 60 / 60 | 49 / 30 | 2 / 2 |

Average fps / 5th-percentile fps. The CPU's share of a frame (the engine's UI, the crowd and React Three Fiber) fits a mid-range phone at 60 fps on every preset. Whether the phone's GPU keeps up is the open question. On Low it draws at a pixel ratio of 1, about half a megapixel, much less than the desktop target.

Controls on screen at Medium, in CSS pixels (the smaller side), against the 44 px that Apple recommends for a finger (Material's is 48). The spike pinches all the way in (24°) for the zoomed figures. "Off" means zooming took the control off screen.

| Control | Phone | Phone, zoomed | Tablet | Tablet, zoomed |
| --- | ---: | ---: | ---: | ---: |
| Play | 16 | 45, off | 22 | 61, off |
| Hot cue | 13 | 37, off | 18 | 51, off |
| Tempo fader | 13 | 36 | 18 | 50 |
| Channel fader | 14 | 40 | 19 | 55 |
| EQ knob | 15 | 43 | 21 | 58 |
| Crossfader | 11 | 32 | 15 | 44 |
| Jog | 43–53 | 137, off | 57–65 | 186, off |

(The jog's box changes as the record turns.) At the starting look, everything but the jog is under half the guideline on both. Zoomed in, a tablet's controls meet it and a phone's still fall short. Either way, the zoomed view holds the Mixer or one Deck, so the player pans between them. That is why tablets are supported and phones are not.

The browser tests play with real touch input in Chromium, through the DevTools protocol: one finger looks, two pinch, a finger moves a fader without turning the view, two fingers move both channel faders at once, a tap plays and a held jog scratches. The WebXR tests run the Booth in an emulated Meta Quest 3 (IWER, MIT, a dev dependency only): Enter VR, point at play and pull the trigger to play, grab a fader with the trigger and slide it. They pass in Chromium and WebKit.

## Consequences

- A new control kind needs a ray input to work in VR, and must claim its pointer presses, or a finger on it would also turn the view.
- Touch costs nothing on desktop: the claim is a flag on the event, and the look ignores mouse pointers.
- The VR preview adds about 6 kB to the Booth's chunk. three.js's WebXR support was already in it.
- A real mid-range phone and a real headset (72–90 fps, drawn twice for stereo) still need measuring before either is promoted beyond the state recorded here. Both can be measured against the deployed site, which is HTTPS as WebXR requires, through Chrome's remote debugging (`chrome://inspect`, then Rendering › Frame rendering stats). Android Chrome and the Meta Quest browser both support it. The dev build's FPS overlay needs F8, which neither has.
- Shift-click to clear a hot cue, double-click to reset and the mouse wheel have no touch or VR equivalent yet.

## Considered Options

- **A 2D touch overlay of the controls**, drawn over or instead of the 3D Booth: rejected. It is a second UI to keep in step with every Gear Manifest (ADR-0011), and it gives up the first-person Booth that is the point of the game.
- **Leaving touch out** (the spike's fallback): rejected, as it already worked once the look and a compact layout were added.
- **@react-three/xr** for WebXR: rejected for now. Its pointer events would reach the existing handlers without ray inputs, but it brings zustand, tunnel-rat and its own pointer-event system, and its licence field ("SEE LICENSE IN LICENSE") isn't an SPDX licence, so the licence check stops it for a human look (ADR-0001). three.js's own WebXRManager, which R3F already drives, was enough.
- **Leaving WebXR out** (that spike's fallback): rejected while it costs a few kilobytes and stays behind feature detection. If the preview causes support trouble, removing it is a small change.
