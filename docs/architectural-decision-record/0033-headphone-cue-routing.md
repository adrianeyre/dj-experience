# Headphone cue routing: pre-fader cue, master until something is cued

This adds the detail behind ADR-0012. Each Channel's cue button sends the Channel to the cue bus. The send is taken after trim, EQ and filter, and before the channel fader and crossfader, as on club mixers, so a Track can be cued with its fader closed. The one output is the headphone mix:

- **Nothing cued:** the master, untouched, whatever the Cue Mix and Split Cue say.
- **Something cued:** the Cue Mix knob blends cue and master in stereo, with constant power, from -1 (cue only) through 0 (an even blend) to 1 (master only).
- **Split Cue:** cue summed to mono in the left ear, master summed to mono in the right, whatever the Cue Mix says.

The headphone mix is built after the master limiter and ceiling, from the finished master and the cue bus, through a small matrix of gains. Nothing on the cue path feeds back into the master. Cueing therefore never changes what the room hears, the master meter, recordings or Audible Gain (ADR-0030), and the game can't tell what the player is cueing. The headphone mix has its own ceiling, because two cued Channels can be louder than full scale.

## Consequences

- With nothing cued, the Cue Mix knob does nothing. This matches club mixers, and it means a player who never touches cue hears the master at full level.
- `MixerSnapshot` gains a `cue` flag per Channel and `headphones: { cueMix, splitCue }`. The backend's `headphonesOutput()` is what reaches the speakers, while `mixerOutput()` stays the master bus.

## Considered Options

- **Post-fader cue**: rejected, because pre-listening to the next Track with its fader closed is the point of cueing (PRD §4.5).
- **Cue Mix always applied, even with nothing cued**: rejected because the master would get quieter as soon as the knob moved, with nothing in the cue bus to replace it.
