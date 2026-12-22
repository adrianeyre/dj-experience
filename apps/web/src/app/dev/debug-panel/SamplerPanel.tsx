import { DRUM_PATTERN_NAMES, isDrumPattern, SAMPLE_PADS, SAMPLER_IDS, type Engine, type SamplerSnapshot } from '@dj-experience/audio-engine';
import { PAD_LABELS, PATTERN_LABELS, syncLine } from '../../hud/extras.ts';
import { Control } from './MixerPanel.tsx';
import { Select } from '../../ui/Select.tsx';
import { SamplerUnitPanel } from './SamplerUnitPanel.tsx';

/**
 * The sampler (#104, #105): the sample pads, the Drum Machine and the MC
 * button, with every level, and the Sampler Models' two units (ADR-0056). Each control sends an engine command; what's
 * shown comes from the snapshot (ADR-0010).
 */
export function SamplerPanel({ engine, snapshot }: { engine: Engine; snapshot: SamplerSnapshot }) {
  const send = engine.send;
  return (
    <section className="mixer" aria-label="Sampler">
      <h2>Sampler</h2>
      <p className="muted" data-testid="sampler-sync">
        {syncLine(snapshot)}
      </p>
      <fieldset className="mixer-effects">
        <legend>Sample pads</legend>
        <div className="debug-buttons">
          {SAMPLE_PADS.map((pad) => (
            <button key={pad} type="button" onClick={() => send({ type: 'sampler.trigger', pad })}>
              {PAD_LABELS[pad]}
            </button>
          ))}
        </div>
        <Control label="Pad level" value={snapshot.padLevel} min={0} centre={0.8} onChange={(level) => send({ type: 'sampler.setLevel', level })} />
      </fieldset>
      <fieldset className="mixer-effects">
        <legend>Drum Machine</legend>
        <label className="toggle">
          <input type="checkbox" checked={snapshot.drumMachine.on} onChange={(event) => send({ type: 'drumMachine.setOn', enabled: event.currentTarget.checked })} />
          Drum Machine on
        </label>
        <label>
          Pattern
          <Select
            aria-label="Pattern"
            value={snapshot.drumMachine.pattern}
            options={DRUM_PATTERN_NAMES.map((pattern) => ({ value: pattern, label: PATTERN_LABELS[pattern] }))}
            onChange={(pattern) => {
              if (isDrumPattern(pattern)) send({ type: 'drumMachine.setPattern', pattern });
            }}
          />
        </label>
        <Control label="Drum level" value={snapshot.drumMachine.level} min={0} centre={0.7} onChange={(level) => send({ type: 'drumMachine.setLevel', level })} />
      </fieldset>
      <fieldset className="mixer-effects">
        <legend>MC</legend>
        <button type="button" onClick={() => send({ type: 'mc.shout' })}>
          Shout
        </button>
        <Control label="MC level" value={snapshot.mc.level} min={0} centre={0.9} onChange={(level) => send({ type: 'mc.setLevel', level })} />
      </fieldset>
      {SAMPLER_IDS.map((sampler) => (
        <SamplerUnitPanel key={sampler} engine={engine} sampler={sampler} snapshot={snapshot.units[sampler]} otherSteps={snapshot.units[sampler === 'left' ? 'right' : 'left'].steps} />
      ))}
    </section>
  );
}
