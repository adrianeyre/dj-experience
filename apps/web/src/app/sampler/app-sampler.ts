/**
 * The app's saved Sampler Model state (ADR-0057): the player's own samples on
 * pads (#184) and the Booth saved with each unit's kit and pattern (#185),
 * both on the app's engine and Booth picks. Loaded once storage has opened,
 * after progress, because the Booth's picks are checked against the unlocks.
 */
import { engine } from '../engine.ts';
import { setSetup } from '../set-setup.ts';
import type { AppRepository } from '../storage/repository.ts';
import { createBoothSave, type SavedBooth } from './booth-save.ts';
import { createPadSamples, type PadSampleAssignments } from './pad-samples.ts';

let repository: AppRepository | null = null;

/** The app's own samples on Sampler Model pads. */
export const padSamples = createPadSamples({ engine, repository: () => repository });

/** The app's saved Booth. */
export const boothSave = createBoothSave({ engine, setup: setSetup, samples: padSamples });

/** Puts back the saved Booth (picks, kits, patterns and own samples), then saves every change. */
export async function loadSamplerSaves(from: AppRepository): Promise<void> {
  repository = from;
  await boothSave.load(from);
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => void boothSave.flush());
}

declare global {
  interface Window {
    /** The saved Booth and the own samples on pads, for the browser tests. */
    djBoothSave?: { current(): SavedBooth; flush(): Promise<void>; samples(): PadSampleAssignments };
  }
}
if (typeof window !== 'undefined') window.djBoothSave = { current: boothSave.current, flush: boothSave.flush, samples: padSamples.get };
