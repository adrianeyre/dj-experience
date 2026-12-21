import { describe, expect, it } from 'vitest';
import type { EngineCommand } from '@dj-experience/audio-engine';
import type { FileHandle } from '../src/app/library/library.ts';
import {
  createMusicFolderStore,
  findMusicFile,
  loadMusicFile,
  MAX_MUSIC_FILES,
  MUSIC_FOLDER_KEY,
  readDirectory,
  treeFromFiles,
  type DirectoryHandle,
  type MusicNode,
} from '../src/app/library/music-folder.ts';
import { isAudioFileName } from '../src/app/pick-file.ts';
import type { Entry, Repository } from '../src/app/storage/repository.ts';

/** The Music Folder: the player's own audio files as a tree, to drag onto a Deck. */

type Tree = { [name: string]: Tree | string };

function fileHandle(name: string, body = name): FileHandle {
  return { kind: 'file', name, getFile: async () => new File([body], name, { type: 'audio/wav' }) };
}

function directory(name: string, tree: Tree, permission: PermissionState = 'granted', ask: PermissionState = 'granted'): DirectoryHandle & { asked: number } {
  const handle = {
    kind: 'directory' as const,
    name,
    asked: 0,
    async *values() {
      for (const [entry, value] of Object.entries(tree)) yield typeof value === 'string' ? fileHandle(entry, value) : directory(entry, value);
    },
    queryPermission: async () => permission,
    async requestPermission() {
      handle.asked += 1;
      permission = ask;
      return ask;
    },
  };
  return handle;
}

/** The tree as nested names, folders as objects and files as their names. */
function shape(children: readonly MusicNode[]): unknown[] {
  return children.map((node) => (node.kind === 'folder' ? { [node.name]: shape(node.children) } : node.name));
}

function memoryRepository(initial: Record<string, unknown> = {}): Repository & { saved: Map<string, unknown> } {
  const saved = new Map(Object.entries(initial));
  return {
    saved,
    get: async (_collection, key) => saved.get(key),
    set: async (_collection, key, value) => void saved.set(key, value),
    list: async () => [...saved].map(([key, value]): Entry => ({ key, value })),
    delete: async (_collection, key) => void saved.delete(key),
  };
}

/** A file as a folder input gives it, with its path from the folder chosen. */
const relativeFile = (path: string) => Object.assign(new File(['x'], path.split('/').at(-1)!), { webkitRelativePath: path });

const MUSIC: Tree = {
  'Track 10.mp3': 'x',
  'Track 2.mp3': 'x',
  'cover.jpg': 'x',
  '.DS_Store': 'x',
  House: { 'deep.FLAC': 'x', Old: { 'classic.wav': 'x' } },
  Empty: { 'notes.txt': 'x' },
  '.hidden': { 'secret.mp3': 'x' },
  ambient: { 'calm.ogg': 'x' },
};

describe('the Music Folder', () => {
  it('knows the audio file types the game loads', () => {
    expect(['a.mp3', 'B.WAV', 'c.m4a', 'd.flac', 'e.opus', 'f.aiff'].every(isAudioFileName)).toBe(true);
    expect(['a.txt', 'cover.jpg', 'mp3', 'song.mp3.part'].some(isAudioFileName)).toBe(false);
  });

  it('reads a folder into a tree of its audio files: folders first, in name order, no hidden entries or folders without audio', async () => {
    const tree = await readDirectory(directory('Music', MUSIC));
    expect(tree.files).toBe(5);
    expect(tree.truncated).toBe(false);
    expect(tree.root.name).toBe('Music');
    expect(shape(tree.root.children)).toEqual([{ ambient: ['calm.ogg'] }, { House: [{ Old: ['classic.wav'] }, 'deep.FLAC'] }, 'Track 2.mp3', 'Track 10.mp3']);
    const classic = findMusicFile(tree.root, 'House/Old/classic.wav');
    expect(classic?.path).toBe('House/Old/classic.wav');
    expect(classic?.handle?.name).toBe('classic.wav');
    expect(await classic?.file().then((file) => file.name)).toBe('classic.wav');
    expect(findMusicFile(tree.root, 'House')).toBeNull();
    expect(findMusicFile(tree.root, 'House/missing.mp3')).toBeNull();
  });

  it('stops at a limit, so a whole disk can’t stall the page', async () => {
    const many: Tree = Object.fromEntries(Array.from({ length: MAX_MUSIC_FILES + 3 }, (_, index) => [`${index}.mp3`, 'x']));
    const tree = await readDirectory(directory('Huge', many));
    expect(tree.files).toBe(MAX_MUSIC_FILES);
    expect(tree.truncated).toBe(true);
  });

  it('builds the same tree from a folder input’s files, where there’s no directory picker', async () => {
    const tree = treeFromFiles([
      relativeFile('Music/Track 10.mp3'),
      relativeFile('Music/House/deep.flac'),
      relativeFile('Music/House/Old/classic.wav'),
      relativeFile('Music/cover.jpg'),
      relativeFile('Music/.hidden/secret.mp3'),
      relativeFile('Music/Track 2.mp3'),
    ]);
    expect(tree.root.name).toBe('Music');
    expect(tree.files).toBe(4);
    expect(shape(tree.root.children)).toEqual([{ House: [{ Old: ['classic.wav'] }, 'deep.flac'] }, 'Track 2.mp3', 'Track 10.mp3']);
    const deep = findMusicFile(tree.root, 'House/deep.flac');
    expect(deep?.handle).toBeNull();
    expect(await deep?.file().then((loaded) => loaded.name)).toBe('deep.flac');
  });

  it('remembers a chosen folder, and shows it again next visit', async () => {
    const music = directory('Music', MUSIC);
    const repository = memoryRepository();
    const store = createMusicFolderStore({ picker: async () => music });
    await store.load(repository);
    expect(store.getState()).toEqual({ status: 'none' });

    await store.choose();
    expect(store.getState()).toMatchObject({ status: 'ready', files: 5, saved: true });
    expect(repository.saved.get(MUSIC_FOLDER_KEY)).toBe(music);
    expect(store.find('ambient/calm.ogg')?.name).toBe('calm.ogg');

    const nextVisit = createMusicFolderStore();
    await nextVisit.load(repository);
    expect(nextVisit.getState()).toMatchObject({ status: 'ready', files: 5 });

    nextVisit.forget();
    expect(nextVisit.getState()).toEqual({ status: 'none' });
    expect(repository.saved.has(MUSIC_FOLDER_KEY)).toBe(false);
  });

  it('asks again for permission to read a saved folder, from a click', async () => {
    const music = directory('Music', MUSIC, 'prompt', 'granted');
    const store = createMusicFolderStore();
    await store.load(memoryRepository({ [MUSIC_FOLDER_KEY]: music }));
    expect(store.getState()).toEqual({ status: 'reconnect', name: 'Music' });

    await store.reconnect();
    expect(music.asked).toBe(1);
    expect(store.getState()).toMatchObject({ status: 'ready', files: 5 });
  });

  it('stays waiting when the player says no', async () => {
    const store = createMusicFolderStore();
    await store.load(memoryRepository({ [MUSIC_FOLDER_KEY]: directory('Music', MUSIC, 'prompt', 'denied') }));
    await store.reconnect();
    expect(store.getState()).toEqual({ status: 'reconnect', name: 'Music' });
  });

  it('does nothing when the player cancels the picker', async () => {
    const store = createMusicFolderStore({
      picker: () => Promise.reject(new DOMException('The user aborted a request.', 'AbortError')),
    });
    await store.choose();
    expect(store.getState()).toEqual({ status: 'none' });
  });

  it('says so when a folder input’s folder has no audio in it', () => {
    const store = createMusicFolderStore();
    store.chooseFiles([relativeFile('Docs/notes.txt')]);
    expect(store.getState()).toEqual({ status: 'failed', message: 'That folder has no audio files in it.' });
  });

  it('loads a file onto a Deck through the command API, with its handle for the Library', async () => {
    const tree = await readDirectory(directory('Music', MUSIC));
    const sent: EngineCommand[] = [];
    await loadMusicFile({ send: (command) => void sent.push(command) }, 'right', findMusicFile(tree.root, 'House/deep.FLAC')!);
    expect(sent).toEqual([{ type: 'deck.load', deck: 'right', file: expect.any(File), fileName: 'deep.FLAC' }]);
  });
});
