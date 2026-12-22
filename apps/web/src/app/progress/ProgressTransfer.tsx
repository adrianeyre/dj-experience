import { ACHIEVEMENTS, type Progress } from '@dj-experience/game';
import { useEffect, useId, useRef, useState } from 'react';
import { formatPoints } from '../format.ts';
import { exportProgress, PROGRESS_FILE_MAX_BYTES, progressFileName, progressFileText, readProgressFile } from './progress-file.ts';
import { getProgress, progressStore } from './progress.ts';
import { boothSave } from '../sampler/app-sampler.ts';
import type { SavedBooth } from '../sampler/booth-save.ts';

type Message = { kind: 'done' | 'error'; text: string };

const achievementCount = (progress: Progress) => ACHIEVEMENTS.filter((achievement) => achievement.id in progress.achievements).length;

/** Starts a download of some text, as a file, without leaving the page. */
function download(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked once the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** One side of the comparison in the confirmation: XP, Sets played and Achievements. */
function ProgressFigures({ progress }: { progress: Progress }) {
  return (
    <dl className="progress-figures">
      <div>
        <dt>XP</dt>
        <dd>{formatPoints(progress.xp)}</dd>
      </div>
      <div>
        <dt>Sets played</dt>
        <dd>{formatPoints(progress.setsPlayed)}</dd>
      </div>
      <div>
        <dt>Achievements</dt>
        <dd>
          {achievementCount(progress)} of {ACHIEVEMENTS.length}
        </dd>
      </div>
    </dl>
  );
}

/** Asks before an import replaces the player's Progress, showing both. */
function ReplaceProgressDialog({ current, imported, onReplace, onKeep }: { current: Progress; imported: Progress; onReplace: () => void | Promise<void>; onKeep: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="track-picker progress-replace"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onKeep();
      }}
    >
      <h2 id={titleId}>Replace your progress?</h2>
      <p>Importing replaces the progress saved in this browser with the progress in the file. This can't be undone, so export your progress first if you want to keep it.</p>
      <div className="progress-compare">
        <section aria-label="Your progress now">
          <h3>Now</h3>
          <ProgressFigures progress={current} />
        </section>
        <section aria-label="Progress in the file">
          <h3>In the file</h3>
          <ProgressFigures progress={imported} />
        </section>
      </div>
      <div className="button-row">
        <button type="button" className="primary" onClick={() => void onReplace()}>
          Replace my progress
        </button>
        <button type="button" onClick={onKeep}>
          Keep my progress
        </button>
      </div>
    </dialog>
  );
}

/**
 * Export and import of Progress (#91, ADR-0020, ADR-0044): moves it to
 * another browser or device as a JSON file. Importing asks first, because it
 * replaces the Progress saved here.
 */
export function ProgressTransfer() {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ progress: Progress; booth: SavedBooth | null } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const exportFile = () => {
    const now = new Date();
    download(progressFileText(exportProgress(getProgress(), now, { booth: boothSave.current() })), progressFileName(now));
    setMessage({ kind: 'done', text: 'Progress exported. Import the file in another browser to carry on there.' });
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    if (file.size > PROGRESS_FILE_MAX_BYTES) {
      setMessage({ kind: 'error', text: "That file is too big to be a DJ Experience progress file. Choose a file made with Export progress." });
      return;
    }
    const result = readProgressFile(await file.text());
    if (!result.ok) setMessage({ kind: 'error', text: result.message });
    else setPending({ progress: result.progress, booth: result.booth });
  };

  return (
    <div className="progress-transfer">
      <div className="button-row">
        <button type="button" onClick={exportFile}>
          Export progress
        </button>
        <button type="button" onClick={() => input.current?.click()}>
          Import progress
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="import-progress-file"
          aria-label="Progress file to import"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            // Cleared, so choosing the same file again still imports it.
            event.currentTarget.value = '';
            void importFile(file);
          }}
        />
      </div>
      {message?.kind === 'error' && (
        <p className="progress-transfer-error" role="alert">
          {message.text}
        </p>
      )}
      {message?.kind === 'done' && (
        <p className="muted" role="status">
          {message.text}
        </p>
      )}
      {pending && (
        <ReplaceProgressDialog
          current={getProgress()}
          imported={pending.progress}
          onReplace={async () => {
            setPending(null);
            await progressStore.replace(pending.progress);
            // A file without a saved Booth (schema 2) leaves the Booth as it is.
            if (pending.booth) await boothSave.replace(pending.booth);
            setMessage({ kind: 'done', text: 'Progress imported.' });
          }}
          onKeep={() => {
            setPending(null);
            setMessage({ kind: 'done', text: "Import cancelled. Your progress hasn't changed." });
          }}
        />
      )}
    </div>
  );
}
