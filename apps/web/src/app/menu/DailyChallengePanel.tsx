import { DECK_IDS, type DeckId } from '@dj-experience/audio-engine';
import { dailyBestScore, dailyDate, describeFailure, describeGoal, DIFFICULTY_LABELS } from '@dj-experience/game';
import { useId, useSyncExternalStore } from 'react';
import { dailyChallengeFor, dailyTracks } from '../daily/daily.ts';
import { formatPoints } from '../format.ts';
import { useProgress } from '../progress/progress.ts';
import { DAILY_CHALLENGE_DIFFICULTY, DAILY_CHALLENGE_VENUE } from '../set-setup.ts';
import { VENUE_NAMES } from '../venue/venues.ts';

const DECK_LABELS: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

/** A YYYY-MM-DD date as the player reads it, such as "Friday 18 December 2026". */
export function formatDailyDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  // Built from parts: browsers disagree on whether a comma follows the weekday.
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`;
}

const today = () => dailyDate(new Date());
const everyMinute = (listener: () => void) => {
  const timer = setInterval(listener, 60_000);
  return () => clearInterval(timer);
};

/** Today's date in the player's calendar, as YYYY-MM-DD; it changes at their midnight while the menu is open. */
function useToday(): string {
  return useSyncExternalStore(everyMinute, today, today);
}

/**
 * Today's Daily Challenge on the menu (#90): the two bundled Tracks the date
 * picked, the challenge, and the player's best Score for today. Everyone gets
 * the same one on the same date; best Scores stay in this browser.
 */
export function DailyChallengePanel() {
  const progress = useProgress();
  const heading = useId();
  const date = useToday();
  const daily = dailyChallengeFor(date);
  const tracks = dailyTracks(daily);
  const best = dailyBestScore(progress.dailyBests, date);
  const { challenge } = daily;
  return (
    <section className="daily-challenge" aria-labelledby={heading} data-date={date}>
      <h3 id={heading}>Today’s Daily Challenge</h3>
      <p className="muted">{formatDailyDate(date)}: the same for everyone today.</p>
      <p className="daily-challenge-name">
        <strong>{challenge.name}</strong>: {describeGoal(challenge.goal)}. Fails on: {challenge.failures.map((failure) => describeFailure(failure).toLowerCase()).join(', ')}.
      </p>
      <ul className="daily-challenge-tracks" aria-label="Today’s Tracks">
        {DECK_IDS.map((deck, index) => {
          const track = tracks[index]!;
          return (
            <li key={deck} data-deck={deck}>
              <span className="muted">{DECK_LABELS[deck]}:</span> “{track.title}” <span className="muted">· {track.genre} · {track.bpm} BPM</span>
            </li>
          );
        })}
      </ul>
      <p className="muted">
        Both Tracks load onto the Decks when the Set starts. Played in {VENUE_NAMES[DAILY_CHALLENGE_VENUE]} on {DIFFICULTY_LABELS[DAILY_CHALLENGE_DIFFICULTY]}, with your own Booth.
      </p>
      <p className="daily-challenge-best" data-testid="daily-best">
        {best === null ? 'You haven’t played today’s Daily Challenge yet.' : <>Your best Score today: <strong>{formatPoints(best)}</strong></>}
      </p>
      <p className="muted">Best Scores are kept in this browser only. There’s no global ranking.</p>
    </section>
  );
}
