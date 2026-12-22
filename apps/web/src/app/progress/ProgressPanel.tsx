import { nextUnlock, UNLOCK_KIND_LABELS, UNLOCKS, type Unlock } from '@dj-experience/game';
import { formatPoints } from '../format.ts';
import { useProgress } from './progress.ts';

/** How far XP has come from the last unlock towards the next, from 0 to 1. */
function towardsNext(xp: number, next: Unlock): number {
  const previous = Math.max(0, ...UNLOCKS.filter((unlock) => unlock.xp <= xp).map((unlock) => unlock.xp));
  return next.xp > previous ? (xp - previous) / (next.xp - previous) : 1;
}

/**
 * The player's progress at the top of the "Set up your night" page (#68): XP
 * and what it unlocks next, kept to one line. Achievements have their own
 * page, `#/achievements`; each Venue's Reputation shows where the Venue is
 * picked. Progress is saved in this browser only, and the Settings page
 * (`#/settings`) says so, beside Progress export and import (#91).
 */
export function ProgressPanel() {
  const progress = useProgress();
  const next = nextUnlock(progress.xp);

  return (
    <section className="career" aria-label="Progress">
      <p className="career-xp">
        <span className="career-label">XP</span> <strong data-testid="career-xp">{formatPoints(progress.xp)}</strong>
      </p>
      {next ? (
        <div className="career-next">
          <meter className="career-xp-meter" min={0} max={1} value={towardsNext(progress.xp, next)} aria-label="XP towards the next unlock" />
          <p className="muted">
            Next: {next.name} ({UNLOCK_KIND_LABELS[next.kind]}) at {formatPoints(next.xp)} XP
          </p>
        </div>
      ) : (
        <p className="muted career-next">Everything is unlocked.</p>
      )}
    </section>
  );
}
