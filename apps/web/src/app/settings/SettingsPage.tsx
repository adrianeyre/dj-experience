import { useId } from 'react';
import { ProgressTransfer } from '../progress/ProgressTransfer.tsx';
import { hrefFor } from '../router.ts';
import { DifficultyPicker } from './DifficultyPicker.tsx';
import { PhotosensitivityWarning } from './PhotosensitivityWarning.tsx';
import { resetPhotosensitivity, updateSettings, useSettings } from './settings.ts';

/**
 * The Settings page (`#/settings`), opened from the app header: the
 * Difficulty (#71), the photosensitivity options (ADR-0016, PRD §7.4) and
 * Progress export and import (#91, ADR-0020, ADR-0044). The rest of the settings stay in the
 * Booth's Settings panel, where their effect can be seen as they change.
 */
export function SettingsPage() {
  const settings = useSettings();
  const gameHeading = useId();
  const photosensitivityHeading = useId();
  const progressHeading = useId();
  const reducedFlashHint = useId();
  const strobesHint = useId();

  return (
    <section className="settings-page" aria-labelledby="settings-title">
      <header className="settings-page-head">
        <p className="settings-page-eyebrow">Your game</p>
        <h1 id="settings-title">Settings</h1>
        <p className="muted">Changes apply at once and are saved in this browser. Sound, graphics and controls are in the Booth's Settings panel.</p>
      </header>

      <section className="settings-page-section" aria-labelledby={gameHeading}>
        <h2 id={gameHeading}>Game</h2>
        <p className="muted">How forgiving the crowd is. The Tutorial and the Daily Challenge always use their own.</p>
        <DifficultyPicker />
      </section>

      <section className="settings-page-section" aria-labelledby={photosensitivityHeading}>
        <h2 id={photosensitivityHeading}>Photosensitivity warning options</h2>
        <p className="muted">
          The Venues have flashing lights and strobes, which can trigger seizures in people with photosensitive epilepsy.
        </p>
        <PhotosensitivityWarning />
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={settings.reducedFlash}
            disabled={!settings.photosensitivityAcknowledged}
            aria-describedby={reducedFlashHint}
            onChange={(event) => updateSettings({ reducedFlash: event.currentTarget.checked })}
          />
          Reduced-flash mode
        </label>
        <p id={reducedFlashHint} className="muted settings-hint">
          {settings.photosensitivityAcknowledged
            ? 'Caps every light at 3 flashes per second and slows big changes in brightness.'
            : 'On until you read the photosensitivity warning above.'}
        </p>
        <label className="settings-toggle">
          <input type="checkbox" checked={settings.strobes} aria-describedby={strobesHint} onChange={(event) => updateSettings({ strobes: event.currentTarget.checked })} />
          Strobes
        </label>
        <p id={strobesHint} className="muted settings-hint">
          Turn them off to keep the Venue's strobes dark all night.
        </p>
        {settings.photosensitivityAcknowledged && (
          <div className="button-row">
            <button type="button" onClick={resetPhotosensitivity}>
              Show the warning again
            </button>
          </div>
        )}
      </section>

      <section className="settings-page-section" aria-labelledby={progressHeading}>
        <h2 id={progressHeading}>Progress</h2>
        <p className="muted">
          Your progress is saved in this browser only. Clearing your browser data resets it. Export it to keep a copy, or to carry on in another browser, then import the file
          there.
        </p>
        <ProgressTransfer />
      </section>

      <p className="settings-page-foot muted">
        <a href={hrefFor('/')}>Back to the Booth</a>
      </p>
    </section>
  );
}
