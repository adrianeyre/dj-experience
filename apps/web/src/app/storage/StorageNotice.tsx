import { useStorageStatus } from './app-storage.ts';

/** Says so when the browser won't let the app save anything, so settings and progress will reset when the page closes. */
export function StorageNotice() {
  const status = useStorageStatus();
  if (status.kind !== 'memory') return null;
  return (
    <p className="notice storage-notice" role="status">
      This browser isn't letting DJ Experience save anything (private browsing or blocked site data can do this), so your settings and progress will reset when you close the page.
    </p>
  );
}
