/**
 * The master volume setting, applied to the one gain before the speakers
 * (`WebAudioBackend.setOutputVolume`). It's set at once and on every change,
 * before or after "Start the night". A power cut (#118) turns the speakers
 * off until the player resets the breaker.
 */
import { getSettings, subscribeSettings } from '../settings/settings.ts';
import { backend } from '../engine.ts';
import { onPowerChange, powerCut } from '../random-events/power.ts';

let connected = false;

const apply = () => backend.setOutputVolume(powerCut() ? 0 : getSettings().masterVolume);

export function connectMasterVolume(): void {
  if (connected) return;
  connected = true;
  apply();
  subscribeSettings(apply);
  onPowerChange(apply);
}
