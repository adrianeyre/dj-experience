import { ANY_DECK_MODEL, HOT_CUE_COUNT, PLATTER_SPEEDS, TEMPO_RANGES, type DeckId, type DeckSnapshot, type Engine, type PlatterSpeed, type TempoRange } from '@dj-experience/audio-engine';
import { useRef, useState, type DragEvent } from 'react';
import { formatRate, formatTime } from '../../format.ts';
import { useEngineEvents } from '../../use-engine.ts';
import { DeckAnalysis } from './DeckAnalysis.tsx';
import { JogWheel } from './JogWheel.tsx';
import { pickAudioFile, supportsFilePicker } from '../../pick-file.ts';
import { Select } from '../../ui/Select.tsx';

interface Props {
  engine: Engine;
  deck: DeckId;
  snapshot: DeckSnapshot;
}

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

/**
 * One Deck's controls. Every control sends an engine command; everything shown
 * comes from the snapshot (ADR-0010).
 */
export function DeckPanel({ engine, deck, snapshot }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const name = DECK_NAMES[deck];
  const send = engine.send;

  useEngineEvents(engine, (event) => {
    if (!('deck' in event) || event.deck !== deck) return;
    if (event.type === 'TrackLoading' || event.type === 'TrackLoaded') setError(null);
    if (event.type === 'TrackLoadFailed') setError(event.message);
  });

  const load = (file: File) => send({ type: 'deck.load', deck, file, fileName: file.name });

  const chooseFile = async () => {
    if (!supportsFilePicker()) {
      fileInput.current?.click();
      return;
    }
    const picked = await pickAudioFile();
    if (picked) load(picked.file);
  };

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) load(file);
  };

  const hasTrack = snapshot.track !== null;
  const duration = snapshot.track?.durationSeconds ?? 0;
  const loop = snapshot.loop;

  return (
    <section
      className="deck"
      aria-label={name}
      data-deck={deck}
      data-dragging={dragging || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <header className="deck-header">
        <h2>{name}</h2>
        <button type="button" onClick={() => void chooseFile()}>
          Load Track
        </button>
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus"
          aria-label={`Choose a file for the ${name}`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) load(file);
            event.currentTarget.value = '';
          }}
        />
      </header>

      <div className="deck-track" aria-live="polite">
        {snapshot.loading ? (
          <p>Loading {snapshot.loading}…</p>
        ) : hasTrack ? (
          <p className="deck-track-name" data-testid="track-name">
            {snapshot.track!.fileName}
          </p>
        ) : (
          <p className="muted">No Track loaded. Pick a file or drop one here.</p>
        )}
        {error && (
          <p className="deck-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="deck-readout">
        <span data-testid="position">{formatTime(snapshot.positionSeconds)}</span>
        <span className="muted"> / {formatTime(duration)}</span>
        <span className="deck-rate" data-testid="rate">
          {formatRate(snapshot.rate === 0 && !snapshot.playing ? snapshot.tempo.rate : snapshot.rate)}
        </span>
      </div>
      <input
        className="deck-progress"
        type="range"
        min={0}
        max={duration || 1}
        step={0.01}
        // On the slider's step: a value between steps would be snapped by the browser, and React would then seek back to it.
        value={Math.round(snapshot.positionSeconds * 100) / 100}
        disabled={!hasTrack}
        aria-label={`${name} position`}
        onChange={(event) => send({ type: 'deck.seek', deck, seconds: Number(event.currentTarget.value) })}
      />

      <DeckAnalysis engine={engine} deck={deck} snapshot={snapshot} />

      <div className="deck-body">
        <JogWheel engine={engine} deck={deck} snapshot={snapshot} />

        <div className="deck-tempo">
          <label>
            Tempo <span data-testid="tempo">{formatRate(snapshot.tempo.rate)}</span>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.001}
              value={snapshot.tempo.fader}
              onChange={(event) => send({ type: 'deck.setTempo', deck, fader: Number(event.currentTarget.value) })}
              onDoubleClick={() => send({ type: 'deck.setTempo', deck, fader: 0 })}
            />
          </label>
          <label>
            Range
            <Select
              aria-label="Range"
              value={String(snapshot.tempo.range)}
              options={TEMPO_RANGES.map((range) => ({ value: String(range), label: range === 'wide' ? 'Wide' : `±${range}%` }))}
              onChange={(value) => send({ type: 'deck.setTempoRange', deck, range: (value === 'wide' ? 'wide' : Number(value)) as TempoRange })}
            />
          </label>
          <div className="button-row">
            <HoldButton label="Bend −" onPress={() => send({ type: 'deck.pitchBend', deck, amount: -1 })} onRelease={() => send({ type: 'deck.pitchBend', deck, amount: 0 })} />
            <HoldButton label="Bend +" onPress={() => send({ type: 'deck.pitchBend', deck, amount: 1 })} onRelease={() => send({ type: 'deck.pitchBend', deck, amount: 0 })} />
          </div>
          <label className="toggle">
            <input type="checkbox" checked={snapshot.keyLock.enabled} onChange={(event) => send({ type: 'deck.setKeyLock', deck, enabled: event.currentTarget.checked })} />
            Key lock
            {snapshot.keyLock.enabled && <span className="muted">{!snapshot.keyLock.available ? ' (loading)' : snapshot.keyLock.active ? ' (on)' : ' (bypassed)'}</span>}
          </label>
          <label className="toggle">
            <input type="checkbox" checked={snapshot.vinylMode} onChange={(event) => send({ type: 'deck.setVinylMode', deck, enabled: event.currentTarget.checked })} />
            Vinyl mode
          </label>
          <label className="toggle">
            <input type="checkbox" checked={snapshot.reverse} onChange={(event) => send({ type: 'deck.setReverse', deck, enabled: event.currentTarget.checked })} />
            Reverse
          </label>
          <label className="toggle">
            <input type="checkbox" checked={snapshot.slip.enabled} onChange={(event) => send({ type: 'deck.setSlip', deck, enabled: event.currentTarget.checked })} />
            Slip
            {snapshot.slip.positionSeconds !== null && (
              <span className="muted" data-testid="slip-position">
                {' '}
                ({formatTime(snapshot.slip.positionSeconds)})
              </span>
            )}
          </label>
          <label>
            Platter speed
            <Select
              aria-label="Platter speed"
              value={String(snapshot.platterSpeed)}
              options={PLATTER_SPEEDS.map((speed) => ({ value: String(speed), label: `${speed} RPM` }))}
              onChange={(value) => send({ type: 'deck.setPlatterSpeed', deck, speed: Number(value) as PlatterSpeed })}
            />
          </label>
          {/* The Booth's Deck Model limits what the Deck can do (#102); lift them here to try everything. */}
          <button type="button" onClick={() => send({ type: 'deck.setCapabilities', deck, capabilities: ANY_DECK_MODEL })}>
            Any Deck Model
          </button>
        </div>
      </div>

      <div className="button-row transport">
        <HoldButton label="Cue" disabled={!hasTrack} onPress={() => send({ type: 'deck.cue', deck, pressed: true })} onRelease={() => send({ type: 'deck.cue', deck, pressed: false })} />
        <button
          type="button"
          className="primary"
          disabled={!hasTrack}
          aria-pressed={snapshot.playing}
          onClick={() => send({ type: snapshot.playing ? 'deck.pause' : 'deck.play', deck })}
        >
          {snapshot.playing ? 'Pause' : 'Play'}
        </button>
        {/* A turntable's stop button: the platter brakes to a halt. */}
        <button type="button" disabled={!hasTrack || !snapshot.playing} onClick={() => send({ type: 'deck.pause', deck, motorRampSeconds: 0.8 })}>
          Brake
        </button>
      </div>

      <fieldset className="button-row" disabled={!hasTrack}>
        <legend>
          Loop{' '}
          {loop && (
            <span className="muted" data-testid="loop">
              {formatTime(loop.startSeconds)}
              {loop.endSeconds !== null && ` – ${formatTime(loop.endSeconds)}`}
              {loop.active ? ' (on)' : ''}
            </span>
          )}
        </legend>
        <button type="button" onClick={() => send({ type: 'deck.loopIn', deck })}>
          In
        </button>
        <button type="button" onClick={() => send({ type: 'deck.loopOut', deck })}>
          Out
        </button>
        <button type="button" onClick={() => send({ type: loop?.active ? 'deck.loopExit' : 'deck.reloop', deck })}>
          {loop?.active ? 'Exit' : 'Reloop'}
        </button>
        <button type="button" aria-label="Halve loop" onClick={() => send({ type: 'deck.loopHalve', deck })}>
          ½
        </button>
        <button type="button" aria-label="Double loop" onClick={() => send({ type: 'deck.loopDouble', deck })}>
          ×2
        </button>
        <LoopByPosition onSet={(startSeconds, endSeconds) => send({ type: 'deck.setLoop', deck, startSeconds, endSeconds })} />
      </fieldset>

      <fieldset className="hot-cues" disabled={!hasTrack}>
        <legend>Hot cues</legend>
        {Array.from({ length: HOT_CUE_COUNT }, (_, index) => {
          const position = snapshot.hotCues[index] ?? null;
          return (
            <span key={index} className="hot-cue" data-set={position !== null || undefined}>
              <button
                type="button"
                title={position === null ? 'Set hot cue' : `Jump to ${formatTime(position)}`}
                onClick={() => send({ type: position === null ? 'deck.setHotCue' : 'deck.triggerHotCue', deck, index })}
              >
                {String.fromCharCode(65 + index)}
              </button>
              {position !== null && (
                <button type="button" className="hot-cue-clear" aria-label={`Clear hot cue ${String.fromCharCode(65 + index)}`} onClick={() => send({ type: 'deck.clearHotCue', deck, index })}>
                  ×
                </button>
              )}
            </span>
          );
        })}
      </fieldset>
    </section>
  );
}

/**
 * Sets a loop from typed positions, in seconds. The typed text is only a
 * draft: the loop itself lives in the engine and shows in the legend.
 */
function LoopByPosition({ onSet }: { onSet: (startSeconds: number, endSeconds: number) => void }) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const startSeconds = Number(start);
  const endSeconds = Number(end);
  const valid = start !== '' && end !== '' && startSeconds >= 0 && endSeconds > startSeconds;
  return (
    <span className="loop-by-position">
      <label>
        From
        <input type="number" min={0} step={0.01} inputMode="decimal" value={start} onChange={(event) => setStart(event.currentTarget.value)} aria-label="Loop start in seconds" />
      </label>
      <label>
        to
        <input type="number" min={0} step={0.01} inputMode="decimal" value={end} onChange={(event) => setEnd(event.currentTarget.value)} aria-label="Loop end in seconds" />
      </label>
      <button type="button" disabled={!valid} onClick={() => onSet(startSeconds, endSeconds)}>
        Set loop
      </button>
    </span>
  );
}

interface HoldButtonProps {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  onRelease: () => void;
}

/** A button that acts while held, by pointer or by Space/Enter. */
function HoldButton({ label, disabled = false, onPress, onRelease }: HoldButtonProps) {
  const held = useRef(false);
  const press = () => {
    if (held.current) return;
    held.current = true;
    onPress();
  };
  const release = () => {
    if (!held.current) return;
    held.current = false;
    onRelease();
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          press();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') release();
      }}
      onBlur={release}
    >
      {label}
    </button>
  );
}
