# The Venue's room effect sits after the master, before the speakers, and never on the cue

Each Venue has a room effect (reverb) and its own sounds (crowd and ambience) (PRD §4.6). The engine puts them between the finished master and the speakers:

- **The master as the room hears it.** The finished master (after the limiter and ceiling) goes through the room effect, a dry path plus a convolution reverb, before it reaches the headphone matrix (ADR-0033). With nothing cued, the player hears the master in the room.
- **The cue stays dry.** The cue bus joins at the headphone matrix, after the room effect, so pre-listening is never coloured by the room. With Cue Mix fully to cue, the player hears no room at all from the master.
- **The master bus stays dry.** `mixerOutput()`, which the meters, recordings and Audible Gain read, is taken before the room effect. Changing Venue never changes what the game measures or what a recording sounds like.
- **Room sounds have their own input.** The crowd and ambience go into `roomSoundsInput()`. That runs through a second copy of the same room effect, straight to the speakers, so they are in the same room but never in the master, the cue or the headphone taps.

The Venue sets the room with `mixer.setRoom` (reverb amount, RT60 decay, pre-delay and damping). The engine builds the impulse response itself, deterministically and normalised to unit energy, so the reverb amount alone sets its level. Dry and wet gains keep a constant total power. Until a Venue sets one, the room is dry.

## Consequences

- This amends ADR-0033: with nothing cued, the headphones hear "the master in the room" rather than the master untouched. The master bus itself is still untouched.
- In Split Cue the right ear is the master in the room; the crowd and ambience reach both ears.
- Two convolvers run while a Venue is loaded. That's cheap next to the playhead worklets.

## Considered Options

- **Reverb on the whole output**: rejected, because the cue would get reverb too (#63 says it mustn't).
- **Reverb on the master bus**: rejected, because recordings, meters and Audible Gain would change with the Venue.
- **Recorded impulse responses per Venue**: deferred. They'd need licensing (ADR-0001) and hosting in the assets repo (ADR-0024). The configuration's four numbers can later be swapped for an impulse response file without changing the routing.
