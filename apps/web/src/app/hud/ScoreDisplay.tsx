import { formatMultiplier, formatPoints } from '../format.ts';
import { game, useGameSnapshot, useSetState } from '../game.ts';

/**
 * The Score in the HUD (PRD §8.2, §10): points so far, the combo of
 * consecutive clean Transitions and the multiplier an award gets right now,
 * with the button that ends the Set. Free Play has no Score (PRD §8.1), so it
 * shows just the Mode and the button.
 */
export function ScoreDisplay() {
  const snapshot = useGameSnapshot();
  const { phase } = useSetState();
  if (!snapshot || phase !== 'playing') return null;
  const end = (
    <button type="button" className="score-hud-end" onClick={() => game.endSet()}>
      End the Set
    </button>
  );
  if (snapshot.mode === 'freePlay') {
    return (
      <section className="score-hud" aria-label="Free Play">
        <div className="score-hud-heading">
          <span className="score-hud-label">Free Play</span>
        </div>
        <p className="score-hud-note">No Score, XP or Reputation. The crowd still reacts.</p>
        {end}
      </section>
    );
  }
  const { points, combo, multiplier } = snapshot.score;
  return (
    <section className="score-hud" aria-label="Score" data-combo={combo}>
      <div className="score-hud-heading">
        <span className="score-hud-label">Score</span>
        <span className="score-hud-value" data-testid="score-value">
          {formatPoints(points)}
        </span>
      </div>
      <div className="score-hud-footer">
        <span className="score-hud-combo">{combo > 0 ? `Combo ${combo}` : 'No combo'}</span>
        <span className="score-hud-multiplier" title="Combo multiplier × Crowd Energy multiplier">
          {formatMultiplier(multiplier)}
        </span>
      </div>
      {end}
    </section>
  );
}
