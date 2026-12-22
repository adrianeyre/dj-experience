import type { DeckId, DeckSnapshot, Engine, JogZone } from '@dj-experience/audio-engine';
import { SECONDS_PER_REVOLUTION } from '@dj-experience/audio-engine';
import { useRef, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';

/** The outer ring, as a fraction of the radius, counts as the jog edge. */
const EDGE_FROM = 0.72;

function angleAt(event: PointerEvent<HTMLDivElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - (rect.left + rect.width / 2);
  const y = event.clientY - (rect.top + rect.height / 2);
  return { angle: Math.atan2(y, x), distance: Math.hypot(x, y) / (rect.width / 2) };
}

interface Props {
  engine: Engine;
  deck: DeckId;
  snapshot: DeckSnapshot;
}

/**
 * A 2D jog wheel. Dragging round the centre is a touch on the top (scratch in
 * vinyl mode); dragging the outer ring, or scrolling, is the edge (nudge). It
 * sends only touch, move and release commands, in revolutions (ADR-0010).
 */
export function JogWheel({ engine, deck, snapshot }: Props) {
  const lastAngle = useRef<number | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { angle, distance } = angleAt(event);
    const zone: JogZone = distance >= EDGE_FROM ? 'edge' : 'top';
    lastAngle.current = angle;
    engine.send({ type: 'deck.jog', deck, action: 'touch', zone });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (lastAngle.current === null) return;
    const { angle } = angleAt(event);
    let delta = angle - lastAngle.current;
    // Unwrap across ±π so a drag past 9 o'clock doesn't jump a whole turn.
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    lastAngle.current = angle;
    if (delta !== 0) engine.send({ type: 'deck.jog', deck, action: 'move', revolutions: delta / (2 * Math.PI) });
  };

  const onPointerUp = () => {
    if (lastAngle.current === null) return;
    lastAngle.current = null;
    engine.send({ type: 'deck.jog', deck, action: 'release' });
  };

  // Scrolling spins the edge without touching the top: a nudge.
  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    engine.send({ type: 'deck.jog', deck, action: 'move', revolutions: -event.deltaY / 4000 });
  };

  // Arrow keys spin the edge a little: a nudge from the keyboard.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    engine.send({ type: 'deck.jog', deck, action: 'move', revolutions: direction * 0.02 });
  };

  // The marker turns with the Track, like a record on a platter.
  const turns = snapshot.positionSeconds / SECONDS_PER_REVOLUTION;
  const label = snapshot.vinylMode
    ? 'Jog wheel: drag the centre to scratch, the outer ring or arrow keys to nudge'
    : 'Jog wheel: drag or use the arrow keys to nudge';

  return (
    <div
      className="jog"
      role="slider"
      aria-label={label}
      aria-valuenow={Math.round(snapshot.positionSeconds * 10) / 10}
      aria-valuemin={0}
      aria-valuemax={snapshot.track?.durationSeconds ?? 0}
      tabIndex={0}
      data-touched={snapshot.jog ?? undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onKeyDown={onKeyDown}
    >
      <div className="jog-platter" style={{ transform: `rotate(${(turns % 1) * 360}deg)` }}>
        <span className="jog-marker" />
      </div>
      <span className="jog-centre">{snapshot.jog === 'scratch' ? 'Scratch' : snapshot.jog === 'nudge' ? 'Nudge' : snapshot.vinylMode ? 'Vinyl' : 'CDJ'}</span>
    </div>
  );
}
