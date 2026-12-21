# Clash and Trainwreck detected from engine state

Clashes and Trainwrecks are calculated from engine state, not by analysing the output audio. The inputs are each Deck's Beat Grid, its effective playback rate and position, and its audible gain on the master (channel fader × crossfader × EQ). A Transition is any period when both Decks are audible on the master. Beat drift beyond a small tolerance during a Transition is a Clash, and a Clash that lasts past the grace period (set by the difficulty) is a Trainwreck. Only master-audible drift counts, so beat-matching in the headphones is never punished. This approach is cheap, deterministic and unit-testable.

## Consequences

- A wrong Beat Grid produces false Clashes. Tap-tempo and grid corrections therefore feed straight into detection, and those correction tools are core, not polish.

## Considered Options

- **Onset or phase correlation on the mixed output**: rejected as expensive, noisy and hard to test.
