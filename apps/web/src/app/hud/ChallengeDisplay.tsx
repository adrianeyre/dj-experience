import { describeFailure, describeGoal, describeProgress, formatChallengeTime, MODE_LABELS } from '@dj-experience/game';
import { useGameSnapshot, useSetState } from '../game.ts';

const STATUS_TEXT = { running: 'In progress', completed: 'Challenge complete!', failed: 'Challenge failed' } as const;

/**
 * Challenge Mode's challenge, or the Daily Challenge's (#90), in the HUD (#80): the goal, progress towards it
 * as the simulation measures it, time left, and what would fail it. Once the
 * challenge is complete or failed the Set carries on until the player ends it.
 */
export function ChallengeDisplay() {
  const snapshot = useGameSnapshot();
  const { phase, mode, challenge: definition } = useSetState();
  const challenge = snapshot?.challenge;
  if (phase !== 'playing' || !definition || !challenge) return null;
  // "Daily Challenge" in that Mode, so the player knows it's today's.
  const label = mode === 'dailyChallenge' ? MODE_LABELS.dailyChallenge : 'Challenge';
  const failedBy = challenge.failedBy ? definition.failures.find((failure) => failure.type === challenge.failedBy) : null;
  return (
    <section className="challenge-hud" aria-label={label} data-status={challenge.status}>
      <div className="challenge-hud-heading">
        <span className="challenge-hud-label">{label}</span>
        <span className="challenge-hud-name">{definition.name}</span>
      </div>
      <p className="challenge-hud-goal">{describeGoal(definition.goal)}</p>
      <div
        className="challenge-hud-bar"
        role="progressbar"
        aria-label="Progress towards the goal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(challenge.progress * 100)}
        aria-valuetext={describeProgress(definition, challenge)}
      >
        <span style={{ width: `${challenge.progress * 100}%` }} />
      </div>
      <p className="challenge-hud-progress" data-testid="challenge-progress">
        {describeProgress(definition, challenge)}
        {challenge.secondsLeft !== null && challenge.status === 'running' && <> · {formatChallengeTime(challenge.secondsLeft)} left</>}
      </p>
      <p className="challenge-hud-status" role="status">
        {STATUS_TEXT[challenge.status]}
        {failedBy && `: ${describeFailure(failedBy).toLowerCase()}`}
      </p>
      {challenge.status === 'running' && <p className="challenge-hud-fails">Fails on: {definition.failures.map((failure) => describeFailure(failure).toLowerCase()).join(', ')}</p>}
    </section>
  );
}
