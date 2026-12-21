/**
 * The Venue the player is in, loaded once and shared: entering it starts the
 * load, the loading screen follows its progress, and the Booth draws it when
 * it's ready.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { setVenueAudio } from '../audio/venue-audio.ts';
import { game, setFavouredGenres } from '../game.ts';
import { loadVenue, type LoadedVenue, type VenueId, type VenueProgress } from './load.ts';

export type VenueLoad =
  | { status: 'loading'; progress: VenueProgress }
  | { status: 'ready'; venue: LoadedVenue }
  | { status: 'failed'; message: string };

const loads = new Map<VenueId, VenueLoad>();
const listeners = new Set<() => void>();
const LOADING: VenueLoad = { status: 'loading', progress: { fraction: 0, step: 'Fetching the Venue' } };

declare global {
  interface Window {
    /** The Venue the Booth is in, for the browser tests. */
    djVenue?: { id: VenueId; status: VenueLoad['status']; name: string | null };
  }
}

function set(id: VenueId, load: VenueLoad): void {
  loads.set(id, load);
  if (id !== entered) {
    for (const listener of listeners) listener();
    return;
  }
  window.djVenue = { id, status: load.status, name: load.status === 'ready' ? load.venue.config.name : null };
  for (const listener of listeners) listener();
}

/** The Venue the player is in now. */
let entered: VenueId | null = null;

/** Makes a loaded Venue the one the Booth is in: its sound, its crowd's priorities and its Favoured Genres. */
function activate(id: VenueId, venue: LoadedVenue): void {
  setVenueAudio(id, venue.config.audio, venue.config.crowd, venue.config.requests);
  // Sets played here change this Venue's Reputation, by what its crowd cares about.
  game.setVenue({ id: venue.config.id, name: venue.config.name, priorities: venue.config.reputation });
  setFavouredGenres(venue.config.genreFit.favouredGenres);
}

/**
 * Enters a Venue: loads it the first time, then makes it the one the Booth is
 * in. Going back to a Venue loaded before is instant, and brings back its
 * sound, its crowd's priorities and its Favoured Genres.
 */
export function enterVenue(id: VenueId): void {
  entered = id;
  const load = loads.get(id);
  if (load) {
    if (load.status === 'ready') {
      activate(id, load.venue);
      set(id, load);
    }
    return;
  }
  set(id, LOADING);
  loadVenue(id, (progress) => set(id, { status: 'loading', progress })).then(
    (venue) => {
      // Only the Venue the player is still in takes over the sound and the game.
      if (entered === id) activate(id, venue);
      loads.set(id, { status: 'ready', venue });
      if (entered === id) set(id, { status: 'ready', venue });
    },
    (error: unknown) => {
      const failed: VenueLoad = { status: 'failed', message: error instanceof Error ? error.message : String(error) };
      loads.set(id, failed);
      if (entered === id) set(id, failed);
    },
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Enters a Venue and follows its load. */
export function useVenue(id: VenueId): VenueLoad {
  useEffect(() => enterVenue(id), [id]);
  return useSyncExternalStore(
    subscribe,
    () => loads.get(id) ?? LOADING,
    () => LOADING,
  );
}
