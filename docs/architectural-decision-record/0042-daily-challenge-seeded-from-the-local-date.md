# The Daily Challenge is seeded from the player's local date, with its best Scores saved locally

The Daily Challenge (PRD §8.1, #90) gives every player the same challenge on the same date, using only the bundled Tracks (ADR-0022). The rules are pure functions in `packages/game` (`daily.ts`):

- **The date** is the player's own calendar date, written as `YYYY-MM-DD`, so the Daily Challenge changes at their midnight. Two players on the same date get the same one, wherever they are.
- **The seed** is a 32-bit FNV-1a hash of `daily-challenge:YYYY-MM-DD`. It's the same in every browser, and it's also the Set's simulation seed (ADR-0014), so the crowd's random draws (Requests, voices) are the same for everyone.
- **The Tracks**: the bundled Tracks are sorted by id, then the seeded generator (`nextRandom`, mulberry32) draws the first Track, then a second from the Tracks within 8% of its tempo, so the pair can be beat matched with the pitch fader. When no Track is that close, it draws from the closest. The first Track loads on the left Deck and the second on the right when the Set starts.
- **The challenge**: the generator then draws one of `DAILY_CHALLENGES`, which use Challenge Mode's goal and failure types (ADR-0041) but are sized for two Tracks of about two minutes each. Its id becomes `daily-YYYY-MM-DD`.
- **The rest of the Set** is fixed too: it's always in the Club, on the Normal Difficulty. The player keeps their own Deck Models and Mixer Model, which don't change the Score. The Set earns XP, Reputation and Achievements like any Set that earns progress.
- **Best Scores** are saved per date in a new progress record, `dailyBests` (a map from date to the best Score), through the repository (ADR-0037), with `schemaVersion` 1. Only the higher Score for a date is kept. Nothing is sent anywhere, and there's no global ranking (PRD §12.7).

## Consequences

- Adding, removing or renaming a bundled Track, or changing `DAILY_CHALLENGES`, changes the Daily Challenge for every date, past ones included. Saved best Scores stay, but a past date may now have a different challenge. That's acceptable while best Scores are local only.
- Changing the hash, the generator or the order of draws has the same effect, so Vitest pins the seed of one date.
- Players in different time zones play different dates' Daily Challenges at the same moment. Each date is still the same for everyone who plays it.
- The menu and the Set work out the Daily Challenge from the bundled Tracks' manifest, so the Daily Challenge's code loads lazily with it, keeping both out of the app page's first load (#49).

## Considered Options

- **The UTC date**: rejected. The Daily Challenge would change in the middle of the day for many players, and "today" on the menu wouldn't match their calendar.
- **Any two bundled Tracks**: rejected. A pair such as 92 and 174 BPM can't be beat matched, so the challenge's Transitions would be impossible.
- **Challenge Mode's challenges as they are**: rejected. Several need three Tracks or 20 minutes of music, and the Daily Challenge has two Tracks of about two minutes.
- **The player's own Venue and Difficulty**: rejected. They change Crowd Energy and the Score, so players wouldn't really get the same challenge.
- **Best Scores in a separate collection**: rejected. A progress record keeps them with the rest of the player's progress, so progress export and import (#91) carries them too.
