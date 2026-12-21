# Random Events draw from their own seeded stream; Seasonal Venues and Cosmetics are data

Phase 7 (#110) adds three kinds of content that are easy to hard-code: surprises during a Set, Venues open only at certain times of year, and things the player wears. The PRD asks for Random Events "from the seeded simulation, so they can be reproduced" (§8.3), a New Year's Eve Venue (§7.1), and Cosmetics unlocked by progress (§8.2). We made each one data in `packages/game` that the app reads, and recorded the one non-obvious choice: where Random Events get their randomness.

## Random Events

A **Random Event** (a power cut, a drink spilled on the Mixer, a stage invader) is a definition in `RANDOM_EVENTS`: its name, what the HUD says, the button that recovers from it, a weight, whether it hits one Channel, and how much it lowers Crowd Energy when it starts, then each second until the player recovers. The Difficulty scales those falls the same way it scales the others (`randomEvents.energyScale`). The gap between events is drawn from the seed in `params.randomEvents`, counting only while music is playing. Recovering is a game command (`game.recoverRandomEvent`), so it's part of the recorded input and a replay is exact. Random Events never happen in the Tutorial.

**Random Events draw from a second generator, seeded from the Set's seed (`randomEventSeed`), not from the one that draws Requests and the crowd's voices.** If they shared one stream, every draw a Random Event made would move every later Request, so the same seed would give a different Set depending on whether a Random Event had fired. Then existing recordings and tests of Requests would change, and turning Random Events off (the Tutorial, or the `randomEvents: false` option) would change Requests too. With their own stream, the Requests a seed gives are the same with Random Events on or off (tested), and Random Events are still fully determined by the seed and the recorded input.

The simulation only says what's happening (`GameSnapshot.randomEvent`). The app draws it: a power cut silences the speakers (the master volume's output gain) and turns the lights down through the lighting output stage, so the flash limiter (ADR-0016) still covers the blackout and the lights coming back. The screen darkens over most of a second rather than at once. A spilled drink is a puddle on the Channel it hit, and a stage invader dances beside the Booth. The Decks keep playing in the engine during a power cut, so the mix is still in time when the power comes back, and no Dead Air is counted. The event's own Crowd Energy fall replaces it.

## Seasonal Venues

A **Seasonal Venue** is listed in `SEASONAL_VENUES` with a season: two `MM-DD` days, both included, which may run over the new year. `availability` returns `out-of-season`, with when it opens, for any date outside the season, whatever the Mode, even Free Play. The date is the player's own calendar, as for the Daily Challenge (ADR-0042), so it opens at local midnight. A Venue or a variant of one is gated the same way. The New Year's Eve Venue is the Club's configuration dressed for the night (ADR-0036), open from 27 December to 1 January.

## Cosmetics

A **Cosmetic** is a definition in `COSMETICS`: unlocked at an XP threshold or by an Achievement, placed on the Booth or in the Venue, in one slot (one Cosmetic per slot is worn), with a `look` the app draws. The XP ones join `UNLOCKS` from this list, so the thresholds live in one place and still show as the next unlock and on the Set Summary. Which Cosmetics the player wears is a setting, not Progress: it's a preference, like the Graphics Preset. A worn list that names a locked or unknown Cosmetic is tidied when it's read. Cosmetics are earned, so Free Play doesn't unlock them.

## Consequences

- A new Random Event that lowers Crowd Energy until the player recovers is a new entry in `RANDOM_EVENTS` plus how the app draws it. One that needs new rules (an event that ends by itself, say) needs a change to the simulation.
- Adding a draw to the Random Event stream never moves a Request, a voice or a turn-away; adding one to the main stream still does.
- A new season is a line in `SEASONAL_VENUES` and, if it's a new Venue, its configuration.
- A new Cosmetic whose look is one of the existing kinds is a new entry in `COSMETICS`. A new kind of look needs a component in the Booth.

## Considered Options

- **Random Events on the simulation's one generator:** rejected for the reason above. It would also have changed every existing seeded test of Requests.
- **Random Events decided by the app, outside the simulation:** rejected because they change Crowd Energy and the Score, so they must replay with the Set (ADR-0014).
- **Seasonal Venues gated by UTC dates:** rejected because New Year's Eve should start at the player's midnight, and the Daily Challenge already uses the local date.
- **Cosmetics worn as part of Progress:** rejected because Progress is what the player has earned (ADR-0044). What they choose to wear is a setting, and a Progress file shouldn't change how another browser looks.
