import { DECK_IDS, type DeckId } from '@dj-experience/audio-engine';
import { useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { engine } from '../engine.ts';
import {
  loadMusicFile,
  MUSIC_FILE_DRAG_TYPE,
  musicFolder as appMusicFolder,
  supportsDirectoryPicker,
  type MusicFile,
  type MusicFolderStore,
  type MusicNode,
  type MusicSubfolder,
} from '../library/music-folder.ts';

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

/**
 * The Music Folder as a tree, in the Tracks in this Set panel: drag an audio
 * file onto the left or right half of the Booth to load it onto that Deck,
 * or use its Left and Right buttons (from the keyboard, or on a touch screen).
 */
export function MusicFolderTree({ store = appMusicFolder }: { store?: MusicFolderStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const choose = () => {
    setProblem(null);
    if (supportsDirectoryPicker()) void store.choose();
    else input.current?.click();
  };
  const load = (deck: DeckId, file: MusicFile) => {
    setProblem(null);
    loadMusicFile(engine, deck, file).catch(() => setProblem(`“${file.name}” couldn't be read. It may have been moved or deleted: refresh the folder.`));
  };

  return (
    <section className="music-folder" aria-label="Music Folder">
      <div className="music-folder-head">
        <h3 className="music-folder-title">Music Folder</h3>
        <div className="music-folder-actions">
          {state.status === 'ready' && state.saved && (
            <button type="button" onClick={() => void store.refresh()}>
              Refresh
            </button>
          )}
          {(state.status === 'ready' || state.status === 'reconnect') && (
            <button type="button" onClick={() => store.forget()}>
              Close
            </button>
          )}
          <button type="button" onClick={choose}>
            {state.status === 'none' ? 'Choose a folder' : 'Change folder'}
          </button>
        </div>
      </div>
      {state.status === 'none' && <p className="muted">Choose a folder of your music to see it here, then drag a file onto the left or right half of the Booth.</p>}
      {state.status === 'reconnect' && (
        <p className="music-folder-reconnect">
          <button type="button" className="primary" onClick={() => void store.reconnect()}>
            Open “{state.name}” again
          </button>{' '}
          <span className="muted">Your browser asks before the game reads it again.</span>
        </p>
      )}
      {state.status === 'reading' && (
        <p className="muted" role="status">
          Reading “{state.name}”…
        </p>
      )}
      {state.status === 'failed' && (
        <p className="music-folder-problem" role="alert">
          {state.message}
        </p>
      )}
      {state.status === 'ready' && (
        <>
          <p className="muted music-folder-count">
            {state.files} audio {state.files === 1 ? 'file' : 'files'}
            {state.truncated ? ' (the first ones only: the folder has more)' : ''}. Drag one onto a Deck.
          </p>
          <ul className="music-folder-tree" aria-label={state.root.name || 'Music Folder'}>
            {state.root.children.map((node) => (
              <TreeNode key={node.path} node={node} onLoad={load} />
            ))}
          </ul>
        </>
      )}
      {problem && (
        <p className="music-folder-problem" role="alert">
          {problem}
        </p>
      )}
      <input
        ref={input}
        className="visually-hidden"
        type="file"
        tabIndex={-1}
        aria-label="Choose a Music Folder"
        multiple
        {...{ webkitdirectory: '' }}
        onChange={(event) => {
          const files = event.currentTarget.files;
          if (files && files.length > 0) store.chooseFiles([...files]);
          event.currentTarget.value = '';
        }}
      />
    </section>
  );
}

function TreeNode({ node, onLoad }: { node: MusicNode; onLoad: (deck: DeckId, file: MusicFile) => void }) {
  return node.kind === 'folder' ? <FolderNode folder={node} onLoad={onLoad} /> : <FileNode file={node} onLoad={onLoad} />;
}

function FolderNode({ folder, onLoad }: { folder: MusicSubfolder; onLoad: (deck: DeckId, file: MusicFile) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="music-folder-folder" data-path={folder.path}>
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <span className="music-folder-icon" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          {folder.name}
        </summary>
        {/* Rendered only when open, so a big folder doesn't build thousands of rows at once. */}
        {open && (
          <ul>
            {folder.children.map((node) => (
              <TreeNode key={node.path} node={node} onLoad={onLoad} />
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

function FileNode({ file, onLoad }: { file: MusicFile; onLoad: (deck: DeckId, file: MusicFile) => void }) {
  const onDragStart = (event: DragEvent<HTMLElement>) => {
    event.dataTransfer.setData(MUSIC_FILE_DRAG_TYPE, file.path);
    event.dataTransfer.setData('text/plain', file.name);
    event.dataTransfer.effectAllowed = 'copy';
  };
  return (
    <li className="music-folder-file" data-path={file.path}>
      <span className="music-folder-file-name" draggable onDragStart={onDragStart} title={`Drag “${file.name}” onto a Deck`}>
        <span className="music-folder-icon" aria-hidden="true">
          ♪
        </span>
        {file.name}
      </span>
      <span className="music-folder-load">
        {DECK_IDS.map((deck) => (
          <button key={deck} type="button" aria-label={`Load ${file.name} onto the ${DECK_NAMES[deck]}`} onClick={() => onLoad(deck, file)}>
            {deck === 'left' ? 'L' : 'R'}
          </button>
        ))}
      </span>
    </li>
  );
}
