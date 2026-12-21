import { findRandomEvent, type RandomEventId } from '@dj-experience/game';
import { useEffect, useState } from 'react';
import { game, useGameSnapshot, useSetState } from '../game.ts';

/** How long "Power back on." and the like stay up after the player recovers. */
export const RECOVERED_MESSAGE_MS = 3000;

const DECK_SIDES = { left: 'left', right: 'right' } as const;

/**
 * A Random Event in the HUD (#118): what has happened and the button that
 * recovers from it, then a short line once the player has. The 3D Booth
 * draws the spilled drink and the stage invader; the speakers and lights go off for a
 * power cut (`random-events/power.ts`).
 */
export function RandomEventDisplay() {
  const snapshot = useGameSnapshot();
  const { phase } = useSetState();
  const [recovered, setRecovered] = useState<RandomEventId | null>(null);
  const playing = phase === 'playing';
  const event = playing ? (snapshot?.randomEvent ?? null) : null;
  const definition = event ? findRandomEvent(event.id) : null;

  useEffect(
    () =>
      game.onEvent((gameEvent) => {
        if (gameEvent.type === 'RandomEventRecovered') setRecovered(gameEvent.id);
        else if (gameEvent.type === 'RandomEventStarted') setRecovered(null);
      }),
    [],
  );
  useEffect(() => {
    if (!recovered) return;
    const timer = setTimeout(() => setRecovered(null), RECOVERED_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [recovered]);

  const recoveredText = playing && recovered ? findRandomEvent(recovered)?.recoveredText : null;
  return (
    <div className="random-event-region" role="status" aria-live="assertive">
      {definition && event && (
        <section className="random-event" data-random-event={event.id} aria-label={definition.name}>
          <strong className="random-event-name">{definition.name}</strong>
          <p className="random-event-description">
            {definition.description}
            {event.deck && ` It's the ${DECK_SIDES[event.deck]} Channel.`}
          </p>
          <button type="button" className="primary" onClick={() => game.send({ type: 'game.recoverRandomEvent' })}>
            {definition.recoverLabel}
          </button>
        </section>
      )}
      {!definition && recoveredText && <p className="random-event-recovered">{recoveredText}</p>}
    </div>
  );
}

/**
 * A power cut darkens the 3D room, under the HUD so the meters stay readable.
 * It fades over most of a second, so it never flashes (ADR-0016).
 */
export function PowerCutShade() {
  const snapshot = useGameSnapshot();
  const { phase } = useSetState();
  return <div className="power-cut-dark" data-on={phase === 'playing' && snapshot?.randomEvent?.id === 'powerCut'} aria-hidden="true" />;
}
