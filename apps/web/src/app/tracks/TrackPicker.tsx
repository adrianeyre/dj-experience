import { DECK_IDS, normaliseKey, placeTimeline, type BeatGrid, type DeckId, type Engine, type MusicMoment } from '@dj-experience/audio-engine';
import { GENRES, isGenre, type Genre } from '@dj-experience/game';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { browse, formatBpm, SORT_LABELS, SORTS, type BrowseRow, type BrowseSort } from '../library/browse.ts';
import { loadOntoDeck } from '../library/connect.ts';
import { checkMomentRows, momentKindOptions, momentRowBar, momentRowNames, momentRows, type MomentRow } from '../library/moment-rows.ts';
import { library as appLibrary, useLibrary, type LibraryEntry, type LibraryStore } from '../library/library.ts';
import { setTracks, type SavedDetails } from '../set-tracks.ts';
import { BUNDLED_LICENCE, BUNDLED_TRACKS, browserFormat, bundledTrackId, deckTrackName, formatLength, loadBundledTrack } from './bundled.ts';
import type { BundledTrack } from './manifest.ts';
import { Select } from '../ui/Select.tsx';

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

export interface TrackPickerProps {
  deck: DeckId;
  engine: Pick<Engine, 'send' | 'getSnapshot'>;
  onClose(): void;
  /** Opens the file picker for the player's own audio file instead. */
  onChooseFile(): void;
  library?: LibraryStore;
}

/** One Track in the picker: from the Library or bundled. */
interface Row extends BrowseRow {
  id: string;
  trackId: string;
  durationSeconds: number;
  entry: LibraryEntry | null;
  bundled: BundledTrack | null;
}

/** Remembered while the page is open, so the picker reopens as the player left it. */
let lastSearch = '';
let lastSort: BrowseSort = 'title';

/**
 * Track browse and load for a Deck (PRD §3.2, §5): the player's Library and
 * the bundled Tracks, each with title, BPM, Key and Genre, to search and sort
 * by BPM, Key or Genre. From here the player loads a Track, edits its Genre,
 * Key, Drop markers and Music Moments (saved to the Library), or chooses a new file of their
 * own. A bundled Track's audio downloads only when it's chosen. Loaded lazily,
 * with the bundled Tracks' manifest, the first time a Deck's LOAD button is pressed.
 */
export default function TrackPicker({ deck, engine, onClose, onChooseFile, library = appLibrary }: TrackPickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const download = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(lastSearch);
  const [sort, setSort] = useState<BrowseSort>(lastSort);
  const [editing, setEditing] = useState<Row | null>(null);
  const [needsPermission, setNeedsPermission] = useState<ReadonlySet<string>>(new Set());
  const titleId = useId();
  const searchId = useId();
  const sortId = useId();
  const deckName = DECK_NAMES[deck];
  const entries = useLibrary(library);
  const format = useMemo(() => browserFormat(), []);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => download.current?.abort();
  }, []);

  useEffect(() => {
    lastSearch = search;
    lastSort = sort;
  }, [search, sort]);

  // Saved file handles need the player's permission again after a reload (ADR-0019).
  useEffect(() => {
    let cancelled = false;
    const handles = entries.filter((entry) => entry.source === 'handle');
    void Promise.all(handles.map(async (entry) => [entry.trackId, await library.permission(entry.trackId)] as const)).then((answers) => {
      if (!cancelled) setNeedsPermission(new Set(answers.filter(([, state]) => state !== null && state !== 'granted').map(([trackId]) => trackId)));
    });
    return () => {
      cancelled = true;
    };
  }, [entries, library]);

  const libraryRows: Row[] = entries
    .filter((entry) => entry.source !== 'bundled')
    .map((entry) => ({
      id: entry.trackId,
      trackId: entry.trackId,
      title: entry.title ?? entry.fileName,
      artist: entry.artist,
      bpm: entry.bpm,
      key: entry.key,
      genre: entry.genre,
      durationSeconds: entry.durationSeconds,
      entry,
      bundled: null,
    }));
  const bundledRows: Row[] = BUNDLED_TRACKS.map((track) => {
    const trackId = bundledTrackId(track, format);
    const entry = library.get(trackId);
    // The player's saved Genre and Key for a bundled Track win over the manifest.
    return {
      id: track.id,
      trackId,
      title: track.title,
      artist: track.artist,
      bpm: entry?.bpm ?? track.bpm,
      key: entry ? entry.key : track.key,
      genre: entry ? entry.genre : track.genre,
      durationSeconds: track.durationSeconds,
      entry,
      bundled: track,
    };
  });
  const shownLibrary = browse(libraryRows, search, sort);
  const shownBundled = browse(bundledRows, search, sort);

  const chooseBundled = async (track: BundledTrack) => {
    download.current?.abort();
    const controller = new AbortController();
    download.current = controller;
    setLoading(track.id);
    setError(null);
    try {
      await loadBundledTrack(engine, deck, track, { format, base: import.meta.env.BASE_URL, signal: controller.signal });
      onClose();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (download.current === controller) setLoading(null);
    }
  };

  const chooseFromLibrary = async (entry: LibraryEntry) => {
    download.current?.abort();
    setLoading(entry.trackId);
    setError(null);
    try {
      // On Chromium this may ask the player to allow reading the file again.
      const file = await library.openFile(entry.trackId);
      loadOntoDeck(engine, deck, file, { fileName: entry.fileName });
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      if (entry.source === 'handle') setNeedsPermission((current) => new Set([...current, entry.trackId]));
    } finally {
      setLoading(null);
    }
  };

  const table = (caption: string, rows: Row[], empty: string) => (
    <table className="track-picker-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Track</th>
          <th scope="col">Genre</th>
          <th scope="col" className="numeric">
            BPM
          </th>
          <th scope="col">Key</th>
          <th scope="col" className="numeric">
            Length
          </th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={6} className="muted">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr key={row.id} data-track-id={row.trackId}>
              <th scope="row">
                <span className="track-picker-title">{row.title}</span>
                {row.artist && <span className="muted">{row.artist}</span>}
                {needsPermission.has(row.trackId) && <span className="track-picker-permission">Allow access again when you load it</span>}
              </th>
              <td>{row.genre ?? '–'}</td>
              <td className="numeric">{formatBpm(row.bpm)}</td>
              <td>{row.key ?? '–'}</td>
              <td className="numeric">{formatLength(row.durationSeconds)}</td>
              <td className="track-picker-actions">
                <button
                  type="button"
                  aria-label={`Load “${row.title}” onto the ${deckName}`}
                  disabled={loading !== null}
                  onClick={() => void (row.bundled ? chooseBundled(row.bundled) : chooseFromLibrary(row.entry!))}
                >
                  {loading === row.id ? 'Loading…' : 'Load'}
                </button>
                <button type="button" aria-label={`Edit “${row.title}”`} disabled={loading !== null} onClick={() => setEditing(row)}>
                  Edit
                </button>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );

  return (
    <dialog
      ref={dialog}
      className="track-picker"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (editing) setEditing(null);
        else onClose();
      }}
    >
      <div className="track-picker-header">
        <h2 id={titleId}>Load a Track onto the {deckName}</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {editing ? (
        <TrackEditor row={editing} engine={engine} library={library} onDone={() => setEditing(null)} />
      ) : (
        <>
          <div className="track-picker-controls">
            <label htmlFor={searchId}>Search</label>
            <input id={searchId} type="search" value={search} placeholder="Title, artist, Genre, Key or BPM" onChange={(event) => setSearch(event.currentTarget.value)} />
            <label htmlFor={sortId}>Sort by</label>
            <Select id={sortId} value={sort} options={SORTS.map((option) => ({ value: option, label: SORT_LABELS[option] }))} onChange={setSort} />
          </div>
          <div className="track-picker-scroll">
            {table(
              'Your Library',
              shownLibrary,
              libraryRows.length === 0 ? 'Tracks you load from your own files are kept here, so they load again without being analysed.' : `No Tracks in your Library match “${search}”.`,
            )}
            {table('Bundled Tracks', shownBundled, `No bundled Tracks match “${search}”.`)}
          </div>
          <p className="muted">Bundled Tracks are free to play and mix. Each downloads (about 2 MB) when you choose it.</p>
        </>
      )}
      {error && (
        <p className="deck-error" role="alert">
          {error}
        </p>
      )}
      {!editing && (
        <>
          <div className="track-picker-footer">
            <button type="button" onClick={onChooseFile}>
              Choose your own file…
            </button>
            <p className="muted">Your own files are played in this browser and never uploaded. They're kept in your Library on this device.</p>
          </div>
          <p className="track-picker-licence">
            Bundled Tracks are original compositions made for DJ Experience, free to share under the{' '}
            <a href={`${import.meta.env.BASE_URL}${BUNDLED_LICENCE.path}`} target="_blank" rel="noreferrer">
              {BUNDLED_LICENCE.name}
            </a>
            .
          </p>
          <details className="track-picker-credits">
            <summary>Credits for each Track</summary>
            <ul>
              {BUNDLED_TRACKS.map((track) => (
                <li key={track.id}>{track.attribution}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </dialog>
  );
}

/** The Decks the Track is loaded on now, by TrackId. */
function decksWith(engine: Pick<Engine, 'getSnapshot'>, trackId: string): DeckId[] {
  const { decks } = engine.getSnapshot();
  return DECK_IDS.filter((deck) => decks[deck].track?.trackId === trackId);
}

/**
 * Edits one Track's Genre, Key, Drop markers and Music Moments, saved to the
 * Library (PRD §3.2, §5, ADR-0021, #221). Drops and moments need the Track's
 * analysis, so they can be edited once the Track has been loaded. A Drop is a
 * Drop marker; every other moment snaps to a bar line of the Beat Grid. A
 * Track on a Deck takes the edits at once, through the engine, which saves
 * them with its analysis. Moments are visual only: they never change Crowd
 * Energy or the Score (ADR-0060).
 */
function TrackEditor({ row, engine, library, onDone }: { row: Row; engine: Pick<Engine, 'send' | 'getSnapshot'>; library: LibraryStore; onDone(): void }) {
  const id = useId();
  const [genre, setGenre] = useState<Genre | null>(isGenre(row.genre) ? row.genre : null);
  const [key, setKey] = useState(row.key ?? '');
  // Drops and Music Moments as typed; null until the saved analysis has been read, or when there isn't one.
  const [moments, setMoments] = useState<MomentRow[] | null>(null);
  const [original, setOriginal] = useState<MomentRow[] | null>(null);
  const [grid, setGrid] = useState<BeatGrid | null>(null);
  const [edited, setEdited] = useState(false);
  const [momentsState, setMomentsState] = useState<'reading' | 'ready' | 'none'>('reading');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const onDeck = decksWith(engine, row.trackId)[0];
    const deck = onDeck ? engine.getSnapshot().decks[onDeck] : null;
    const read: Promise<{ drops: readonly number[]; moments: readonly MusicMoment[]; grid: BeatGrid | null; edited: boolean } | null> =
      deck && deck.analysis === 'ready'
        ? Promise.resolve({ drops: deck.drops, moments: deck.moments, grid: deck.beatGrid, edited: deck.momentsEdited })
        : library.analysis(row.trackId).then((analysis) =>
            analysis
              ? {
                  drops: analysis.drops,
                  // As a Deck would place them: the player's, else a bundled Track's authored ones, else detected.
                  moments: placeTimeline(analysis.beatGrid, analysis.drops, { edited: analysis.editedMoments ?? null, authored: row.bundled?.moments ?? null, analysed: analysis.moments }),
                  grid: analysis.beatGrid,
                  edited: Boolean(analysis.editedMoments),
                }
              : null,
          );
    void read.then((found) => {
      if (cancelled) return;
      const rows = found ? momentRows(found.drops, found.moments) : null;
      setOriginal(rows);
      setMoments(rows);
      setGrid(found?.grid ?? null);
      setEdited(found?.edited ?? false);
      setMomentsState(found ? 'ready' : 'none');
    });
    return () => {
      cancelled = true;
    };
  }, [engine, library, row.trackId, row.bundled]);

  const save = async () => {
    const change = moments && original ? checkMomentRows(moments, original, grid, row.durationSeconds) : ({ change: 'none' } as const);
    if ('problem' in change) {
      setProblem(change.problem);
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      // A bundled Track joins the Library the first time the player saves something for it.
      if (!library.get(row.trackId) && row.bundled) {
        const track = row.bundled;
        await library.add(
          {
            trackId: row.trackId,
            bundledId: track.id,
            fileName: deckTrackName(track),
            title: track.title,
            artist: track.artist,
            durationSeconds: track.durationSeconds,
            bpm: track.bpm,
            genre: track.genre,
            genreSource: 'bundled',
            genreTag: null,
            key: normaliseKey(track.key),
            keySource: 'bundled',
          },
          { bundled: true },
        );
      }
      const entry = library.get(row.trackId);
      if (entry) {
        const tidyKey = normaliseKey(key);
        const details: SavedDetails = {
          genre,
          genreSource: genre === entry.genre ? entry.genreSource : genre ? 'player' : 'none',
          genreTag: entry.genreTag,
          key: tidyKey,
          keySource: tidyKey === entry.key ? entry.keySource : tidyKey ? 'player' : 'none',
        };
        library.update(row.trackId, { genre: details.genre, genreSource: details.genreSource, key: details.key, keySource: details.keySource });
        // The running Set takes the saved Genre and Key too, unless the player chose others for it.
        setTracks.savedChanged(row.trackId, details);
      }
      const decks = decksWith(engine, row.trackId);
      if (change.change === 'drops') {
        if (decks.length > 0) {
          // The engine moves the markers on the Deck and saves them with the analysis.
          for (const deck of decks) {
            const count = engine.getSnapshot().decks[deck].drops.length;
            for (let index = count - 1; index >= 0; index -= 1) engine.send({ type: 'deck.deleteDrop', deck, index });
            for (const seconds of change.drops) engine.send({ type: 'deck.addDrop', deck, seconds });
          }
        } else {
          await library.saveDrops(row.trackId, change.drops);
        }
      } else if (change.change === 'moments') {
        // The timeline becomes the player's: the engine snaps it to bars, moves the Drop markers and saves it.
        if (decks.length > 0) for (const deck of decks) engine.send({ type: 'deck.setMoments', deck, moments: change.moments });
        else await library.saveMoments(row.trackId, change.moments);
      }
      onDone();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };

  /** Goes back to the Track's own Music Moments, at once, and closes the editor. */
  const restoreOwnMoments = async () => {
    setProblem(null);
    try {
      const decks = decksWith(engine, row.trackId);
      if (decks.length > 0) for (const deck of decks) engine.send({ type: 'deck.resetMoments', deck });
      else await library.resetMoments(row.trackId);
      onDone();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const names = moments ? momentRowNames(moments) : [];
  const kinds = momentKindOptions(grid);
  const change = (index: number, next: Partial<MomentRow>) => setMoments((current) => current!.map((old, at) => (at === index ? { ...old, ...next } : old)));

  return (
    <section className="track-editor" aria-label={`Edit “${row.title}”`}>
      <h3>{row.title}</h3>
      <p className="muted">Saved in your Library on this device. Requests and Venue Genre fit use the Genre.</p>
      <div className="track-editor-fields">
        <label htmlFor={`${id}-genre`}>Genre</label>
        <Select
          id={`${id}-genre`}
          value={genre ?? ''}
          options={[{ value: '', label: 'No Genre' }, ...GENRES.map((option) => ({ value: option, label: option }))]}
          onChange={(value) => setGenre(isGenre(value) ? value : null)}
        />
        <label htmlFor={`${id}-key`}>Key</label>
        <input id={`${id}-key`} type="text" value={key} placeholder="Such as Am or 8A" maxLength={16} onChange={(event) => setKey(event.currentTarget.value)} />
      </div>
      <fieldset className="track-editor-drops">
        <legend>Drops and Music Moments</legend>
        {momentsState === 'reading' && <p className="muted">Reading the Track's analysis…</p>}
        {momentsState === 'none' && <p className="muted">Drops and Music Moments can be edited once the Track has been loaded onto a Deck and analysed.</p>}
        {moments && (
          <>
            <p className="muted">
              {grid
                ? 'The crowd reacts to these. A Drop lands where it is; every other moment snaps to its nearest bar line. Moments never change Crowd Energy or your Score.'
                : 'This Track has no Beat Grid, so only Drops can be placed. Tap the tempo on a Deck to make one.'}
            </p>
            {moments.length === 0 && <p className="muted">No Drops or Music Moments yet.</p>}
            <ol>
              {moments.map((value, index) => {
                const bar = momentRowBar(value, grid);
                return (
                  <li key={index}>
                    <Select aria-label={`${names[index]}, kind`} value={value.kind} options={kinds} disabled={!grid} onChange={(kind) => change(index, { kind })} />{' '}
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={value.seconds}
                      aria-label={`${names[index]}, in seconds`}
                      onChange={(event) => change(index, { seconds: event.currentTarget.value })}
                    />{' '}
                    <span className="muted">s{bar ? `, ${bar}` : ''}</span>{' '}
                    <button type="button" aria-label={`Remove ${names[index]}`} onClick={() => setMoments((current) => current!.filter((_, at) => at !== index))}>
                      Remove
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="track-editor-moment-buttons">
              <button type="button" onClick={() => setMoments((current) => [...current!, { kind: 'drop', seconds: '' }])}>
                Add a Drop
              </button>
              {grid && (
                <button type="button" onClick={() => setMoments((current) => [...current!, { kind: 'breakdown', seconds: '' }])}>
                  Add a Music Moment
                </button>
              )}
              {edited && (
                <button type="button" onClick={() => void restoreOwnMoments()}>
                  Use the Track's own Music Moments
                </button>
              )}
            </div>
          </>
        )}
      </fieldset>
      {problem && (
        <p className="deck-error" role="alert">
          {problem}
        </p>
      )}
      <div className="track-editor-buttons">
        <button type="button" className="primary" disabled={saving || momentsState === 'reading'} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </section>
  );
}
