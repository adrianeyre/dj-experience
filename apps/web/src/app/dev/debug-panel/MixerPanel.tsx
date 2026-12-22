import { CROSSFADER_CURVES, DECK_IDS, EFFECT_BEATS, EFFECT_TARGETS, EFFECT_TYPES, EQ_BAND_COUNTS, type CrossfaderCurve, type DeckId, type EffectBeats, type EffectTarget, type EffectType, type Engine, type EqBandCount, type MixerSnapshot } from '@dj-experience/audio-engine';
import type { ReactNode } from 'react';
import { Select } from '../../ui/Select.tsx';

interface Props {
  engine: Engine;
  snapshot: MixerSnapshot;
}

const CHANNEL_NAMES: Record<DeckId, string> = { left: 'Left Channel', right: 'Right Channel' };

const BAND_LABELS: Record<string, string> = { low: 'Low', lowMid: 'Low mid', mid: 'Mid', highMid: 'High mid', high: 'High' };

const CURVE_LABELS: Record<CrossfaderCurve, string> = { blend: 'Blend', cut: 'Cut' };

const EFFECT_LABELS: Record<EffectType, string> = { echo: 'Echo', reverb: 'Reverb', flanger: 'Flanger', sweep: 'Sweep filter' };

const TARGET_LABELS: Record<EffectTarget, string> = { left: 'Left Channel', right: 'Right Channel', master: 'Master' };

/**
 * The Mixer: a Channel per Deck, the crossfader, the master and the headphone
 * cue (Cue Mix and Split Cue). Every control
 * sends an engine command; everything shown comes from the snapshot (ADR-0010).
 * Double-click a control to return it to its centre.
 */
export function MixerPanel({ engine, snapshot }: Props) {
  const send = engine.send;

  return (
    <section className="mixer" aria-label="Mixer">
      <h2>Mixer</h2>
      <div className="mixer-channels">
        {DECK_IDS.map((deck) => {
          const channel = snapshot.channels[deck];
          const name = CHANNEL_NAMES[deck];
          return (
            <fieldset key={deck} className="mixer-channel" data-channel={deck}>
              <legend>{name}</legend>
              <Control label="Trim" value={channel.trim} min={-1} centre={0} name={name} onChange={(value) => send({ type: 'mixer.setTrim', deck, value })} />
              {snapshot.eqBands.map((band, index) => (
                <Control
                  key={band}
                  label={BAND_LABELS[band] ?? band}
                  value={channel.eq[index] ?? 0}
                  min={-1}
                  centre={0}
                  name={name}
                  onChange={(value) => send({ type: 'mixer.setEq', deck, band, value })}
                >
                  <button type="button" className="kill" aria-pressed={channel.eq[index] === -1} onClick={() => send({ type: 'mixer.setEq', deck, band, value: channel.eq[index] === -1 ? 0 : -1 })}>
                    Kill
                  </button>
                </Control>
              ))}
              <Control label="Filter" value={channel.filter} min={-1} centre={0} name={name} onChange={(value) => send({ type: 'mixer.setFilter', deck, value })} />
              <label className="toggle">
                <input type="checkbox" checked={channel.cue} onChange={(event) => send({ type: 'mixer.setCue', deck, enabled: event.currentTarget.checked })} aria-label={`${name} cue`} />
                Cue
              </label>
              <Control label="Fader" value={channel.fader} min={0} centre={1} name={name} onChange={(value) => send({ type: 'mixer.setFader', deck, position: value })} />
              <Meter label={`${name} level`} level={snapshot.levels[deck]} />
              <p className="muted mixer-gain">
                Audible Gain <span data-testid={`audible-gain-${deck}`}>{channel.audibleGain.toFixed(2)}</span>
              </p>
            </fieldset>
          );
        })}
      </div>
      <div className="mixer-master">
        <Control label="Crossfader" value={snapshot.crossfader.position} min={-1} centre={0} onChange={(position) => send({ type: 'mixer.setCrossfader', position })} />
        <label>
          Curve
          <Select
            aria-label="Curve"
            value={snapshot.crossfader.curve}
            options={CROSSFADER_CURVES.map((curve) => ({ value: curve, label: CURVE_LABELS[curve] }))}
            onChange={(curve: CrossfaderCurve) => send({ type: 'mixer.setCrossfaderCurve', curve })}
          />
        </label>
        {/* A battle Mixer Model's curve control: 0 is the blend, 1 the sharpest cut. */}
        <Control label="Curve control" value={snapshot.crossfader.shape ?? 0} min={0} centre={0} onChange={(shape) => send({ type: 'mixer.setCrossfaderShape', shape })} />
        <Control label="Master" value={snapshot.master.level} min={0} centre={1} onChange={(level) => send({ type: 'mixer.setMasterLevel', level })} />
        <Meter label="Master level" level={snapshot.levels.master} />
        <Control label="Cue Mix" value={snapshot.headphones.cueMix} min={-1} centre={0} onChange={(value) => send({ type: 'mixer.setCueMix', value })} />
        <label className="toggle">
          <input type="checkbox" checked={snapshot.headphones.splitCue} onChange={(event) => send({ type: 'mixer.setSplitCue', enabled: event.currentTarget.checked })} />
          Split Cue
        </label>
        {/* The Venue's room effect (#63), for listening checks: the master and crowd get it, the cue never does. */}
        <Control label="Room reverb" value={snapshot.room.reverb} min={0} centre={0} onChange={(reverb) => send({ type: 'mixer.setRoom', room: { ...snapshot.room, reverb } })} />
        {/* The Booth's Mixer Model sets these (#101); change them here to try another layout. */}
        <label>
          EQ bands
          <Select
            aria-label="EQ bands"
            value={String(snapshot.eqBands.length)}
            options={EQ_BAND_COUNTS.map((count) => ({ value: String(count), label: String(count) }))}
            onChange={(value) => send({ type: 'mixer.setCapabilities', capabilities: { eqBands: Number(value) as EqBandCount, effects: snapshot.effects.available } })}
          />
        </label>
      </div>
      <fieldset className="mixer-effects" disabled={!snapshot.effects.available}>
        <legend>Effects</legend>
        <label className="toggle">
          <input
            type="checkbox"
            checked={snapshot.effects.available}
            onChange={(event) => send({ type: 'mixer.setCapabilities', capabilities: { eqBands: snapshot.eqBands.length as EqBandCount, effects: event.currentTarget.checked } })}
          />
          Effects section
        </label>
        <label>
          Effect
          <Select
            aria-label="Effect"
            value={snapshot.effects.type}
            options={EFFECT_TYPES.map((effect) => ({ value: effect, label: EFFECT_LABELS[effect] }))}
            onChange={(effect: EffectType) => send({ type: 'mixer.setEffect', effect })}
          />
        </label>
        <label>
          Beats
          <Select
            aria-label="Beats"
            value={String(snapshot.effects.beats)}
            options={EFFECT_BEATS.map((beats) => ({ value: String(beats), label: String(beats) }))}
            onChange={(value) => send({ type: 'mixer.setEffectBeats', beats: Number(value) as EffectBeats })}
          />
        </label>
        <label>
          Effect Channel
          <Select
            aria-label="Effect Channel"
            value={snapshot.effects.target}
            options={EFFECT_TARGETS.map((target) => ({ value: target, label: TARGET_LABELS[target] }))}
            onChange={(target: EffectTarget) => send({ type: 'mixer.setEffectTarget', target })}
          />
        </label>
        <Control label="Effect level" value={snapshot.effects.level} min={0} centre={0.5} onChange={(level) => send({ type: 'mixer.setEffectLevel', level })} />
        <label className="toggle">
          <input type="checkbox" checked={snapshot.effects.on} onChange={(event) => send({ type: 'mixer.setEffectOn', enabled: event.currentTarget.checked })} />
          Effect on
        </label>
      </fieldset>
    </section>
  );
}

interface ControlProps {
  label: string;
  value: number;
  min: number;
  /** Where a double-click puts the control back to. */
  centre: number;
  /** The Channel the control belongs to, for its accessible name. */
  name?: string;
  onChange: (value: number) => void;
  children?: ReactNode;
}

export function Control({ label, value, min, centre, name, onChange, children }: ControlProps) {
  return (
    <div className="mixer-control">
      <label>
        {label}
        <input
          type="range"
          min={min}
          max={1}
          step={0.001}
          value={value}
          aria-label={name ? `${name} ${label.toLowerCase()}` : label}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          onDoubleClick={() => onChange(centre)}
        />
      </label>
      {children}
    </div>
  );
}

/** A peak meter in dBFS from -60 to 0. */
function Meter({ label, level }: { label: string; level: number }) {
  const db = level > 0 ? 20 * Math.log10(level) : -Infinity;
  const fill = Math.max(0, Math.min(1, (db + 60) / 60));
  return <meter className="mixer-meter" aria-label={label} min={0} max={1} high={0.9} optimum={0.5} value={fill} />;
}
