import {
  BEAT_GRID_SHIFT_STEP,
  BEAT_JUMP_SIZES,
  BEAT_LOOP_SIZES,
  beatsBetween,
  LOW_CONFIDENCE,
  MIN_TAPS,
  type DeckId,
  type DeckSnapshot,
  type Engine,
  type WaveformLevel,
} from '@dj-experience/audio-engine';
import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../../format.ts';
import { Select } from '../../ui/Select.tsx';

interface Props {
  engine: Engine;
  deck: DeckId;
  snapshot: DeckSnapshot;
}

/** Seconds either side of the playhead in the zoomed waveform. */
const ZOOM_SECONDS = 4;

/**
 * A Deck's analysis and the controls that use it: BPM, the waveform with its
 * Beat Grid and Drop markers, sync, beat jump, beat loops, quantise, tap tempo
 * and grid correction. Everything shown comes from the snapshot (ADR-0010).
 */
export function DeckAnalysis({ engine, deck, snapshot }: Props) {
  const send = engine.send;
  const [jumpSize, setJumpSize] = useState<number>(4);
  const [loopSize, setLoopSize] = useState<number>(4);
  const grid = snapshot.beatGrid;
  const hasTrack = snapshot.track !== null;
  const hasGrid = grid !== null;
  const lowConfidence = grid !== null && grid.confidence < LOW_CONFIDENCE;

  return (
    <div className="deck-analysis">
      <p className="deck-bpm" aria-live="polite">
        <span data-testid="bpm">{snapshot.bpm === null ? '—' : snapshot.bpm.toFixed(2)}</span> BPM
        {grid && <span className="muted"> (Track {grid.bpm.toFixed(2)})</span>}{' '}
        <span className="muted" data-testid="analysis">
          {snapshot.analysis === 'analysing'
            ? 'Analysing…'
            : snapshot.analysis === 'failed'
              ? 'Analysis failed: tap the tempo'
              : grid
                ? `Beat Grid ${Math.round(grid.confidence * 100)}%${grid.edited ? ', corrected' : ''}`
                : hasTrack && snapshot.analysis === 'ready'
                  ? 'No beats found: tap the tempo'
                  : ''}
        </span>
        {lowConfidence && (
          <span className="deck-warning" role="note">
            {' '}
            Check the Beat Grid
          </span>
        )}
      </p>

      <WaveformView snapshot={snapshot} onSeek={(seconds) => send({ type: 'deck.seek', deck, seconds })} />

      <fieldset className="button-row" disabled={!hasGrid}>
        <legend>Sync and beat jump</legend>
        <button type="button" onClick={() => send({ type: 'deck.sync', deck })}>
          Sync
        </button>
        <button type="button" aria-label={`Jump back ${jumpSize} beats`} onClick={() => send({ type: 'deck.beatJump', deck, beats: -jumpSize })}>
          ◀ {jumpSize}
        </button>
        <Select
          aria-label="Beat jump size"
          value={String(jumpSize)}
          options={BEAT_JUMP_SIZES.map((size) => ({ value: String(size), label: `${size} ${size === 1 ? 'beat' : 'beats'}` }))}
          onChange={(value) => setJumpSize(Number(value))}
        />
        <button type="button" aria-label={`Jump forward ${jumpSize} beats`} onClick={() => send({ type: 'deck.beatJump', deck, beats: jumpSize })}>
          {jumpSize} ▶
        </button>
        <Select
          aria-label="Beat loop length"
          value={String(loopSize)}
          options={BEAT_LOOP_SIZES.map((size) => ({ value: String(size), label: size < 1 ? `1/${1 / size}` : String(size) }))}
          onChange={(value) => setLoopSize(Number(value))}
        />
        <button type="button" onClick={() => send({ type: 'deck.beatLoop', deck, beats: loopSize })}>
          Beat loop
        </button>
        <label className="toggle">
          <input type="checkbox" checked={snapshot.quantize} onChange={(event) => send({ type: 'deck.setQuantize', deck, enabled: event.currentTarget.checked })} />
          Quantise
        </label>
      </fieldset>

      <fieldset className="button-row" disabled={!hasTrack}>
        <legend>Beat Grid</legend>
        <button type="button" onClick={() => send({ type: 'deck.tapTempo', deck })}>
          Tap{snapshot.tapCount > 0 && snapshot.tapCount < MIN_TAPS ? ` ${snapshot.tapCount}/${MIN_TAPS}` : ''}
        </button>
        <button type="button" disabled={!hasGrid} aria-label="Move the Beat Grid earlier" onClick={() => send({ type: 'deck.shiftBeatGrid', deck, seconds: -BEAT_GRID_SHIFT_STEP })}>
          Grid ◀
        </button>
        <button type="button" disabled={!hasGrid} aria-label="Move the Beat Grid later" onClick={() => send({ type: 'deck.shiftBeatGrid', deck, seconds: BEAT_GRID_SHIFT_STEP })}>
          Grid ▶
        </button>
        <button type="button" disabled={!hasGrid} onClick={() => send({ type: 'deck.setDownbeat', deck })}>
          Downbeat here
        </button>
        <button type="button" disabled={!hasGrid} aria-label="Halve the BPM" onClick={() => send({ type: 'deck.halveBpm', deck })}>
          BPM ½
        </button>
        <button type="button" disabled={!hasGrid} aria-label="Double the BPM" onClick={() => send({ type: 'deck.doubleBpm', deck })}>
          BPM ×2
        </button>
      </fieldset>

      <fieldset className="deck-drops" disabled={!hasTrack}>
        <legend>Drops</legend>
        <button type="button" onClick={() => send({ type: 'deck.addDrop', deck, seconds: snapshot.positionSeconds })}>
          Add Drop here
        </button>
        <ol data-testid="drops">
          {snapshot.drops.map((seconds, index) => (
            <li key={`${index}-${seconds}`}>
              {formatTime(seconds)}{' '}
              <button type="button" aria-label={`Move Drop ${index + 1} to the playhead`} onClick={() => send({ type: 'deck.moveDrop', deck, index, seconds: snapshot.positionSeconds })}>
                Move here
              </button>
              <button type="button" aria-label={`Delete Drop ${index + 1}`} onClick={() => send({ type: 'deck.deleteDrop', deck, index })}>
                ×
              </button>
            </li>
          ))}
        </ol>
      </fieldset>
    </div>
  );
}

/** The overview of the whole Track and a zoomed view around the playhead, with the Beat Grid and Drops drawn over them. */
function WaveformView({ snapshot, onSeek }: { snapshot: DeckSnapshot; onSeek: (seconds: number) => void }) {
  const overview = useRef<HTMLCanvasElement>(null);
  const zoom = useRef<HTMLCanvasElement>(null);
  const { waveform, beatGrid, drops, positionSeconds } = snapshot;
  const duration = snapshot.track?.durationSeconds ?? 0;

  useEffect(() => {
    const colours = themeColours(overview.current);
    if (overview.current) {
      draw(overview.current, colours, waveform?.overview ?? null, 0, duration, { beatGrid: null, drops, positionSeconds });
    }
    if (zoom.current) {
      draw(zoom.current, colours, waveform?.levels[0] ?? null, positionSeconds - ZOOM_SECONDS, positionSeconds + ZOOM_SECONDS, { beatGrid, drops, positionSeconds });
    }
  }, [waveform, beatGrid, drops, positionSeconds, duration]);

  return (
    <div className="deck-waveform" data-ready={waveform ? true : undefined}>
      <canvas ref={zoom} className="deck-waveform-zoom" width={600} height={64} aria-label="Waveform around the playhead, with the Beat Grid" role="img" />
      <canvas
        ref={overview}
        className="deck-waveform-overview"
        width={600}
        height={32}
        aria-label="Overview of the whole Track. Click to move the playhead"
        role="img"
        onClick={(event) => {
          if (!duration) return;
          const box = event.currentTarget.getBoundingClientRect();
          onSeek(((event.clientX - box.left) / box.width) * duration);
        }}
      />
    </div>
  );
}

interface Colours {
  low: string;
  mid: string;
  high: string;
  beat: string;
  downbeat: string;
  drop: string;
  playhead: string;
}

function themeColours(element: Element | null): Colours {
  const style = element ? getComputedStyle(element) : null;
  const read = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback;
  return {
    low: read('--wave-low', '#ff4f8b'),
    mid: read('--wave-mid', '#ffb14f'),
    high: read('--wave-high', '#7fd4ff'),
    beat: read('--grid-beat', 'rgba(255,255,255,0.25)'),
    downbeat: read('--grid-downbeat', 'rgba(255,255,255,0.8)'),
    drop: read('--drop-marker', '#ffe14f'),
    playhead: read('--fg', '#ffffff'),
  };
}

function draw(
  canvas: HTMLCanvasElement,
  colours: Colours,
  level: WaveformLevel | null,
  fromSeconds: number,
  toSeconds: number,
  marks: Pick<DeckSnapshot, 'beatGrid' | 'drops' | 'positionSeconds'>,
): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  const span = toSeconds - fromSeconds;
  if (!(span > 0)) return;
  const x = (seconds: number) => ((seconds - fromSeconds) / span) * width;
  const middle = height / 2;

  if (level) {
    // Stacked bands, mirrored around the middle: bass at the centre, highs at the edges.
    for (let column = 0; column < width; column += 1) {
      const point = Math.floor((fromSeconds + (column / width) * span) * level.pointsPerSecond);
      if (point < 0 || point >= level.peak.length) continue;
      const scale = (middle * (level.peak[point]! / 255)) / Math.max(1, level.low[point]! + level.mid[point]! + level.high[point]!);
      let offset = 0;
      for (const [band, colour] of [
        [level.low, colours.low],
        [level.mid, colours.mid],
        [level.high, colours.high],
      ] as const) {
        const size = band[point]! * scale;
        context.fillStyle = colour;
        context.fillRect(column, middle - offset - size, 1, size);
        context.fillRect(column, middle + offset, 1, size);
        offset += size;
      }
    }
  }

  if (marks.beatGrid) {
    for (const beat of beatsBetween(marks.beatGrid, Math.max(0, fromSeconds), toSeconds)) {
      context.fillStyle = beat.downbeat ? colours.downbeat : colours.beat;
      context.fillRect(Math.round(x(beat.seconds)), 0, beat.downbeat ? 2 : 1, height);
    }
  }
  context.fillStyle = colours.drop;
  for (const drop of marks.drops) {
    if (drop < fromSeconds || drop > toSeconds) continue;
    const at = Math.round(x(drop));
    context.beginPath();
    context.moveTo(at - 5, 0);
    context.lineTo(at + 5, 0);
    context.lineTo(at, 8);
    context.fill();
    context.fillRect(at, 0, 1, height);
  }
  context.fillStyle = colours.playhead;
  context.fillRect(Math.round(x(marks.positionSeconds)) - 1, 0, 2, height);
}
