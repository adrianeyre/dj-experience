/**
 * The Music Folder: a folder of the player's own audio files, shown as a tree
 * in the Tracks in this Set panel so a file can be dragged onto a Deck (or
 * loaded with a button). Like every file the player loads, nothing leaves the
 * device (ADR-0017).
 *
 * Where the browser has the File System Access API (Chromium), the folder is
 * opened with `showDirectoryPicker` and its handle is saved, so it's there
 * again next time: after a reload the browser asks once more for permission to
 * read it. Elsewhere a folder input reads the files for this visit only.
 */
import type { DeckId, Engine } from '@dj-experience/audio-engine';
import { isAudioFileName } from '../pick-file.ts';
import type { Repository } from '../storage/repository.ts';
import { loadOntoDeck } from './connect.ts';
import type { FileHandle } from './library.ts';

/** Where the saved folder handle lives in the settings collection. */
export const MUSIC_FOLDER_KEY = 'musicFolder';
/** The drag type a Music Folder file carries, with its path as the data. */
export const MUSIC_FILE_DRAG_TYPE = 'application/x-dj-experience-music-file';
/** The most files read from a folder, so a whole disk can't stall the page. */
export const MAX_MUSIC_FILES = 5000;
/** How many folders deep the tree goes. */
export const MAX_MUSIC_DEPTH = 8;

/** The parts of a `FileSystemDirectoryHandle` the Music Folder uses. */
export interface DirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<DirectoryHandle | FileHandle>;
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
}

export interface MusicFile {
  readonly kind: 'file';
  readonly name: string;
  /** The file's path from the folder, which names it in the tree and while it's dragged. */
  readonly path: string;
  /** Its handle on Chromium, kept in the Library in place of a copy (ADR-0019). */
  readonly handle: FileHandle | null;
  file(): Promise<File>;
}

export interface MusicSubfolder {
  readonly kind: 'folder';
  readonly name: string;
  readonly path: string;
  /** Folders first, then files, each in name order. */
  readonly children: readonly MusicNode[];
}

export type MusicNode = MusicFile | MusicSubfolder;

export type MusicFolderState =
  | { status: 'none' }
  /** A saved folder the browser needs permission to read again. */
  | { status: 'reconnect'; name: string }
  | { status: 'reading'; name: string }
  /** `truncated`: the folder held more audio files than are shown. `saved`: it comes back next visit. */
  | { status: 'ready'; root: MusicSubfolder; files: number; truncated: boolean; saved: boolean }
  | { status: 'failed'; message: string };

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' }) => Promise<DirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const hidden = (name: string) => name.startsWith('.');

function sortChildren(children: MusicNode[]): MusicNode[] {
  return children.toSorted((a, b) => (a.kind === b.kind ? byName.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1));
}

const joinPath = (parent: string, name: string) => (parent === '' ? name : `${parent}/${name}`);

/** Reads a folder handle into a tree of its audio files, leaving out hidden entries and folders with no audio. */
export async function readDirectory(directory: DirectoryHandle): Promise<{ root: MusicSubfolder; files: number; truncated: boolean }> {
  let files = 0;
  let truncated = false;
  const read = async (folder: DirectoryHandle, path: string, depth: number): Promise<MusicSubfolder> => {
    const children: MusicNode[] = [];
    for await (const entry of folder.values()) {
      if (hidden(entry.name)) continue;
      if (files >= MAX_MUSIC_FILES) {
        truncated = true;
        break;
      }
      const entryPath = joinPath(path, entry.name);
      if (entry.kind === 'directory') {
        if (depth >= MAX_MUSIC_DEPTH) {
          truncated = true;
          continue;
        }
        const sub = await read(entry, entryPath, depth + 1);
        if (sub.children.length > 0) children.push(sub);
      } else if (isAudioFileName(entry.name)) {
        files += 1;
        const handle = entry;
        children.push({ kind: 'file', name: entry.name, path: entryPath, handle, file: () => handle.getFile() });
      }
    }
    return { kind: 'folder', name: folder.name, path, children: sortChildren(children) };
  };
  const root = await read(directory, '', 0);
  return { root, files, truncated };
}

interface Building {
  name: string;
  path: string;
  folders: Map<string, Building>;
  files: MusicFile[];
}

const makeFolder = (name: string, path: string): Building => ({ name, path, folders: new Map(), files: [] });

const finishFolder = (folder: Building): MusicSubfolder => ({
  kind: 'folder',
  name: folder.name,
  path: folder.path,
  children: sortChildren([...[...folder.folders.values()].map(finishFolder), ...folder.files]),
});

/**
 * Builds the tree from a folder input's files, by each one's
 * `webkitRelativePath` (its first part is the folder chosen).
 */
export function treeFromFiles(list: Iterable<File>): { root: MusicSubfolder; files: number; truncated: boolean } {
  let root: Building | null = null;
  let files = 0;
  let truncated = false;
  for (const file of list) {
    const parts = (file.webkitRelativePath || file.name).split('/').filter((part) => part !== '');
    if (parts.length === 0 || parts.some(hidden) || !isAudioFileName(file.name)) continue;
    if (files >= MAX_MUSIC_FILES) {
      truncated = true;
      break;
    }
    // A bare file (no relative path) sits in an unnamed root.
    const rootName = parts.length > 1 ? parts[0]! : '';
    root ??= makeFolder(rootName, '');
    const folders = parts.slice(parts.length > 1 ? 1 : 0, -1);
    if (folders.length > MAX_MUSIC_DEPTH) {
      truncated = true;
      continue;
    }
    let at = root;
    for (const name of folders) {
      let next = at.folders.get(name);
      if (!next) at.folders.set(name, (next = makeFolder(name, joinPath(at.path, name))));
      at = next;
    }
    files += 1;
    at.files.push({ kind: 'file', name: file.name, path: joinPath(at.path, file.name), handle: null, file: () => Promise.resolve(file) });
  }
  return { root: finishFolder(root ?? makeFolder('', '')), files, truncated };
}

/** The file at a path in the tree, or null. */
export function findMusicFile(root: MusicSubfolder, path: string): MusicFile | null {
  let at: MusicSubfolder = root;
  const parts = path.split('/');
  for (const [index, part] of parts.entries()) {
    const child = at.children.find((node) => node.name === part);
    if (!child) return null;
    if (index === parts.length - 1) return child.kind === 'file' ? child : null;
    if (child.kind !== 'folder') return null;
    at = child;
  }
  return null;
}

const isDirectoryHandle = (value: unknown): value is DirectoryHandle =>
  typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'directory' && typeof (value as { values?: unknown }).values === 'function';

export interface MusicFolderStore {
  getState(): MusicFolderState;
  subscribe(listener: () => void): () => void;
  /** Reads the saved folder, if there is one and the browser still lets the page read it. */
  load(repository: Repository): Promise<void>;
  /** Asks the player for a folder with the directory picker (Chromium). */
  choose(): Promise<void>;
  /** Shows the files from a folder input (browsers without the directory picker). */
  chooseFiles(files: Iterable<File>): void;
  /** Asks again for permission to read the saved folder. Call it from a click. */
  reconnect(): Promise<void>;
  /** Reads the folder again, for files added since. */
  refresh(): Promise<void>;
  /** Stops showing the folder, and forgets the saved one. */
  forget(): void;
  /** The file at a path in the folder shown, or null. */
  find(path: string): MusicFile | null;
}

export function createMusicFolderStore({ picker }: { picker?: () => Promise<DirectoryHandle> } = {}): MusicFolderStore {
  let state: MusicFolderState = { status: 'none' };
  let directory: DirectoryHandle | null = null;
  let repository: Repository | null = null;
  // Each read gets a number, so an older read that finishes late is ignored.
  let reads = 0;
  const listeners = new Set<() => void>();
  const change = (next: MusicFolderState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const pick = picker ?? (() => (window as DirectoryPickerWindow).showDirectoryPicker!({ id: 'music-folder', mode: 'read' }));

  const read = async (handle: DirectoryHandle) => {
    const thisRead = ++reads;
    change({ status: 'reading', name: handle.name });
    try {
      const tree = await readDirectory(handle);
      if (thisRead === reads) change({ status: 'ready', ...tree, saved: true });
    } catch (error) {
      if (thisRead === reads) change({ status: 'failed', message: `“${handle.name}” couldn't be read: ${error instanceof Error ? error.message : String(error)}` });
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async load(from) {
      repository = from;
      const saved = await from.get('settings', MUSIC_FOLDER_KEY);
      if (!isDirectoryHandle(saved) || directory) return;
      directory = saved;
      const permission = await saved.queryPermission?.({ mode: 'read' }).catch(() => 'prompt' as const);
      if (permission === undefined || permission === 'granted') await read(saved);
      else change({ status: 'reconnect', name: saved.name });
    },
    async choose() {
      let handle: DirectoryHandle;
      try {
        handle = await pick();
      } catch {
        return; // The player cancelled.
      }
      directory = handle;
      void repository?.set('settings', MUSIC_FOLDER_KEY, handle);
      await read(handle);
    },
    chooseFiles(files) {
      reads += 1;
      directory = null;
      const tree = treeFromFiles(files);
      change(tree.files === 0 ? { status: 'failed', message: 'That folder has no audio files in it.' } : { status: 'ready', ...tree, saved: false });
    },
    async reconnect() {
      if (!directory) return;
      const permission = await directory.requestPermission?.({ mode: 'read' }).catch(() => 'denied' as const);
      if (permission === undefined || permission === 'granted') await read(directory);
      else change({ status: 'reconnect', name: directory.name });
    },
    async refresh() {
      if (directory) await read(directory);
    },
    forget() {
      reads += 1;
      directory = null;
      void repository?.delete('settings', MUSIC_FOLDER_KEY);
      change({ status: 'none' });
    },
    find(path) {
      return state.status === 'ready' ? findMusicFile(state.root, path) : null;
    },
  };
}

export const musicFolder: MusicFolderStore = createMusicFolderStore();

/**
 * Loads a Music Folder file onto a Deck, through the Library like the
 * other pickers. Rejects if the file can't be read any more (moved or deleted).
 */
export async function loadMusicFile(engine: Pick<Engine, 'send'>, deck: DeckId, music: MusicFile): Promise<void> {
  const file = await music.file();
  loadOntoDeck(engine, deck, file, { fileName: file.name, handle: music.handle });
}
