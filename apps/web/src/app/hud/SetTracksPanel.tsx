import { GENRES, isGenre } from '@dj-experience/game';
import { useId, useState, useSyncExternalStore } from 'react';
import { useSetState } from '../game.ts';
import { setTracks, SOURCE_LABELS, type SetTrack, type SetTrackList } from '../set-tracks.ts';
import { Select } from '../ui/Select.tsx';
import { MusicFolderTree } from './MusicFolderTree.tsx';

/**
 * The Tracks loaded for this Set, with each one's Genre and Key (PRD §5,
 * ADR-0021). They come from the file's tags; the player can set or change
 * either here, and the change lasts for this Set. Requests ask only for
 * Genres listed here, and Venue Genre fit reads them. Above them, the
 * player's Music Folder, to drag files from onto a Deck.
 */
export function SetTracksPanel({ list = setTracks }: { list?: SetTrackList }) {
  const tracks = useSyncExternalStore(list.subscribe, list.getTracks, list.getTracks);
  const { phase } = useSetState();
  if (phase !== 'playing') return null;
  return (
    // A file dropped on the panel itself isn't meant for the Deck behind it.
    <details
      className="set-tracks"
      onDragOver={(event) => event.stopPropagation()}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <summary>Tracks in this Set ({tracks.length})</summary>
      <MusicFolderTree />
      {tracks.length === 0 ? (
        <p className="muted">Load a Track onto a Deck and it appears here with its Genre and Key.</p>
      ) : (
        <ul className="set-tracks-list">
          {tracks.map((track) => (
            <SetTrackRow key={track.fileName} track={track} list={list} />
          ))}
        </ul>
      )}
      <p className="set-tracks-note">Changes last for this Set. Requests only ask for Genres in this list.</p>
    </details>
  );
}

function SetTrackRow({ track, list }: { track: SetTrack; list: SetTrackList }) {
  const id = useId();
  // What the player is typing, until they press Enter or leave the box; otherwise the Track's Key.
  const [draft, setDraft] = useState<string | null>(null);
  const key = draft ?? track.key ?? '';
  const commitKey = () => {
    if (draft !== null && draft.trim() !== (track.key ?? '')) list.setKey(track.fileName, draft.trim() === '' ? null : draft);
    setDraft(null);
  };
  return (
    <li className="set-track" data-track={track.fileName}>
      <span className="set-track-name">{track.fileName}</span>
      <label htmlFor={`${id}-genre`}>Genre</label>
      <Select
        id={`${id}-genre`}
        value={track.genre ?? ''}
        aria-describedby={`${id}-genre-source`}
        options={[{ value: '', label: 'No Genre' }, ...GENRES.map((genre) => ({ value: genre, label: genre }))]}
        onChange={(value) => list.setGenre(track.fileName, isGenre(value) ? value : null)}
      />
      <span id={`${id}-genre-source`} className="set-track-source">
        {SOURCE_LABELS[track.genreSource]}
        {track.genreSource !== 'player' && track.genreTag && !track.genre ? ` (tag says “${track.genreTag}”)` : ''}
      </span>
      <label htmlFor={`${id}-key`}>Key</label>
      <input
        id={`${id}-key`}
        type="text"
        value={key}
        placeholder="None"
        maxLength={16}
        aria-describedby={`${id}-key-source`}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commitKey}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commitKey();
        }}
      />
      <span id={`${id}-key-source`} className="set-track-source">
        {SOURCE_LABELS[track.keySource]}
      </span>
    </li>
  );
}
