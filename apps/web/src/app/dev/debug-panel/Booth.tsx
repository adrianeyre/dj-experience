import { DECK_IDS } from '@dj-experience/audio-engine';
import { engine } from '../../engine.ts';
import { useEngineSnapshot } from '../../use-engine.ts';
import { DeckPanel } from './DeckPanel.tsx';
import { MixerPanel } from './MixerPanel.tsx';
import { SamplerPanel } from './SamplerPanel.tsx';

/**
 * The Booth. Nothing plays, and no AudioContext exists, until the player
 * presses "Start the night" (PRD §4.8).
 */
export function Booth() {
  const snapshot = useEngineSnapshot(engine);
  const started = snapshot.sampleRate !== null;

  return (
    <section className="booth" data-audio={snapshot.audio}>
      <h2>Phase 1 controls</h2>
      {started ? (
        <>
          {snapshot.audio !== 'running' && (
            <p className="notice" role="status">
              Audio is {snapshot.audio}. <button type="button" onClick={() => window.location.reload()}>Reload</button>
            </p>
          )}
          <div className="decks">
            {DECK_IDS.map((deck) => (
              <DeckPanel key={deck} engine={engine} deck={deck} snapshot={snapshot.decks[deck]} />
            ))}
          </div>
          <MixerPanel engine={engine} snapshot={snapshot.mixer} />
          <SamplerPanel engine={engine} snapshot={snapshot.sampler} />
        </>
      ) : (
        <div className="start">
          <p>Two Decks are ready. Load your own audio files: they're played in this browser and never uploaded.</p>
          <button type="button" className="primary start-button" disabled={snapshot.audio === 'starting'} onClick={() => engine.send({ type: 'engine.start' })}>
            {snapshot.audio === 'starting' ? 'Starting…' : 'Start the night'}
          </button>
          <p className="muted">Sound starts when you press the button.</p>
        </div>
      )}
    </section>
  );
}
