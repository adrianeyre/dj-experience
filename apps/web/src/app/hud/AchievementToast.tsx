import type { Achievement } from '@dj-experience/game';
import { useEffect, useState } from 'react';
import { game, useSetState } from '../game.ts';

/** How long each Achievement's notification stays up. */
export const ACHIEVEMENT_TOAST_MS = 5000;

/**
 * The notification when an Achievement unlocks during a Set (#77). Several at
 * once show one after another. It's a polite live region, so a screen reader
 * announces each without interrupting. When the Set ends, the Set Summary
 * lists every Achievement from the Set, including those its end unlocked, so
 * notifications still waiting are cleared rather than covering it.
 */
export function AchievementToast() {
  const [queue, setQueue] = useState<readonly Achievement[]>([]);
  const { phase } = useSetState();
  const playing = phase === 'playing';
  const current = playing ? queue[0] : undefined;

  useEffect(() => game.onAchievement((achievement) => setQueue((waiting) => [...waiting, achievement])), []);
  // A Set ending clears whatever is still waiting: the Set Summary lists it all.
  useEffect(
    () =>
      game.subscribeSet(() => {
        if (game.getSet().phase !== 'playing') setQueue([]);
      }),
    [],
  );

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => setQueue((waiting) => waiting.slice(1)), ACHIEVEMENT_TOAST_MS);
    return () => clearTimeout(timer);
  }, [current]);

  return (
    <div className="achievement-toast-region" role="status" aria-live="polite">
      {current && (
        <div key={current.id} className="achievement-toast" data-achievement={current.id}>
          <span className="achievement-toast-label">Achievement unlocked</span>
          <strong className="achievement-toast-name">{current.name}</strong>
          <span className="achievement-toast-description">{current.description}</span>
        </div>
      )}
    </div>
  );
}
