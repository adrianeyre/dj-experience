import { beatLengthSeconds, DECK_IDS, MUSIC_MOMENT_KINDS, type DeckId, type MusicMomentKind } from '@dj-experience/audio-engine';
import { CROWD_ENERGY_MAX, CROWD_ENERGY_MIN, leadDeck, RANDOM_EVENTS, type GameCommand, type GameSnapshot } from '@dj-experience/game';
import { Fragment, useEffect } from 'react';
import type { GatedMoment } from '../../booth3d/crowd-moments.ts';
import { forceMoment, updateLeadMoment } from '../../booth3d/lead-moment.ts';
import { setBoothRenderPaused } from '../../booth3d/render-pause.ts';
import { engine } from '../../engine.ts';
import { formatRate, formatTime } from '../../format.ts';
import { game, useGameSnapshot } from '../../game.ts';
import { useEngineSnapshot } from '../../use-engine.ts';
import { Booth } from './Booth.tsx';

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };

const seconds = (value: number) => `${value.toFixed(1)} s`;

/** The simulation's Transition, Clash, Trainwreck and Dead Air tracking (ADR-0013). */
function MixingState({ state }: { state: GameSnapshot }) {
  const { transition, clash, trainwreck, deadAir, counts, crowd } = state;
  return (
    <>
      <dt>Transition</dt>
      <dd data-testid="game-transition">
        {transition.active ? `Yes, ${seconds(transition.seconds)}${transition.clean ? ', clean so far' : ''}` : 'No'}
        {clash.driftSeconds !== null && ` · beat drift ${(clash.driftSeconds * 1000).toFixed(0)} ms`}
      </dd>
      <dt>Clash</dt>
      <dd data-testid="game-clash">{trainwreck.active ? `Trainwreck, ${seconds(trainwreck.seconds)}` : clash.active ? `Clash, ${seconds(clash.seconds)}` : 'None'}</dd>
      <dt>Dead Air</dt>
      <dd data-testid="game-dead-air">{deadAir.active ? `Yes, ${seconds(deadAir.silentSeconds)} silent` : deadAir.silentSeconds > 0 ? `Silent for ${seconds(deadAir.silentSeconds)}` : 'No'}</dd>
      <dt>Crowd</dt>
      <dd data-testid="game-crowd">
        {[crowd.booing && 'booing', crowd.uneasy && 'murmuring', crowd.turnedAway > 0 && `${Math.round(crowd.turnedAway * 100)}% turned away`].filter(Boolean).join(', ') || 'Happy'}
      </dd>
      <dt>So far</dt>
      <dd data-testid="game-counts">
        {counts.transitions} Transitions ({counts.cleanTransitions} clean), {counts.clashes} Clashes, {counts.trainwrecks} Trainwrecks, {counts.dropsLanded} Drops landed, {counts.deadAirs} Dead Air
      </dd>
      <dt>Set</dt>
      <dd className="muted">
        Seed {state.seed}, tick {state.tick} ({seconds(state.seconds)})
      </dd>
    </>
  );
}

const CROWD_TRIGGERS: { label: string; commands: GameCommand[] }[] = [
  { label: 'Idle (Crowd Energy 15)', commands: [{ type: 'game.setCrowdEnergy', value: 15 }] },
  { label: 'Nodding (50)', commands: [{ type: 'game.setCrowdEnergy', value: 50 }] },
  { label: 'Jumping (85)', commands: [{ type: 'game.setCrowdEnergy', value: 85 }] },
  { label: 'Murmur', commands: [{ type: 'game.triggerReaction', reaction: 'murmur' }] },
  { label: 'Boo', commands: [{ type: 'game.triggerReaction', reaction: 'boo' }] },
  { label: 'Turn away', commands: [{ type: 'game.triggerReaction', reaction: 'turnAway' }] },
  // The crowd's voice (#64): a cheer for a clean Transition, a roar for a Drop landing at high energy.
  { label: 'Cheer', commands: [{ type: 'game.triggerReaction', reaction: 'cheer' }] },
  { label: 'Roar', commands: [{ type: 'game.triggerReaction', reaction: 'roar' }] },
  // Random Events (#118), off in the Tutorial.
  ...RANDOM_EVENTS.map((event): { label: string; commands: GameCommand[] } => ({ label: event.name, commands: [{ type: 'game.triggerRandomEvent', id: event.id }] })),
];

/**
 * Shows (and plays) each crowd reaction, and starts each Random Event, on demand (#46, #64, #118). The 3D Booth is paused while the
 * panel is open, so each button closes the panel to show the reaction.
 */
function CrowdReactions({ onClose }: { onClose: () => void }) {
  const started = useGameSnapshot() !== null;
  return (
    <section className="debug-analysis" aria-label="Crowd reactions">
      <h2>Crowd reactions</h2>
      <p className="muted">Each button sends a game command, then closes this panel so you can watch the crowd in the Booth.</p>
      <div className="debug-buttons">
        {CROWD_TRIGGERS.map((trigger) => (
          <button
            key={trigger.label}
            type="button"
            disabled={!started}
            onClick={() => {
              for (const command of trigger.commands) game.send(command);
              onClose();
            }}
          >
            {trigger.label}
          </button>
        ))}
      </div>
      {!started && <p className="muted">Press "Start the night" first.</p>}
      <h3>Music Moments</h3>
      <p className="muted">Starts a moment on the Lead Deck's next downbeat, as if the Track had one, and closes this panel (ADR-0060).</p>
      <div className="debug-buttons">
        {MUSIC_MOMENT_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              forceMoment(kind);
              onClose();
            }}
          >
            Force {MOMENT_NAMES[kind]}
          </button>
        ))}
        <button type="button" onClick={() => forceMoment(null)}>
          Stop a forced moment
        </button>
      </div>
    </section>
  );
}

const MOMENT_NAMES: Record<MusicMomentKind, string> = { breakdown: 'Breakdown', build: 'Build', drop: 'Drop', 'lead-in': 'Lead In', 'bass-back': 'Bass Back' };

/** The Lead Deck's Music Moments: its own timeline now and next, and what the crowd reacts to once the Mixer gates it. */
function describeMoment(moment: GatedMoment): { track: string; gated: string } {
  const name = (kind: MusicMomentKind | null) => (kind ? MOMENT_NAMES[kind] : 'none');
  const next = moment.next ? `, next ${MOMENT_NAMES[moment.next.kind]} in ${moment.next.beatsUntil.toFixed(1)} beats` : '';
  const source = moment.current ? { track: 'from the Track', mixer: 'made by the Mixer', forced: 'forced' }[moment.current.source] : '';
  return {
    track: `now ${name(moment.track.current)}, next ${name(moment.track.next)}`,
    gated: `${moment.current ? `${MOMENT_NAMES[moment.current.kind]} (${source}, ${moment.current.beatsSince.toFixed(1)} beats in)` : 'None'}${next}${moment.bassCut ? ' · bass cut' : ''}`,
  };
}

const ms = (value: number | null) => (value === null ? '–' : `${(value * 1000).toFixed(1)} ms`);

/** The build and the audio context: what the old Debug page showed. */
function BuildAndAudio() {
  const snapshot = useEngineSnapshot(engine);
  return (
    <section className="debug-analysis" aria-label="Build and audio">
      <h2>Build and audio</h2>
      <dl className="debug-list">
        <dt>Build</dt>
        <dd>{import.meta.env.MODE}</dd>
        <dt>Decks</dt>
        <dd>{DECK_IDS.join(', ')}</dd>
        <dt>Beat length at 128 BPM</dt>
        <dd>{beatLengthSeconds(128).toFixed(4)} s</dd>
        <dt>Audio</dt>
        <dd data-testid="audio-state">{snapshot.audio}</dd>
        <dt>Sample rate</dt>
        <dd>{snapshot.sampleRate === null ? '–' : `${snapshot.sampleRate} Hz`}</dd>
        <dt>Base latency</dt>
        <dd>{ms(snapshot.baseLatency)}</dd>
        <dt>Output latency</dt>
        <dd>{ms(snapshot.outputLatency)}</dd>
        {DECK_IDS.map((deck) => (
          <Fragment key={deck}>
            <dt>{DECK_NAMES[deck]} rate</dt>
            <dd>
              {formatRate(snapshot.decks[deck].rate)} (key lock {snapshot.decks[deck].keyLock.available ? 'ready' : 'not loaded'})
            </dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

/** Track analysis and game state, alongside the Phase 1 controls. */
function AnalysisAndGame() {
  const snapshot = useEngineSnapshot(engine);
  const gameState = useGameSnapshot();
  const lead = leadDeck(snapshot.mixer);
  // The Booth is paused while the panel is open, so the panel steps the crowd's Music Moment itself.
  const moment = updateLeadMoment();
  const { track, gated } = describeMoment(moment);
  return (
    <section className="debug-analysis" aria-label="Analysis and game">
      <h2>Analysis and game</h2>
      <dl className="debug-list">
        <dt>Lead Deck</dt>
        <dd data-testid="lead-deck">{lead ? DECK_NAMES[lead] : 'None'}</dd>
        <dt>Crowd Energy</dt>
        <dd data-testid="crowd-energy">
          {gameState ? gameState.crowdEnergy.toFixed(1) : '—'}{' '}
          <span className="muted">
            ({CROWD_ENERGY_MIN} to {CROWD_ENERGY_MAX}
            {gameState ? `; crowd ${gameState.crowd.mood}` : '; the Set starts with "Start the night"'})
          </span>
        </dd>
        {gameState && <MixingState state={gameState} />}
        <dt>Music Moment</dt>
        <dd data-testid="music-moment">
          {moment.deck ? (
            <>
              {gated} <span className="muted">(the Lead Deck's Track: {track})</span>
            </>
          ) : (
            'None: no Lead Deck'
          )}
        </dd>
        {DECK_IDS.map((deck) => {
          const analysis = snapshot.decks[deck];
          const grid = analysis.beatGrid;
          return [
            <dt key={`${deck}-grid`}>{DECK_NAMES[deck]} Beat Grid</dt>,
            <dd key={`${deck}-grid-value`} data-testid={`beat-grid-${deck}`}>
              {grid
                ? `${grid.bpm.toFixed(2)} BPM, first downbeat ${formatTime(grid.firstDownbeatSeconds)}, ${grid.beatsPerBar}/4, confidence ${(grid.confidence * 100).toFixed(0)}%`
                : analysis.analysis === 'analysing'
                  ? 'Analysing…'
                  : 'None'}
            </dd>,
            <dt key={`${deck}-drops`}>{DECK_NAMES[deck]} Drops</dt>,
            <dd key={`${deck}-drops-value`} data-testid={`drops-${deck}`}>
              {analysis.drops.length > 0 ? analysis.drops.map((drop) => formatTime(drop)).join(', ') : 'None'}
            </dd>,
          ];
        })}
      </dl>
    </section>
  );
}

/**
 * The Engine Debug Panel (PRD §13), opened with `: the build and audio
 * details, and the Phase 1 2D UI, kept for tuning and 3D-free tests, with
 * Beat Grid, Drop markers, Lead Deck and Crowd Energy. Dev builds only.
 */
export function EngineDebugPanel({ onClose }: { onClose: () => void }) {
  // The panel is for tuning and 3D-free tests, so the 3D Booth stops rendering while it's open.
  useEffect(() => {
    setBoothRenderPaused(true);
    return () => setBoothRenderPaused(false);
  }, []);
  return (
    <div className="dev-debug-panel" role="dialog" aria-label="Engine Debug Panel">
      <header className="dev-debug-panel-header">
        <h2>Engine Debug Panel</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <p className="muted">The 3D Booth is paused while this panel is open.</p>
      <BuildAndAudio />
      <AnalysisAndGame />
      <CrowdReactions onClose={onClose} />
      <Booth />
    </div>
  );
}
