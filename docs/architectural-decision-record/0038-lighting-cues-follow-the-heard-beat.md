# Lighting Cues fire on the frame nearest to when the beat is heard, from the Deck the lights follow

The lighting scheduler takes timing only from a Beat Grid and the engine clock (ADR-0015). Each frame it takes the Playhead position the engine estimates for the snapshot's audio-clock time, looks ahead by the last frame's length (when the frame reaches the screen) and works back by the base and output latency (what the player hears at that moment). It fires every Lighting Cue due up to half a frame ahead, so each lands on the frame nearest to it, and stamps each one with the exact audio-clock time it's heard. Effects run from that time, not from the frame that noticed the cue. Nothing accumulates between frames, so cues can't drift over a Track; Vitest checks they stay within 20 ms of the sound over every bundled Track.

The lights follow the Lead Deck. When there isn't one because the two Channels are level on the master (both faders up and the crossfader in the middle, the starting position), they follow the loudest Deck that is playing with a Beat Grid, and stay with it while the Decks are level. A seek, Hot Cue, Loop, scratch or Beat Grid correction makes the scheduler start again from the new position instead of firing every cue it skipped.

## Consequences

- With the crossfader in the middle and one Track playing, the lights still follow it, but the game doesn't count its Drops as landed (ADR-0027), because there's no Lead Deck. So the strobes can fire on a Drop the crowd doesn't react to. Moving the crossfader or a fader off level gives a Lead Deck and the two agree again.
- The look-ahead uses the last frame's length, so a frame that takes much longer than the one before it lands its cues late by the difference. At a steady frame rate the error is at most half a frame.
- Output latency comes from the browser (`AudioContext.outputLatency`). Where a browser reports it wrongly (some Bluetooth headphones), the lights are off by that error. The Beat Grid shift buttons don't correct it, because they move the grid for the Deck screens too.

## Considered Options

- **Following only the Lead Deck**: rejected, because the starting position has no Lead Deck, so the first Track a player starts wouldn't drive the lights.
- **Driving effects from game ticks**: rejected. The game runs at 20 Hz (ADR-0014), and 50 ms steps are visibly off the beat.
- **Firing a cue on the first frame after it**: rejected. It's up to a whole frame late, which breaks the 20 ms bound below 50 fps.
