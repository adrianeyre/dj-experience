/**
 * The Booth's own UI state: settings and choices that aren't audio, so they
 * don't belong in the engine (ADR-0010). Small and framework-free, so frame
 * loops read it directly and React subscribes with `useSyncExternalStore`.
 */
import { DECK_IDS, SAMPLER_IDS, type DeckId, type Engine, type SamplerId } from '@dj-experience/audio-engine';

export interface BoothUi {
  /** Beats moved by each beat jump on this Deck: 1, 2, 4, 8, 16 or 32. */
  beatJumpSize(deck: DeckId): number;
  setBeatJumpSize(deck: DeckId, beats: number): void;
  /** Asks for a Track to be picked for this Deck (the page shows a file picker). */
  requestLoad(deck: DeckId): void;
  onLoadRequest(listener: (deck: DeckId) => void): () => void;
  /** The pad, 0 to 15, whose steps a Sampler Model's step buttons show and edit: the last one pressed. */
  selectedPad(sampler: SamplerId): number;
  setSelectedPad(sampler: SamplerId, pad: number): void;
  /** Lights a Sampler Model's pad for a moment, as it's hit (from any input: the 3D pad, the keyboard, MIDI or a test). */
  flashPad(sampler: SamplerId, pad: number, now?: number): void;
  /** Whether a pad is still lit from its last hit. */
  padFlashing(sampler: SamplerId, pad: number, now?: number): boolean;
}

/** How long a Sampler Model's pad stays lit after a hit, in milliseconds. */
export const PAD_FLASH_MS = 160;

const clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

export function createBoothUi(): BoothUi {
  const beatJump = Object.fromEntries(DECK_IDS.map((deck) => [deck, 4])) as Record<DeckId, number>;
  const loadListeners = new Set<(deck: DeckId) => void>();
  const selected = Object.fromEntries(SAMPLER_IDS.map((sampler) => [sampler, 0])) as Record<SamplerId, number>;
  const hits = Object.fromEntries(SAMPLER_IDS.map((sampler) => [sampler, new Map<number, number>()])) as Record<SamplerId, Map<number, number>>;
  return {
    beatJumpSize: (deck) => beatJump[deck],
    setBeatJumpSize(deck, beats) {
      beatJump[deck] = beats;
    },
    requestLoad(deck) {
      for (const listener of loadListeners) listener(deck);
    },
    onLoadRequest(listener) {
      loadListeners.add(listener);
      return () => loadListeners.delete(listener);
    },
    selectedPad: (sampler) => selected[sampler],
    setSelectedPad(sampler, pad) {
      selected[sampler] = pad;
    },
    flashPad(sampler, pad, now = clock()) {
      hits[sampler].set(pad, now);
    },
    padFlashing(sampler, pad, now = clock()) {
      const at = hits[sampler].get(pad);
      return at !== undefined && now - at >= 0 && now - at < PAD_FLASH_MS;
    },
  };
}

/**
 * Lights a Sampler Model's pad whenever its unit plays it by hand, whatever
 * sent the trigger (#176). The event names the sound, and no kit holds a
 * sound twice, so the unit's kit says which pad it was. Returns the unsubscribe.
 */
export function flashPadsOnHits(engine: Pick<Engine, 'subscribe' | 'getSnapshot'>, ui: Pick<BoothUi, 'flashPad'>): () => void {
  return engine.subscribe((event) => {
    if (event.type !== 'SamplePadTriggered' || !event.sampler) return;
    const pad = engine.getSnapshot().sampler.units[event.sampler].pads.indexOf(event.pad);
    if (pad >= 0) ui.flashPad(event.sampler, pad);
  });
}
