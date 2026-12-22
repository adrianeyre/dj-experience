import { useId } from 'react';
import { game, useSetState } from '../game.ts';
import { hrefFor } from '../router.ts';

/**
 * The way home from game mode. The app header is hidden while a Set plays, so
 * this link in the HUD leaves the Set (saving its XP and Achievements, without
 * the Set Summary) and goes back to the "Start the night" screen, where the
 * header is back.
 */
export function HomeButton() {
  const { phase } = useSetState();
  const hint = useId();
  if (phase !== 'playing') return null;
  return (
    <nav className="booth3d-home" aria-label="Leave the Set">
      <a href={hrefFor('/')} className="booth3d-home-link" aria-describedby={hint} onClick={() => game.leaveSet()}>
        <img src="/favicon.svg" alt="" width={18} height={18} />
        Home
      </a>
      <span id={hint} className="visually-hidden">
        Ends the Set and goes back to the home screen. Your XP is still saved.
      </span>
    </nav>
  );
}
