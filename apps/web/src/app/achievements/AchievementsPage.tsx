import { ACHIEVEMENTS, isDailyDate } from '@dj-experience/game';
import { hrefFor } from '../router.ts';
import { useProgress } from '../progress/progress.ts';
import { achievementArtUrl, achievementTier, TIER_LABELS } from './achievement-art.ts';

/** A YYYY-MM-DD date as the player reads it, such as 18 Dec 2026. */
function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(year, month - 1, day));
}

/**
 * The Achievements page (`#/achievements`), opened from the app header: every
 * Achievement as a rendered 3D medal beside its name, how to earn it and when
 * it was unlocked. Medals not yet earned show in dulled greyscale.
 */
export function AchievementsPage() {
  const progress = useProgress();
  const achieved = ACHIEVEMENTS.filter((achievement) => achievement.id in progress.achievements).length;

  return (
    <section className="achievements-page" aria-labelledby="achievements-title">
      <header className="achievements-head">
        <p className="achievements-eyebrow">Your career</p>
        <h1 id="achievements-title">Achievements</h1>
        <p className="achievements-count" data-testid="achievements-count">
          <strong>{achieved}</strong> of {ACHIEVEMENTS.length} unlocked
        </p>
        <meter className="achievements-meter" min={0} max={ACHIEVEMENTS.length} value={achieved} aria-label="Achievements unlocked" />
      </header>

      <ul className="achievements-list">
        {ACHIEVEMENTS.map((achievement) => {
          const at = progress.achievements[achievement.id];
          const unlocked = at !== undefined;
          const tier = achievementTier(achievement.id);
          return (
            <li key={achievement.id} className="achievement" data-achievement={achievement.id} data-unlocked={unlocked || undefined} data-tier={tier}>
              <img
                className="achievement-art"
                src={achievementArtUrl(achievement.id, 512)}
                srcSet={`${achievementArtUrl(achievement.id, 512)} 512w, ${achievementArtUrl(achievement.id, 1024)} 1024w`}
                sizes="(min-width: 40rem) 10rem, 7rem"
                width={512}
                height={512}
                loading="lazy"
                decoding="async"
                alt=""
              />
              <div className="achievement-info">
                <p className="achievement-meta">
                  <span className="achievement-tier">{TIER_LABELS[tier]}</span>
                  <span className="achievement-status">{unlocked ? 'Unlocked' : 'Locked'}</span>
                </p>
                <h2>{achievement.name}</h2>
                <p>{achievement.description}</p>
                {unlocked && isDailyDate(at) && <p className="achievement-date">Unlocked {formatDate(at)}</p>}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="achievements-foot muted">
        Achievements unlock as you play and are saved in this browser with the rest of your progress. <a href={hrefFor('/')}>Back to the Booth</a>
      </p>
    </section>
  );
}
