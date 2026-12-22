/**
 * Picks a local audio file with the File System Access API where the browser
 * has it (Chromium), falling back to a file input elsewhere (PRD §5). The file
 * stays on the device (ADR-0017). On Chromium the file's handle comes back
 * too, so the Library can keep the handle rather than a copy (ADR-0019).
 */
import type { FileHandle } from './library/library.ts';

interface FilePickerWindow {
  showOpenFilePicker?: (options: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileHandle[]>;
}

/** The audio file types the game can load. */
export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.aif', '.aiff'] as const;

/** Whether a file's name ends in one of the audio file types the game can load. */
export function isAudioFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return AUDIO_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export interface PickedFile {
  file: File;
  /** The file's handle, where the browser has the File System Access API. */
  handle: FileHandle | null;
}

export function supportsFilePicker(): boolean {
  return typeof (window as FilePickerWindow).showOpenFilePicker === 'function';
}

/** Resolves to the chosen file and its handle, or null if the player cancels. */
export async function pickAudioFile(): Promise<PickedFile | null> {
  try {
    const [handle] = await (window as FilePickerWindow).showOpenFilePicker!({
      multiple: false,
      types: [{ description: 'Audio', accept: { 'audio/*': [...AUDIO_EXTENSIONS] } }],
    });
    return handle ? { file: await handle.getFile(), handle } : null;
  } catch {
    return null;
  }
}

interface HandleDataTransferItem extends DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
}

/**
 * The first file dropped, with its handle where the browser gives one
 * (Chromium). The handle has to be asked for while the drop event runs.
 */
export function droppedFile(transfer: DataTransfer): Promise<PickedFile | null> {
  const file = transfer.files[0];
  if (!file) return Promise.resolve(null);
  const item = [...transfer.items].find((candidate) => candidate.kind === 'file') as HandleDataTransferItem | undefined;
  const asking = item?.getAsFileSystemHandle?.();
  if (!asking) return Promise.resolve({ file, handle: null });
  return asking.then(
    (handle) => ({ file, handle: handle?.kind === 'file' ? (handle as unknown as FileHandle) : null }),
    () => ({ file, handle: null }),
  );
}
