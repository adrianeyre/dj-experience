import { SAMPLER_KITS, type SamplerId } from '@dj-experience/audio-engine';
import { useEffect, useId, useRef } from 'react';
import { engine } from '../engine.ts';
import { SOUND_LABELS } from '../hud/extras.ts';
import { pickAudioFile, supportsFilePicker } from '../pick-file.ts';
import { useEngineSnapshot } from '../use-engine.ts';
import { padSamples } from './app-sampler.ts';
import { usePadSamples, type PadSample } from './pad-samples.ts';

const UNIT_NAMES: Readonly<Record<SamplerId, string>> = { left: 'Left Sampler', right: 'Right Sampler' };

/** What a pad plays now, and why if its own sample isn't playing. */
function Plays({ kitSound, sample }: { kitSound: string; sample: PadSample | null }) {
  if (!sample) return <span className="muted">{kitSound} (kit sound)</span>;
  return (
    <span className="pad-sample" data-status={sample.status}>
      <span className="track-picker-title">{sample.name}</span>
      {sample.status === 'loading' && <span className="muted"> Loading…</span>}
      {sample.message && <span className="pad-sample-problem">{sample.message}</span>}
    </span>
  );
}

/**
 * The player's own samples on a Sampler Model's pads (#184, ADR-0057): pick a
 * local audio file for any pad of a placed unit, put its kit sound back, or
 * allow a saved file to be read again. Files stay on this device (ADR-0017);
 * a missing one leaves the kit sound playing.
 */
export function PadSamplesDialog({ samplers, onClose }: { samplers: readonly SamplerId[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const titleId = useId();
  const assignments = usePadSamples(padSamples);
  const { units } = useEngineSnapshot(engine, { everyFrame: false }).sampler;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const choose = (sampler: SamplerId, pad: number) => {
    if (!supportsFilePicker()) {
      inputs.current.get(`${sampler}:${pad}`)?.click();
      return;
    }
    void pickAudioFile().then((picked) => picked && padSamples.assign(sampler, pad, picked));
  };

  return (
    <dialog
      ref={dialog}
      className="track-picker pad-samples"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="track-picker-header">
        <h2 id={titleId}>Own samples</h2>
        <button type="button" onClick={onClose}>
          Done
        </button>
      </div>
      <p className="muted">Put your own audio files on the pads. They stay on this device, and a pad plays its kit sound if its file goes missing.</p>
      {samplers.map((sampler) => (
        <section key={sampler} aria-label={UNIT_NAMES[sampler]} className="track-picker-scroll">
          <table className="track-picker-table">
            <caption className="visually-hidden">{UNIT_NAMES[sampler]}</caption>
            <thead>
              <tr>
                <th scope="col">{UNIT_NAMES[sampler]} pad</th>
                <th scope="col">Plays</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {SAMPLER_KITS[units[sampler].kit].map((sound, pad) => {
                const sample = assignments[sampler][pad] ?? null;
                const label = `${UNIT_NAMES[sampler]} pad ${pad + 1}`;
                return (
                  <tr key={pad}>
                    <th scope="row">{pad + 1}</th>
                    <td className="pad-sample-cell">
                      <Plays kitSound={SOUND_LABELS[sound]} sample={sample} />
                    </td>
                    <td>
                      <div className="button-row">
                        {sample?.status === 'permission' && (
                          <button type="button" className="primary" aria-label={`Allow ${label}’s file`} onClick={() => void padSamples.allow(sampler, pad)}>
                            Allow
                          </button>
                        )}
                        <button type="button" aria-label={`Choose a file for ${label}`} onClick={() => choose(sampler, pad)}>
                          Choose file
                        </button>
                        {sample && (
                          <button type="button" aria-label={`Use ${label}’s kit sound`} onClick={() => void padSamples.clear(sampler, pad)}>
                            Use kit sound
                          </button>
                        )}
                      </div>
                      <input
                        ref={(element) => {
                          if (element) inputs.current.set(`${sampler}:${pad}`, element);
                          else inputs.current.delete(`${sampler}:${pad}`);
                        }}
                        type="file"
                        accept="audio/*"
                        hidden
                        aria-label={`File for ${label}`}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = '';
                          if (file) void padSamples.assign(sampler, pad, { file, handle: null });
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </dialog>
  );
}
