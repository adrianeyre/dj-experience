import { TUTORIAL_STEPS } from '@dj-experience/game';
import { useEffect, useId, useRef, useState } from 'react';
import { game, useSetState } from '../game.ts';
import { TUTORIAL_LOADS, TUTORIAL_TRACKS } from './tracks.ts';
import { tutorialStore, useTutorial } from './tutorial.ts';

/**
 * The Tutorial in the HUD (PRD §8.5, #82): the step the player is on, what to
 * do, a tip, and "Show me", which does the step through the command API. Each
 * step moves on by itself once the engine and the game say it's done. At the
 * end, the player can go straight into a Career Set.
 */
export function TutorialPanel() {
  const tutorial = useTutorial();
  const { phase, mode } = useSetState();
  const heading = useId();
  const [helping, setHelping] = useState(false);
  // A "Load it for me" that failed, on the step it failed on.
  const [error, setError] = useState<{ step: number; message: string } | null>(null);
  const careerButton = useRef<HTMLButtonElement>(null);
  const finished = tutorial?.finished ?? false;

  useEffect(() => {
    if (finished) careerButton.current?.focus();
  }, [finished]);

  if (phase !== 'playing' || mode !== 'tutorial' || !tutorial) return null;

  if (tutorial.finished) {
    return (
      <section className="tutorial-panel" aria-labelledby={heading} data-step="done">
        <h2 id={heading}>Tutorial complete</h2>
        <p>
          You beat matched “{TUTORIAL_TRACKS.second.title}” into “{TUTORIAL_TRACKS.first.title}” and blended it in cleanly. That's the heart of DJing. Now try it in front of a
          real crowd.
        </p>
        <div className="tutorial-actions">
          <button ref={careerButton} type="button" className="primary" onClick={() => game.startMode('career')}>
            Start a Career Set
          </button>
          <button type="button" onClick={() => game.endSet()}>
            End the Tutorial
          </button>
        </div>
      </section>
    );
  }

  const step = TUTORIAL_STEPS[tutorial.step]!;
  const load = TUTORIAL_LOADS[step.id];
  const canShow = load !== undefined || step.assisted;
  return (
    <section className="tutorial-panel" aria-labelledby={heading} data-step={step.id}>
      <p className="tutorial-count muted">
        Step {tutorial.step + 1} of {TUTORIAL_STEPS.length}
      </p>
      <h2 id={heading}>{step.title}</h2>
      <p className="tutorial-instruction">{step.instruction(TUTORIAL_TRACKS)}</p>
      <p className="tutorial-hint muted">Tip: {step.hint}</p>
      {step.id === 'blend' && <p className="tutorial-check">{tutorial.memory.eqCut ? '✓ EQ used in the blend' : 'Use the EQ during the blend'}</p>}
      <ol className="tutorial-steps" aria-label="Tutorial steps">
        {TUTORIAL_STEPS.map((item, index) => (
          <li key={item.id} data-state={index < tutorial.step ? 'done' : index === tutorial.step ? 'current' : 'to-do'} aria-current={index === tutorial.step ? 'step' : undefined}>
            {item.title}
          </li>
        ))}
      </ol>
      {error?.step === tutorial.step && (
        <p className="deck-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="tutorial-actions">
        {canShow && (
          <button
            type="button"
            disabled={helping}
            onClick={() => {
              setHelping(true);
              tutorialStore
                .showMe()
                .catch((failure: unknown) => setError({ step: tutorial.step, message: failure instanceof Error ? failure.message : String(failure) }))
                .finally(() => setHelping(false));
            }}
          >
            {load ? (helping ? 'Loading…' : 'Load it for me') : 'Show me'}
          </button>
        )}
        <button type="button" onClick={() => game.endSet()}>
          End the Tutorial
        </button>
      </div>
    </section>
  );
}
