import { useId, useRef, useState } from 'react';
import { SENSITIVITY_MAX, SENSITIVITY_MIN } from '../booth3d/look.ts';
import { GRAPHICS, GRAPHICS_PRESETS, type GraphicsPresetId } from '../graphics/presets.ts';
import { ControllerSettings } from '../input/MidiMappingScreen.tsx';
import { LibrarySettings } from '../library/LibrarySettings.tsx';
import { DifficultyPicker } from './DifficultyPicker.tsx';
import { updateSettings, useSettings } from './settings.ts';
import { Select } from '../ui/Select.tsx';

const percent = (value: number) => `${Math.round(value * 100)}%`;

/**
 * The Settings screen (PRD §10): volumes, camera sensitivity, the Graphics
 * Preset, the Drop camera, strobes, reduced-flash mode, the Difficulty, the
 * MIDI controller mapping, Highlight Clips and the Library's storage.
 * Every change applies at once and is saved (ADR-0020).
 */
export function SettingsPanel() {
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const reducedFlashHint = useId();
  const dropCameraHint = useId();
  const highlightHint = useId();
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <div className="booth3d-settings">
      <button ref={toggle} type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        Settings
      </button>
      {open && (
        <div
          id={panelId}
          className="booth3d-panel settings-panel"
          role="group"
          aria-label="Settings"
          onKeyDown={(event) => {
            // Escape closes Settings and puts focus back on its button, unless a dialog inside (the MIDI mapping screen) is open.
            if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest('dialog')) return;
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          <fieldset>
            <legend>Sound</legend>
            <label>
              Master volume <span className="muted">{percent(settings.masterVolume)}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(event) => updateSettings({ masterVolume: Number(event.currentTarget.value) })}
              />
            </label>
            <label>
              Crowd volume <span className="muted">{percent(settings.crowdVolume)}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.crowdVolume}
                onChange={(event) => updateSettings({ crowdVolume: Number(event.currentTarget.value) })}
              />
            </label>
          </fieldset>
          <fieldset>
            <legend>View</legend>
            <label>
              Camera sensitivity <span className="muted">{settings.cameraSensitivity.toFixed(1)}×</span>
              <input
                type="range"
                min={SENSITIVITY_MIN}
                max={SENSITIVITY_MAX}
                step={0.1}
                value={settings.cameraSensitivity}
                onChange={(event) => updateSettings({ cameraSensitivity: Number(event.currentTarget.value) })}
              />
            </label>
            <label>
              Graphics
              <Select
                aria-label="Graphics"
                value={settings.graphics}
                options={GRAPHICS_PRESETS.map((id) => ({ value: id, label: GRAPHICS[id].label }))}
                onChange={(graphics: GraphicsPresetId) => updateSettings({ graphics })}
              />
            </label>
            <label className="settings-toggle">
              <input type="checkbox" checked={settings.dropCamera} aria-describedby={dropCameraHint} onChange={(event) => updateSettings({ dropCamera: event.currentTarget.checked })} />
              Drop camera
            </label>
            <p id={dropCameraHint} className="muted settings-hint">
              When a Drop lands, cut to the crowd or a cinematic view for a few seconds, then back to the Booth.
            </p>
          </fieldset>
          <fieldset>
            <legend>Game</legend>
            <DifficultyPicker />
          </fieldset>
          <fieldset>
            <legend>Lighting</legend>
            <label className="settings-toggle">
              <input type="checkbox" checked={settings.strobes} onChange={(event) => updateSettings({ strobes: event.currentTarget.checked })} />
              Strobes
            </label>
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
                : 'On until you read the photosensitivity warning on the "Start the night" screen.'}
            </p>
          </fieldset>
          <fieldset>
            <legend>Controller</legend>
            <ControllerSettings />
          </fieldset>
          <fieldset>
            <legend>Recording</legend>
            <label className="settings-toggle">
              <input type="checkbox" checked={settings.highlightClips} aria-describedby={highlightHint} onChange={(event) => updateSettings({ highlightClips: event.currentTarget.checked })} />
              Highlight Clips
            </label>
            <p id={highlightHint} className="muted settings-hint">
              Keeps the last few seconds of video and audio when a Drop lands at high Crowd Energy, to download after the Set. Turn it off if the frame rate drops.
            </p>
          </fieldset>
          <fieldset>
            <legend>Library</legend>
            <LibrarySettings />
          </fieldset>
        </div>
      )}
    </div>
  );
}
