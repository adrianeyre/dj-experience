import { DRUM_PATTERN_NAMES, DRUM_STEPS, isDrumPattern, SAMPLE_PADS, type SamplerId } from '@dj-experience/audio-engine';
import { useEffect, useState } from 'react';
import { engine } from '../engine.ts';
import { game, useSetState } from '../game.ts';
import { useEngineSnapshot } from '../use-engine.ts';
import { extraReaction, PAD_LABELS, PATTERN_LABELS, syncLine, type ExtraReaction } from './extras.ts';
import { Select } from '../ui/Select.tsx';
import { PadSamplesDialog } from '../sampler/PadSamplesDialog.tsx';

/** How long the crowd's reaction to an extra stays on screen, in milliseconds. */
const REACTION_MS = 3500;

/** The Drum Machine's sixteen steps, with the one playing lit. It re-renders every frame, so it's only mounted while the Drum Machine runs. */
function DrumSteps() {
  const { step } = useEngineSnapshot(engine).sampler.drumMachine;
  return (
    <ol className="extras-steps" aria-hidden="true">
      {Array.from({ length: DRUM_STEPS }, (_, index) => (
        <li key={index} data-on={index === step} data-beat={index % 4 === 0} />
      ))}
    </ol>
  );
}

/** What the sampler is locked to, kept up to date every frame as tempo faders move. */
function SyncLine() {
  const { sampler } = useEngineSnapshot(engine);
  return <span className="extras-sync">{syncLine(sampler)}</span>;
}

/**
 * The sampler beside the Booth (PRD §4.4): sample pads (an airhorn, a riser
 * and transition effects), the Drum Machine locked to the Beat Grid, and the
 * MC button. Every control sends an engine command (ADR-0010). The crowd's
 * take on the last pad, shout or effect shows underneath (ADR-0049). It folds
 * away to one button, so it doesn't cover the Decks until it's wanted.
 *
 * With a Sampler Model in the Booth (#177) the unit is the Sampler, so the
 * panel slims down to the MC button, the crowd's reaction line, and the Own
 * samples button, for the player's own audio files on the placed units' pads
 * (#184).
 */
export function ExtrasPanel({ mcOnly = false, samplers = [] }: { mcOnly?: boolean; samplers?: readonly SamplerId[] }) {
  const { phase } = useSetState();
  const snapshot = useEngineSnapshot(engine, { everyFrame: false });
  const [reaction, setReaction] = useState<ExtraReaction | null>(null);
  const [open, setOpen] = useState(false);
  const [choosingSamples, setChoosingSamples] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = game.onEvent((event) => {
      const next = extraReaction(event);
      if (!next) return;
      setReaction(next);
      clearTimeout(timer);
      timer = setTimeout(() => setReaction(null), REACTION_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);

  if (phase !== 'playing' || snapshot.audio !== 'running') return null;
  const drums = snapshot.sampler.drumMachine;
  const reactionLine = (
    <p className="extras-reaction" role="status" data-tone={reaction?.tone ?? ''}>
      {reaction?.text ?? ''}
    </p>
  );

  if (mcOnly) {
    return (
      <section className="extras-hud extras-hud-mc" aria-label="MC">
        <button type="button" className="extras-mc" onClick={() => engine.send({ type: 'mc.shout' })}>
          MC: hype the crowd
        </button>
        {samplers.length > 0 && (
          <button type="button" className="extras-pad-samples" onClick={() => setChoosingSamples(true)}>
            Own samples
          </button>
        )}
        {reactionLine}
        {choosingSamples && <PadSamplesDialog samplers={samplers} onClose={() => setChoosingSamples(false)} />}
      </section>
    );
  }

  if (!open) {
    return (
      <div className="extras-hud extras-hud-closed">
        <button type="button" className="extras-open" aria-expanded={false} onClick={() => setOpen(true)}>
          Sampler{drums.on ? ' · drums on' : ''}
        </button>
        {reaction && reactionLine}
      </div>
    );
  }

  return (
    <section className="extras-hud" aria-label="Sampler">
      <div className="extras-heading">
        <h2 className="extras-label">Sampler</h2>
        <SyncLine />
        <button type="button" className="extras-close" aria-expanded onClick={() => setOpen(false)} aria-label="Fold the Sampler away">
          ×
        </button>
      </div>

      <div className="extras-pads" role="group" aria-label="Sample pads">
        {SAMPLE_PADS.map((pad) => (
          <button key={pad} type="button" className="extras-pad" data-pad={pad} onClick={() => engine.send({ type: 'sampler.trigger', pad })}>
            {PAD_LABELS[pad]}
          </button>
        ))}
      </div>

      <div className="extras-drums" role="group" aria-label="Drum Machine">
        <button
          type="button"
          className="extras-toggle"
          aria-pressed={drums.on}
          onClick={() => engine.send({ type: 'drumMachine.setOn', enabled: !drums.on })}
        >
          Drum Machine
        </button>
        <div className="extras-field">
          <Select
            aria-label="Pattern"
            value={drums.pattern}
            options={DRUM_PATTERN_NAMES.map((pattern) => ({ value: pattern, label: PATTERN_LABELS[pattern] }))}
            onChange={(pattern) => {
              if (isDrumPattern(pattern)) engine.send({ type: 'drumMachine.setPattern', pattern });
            }}
          />
        </div>
        <label className="extras-field extras-level">
          <span>Level</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={drums.level}
            onChange={(event) => engine.send({ type: 'drumMachine.setLevel', level: Number(event.currentTarget.value) })}
          />
        </label>
        {drums.on && <DrumSteps />}
      </div>

      <button type="button" className="extras-mc" onClick={() => engine.send({ type: 'mc.shout' })}>
        MC: hype the crowd
      </button>

      {reactionLine}
    </section>
  );
}
