# Keyboard shortcuts and MIDI work the gear's controls through Input Actions

Phase 7 adds keyboard shortcuts (#116, PRD §3.5) and Web MIDI controllers (#115, PRD §3.7), and the epic (#109) asks that the game be playable by keyboard alone. ADR-0010 says every input source sends the one engine command API. That still leaves a choice: should a shortcut or a MIDI mapping send engine commands itself, or work the control on the gear that the player would otherwise click?

**They work the gear's controls.** An **Input Action** (`apps/web/src/app/input/actions.ts`) names a job, such as "play or pause a Deck", "the Deck's Channel fader" or "the crossfader", and the behaviours (ADR-0011) whose controls do that job. At the moment of input it finds that control on the Deck Model or Mixer Model in the Booth and calls the control's behaviour with the control's own parameters. So a shortcut does exactly what clicking the 3D control does, and sends the same engine commands:

- Play on a turntable is its start/stop button, so the motor ramps up with that Deck Model's start-up time, as with the mouse.
- A knob or fader moves within the control's own range, by a fraction of its travel, and resets to the control's default (the crossfader's centre).
- A 4-band EQ has no mid band, so the mid keys try the next Input Action they list, the high-mid.
- **A shortcut or mapping for a control the gear doesn't have does nothing**, and the keyboard says so in the HUD. A turntable has no Sync, so the Sync key does nothing on one, as on the real gear. Sending `deck.sync` directly would have worked, because the engine knows no "sync" capability, but it would let the keyboard do what the gear in the Booth can't.

Pitch Bend is the one exception. It's what the jog's edge does when held at a steady speed, and no control on the gear is a Pitch Bend button, so its keys and a mapped pitch wheel send `deck.pitchBend`, from -1 to 1 (±4 %), straight to the engine.

**Deck Focus.** Deck shortcuts work on the Deck with Deck Focus, which 1 and 2 move and the HUD shows. That's one set of keys for both Decks rather than two half-keyboards. A held key (Cue, Pitch Bend) lets go of the Deck it went down on, even if Deck Focus has moved since.

**Keys are matched by `KeyboardEvent.code`**, the key's physical place, so the layout is the same on QWERTY, AZERTY and Dvorak. The one exception is `?`, which is also matched by the character it types. Ctrl and Cmd shortcuts are left to the browser. Shortcuts stay out of the way of focused controls: a text field keeps every key, and a focused button, slider or checkbox keeps Space, Enter and the arrows. They only work while a Set is being played, never behind the menu, the Set Summary or a modal dialog.

**MIDI mappings are saved per controller, by its name**, in the `settings` collection (ADR-0020) under `midiMappings`. Mapping logic is pure data and functions (`input/midi.ts`), tested in Vitest with recorded MIDI message streams (ADR-0025); `input/midi-access.ts` connects it to Web MIDI. Learn mode binds the next message to the waiting Input Action: a note to a button or a jog's touch, a CC to a knob or fader or a jog's turn. A jog's turn reads relative ticks in either common encoding, guessed from the first tick and changeable on the mapping screen. A jog turned without its touch-sensitive top held nudges at the edge until it has been still for 80 ms; with the top held it scratches (touch, move, release, ADR-0028). Unplugging a controller lets go of everything it held.

Asking for MIDI access can show a permission prompt, so the app asks only when the player presses "Connect a MIDI controller". After that it reconnects by itself on later visits (`midiEnabled`).

## Consequences

- A shortcut or mapping works with any gear the Booth builder offers, including gear added later as data, without new code, as long as the gear uses the shared behaviours.
- What a key does depends on the gear: the Sync key on a turntable does nothing. The shortcuts overlay says so.
- The same MIDI controller gets the same mapping whatever gear is in the Booth. A binding to a control the gear lacks does nothing until gear with that control is picked.
- Web MIDI isn't in Safari, so there the mapping screen says the browser can't use a controller. The keyboard works everywhere.

## Considered Options

- **Shortcuts that send engine commands directly**: rejected. They would duplicate every behaviour's logic (play/pause from the snapshot, a turntable's motor ramp, a Hot Cue that sets or jumps), drift from the 3D controls, and let the keyboard do what the gear can't.
- **Two halves of the keyboard, one per Deck**: rejected. Twice the keys to learn and no room left for the Mixer; Deck Focus with 1 and 2 is shorter.
- **Matching shortcuts by `KeyboardEvent.key`**: rejected. Keys would move, or stop working, on other layouts.
- **One global MIDI mapping**: rejected. A player with two controllers, or one at home and one elsewhere, would have to map again each time.
- **Asking for MIDI access on first launch**: rejected. A permission prompt before the player has asked for MIDI is confusing, and most players don't own a controller.
