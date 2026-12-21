# Accessibility Statement

_Last reviewed: 18 December 2026_

## Conformance status

The DJ Experience website is built to meet the **Web Content Accessibility Guidelines (WCAG) 2.2 at Level AA**.

## What we have done

- **Keyboard access**: every link, button, menu, setting and dialog works with a keyboard alone, with a clear focus outline that is never hidden behind the footer or other content. A "Skip to content" link starts the home page.
- **Playing without a mouse**: the gear can be played with the keyboard (press ? in the Booth for the shortcuts) or a MIDI controller, as well as with a mouse, touch or a VR controller.
- **Screen readers**: pages use headings and labelled landmarks, every control has a name, and Crowd Energy, Requests, challenges and Achievements are announced.
- **Colour and contrast**: text has at least 4.5:1 contrast with its background, and controls, icons and focus outlines at least 3:1, in both the dark and light themes. Nothing is shown by colour alone.
- **Photosensitivity**: reduced-flash mode caps every light at 3 flashes per second until you have read the warning, and strobes can be switched off in Settings.
- **Motion**: animations on the website are switched off when your device asks for less motion.
- **Zoom and reflow**: the website reflows on narrow screens and when zoomed to 400%, and text spacing can be changed without losing content.
- **Target sizes**: buttons and links are at least 24 by 24 pixels, and most are 44 by 44, apart from links inside sentences.
- **Checked automatically**: the home page and the app's menus are checked with the axe-core accessibility engine against WCAG 2.2 A and AA, and keyboard use is checked in Chromium, Firefox and WebKit.

## Known limitations

- The Booth is a 3D scene. It is described in words, but mixing by ear and eye is the heart of the game, so some of it can't be fully experienced without sight or hearing.
- The 3D Booth needs WebGL. VR needs a headset whose browser supports WebXR, and its accessibility depends on that headset.
- On a phone the gear is too small to play comfortably.

## Feedback

If something on DJ Experience is hard to use, please [open an issue on GitHub](https://github.com/adrianeyre/dj-experience/issues). Tell us the page, what you were trying to do and the browser or assistive technology you use.
