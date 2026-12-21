import { useEffect, useState } from 'react';
import { useStorageStatus } from '../storage/app-storage.ts';
import { formatBytes, library as appLibrary, useLibrary, type LibraryStore, type StorageUsage } from './library.ts';

/**
 * The Library in Settings (ADR-0019): how much the site stores, whether the
 * browser keeps it, and the player's Tracks, each of which they can remove.
 * Bundled Tracks aren't listed: they keep no audio here.
 */
export function LibrarySettings({ library = appLibrary }: { library?: LibraryStore }) {
  const entries = useLibrary(library);
  const own = entries.filter((entry) => entry.source !== 'bundled');
  const status = useStorageStatus();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  // The estimate is read now and again whenever the Library changes.
  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      void library.usage().then((next) => {
        if (!cancelled) setUsage(next);
      });
    refresh();
    const stop = library.subscribe(refresh);
    return () => {
      cancelled = true;
      stop();
    };
  }, [library]);

  const remove = async (trackId: string) => {
    setRemoving(trackId);
    try {
      await library.remove(trackId);
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="library-settings">
      <p className="library-usage" aria-live="polite">
        {usage?.usedBytes === null || usage === null
          ? 'Storage used: unknown in this browser.'
          : `Storage used: ${formatBytes(usage.usedBytes)}${usage.quotaBytes ? ` of ${formatBytes(usage.quotaBytes)} available` : ''}.`}
      </p>
      <p className="muted settings-hint">
        {status.kind === 'memory'
          ? 'This browser won’t let the page save anything, so the Library is forgotten when the page closes.'
          : usage?.persisted
            ? 'Your browser keeps the Library until you clear this site’s data.'
            : 'Your browser may clear the Library if the device runs low on space. Clearing this site’s data also clears it.'}
      </p>
      {own.length === 0 ? (
        <p className="muted settings-hint">Your Library is empty. Tracks you load from your own files are kept here.</p>
      ) : (
        <ul className="library-settings-list" aria-label="Tracks in your Library">
          {own.map((entry) => {
            const name = entry.title ?? entry.fileName;
            return (
              <li key={entry.trackId}>
                <span className="library-settings-name">{name}</span>
                <span className="muted">{entry.source === 'handle' ? 'linked file' : formatBytes(entry.bytes)}</span>
                <button type="button" aria-label={`Remove “${name}” from the Library`} disabled={removing !== null} onClick={() => void remove(entry.trackId)}>
                  {removing === entry.trackId ? 'Removing…' : 'Remove'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
