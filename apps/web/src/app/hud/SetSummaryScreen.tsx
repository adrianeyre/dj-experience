import {
  COSMETICS,
  ACHIEVEMENTS,
  DEFAULT_GAME_PARAMS,
  describeFailure,
  DIFFICULTY_LABELS,
  MODE_LABELS,
  REPUTATION_MAX,
  scoresSet,
  UNLOCK_KIND_LABELS,
  UNLOCKS,
  type ChallengeDefinition,
  type ChallengeSnapshot,
  type DailyBest,
  type EnergySample,
  type ReputationChange,
} from '@dj-experience/game';
import { useEffect, useId, useRef } from 'react';
import { formatChange, formatDuration, formatPoints } from '../format.ts';
import { game, useSetState } from '../game.ts';
import { describeEnergy, energyGraphPoints, GRAPH_HEIGHT, GRAPH_WIDTH } from './energy-graph.ts';
import { SetCaptures } from './SetCaptures.tsx';

const { noddingAt, jumpingAt } = DEFAULT_GAME_PARAMS.crowd;

function EnergyGraph({ samples }: { samples: readonly EnergySample[] }) {
  const description = describeEnergy(samples);
  return (
    <figure className="set-summary-graph">
      <svg viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={description}>
        {/* Where the crowd starts nodding along and jumping. */}
        {[noddingAt, jumpingAt].map((at) => (
          <line key={at} className="set-summary-graph-guide" x1="0" x2={GRAPH_WIDTH} y1={GRAPH_HEIGHT - at} y2={GRAPH_HEIGHT - at} vectorEffect="non-scaling-stroke" />
        ))}
        <polyline className="set-summary-graph-line" points={energyGraphPoints(samples)} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption>
        Crowd Energy over the Set <span className="muted">(0–100)</span>
      </figcaption>
    </figure>
  );
}

function ChallengeResult({ definition, challenge }: { definition: ChallengeDefinition; challenge: ChallengeSnapshot }) {
  const failure = challenge.failedBy ? definition.failures.find((condition) => condition.type === challenge.failedBy) : null;
  const text =
    challenge.status === 'completed'
      ? 'Complete!'
      : challenge.status === 'failed'
        ? `Failed${failure ? `: ${describeFailure(failure).toLowerCase()}` : ''}`
        : 'Not finished';
  return (
    <p className="set-summary-challenge" data-status={challenge.status}>
      <strong>{definition.name}</strong>: {text}
    </p>
  );
}

/** A Daily Challenge Set's Score against the best for its date (#90), kept in this browser only. */
function DailyResult({ daily }: { daily: DailyBest }) {
  return (
    <section className="set-summary-daily" aria-label="Daily Challenge best" data-new-best={daily.newBest}>
      <h3>Best Score today</h3>
      <p>
        <span className="set-summary-daily-best">{formatPoints(daily.best)}</span>{' '}
        {daily.newBest ? (
          <strong className="set-summary-daily-new">{daily.previousBest === null ? 'Your first today' : 'New best!'}</strong>
        ) : (
          <span className="muted">This Set: {formatPoints(daily.score)}</span>
        )}
      </p>
      {daily.newBest && daily.previousBest !== null && <p className="muted">Up from {formatPoints(daily.previousBest)}.</p>}
      <p className="muted">Kept in this browser only. There’s no global ranking. Tomorrow brings a new Daily Challenge.</p>
    </section>
  );
}

/** What kind of thing an unlock is, from its name: a Venue, a Deck Model, a Mixer Model or a cosmetic. */
const unlockKind = (name: string) => {
  const unlock = UNLOCKS.find((candidate) => candidate.name === name);
  if (unlock) return UNLOCK_KIND_LABELS[unlock.kind];
  // Cosmetics an Achievement unlocked aren't in the XP table (#120).
  return COSMETICS.some((cosmetic) => cosmetic.name === name) ? UNLOCK_KIND_LABELS.cosmetic : null;
};

function ReputationResult({ change }: { change: ReputationChange }) {
  const delta = change.after - change.before;
  return (
    <section className="set-summary-reputation" aria-label="Reputation">
      <h3>Reputation at {change.venueName}</h3>
      <p>
        <span className="set-summary-reputation-value">
          {change.after}
          <span className="muted">/{REPUTATION_MAX}</span>
        </span>{' '}
        <span className="set-summary-reputation-change" data-direction={delta > 0 ? 'up' : delta < 0 ? 'down' : 'none'}>
          {formatChange(delta)}
        </span>
      </p>
      <meter className="reputation-meter" min={0} max={REPUTATION_MAX} value={change.after} aria-label={`Reputation at ${change.venueName}`} />
    </section>
  );
}

/**
 * The Set Summary (#78): how the player did when a Set ends. The Score, best
 * combo, Trainwrecks, Crowd Energy over the Set, XP earned and any unlocks,
 * the Venue's Reputation (#76) and any Achievements (#77), then play again or
 * go back to the menu. In Free Play there's no Score or XP to show (PRD
 * §8.1), and in Challenge Mode it says how the challenge went (#80). After a
 * Daily Challenge it shows the best Score for the date (#90). The Set's
 * recordings and Highlight Clips are there to download (#112, #114).
 */
export function SetSummaryScreen() {
  const { phase, summary, challenge: definition } = useSetState();
  const heading = useId();
  const playAgain = useRef<HTMLButtonElement>(null);
  const open = phase === 'ended' && summary !== null;

  useEffect(() => {
    if (open) playAgain.current?.focus();
  }, [open]);

  if (!open) return null;
  // Free Play has no Score, so no Combo or XP either.
  const scored = scoresSet(summary.mode);
  return (
    <div className="booth3d-start set-summary-backdrop">
      <section className="booth3d-panel set-summary" role="dialog" aria-modal="true" aria-labelledby={heading}>
        <header className="set-summary-header">
          <h2 id={heading}>Set Summary</h2>
          <p className="muted">
            {summary.mode === 'career' ? '' : `${MODE_LABELS[summary.mode]} · `}
            {DIFFICULTY_LABELS[summary.difficulty]} · {formatDuration(summary.seconds)}
          </p>
        </header>
        {definition && summary.challenge && <ChallengeResult definition={definition} challenge={summary.challenge} />}
        {summary.daily && <DailyResult daily={summary.daily} />}
        <dl className="set-summary-stats">
          {scored && (
            <div className="set-summary-score">
              <dt>Score</dt>
              <dd>{formatPoints(summary.score)}</dd>
            </div>
          )}
          {scored && (
            <div>
              <dt>Best combo</dt>
              <dd>{summary.bestCombo}</dd>
            </div>
          )}
          <div>
            <dt>Trainwrecks</dt>
            <dd>{summary.trainwrecks}</dd>
          </div>
          {scored ? (
            <div>
              <dt>XP earned</dt>
              <dd>+{formatPoints(summary.xpEarned)}</dd>
            </div>
          ) : (
            <div>
              <dt>Clean Transitions</dt>
              <dd>{summary.cleanTransitions}</dd>
            </div>
          )}
        </dl>
        <EnergyGraph samples={summary.energy} />
        {scored && (
          <section className="set-summary-unlocks" aria-label="Unlocks">
            <h3>Unlocks</h3>
            {summary.unlocks.length > 0 ? (
              <ul>
                {summary.unlocks.map((unlock) => (
                  <li key={unlock}>
                    {unlock}
                    {unlockKind(unlock) && <span className="muted"> · {unlockKind(unlock)}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing new unlocked this time.</p>
            )}
          </section>
        )}
        {summary.reputation ? (
          <ReputationResult change={summary.reputation} />
        ) : (
          summary.mode === 'freePlay' && <p className="muted">Free Play: no Score, XP or Reputation.</p>
        )}
        <section className="set-summary-unlocks set-summary-achievements" aria-label="Achievements">
          <h3>Achievements unlocked</h3>
          {summary.achievements.length > 0 ? (
            <ul>
              {summary.achievements.map((name) => (
                <li key={name}>
                  <strong>{name}</strong>
                  <span className="muted"> {ACHIEVEMENTS.find((achievement) => achievement.name === name)?.description}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No new Achievements this time.</p>
          )}
        </section>
        <SetCaptures />
        <div className="set-summary-actions">
          <button ref={playAgain} type="button" className="primary" onClick={() => game.playAgain()}>
            Play again
          </button>
          <button type="button" onClick={() => game.returnToMenu()}>
            Back to the menu
          </button>
        </div>
      </section>
    </div>
  );
}
