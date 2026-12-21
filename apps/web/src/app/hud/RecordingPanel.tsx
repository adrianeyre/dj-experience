import { fileExtension, type RecordingFormat } from '@dj-experience/audio-engine';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useSetState } from '../game.ts';
import { downloadBlob, formatBytes } from '../recording/download.ts';
import { compressedMimeType, startRecording, stopRecording, useCapture, type SetRecording } from '../recording/set-capture.ts';
import { formatTimestamp } from '../recording/tracklist.ts';

/** How long the recording has run, updated every second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="recording-elapsed">{formatTimestamp((now - since) / 1000)}</span>;
}

/** A finished recording's two downloads: the audio and its Tracklist. */
export function RecordingDownloads({ recording }: { recording: SetRecording }) {
  return (
    <li className="recording-file" data-format={recording.format}>
      <span className="recording-file-name">
        {formatTimestamp(recording.seconds)} · {fileExtension(recording.mimeType).toUpperCase()} · {formatBytes(recording.blob.size)}
      </span>
      <span className="recording-file-actions">
        <button type="button" onClick={() => downloadBlob(recording.blob, recording.fileName)}>
          Download the recording
        </button>
        <button type="button" onClick={() => downloadBlob(new Blob([recording.tracklist], { type: 'text/plain;charset=utf-8' }), recording.tracklistFileName)}>
          Download the Tracklist
        </button>
      </span>
    </li>
  );
}

const HIGHLIGHT_STATUS: Record<string, string> = {
  off: 'Highlight Clips are off in the settings.',
  waiting: 'Highlight Clips start with the 3D view.',
  unsupported: 'This browser can’t keep Highlight Clips.',
  failed: 'Highlight Clips stopped.',
};

/**
 * Recording in the HUD (PRD §11, ADR-0026): record the master in the
 * browser's compressed format or as lossless WAV, stop, and download the file
 * with its Tracklist. The recording stops when the Set ends, and stays
 * downloadable on the Set Summary. It also says how many Highlight Clips this
 * Set has kept (PRD §8.6). Nothing is uploaded.
 *
 * It sits in the Booth's bottom right corner with the Photo Mode button, and
 * folds away to one button, so it doesn't cover the gear until it's wanted.
 * While a recording runs, the folded button shows it and stops it.
 */
export function RecordingPanel() {
  const { phase } = useSetState();
  const capture = useCapture();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<RecordingFormat>(() => (compressedMimeType() ? 'compressed' : 'wav'));
  const formatName = useId();
  if (phase !== 'playing') return null;
  const compressed = compressedMimeType();
  const { recording, finishing, recordings, clips, highlights, error } = capture;
  const live = recording && (
    <span className="recording-live" role="status">
      <span className="recording-dot" aria-hidden="true" /> Recording <Elapsed since={recording.startedAt} />
    </span>
  );
  const stop = (
    <button type="button" className="recording-stop" onClick={() => void stopRecording()}>
      Stop recording
    </button>
  );
  const errorLine = error && (
    <p className="recording-error" role="alert">
      {error}
    </p>
  );

  if (!open) {
    return (
      <section className="recording-hud recording-hud-closed" aria-label="Recording" data-recording={recording !== null}>
        {recording ? (
          <>
            {live}
            {stop}
          </>
        ) : (
          <button type="button" className="recording-open" aria-expanded={false} onClick={() => setOpen(true)}>
            {finishing ? 'Saving the recording…' : `Record${recordings.length > 0 ? ` · ${recordings.length} ready` : ''}`}
          </button>
        )}
        {errorLine}
      </section>
    );
  }

  return (
    <section className="recording-hud" aria-label="Recording" data-recording={recording !== null}>
      <div className="recording-heading">
        <h2 className="recording-label">Record</h2>
        {live}
        <button type="button" className="recording-close" aria-expanded onClick={() => setOpen(false)} aria-label="Fold the recorder away">
          ×
        </button>
      </div>
      {recording ? (
        stop
      ) : (
        <>
          <fieldset className="recording-formats" disabled={finishing}>
            <legend className="visually-hidden">Recording format</legend>
            <label>
              <input type="radio" name={formatName} value="compressed" checked={format === 'compressed'} disabled={!compressed} onChange={() => setFormat('compressed')} />
              {compressed ? `Compressed (${fileExtension(compressed).toUpperCase()})` : 'Compressed (not in this browser)'}
            </label>
            <label>
              <input type="radio" name={formatName} value="wav" checked={format === 'wav'} onChange={() => setFormat('wav')} />
              WAV <span className="muted">lossless, about 100 MB per 10 minutes</span>
            </label>
          </fieldset>
          <button type="button" className="recording-start" disabled={finishing} onClick={() => startRecording(format)}>
            {finishing ? 'Saving the recording…' : 'Record the Set'}
          </button>
        </>
      )}
      {recordings.length > 0 && (
        <ul className="recording-files" aria-label="Recordings this Set">
          {recordings.map((item) => (
            <RecordingDownloads key={item.id} recording={item} />
          ))}
        </ul>
      )}
      <p className="recording-note">
        {highlights === 'on' ? `Highlight Clips kept: ${clips.length}. ` : `${HIGHLIGHT_STATUS[highlights] ?? ''} `}
        Files stay on this device.
      </p>
      {errorLine}
    </section>
  );
}

/** The Booth's bottom right corner: Photo Mode and the recorder. Photo Mode has its own toolbar, so the corner steps aside while it's on. */
export function CaptureCorner({ children }: { children: ReactNode }) {
  return <div className="capture-corner">{children}</div>;
}
