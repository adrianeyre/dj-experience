import { useId } from 'react';
import { acknowledgePhotosensitivity, useSettings } from './settings.ts';

/**
 * The photosensitivity warning (ADR-0016, PRD §7.4), on the Settings page
 * until the player acknowledges it. Reduced-flash mode stays on until
 * then; acknowledging it is saved, so it isn't shown again.
 */
export function PhotosensitivityWarning() {
  const { photosensitivityAcknowledged } = useSettings();
  const heading = useId();
  if (photosensitivityAcknowledged) return null;
  return (
    <section className="photosensitivity-warning" role="region" aria-labelledby={heading}>
      <h2 id={heading}>Photosensitivity warning</h2>
      <p>
        This game has flashing lights and strobes, which can trigger seizures in people with photosensitive epilepsy. Reduced-flash mode is on: it keeps the lights but caps
        every light at 3 flashes per second. You can change it at any time in Settings.
      </p>
      <div className="photosensitivity-actions">
        <button type="button" className="primary" onClick={() => acknowledgePhotosensitivity({ reducedFlash: true })}>
          Keep reduced flash on
        </button>
        <button type="button" onClick={() => acknowledgePhotosensitivity({ reducedFlash: false })}>
          Turn reduced flash off
        </button>
      </div>
    </section>
  );
}
