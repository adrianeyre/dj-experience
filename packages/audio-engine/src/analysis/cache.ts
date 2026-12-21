/**
 * Cached analysis (ADR-0018, PRD §12.5): a Track's Beat Grid, Drop markers
 * and Waveform, kept by TrackId so a Track loaded again, even renamed, skips
 * analysis. The player's corrections (a moved or re-tempoed Beat Grid, added,
 * moved or deleted Drops, edited Music Moments) are saved over it, so they
 * come back too.
 *
 * The engine only knows this interface. The app keeps the cache in IndexedDB;
 * tests use the in-memory one.
 */
import type { TrackId } from './track-id.ts';
import type { TrackAnalysis } from './types.ts';

/**
 * The version of what analysis produces. Bump it when the detector, the Drop
 * finder, the Music Moment finder or the Waveform summary changes (2 added
 * Music Moments, ADR-0060), so older cached results are
 * analysed afresh instead of being trusted.
 */
export const ANALYSIS_VERSION = 2;

export interface AnalysisCache {
  /** The analysis saved for a Track, or null when there isn't one. A failure counts as none. */
  get(trackId: TrackId): Promise<TrackAnalysis | null>;
  /** Saves a Track's analysis, with any corrections, replacing what was saved. */
  put(trackId: TrackId, analysis: TrackAnalysis): Promise<void> | void;
}

/** A cache that lasts as long as the page, for tests and pages that can't save. */
export function createMemoryAnalysisCache(): AnalysisCache & { readonly entries: ReadonlyMap<TrackId, TrackAnalysis> } {
  const entries = new Map<TrackId, TrackAnalysis>();
  return {
    entries,
    get: async (trackId) => entries.get(trackId) ?? null,
    put(trackId, analysis) {
      entries.set(trackId, analysis);
    },
  };
}
