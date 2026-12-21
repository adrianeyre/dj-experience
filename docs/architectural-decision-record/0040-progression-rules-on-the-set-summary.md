# Progression as pure rules on the Set Summary, saved as one record per part

XP, Unlocks, Reputation and Achievements (PRD §8.2) are pure functions in `packages/game` that run when a Set ends, on its Set Summary and the player's saved progress (`recordSet`). They aren't part of the simulation's tick, because they depend on the player's history, not just the Set's seed and input. The one exception is Achievements that can unlock mid-Set ("First scratch", "Full house"): an Achievement tracker reads each snapshot's game events in the app and unlocks them as they happen. The simulation stays the source of what happened. It gained two events for this, `Scratched` and `TransitionEnded.eqBlend`, read from optional input fields so older recordings still replay.

- **XP** is `xpForScore` (ADR-0038) of a Set's Score, added at the end of the Set. Free Play earns none and changes nothing else either.
- **Unlocks** are a data table of Deck Models, Mixer Models, Venues and Cosmetics, each with a total-XP threshold. The ids of everything unlocked are saved, so raising a threshold later never takes an Unlock away. Gear and Venues that aren't built yet are listed, so the ladder is in place when they arrive.
- **Reputation** is 0 to 100 per Venue. Each Venue's configuration weights a fixed list of priorities (ADR-0036): a lively crowd, clean Transitions, long Combos, landed Drops, no Trainwrecks, no Dead Air, its favoured Genres (the share of Lead Deck time on one, PRD §6.6) and meeting Requests. At the end of a Set each priority is rated 0 to 1 from the Set Summary, the weighted average moves Reputation by up to ±10, and the move is scaled down for a Set shorter than 10 minutes. Genre fit and Requests are left out of the average when they didn't come up, so a Set of Tracks with no Genre isn't marked down for it (ADR-0021).
- **Achievements** are data: an id, a name, a description and one condition, which is a game event (with matching fields and a count), a Crowd Energy or Combo range during a Set, the finished Set's numbers, or career numbers. In-Set conditions count in every Mode. Set and career conditions count only when the Set earns progress.

Progress is saved through the repository (ADR-0020, ADR-0037) in a new `progress` collection, one record per part (`xp`, `setsPlayed`, `unlocks`, `reputation`, `achievements`), each with `schemaVersion` 1. Adding the collection raised the IndexedDB version to 2, and the upgrade creates the missing store without touching settings. Saved values are read through `parseProgress`, which keeps whatever is sound in a corrupt record.

## Consequences

- Tuning XP thresholds, Achievements or a Venue's priorities is a data change covered by Vitest. Nothing about them has to replay.
- A Set's Achievements depend on what the player had already unlocked, so two players replaying the same recording can unlock different ones. The Score and Crowd Energy still replay exactly (ADR-0038).
- Export and import of progress (#91) can write and read the same five records.
- Achievement events are counted per Set. Career-wide counters ("land 100 Drops") would need a new saved record.

## Considered Options

- **Progression inside the simulation**: rejected. It would need the player's history as input to every replay, and a Daily Challenge seed would no longer give the same Set to everyone.
- **One progress record**: rejected, because ADR-0037 saves one record per value so a change writes only what changed. An Achievement unlocking mid-Set rewrites only `achievements`.
- **Deriving Unlocks from XP alone, without saving them**: rejected, because raising a threshold would take Unlocks away from players who already had them.
- **Achievement conditions as code (a function per Achievement)**: rejected. Data can be validated, listed on the start screen and later loaded from elsewhere, and the condition types cover the launch set.
