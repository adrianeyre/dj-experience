import {
  DRUM_PATTERN_NAMES,
  isDrumPattern,
  isSamplerKit,
  isRollDivision,
  isSamplerSync,
  isUnitEffectBeats,
  isUnitEffectType,
  ROLL_DIVISIONS,
  SAMPLER_KIT_LABELS,
  SAMPLER_KIT_NAMES,
  SAMPLER_SYNC_SOURCES,
  UNIT_EFFECT_BEATS,
  UNIT_EFFECT_LABELS,
  UNIT_EFFECT_TYPES,
  type DrumPattern,
  type RollDivision,
  type Engine,
  type SamplerId,
  type SamplerUnitSnapshot,
} from '@dj-experience/audio-engine';
import { useState } from 'react';
import { beatsText, PATTERN_LABELS, SOUND_LABELS, syncLine, SYNC_LABELS } from '../../hud/extras.ts';
import { Select } from '../../ui/Select.tsx';
import { Control } from './MixerPanel.tsx';
import { unitStateLine } from './sampler-unit-state.ts';

const UNIT_NAMES: Readonly<Record<SamplerId, string>> = { left: 'Left Sampler', right: 'Right Sampler' };

/**
 * One Sampler Model's unit (ADR-0056, ADR-0057): its 16 pads, kit, level,
 * sync switch, Step Sequencer, Pad Roll, on-board effect and the player's own
 * samples, whether or not a Sampler Model is in the Booth. Each control sends
 * an engine command; what's shown comes from the snapshot (ADR-0010).
 */
export function SamplerUnitPanel({
  engine,
  sampler,
  snapshot,
  otherSteps,
}: {
  engine: Engine;
  sampler: SamplerId;
  snapshot: SamplerUnitSnapshot;
  /** The other unit's pattern, to copy onto this one. */
  otherSteps: readonly string[];
}) {
  const send = engine.send;
  const name = UNIT_NAMES[sampler];
  // The pad whose steps are shown: UI state, not audio.
  const [selected, setSelected] = useState(0);
  const [preset, setPreset] = useState<DrumPattern>('house');
  const [division, setDivision] = useState<RollDivision>(16);
  const row = snapshot.steps[selected] ?? '';
  return (
    <fieldset className="mixer-effects" aria-label={name}>
      <legend>{name}</legend>
      <p className="muted" data-testid={`sampler-${sampler}-state`}>
        {unitStateLine(snapshot)}
      </p>
      <p className="muted" data-testid={`sampler-${sampler}-sync`}>
        {syncLine(snapshot)}
      </p>
      <label>
        {name} kit
        <Select
          aria-label={`${name} kit`}
          value={snapshot.kit}
          options={SAMPLER_KIT_NAMES.map((kit) => ({ value: kit, label: SAMPLER_KIT_LABELS[kit] }))}
          onChange={(kit) => {
            if (isSamplerKit(kit)) send({ type: 'sampler.setKit', sampler, kit });
          }}
        />
      </label>
      <label>
        {name} sync
        <Select
          aria-label={`${name} sync`}
          value={snapshot.sync}
          options={SAMPLER_SYNC_SOURCES.map((sync) => ({ value: sync, label: SYNC_LABELS[sync] }))}
          onChange={(sync) => {
            if (isSamplerSync(sync)) send({ type: 'sampler.setSync', sampler, sync });
          }}
        />
      </label>
      <Control label={`${name} level`} value={snapshot.level} min={0} centre={0.8} onChange={(level) => send({ type: 'sampler.setLevel', sampler, level })} />
      <div className="debug-buttons">
        {snapshot.pads.map((sound, pad) => (
          <button key={pad} type="button" aria-label={`${name} pad ${pad + 1}`} onClick={() => send({ type: 'sampler.trigger', sampler, pad })}>
            {SOUND_LABELS[sound]}
          </button>
        ))}
      </div>
      <label className="toggle">
        <input type="checkbox" checked={snapshot.playing} onChange={(event) => send({ type: 'sampler.setPlaying', sampler, playing: event.currentTarget.checked })} />
        {name} sequencer on
      </label>
      <label>
        {name} steps for pad
        <Select
          aria-label={`${name} steps for pad`}
          value={String(selected)}
          options={snapshot.pads.map((sound, pad) => ({ value: String(pad), label: `${pad + 1}: ${SOUND_LABELS[sound]}` }))}
          onChange={(value) => setSelected(Number(value))}
        />
      </label>
      <div className="debug-buttons" data-testid={`sampler-${sampler}-steps`}>
        {[...row].map((cell, step) => (
          <label key={step} className="toggle">
            <input
              type="checkbox"
              aria-label={`${name} step ${step + 1}`}
              checked={cell === 'x'}
              onChange={(event) => send({ type: 'sampler.setStep', sampler, pad: selected, step, on: event.currentTarget.checked })}
            />
            {snapshot.step === step ? '▶' : ''}
          </label>
        ))}
      </div>
      <button type="button" onClick={() => send({ type: 'sampler.clearSteps', sampler, pad: selected })}>
        Clear {name} pad
      </button>
      <label>
        {name} preset
        <Select
          aria-label={`${name} preset`}
          value={preset}
          options={DRUM_PATTERN_NAMES.map((pattern) => ({ value: pattern, label: PATTERN_LABELS[pattern] }))}
          onChange={(value) => {
            if (isDrumPattern(value)) setPreset(value);
          }}
        />
      </label>
      <button type="button" onClick={() => send({ type: 'sampler.loadPreset', sampler, preset })}>
        Load {name} preset
      </button>
      <button type="button" onClick={() => send({ type: 'sampler.setSteps', sampler, steps: otherSteps })}>
        Copy the other unit’s pattern to {name}
      </button>
      <label>
        {name} roll
        <Select
          aria-label={`${name} roll`}
          value={String(division)}
          options={ROLL_DIVISIONS.map((each) => ({ value: String(each), label: `1/${each}` }))}
          onChange={(value) => {
            const next = Number(value);
            if (isRollDivision(next)) setDivision(next);
          }}
        />
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={snapshot.roll !== null}
          onChange={(event) => send(event.currentTarget.checked ? { type: 'sampler.startRoll', sampler, pad: selected, division } : { type: 'sampler.stopRoll', sampler })}
        />
        {name} Pad Roll on
      </label>
      <label>
        {name} effect
        <Select
          aria-label={`${name} effect`}
          value={snapshot.effect.type}
          options={UNIT_EFFECT_TYPES.map((type) => ({ value: type, label: UNIT_EFFECT_LABELS[type] }))}
          onChange={(effect) => {
            if (isUnitEffectType(effect)) send({ type: 'sampler.setEffect', sampler, effect });
          }}
        />
      </label>
      <label>
        {name} effect beats
        <Select
          aria-label={`${name} effect beats`}
          value={String(snapshot.effect.beats)}
          options={UNIT_EFFECT_BEATS.map((beats) => ({ value: String(beats), label: beatsText(beats) }))}
          onChange={(value) => {
            const beats = Number(value);
            if (isUnitEffectBeats(beats)) send({ type: 'sampler.setEffectBeats', sampler, beats });
          }}
        />
      </label>
      <Control label={`${name} effect depth`} value={snapshot.effect.depth} min={0} centre={0.5} onChange={(depth) => send({ type: 'sampler.setEffectDepth', sampler, depth })} />
      <label className="toggle">
        <input type="checkbox" checked={snapshot.effect.on} onChange={(event) => send({ type: 'sampler.setEffectOn', sampler, on: event.currentTarget.checked })} />
        {name} effect on
      </label>
      <label>
        {name} sample for pad {selected + 1}
        <input
          type="file"
          accept="audio/*"
          aria-label={`${name} sample for the pad`}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) send({ type: 'sampler.loadSample', sampler, pad: selected, file, fileName: file.name });
            event.currentTarget.value = '';
          }}
        />
      </label>
      <p className="muted">{snapshot.samples[selected] ? `Pad ${selected + 1} plays ${snapshot.samples[selected]}` : `Pad ${selected + 1} plays its kit sound`}</p>
      <button type="button" onClick={() => send({ type: 'sampler.clearSample', sampler, pad: selected })}>
        Put back {name} pad’s kit sound
      </button>
    </fieldset>
  );
}
