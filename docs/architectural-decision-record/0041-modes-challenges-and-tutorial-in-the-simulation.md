# Modes and challenges run in the simulation, and the Tutorial checks engine and game state

The player picks a Mode before every Set (PRD §8.1, #79): Career, Challenge, Free Play or the Tutorial. The Daily Challenge comes with Phase 5. The Mode, and in Challenge Mode the challenge, are options of the deterministic simulation (ADR-0014). They are saved in its recording, so a replay gives the same Set.

- **Free Play** keeps Crowd Energy, Drops, Clashes and Transitions, so the crowd and the lights react the same. The simulation awards no Score and keeps no Combo (`scoresSet`), and the Set earns no XP and changes no Reputation (`earnsProgress`, ADR-0040). Every built Deck Model, Mixer Model and Venue can be picked (`unlocksEverything`).
- **Set challenges** (#80) are data in `packages/game` (`CHALLENGES`): one goal and a list of failure conditions each. The goal types are holding Crowd Energy, clean Transitions, Requests met, Drops landed, a Combo and a Score. The failure types are a Trainwreck, a Clash, Dead Air, missed Requests, a time limit and Crowd Energy falling below a floor. The simulation advances the challenge every tick from its own snapshot and events, checking the goal before the failures. It reports `ChallengeCompleted` or `ChallengeFailed` once, and then the result is frozen. The HUD shows the snapshot's progress, so what the player sees is what the replay gives. The Set goes on after a challenge ends, and the Set Summary shows the result.
- **The Tutorial** (#82) is a list of steps in `packages/game`. Each step has an instruction and a check that reads the engine snapshot and the game snapshot, never the UI. Examples: a Track is loaded and playing, the second Deck is cued in the headphones, the tempos are within 0.15 BPM, the beats are within 20 ms (held for 1.5 seconds), and a clean Transition happened with an EQ cut and the crossfader across. A step moves on only when its check has held for its hold time. The web app sets up the Booth through the command API (ADR-0010) and uses two bundled Tracks (ADR-0035) with different tempos, so matching tempo is a real step. "Show me" sends the commands that complete a step, so a stuck player, or a Playwright test, can move on. A Tutorial Set always uses the default Booth, the Club and the Forgiving Difficulty.
- **The Booth builder** (#81) saves the player's picks (Mode, challenge, a Deck Model per Deck, a Mixer Model and a Venue) in the web app's setup store. It checks them against the saved Progress and the `UNLOCKS` table. A pick that's locked when the player leaves Free Play goes back to the default. The 3D Booth is rebuilt from the chosen Gear Manifests (ADR-0011). Venues that aren't built yet show on the Career's Venue ladder as coming soon, with the XP they will need.

## Consequences

- Adding a challenge or changing its numbers is a data change covered by Vitest, with recorded event streams. A new goal or failure type is a small change to one pure function.
- A recording from before this change has no Mode or challenge. It replays as a Career Set with no challenge, which is what it was.
- The Tutorial's checks are engine-side, so they can't be fooled by clicking through. A Playwright test can drive the whole Tutorial with engine commands.
- Gear that isn't built can't be picked. The silver placeholder Deck and Mixer Models exist so that unlocking gear can be seen and tested before real models arrive.

## Considered Options

- **Challenges evaluated in the app from the Set Summary**: rejected. Progress couldn't be shown during the Set from the same rules, and time-limited goals and failures would need their own timing.
- **Free Play as a Career Set with XP thrown away**: rejected, because the HUD would still show a Score, and Achievements and Reputation would need special cases at every call site.
- **Tutorial steps advanced by the player pressing "Next"**: rejected. The issue asks that each step checks engine and game state before moving on, and a "Next" button lets the player skip without learning anything.
- **Separate Tutorial Tracks bundled outside the Track picker**: rejected. Two of the bundled Tracks (ADR-0035) already have the tempos the Tutorial needs.
