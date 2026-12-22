import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useSetState } from '../game.ts';
import { downloadBlob } from '../recording/download.ts';
import { recordingBaseName } from '../recording/tracklist.ts';
import { getSettings } from '../settings/settings.ts';
import { lookState } from './FirstPersonCamera.tsx';
import { BOOTH_FOV, PHOTO_FOV_MAX, PHOTO_FOV_MIN, photoMode, usePhotoMode } from './photo-mode.ts';

/** How much one notch of the mouse wheel zooms, in degrees of field of view. */
const WHEEL_DEGREES = 0.02;

/** The HUD button that enters Photo Mode, during a Set. */
export function PhotoModeButton() {
  const { phase } = useSetState();
  if (phase !== 'playing') return null;
  return (
    <button type="button" className="photo-open" onClick={() => photoMode.enter(lookState.current)}>
      Photo Mode
    </button>
  );
}

/**
 * Photo Mode (PRD §8.6): freeze the moment, drag to frame the shot and
 * scroll or use the slider to zoom, hide the HUD, and save the picture. The
 * whole view is the viewfinder, so dragging anywhere turns the camera rather
 * than the gear. Escape leaves; H hides or shows the HUD; F freezes.
 */
export function PhotoMode({ venueName }: { venueName: string }) {
  const photo = usePhotoMode();
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { phase } = useSetState();

  // The Set ending leaves Photo Mode, so the Set Summary isn't hidden.
  useEffect(() => {
    if (phase !== 'playing') photoMode.leave();
  }, [phase]);
  useEffect(() => () => photoMode.leave(), []);

  useEffect(() => {
    if (!photo.active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') && event.key !== 'Escape') return;
      if (event.key === 'Escape') photoMode.leave();
      else if (event.key === 'h' || event.key === 'H') photoMode.setHudHidden(!photoMode.get().hudHidden);
      else if (event.key === 'f' || event.key === 'F') photoMode.setFrozen(!photoMode.get().frozen);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photo.active]);

  if (!photo.active) return null;

  const save = () => {
    setSaving(true);
    setError(null);
    photoMode
      .capture()
      .then((blob) => {
        const fileName = `${recordingBaseName(new Date(), venueName).replace('-set-', '-photo-')}.png`;
        downloadBlob(blob, fileName);
        setSaved(fileName);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setSaving(false));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    photoMode.turn(event.clientX - current.x, event.clientY - current.y, getSettings().cameraSensitivity);
    current.x = event.clientX;
    current.y = event.clientY;
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  return (
    <>
      <div
        className="photo-viewfinder"
        data-testid="photo-viewfinder"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
        onWheel={(event) => photoMode.setFov(photo.fov + event.deltaY * WHEEL_DEGREES)}
      />
      {photo.hudHidden ? (
        <button type="button" className="photo-show-hud" onClick={() => photoMode.setHudHidden(false)}>
          Show the HUD
        </button>
      ) : (
        <section className="photo-toolbar" aria-label="Photo Mode">
          <h2 className="photo-label">Photo Mode</h2>
          <p className="photo-hint">Drag to frame the shot, scroll to zoom.</p>
          <button type="button" aria-pressed={photo.frozen} onClick={() => photoMode.setFrozen(!photo.frozen)}>
            {photo.frozen ? 'Frozen' : 'Freeze'}
          </button>
          <label className="photo-zoom">
            <span>Zoom</span>
            <input
              type="range"
              min={PHOTO_FOV_MIN}
              max={PHOTO_FOV_MAX}
              step={1}
              // The slider runs from wide to close, so it's the field of view backwards.
              value={PHOTO_FOV_MIN + PHOTO_FOV_MAX - photo.fov}
              aria-valuetext={`${(BOOTH_FOV / photo.fov).toFixed(1)}×`}
              onChange={(event) => photoMode.setFov(PHOTO_FOV_MIN + PHOTO_FOV_MAX - Number(event.currentTarget.value))}
            />
          </label>
          <button type="button" onClick={() => photoMode.setHudHidden(true)}>
            Hide the HUD
          </button>
          <button type="button" className="primary" disabled={saving} onClick={save}>
            Save photo
          </button>
          <button type="button" onClick={() => photoMode.leave()}>
            Leave
          </button>
          <p className="photo-status" role="status">
            {error ? `The photo couldn’t be saved: ${error}` : saved ? `Saved ${saved}` : ''}
          </p>
        </section>
      )}
    </>
  );
}
