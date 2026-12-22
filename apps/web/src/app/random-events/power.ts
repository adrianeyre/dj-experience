/**
 * The power cut (#118): while one is going on in a running Set, the speakers
 * and the lights are off. The Decks keep playing in the engine, so the mix is
 * still in time when the player resets the breaker.
 */
import { game } from '../game.ts';

/** Whether a power cut is going on now, in a running Set. */
export function powerCut(): boolean {
  return game.getSet().phase === 'playing' && game.getSnapshot()?.randomEvent?.id === 'powerCut';
}

/** Calls `listener` whenever the power goes off or comes back on. */
export function onPowerChange(listener: () => void): () => void {
  let off = powerCut();
  const check = () => {
    const now = powerCut();
    if (now === off) return;
    off = now;
    listener();
  };
  const unsubscribe = game.subscribe(check);
  const unsubscribeSet = game.subscribeSet(check);
  return () => {
    unsubscribe();
    unsubscribeSet();
  };
}
