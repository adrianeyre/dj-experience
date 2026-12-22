import { useEffect, useSyncExternalStore } from 'react';
import { useSetState } from '../game.ts';
import { laserShowOn, onLaserShowChange, setLaserShow, toggleLaserShow } from '../lighting/laser-show.ts';

/** Whether the Laser Show is on, kept up to date. */
export function useLaserShow(): boolean {
  return useSyncExternalStore(onLaserShowChange, laserShowOn, laserShowOn);
}

/**
 * The Laser Show switch in the HUD: the room's lights go off and the lasers
 * take over, each at an angle of its own, until it's pressed again (or
 * Shift+L). It's only there while a Set plays, and the show ends with the Set.
 */
export function LaserShowButton() {
  const { phase } = useSetState();
  const on = useLaserShow();
  const playing = phase === 'playing';
  useEffect(() => {
    if (!playing) setLaserShow(false);
  }, [playing]);
  useEffect(() => () => setLaserShow(false), []);
  if (!playing) return null;
  return (
    <button type="button" className="booth3d-laser-show" aria-pressed={on} title="Lights off, lasers on (Shift+L)" onClick={toggleLaserShow}>
      <span aria-hidden="true" className="booth3d-laser-show-icon" />
      Laser Show
    </button>
  );
}
