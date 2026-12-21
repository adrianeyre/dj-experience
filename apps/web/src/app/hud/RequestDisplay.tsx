import { useEffect, useState } from 'react';
import { game, useGameSnapshot, useSetState } from '../game.ts';
import type { Audience, VenueRequests } from '../venue/config.ts';
import { formatCountdown, genreFitLine, requestCaller, requestModel, requestOutcome, requestShout } from './request.ts';

/** How long a crowd member's shout and a Request's outcome stay on screen, in milliseconds. */
const SHOUT_MS = 4500;
const OUTCOME_MS = 3500;

/**
 * Requests and Venue Genre fit in the HUD (PRD §6.5, §6.6, §10): the open
 * Request's Genre and time left, the crowd member's shout when it's made, a
 * brief word when it's met, missed or dropped, and which Genres this Venue's
 * crowd loves.
 */
export function RequestDisplay({ venueName, requests, audience = 'room' }: { venueName: string | null; requests?: VenueRequests; audience?: Audience }) {
  const snapshot = useGameSnapshot();
  const { phase } = useSetState();
  const [shout, setShout] = useState<{ words: string; caller: string | null } | null>(null);
  const [outcome, setOutcome] = useState<ReturnType<typeof requestOutcome>>(null);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const stop = game.onEvent((event) => {
      if (event.type === 'RequestMade') {
        setShout({ words: requestShout(event.genre, event.seed, requests), caller: requestCaller(event.seed, requests, audience) });
        setOutcome(null);
        timers.push(setTimeout(() => setShout(null), SHOUT_MS));
        return;
      }
      const closed = requestOutcome(event);
      if (closed) {
        setShout(null);
        setOutcome(closed);
        timers.push(setTimeout(() => setOutcome(null), OUTCOME_MS));
      }
    });
    return () => {
      stop();
      for (const timer of timers) clearTimeout(timer);
    };
  }, [requests, audience]);

  if (!snapshot || phase !== 'playing') return null;
  const request = requestModel(snapshot);
  const fit = genreFitLine(snapshot, venueName);

  return (
    <section className="request-hud" aria-label="Requests" data-request={request?.genre ?? ''}>
      {shout && (
        <p className="request-shout" role="status" data-testid="request-shout" data-shouted={requests?.shouted ?? false}>
          {shout.caller && <span className="request-caller">{shout.caller}: </span>}“{shout.words}”
        </p>
      )}
      {request ? (
        <div className="request-open" data-urgent={request.urgent}>
          <div className="request-heading">
            <span className="request-label">Request</span>
            <span className="request-time" aria-label={`${request.secondsLeft} seconds left`}>
              {formatCountdown(request.secondsLeft)}
            </span>
          </div>
          <span className="request-genre" data-testid="request-genre">
            {request.genre}
          </span>
          <meter className="request-meter" min={0} max={1} value={request.fractionLeft} aria-label="Time left to meet the Request" />
          <span className="request-hint">Mix in a {request.genre} Track</span>
        </div>
      ) : (
        <p className="request-none">No Requests right now</p>
      )}
      {outcome && (
        <p className="request-outcome" data-kind={outcome.kind} role="status">
          {outcome.text}
        </p>
      )}
      {fit && (
        <p className="request-fit" data-favoured={fit.favoured} data-testid="genre-fit">
          {fit.text}
        </p>
      )}
    </section>
  );
}
