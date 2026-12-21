# Score inside the simulation, and Difficulty as sets of game parameters

The Score is worked out inside the deterministic simulation (ADR-0014), tick by tick, from the same input as Crowd Energy. Every number it uses (points per second of beat matching, per clean Transition, per smooth EQ blend and per landed Drop; the combo step and cap; the Crowd Energy boost) is in `GameParams.score`. An award is multiplied by the combo multiplier (1 + 0.5 per consecutive clean Transition, up to 4×) and by the Crowd Energy multiplier (1× at 0, 2× at 100), so a full room scores faster (PRD §8.2). A Trainwreck resets the combo, and so does a Transition with a Clash in it, because the clean Transitions either side of it aren't consecutive.

A smooth EQ blend is a clean Transition in which either Channel's EQ was cut (a band at or below -0.5) and neither Channel's Audible Gain moved faster than 2 per second. The simulation reads each Channel's EQ knobs for this, as an optional field of its input, so older recordings still replay.

Difficulty is three named sets of game parameters, not a separate rule path: Forgiving (the simulation's defaults), Normal and Tough crowd. Each sets the Clash tolerance (35, 25, 15 ms), the Trainwreck grace period (3, 2, 1 s), a multiplier on every fall in Crowd Energy (1×, 1.5×, 2×) and the Request window (120, 90, 60 s). The player picks it before a Set, it's saved with the other settings, and a Set keeps the Difficulty it started with.

## Consequences

- A recorded Set replays to exactly the same Score, so Score rules are tested by replaying event streams. The recording carries its parameters, Difficulty included.
- Tuning the Score or a Difficulty is a data change in `params.ts` or `difficulty.ts`, covered by the scenario tests.
- Requests (#73) read `requests.windowSeconds`, so each Difficulty already has a Request window before Requests exist. They add to the Score through the same `award` path.
- XP is earned from the Score at the end of a Set, at one XP per ten points (`xpForScore`). XP thresholds, unlocks and saving progress come with #75.

## Considered Options

- **Score worked out in the app from game events**: rejected, because it wouldn't replay, and the Daily Challenge needs the same Score from the same seed and input on every device.
- **Difficulty as extra rules in the simulation** (for example "if tough, then…"): rejected. Parameters keep one code path, and the forgiving default stays the tested baseline.
- **Changing Difficulty during a Set**: rejected, because a Set's Score would mix rules and couldn't be compared or replayed.
