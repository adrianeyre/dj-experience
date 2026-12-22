# Drops detected in analysis, as editable markers

Drops drive scoring ("well-timed Drops"), strobes and the headline crowd reaction, so the game needs to know where they are. The analysis Worker marks a Drop wherever low-frequency energy jumps sharply after a quieter section, snapped to a phrase boundary on the Beat Grid (every 16 or 32 beats). Drop markers are cached with the Track's analysis and the player can add, move or delete them. A Drop lands when the Lead Deck's playhead crosses a marker. Because Drops are pre-computed, lighting and the game simulation can anticipate them deterministically, just as they use the Beat Grid (ADR-0013, ADR-0015).

## Considered Options

- **Only the player marks Drops**: rejected, because new players would get no Drop moments until they learned to mark them.
- **Live energy-jump detection on the master output**: rejected because it's noisy and reacts after the fact, so lights would fire late, and it can't be replayed deterministically.
