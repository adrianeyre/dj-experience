import { useEffect, useRef, useState } from 'react';
import { game, useGameSnapshot, useSetState } from '../game.ts';
import { chatLineFor, idleChatLine, pushChatLine, viewerCount, type ChatLine } from './stream-chat.ts';

/** Seconds between idle chat lines, at the most. */
const IDLE_SECONDS = 9;

/**
 * The Stream's chat and viewer count (PRD §7.1): the audience when nobody is
 * in the room. It reacts to the Set as the crowd would.
 */
export function StreamChat() {
  const snapshot = useGameSnapshot();
  const { phase } = useSetState();
  const [lines, setLines] = useState<ChatLine[]>([]);
  const next = useRef(0);

  useEffect(() => {
    const stop = game.onEvent((event) => {
      const line = chatLineFor(event, 'seed' in event ? event.seed : Math.random(), next.current);
      if (!line) return;
      next.current += 1;
      setLines((current) => pushChatLine(current, line));
    });
    const timer = setInterval(() => {
      if (game.getSet().phase !== 'playing') return;
      const line = idleChatLine(Math.random(), next.current);
      next.current += 1;
      setLines((current) => pushChatLine(current, line));
    }, IDLE_SECONDS * 1000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);

  if (!snapshot || phase !== 'playing') return null;
  const viewers = viewerCount(snapshot.crowdEnergy);
  return (
    <section className="stream-chat" aria-label="Stream chat">
      <div className="stream-chat-heading">
        <span className="stream-live">Live</span>
        <span data-testid="stream-viewers">
          {viewers} {viewers === 1 ? 'viewer' : 'viewers'}
        </span>
      </div>
      <ol className="stream-chat-lines" aria-live="polite">
        {lines.length === 0 && <li className="muted">The chat is quiet.</li>}
        {lines.map((line) => (
          <li key={line.id} data-kind={line.kind}>
            <span className="stream-chat-name">{line.name}</span> {line.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
