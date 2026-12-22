import { fileExtension } from '@dj-experience/audio-engine';
import { downloadBlob, formatBytes } from '../recording/download.ts';
import { clipFileName, useCapture } from '../recording/set-capture.ts';
import { formatTimestamp } from '../recording/tracklist.ts';
import { RecordingDownloads } from './RecordingPanel.tsx';

/**
 * The Set's recordings and Highlight Clips on the Set Summary (PRD §8.6,
 * §11), each ready to download. They're kept in this tab until the next Set
 * starts; nothing is uploaded.
 */
export function SetCaptures() {
  const { recordings, clips, finishing } = useCapture();
  return (
    <section className="set-summary-unlocks set-captures" aria-label="Recordings and Highlight Clips">
      <h3>Recordings and Highlight Clips</h3>
      {finishing && <p className="muted">Saving the recording…</p>}
      {recordings.length > 0 && (
        <ul className="recording-files" aria-label="Recordings">
          {recordings.map((recording) => (
            <RecordingDownloads key={recording.id} recording={recording} />
          ))}
        </ul>
      )}
      {clips.length > 0 && (
        <ul className="recording-files" aria-label="Highlight Clips">
          {clips.map((clip) => (
            <li key={clip.id} className="recording-file">
              <span className="recording-file-name">
                {clip.label} · {formatTimestamp(clip.seconds)} · {fileExtension(clip.mimeType).toUpperCase()} · {formatBytes(clip.blob.size)}
              </span>
              <span className="recording-file-actions">
                <button type="button" onClick={() => downloadBlob(clip.blob, clipFileName(clip))}>
                  Download the clip
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!finishing && recordings.length === 0 && clips.length === 0 && (
        <p className="muted">Nothing recorded this time. Record a Set from the HUD; a Drop at high Crowd Energy keeps a Highlight Clip.</p>
      )}
      <p className="muted">Kept in this tab until the next Set starts. Nothing is uploaded.</p>
    </section>
  );
}
