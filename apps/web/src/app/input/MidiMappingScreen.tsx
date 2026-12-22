import type { DeckId } from '@dj-experience/audio-engine';
import { useEffect, useId, useRef, useState } from 'react';
import { INPUT_ACTION_IDS, INPUT_ACTIONS, type InputActionId, type InputTarget } from './actions.ts';
import { midi, useMidi, type MidiLearning, type MidiState } from './midi-access.ts';
import { describeSource, RELATIVE_ENCODINGS, type MidiBinding, type MidiMessage, type RelativeEncoding } from './midi.ts';
import { Select } from '../ui/Select.tsx';

type Section = DeckId | 'mixer' | 'sampler';
const SECTIONS: readonly { id: Section; label: string }[] = [
  { id: 'left', label: 'Left Deck' },
  { id: 'right', label: 'Right Deck' },
  { id: 'mixer', label: 'Mixer' },
  // Sampler mappings work the Sampler Model on the Deck Focus side, or the only one placed (ADR-0056).
  { id: 'sampler', label: 'Sampler (Deck Focus side)' },
];

/** One row of the mapping table: an Input Action, or one part of a jog. */
interface Row {
  key: string;
  label: string;
  learning: MidiLearning;
}

function rowsFor(section: Section): Row[] {
  const deck = section === 'mixer' || section === 'sampler' ? null : section;
  const scope = section === 'mixer' || section === 'sampler' ? section : 'deck';
  const actions = INPUT_ACTION_IDS.filter((action) => INPUT_ACTIONS[action].scope === scope);
  return actions.flatMap((action: InputActionId): Row[] => {
    const target: InputTarget = { action, deck };
    if (INPUT_ACTIONS[action].kind === 'jog') {
      return [
        { key: `${action}:turn`, label: 'Jog wheel: turn', learning: { target, jogPart: 'turn' } },
        { key: `${action}:touch`, label: 'Jog wheel: touch the top', learning: { target, jogPart: 'touch' } },
      ];
    }
    return [{ key: action, label: INPUT_ACTIONS[action].label, learning: { target, jogPart: 'turn' } }];
  });
}

const sameRow = (a: MidiLearning | null, b: MidiLearning) => a !== null && a.target.action === b.target.action && a.target.deck === b.target.deck && a.jogPart === b.jogPart;

function bindingFor(state: MidiState, row: MidiLearning): MidiBinding | null {
  const mapping = state.selected ? state.mappings[state.selected] : undefined;
  return (
    mapping?.bindings.find(
      (binding) =>
        binding.target.action === row.target.action &&
        binding.target.deck === row.target.deck &&
        (INPUT_ACTIONS[row.target.action].kind !== 'jog' || (binding.mode === 'jogTouch') === (row.jogPart === 'touch')),
    ) ?? null
  );
}

function describeMessage(message: MidiMessage): string {
  switch (message.kind) {
    case 'noteOn':
      return `Note ${message.note} on, velocity ${message.velocity} (channel ${message.channel})`;
    case 'noteOff':
      return `Note ${message.note} off (channel ${message.channel})`;
    case 'cc':
      return `CC ${message.controller} = ${message.value} (channel ${message.channel})`;
    case 'pitchBend':
      return `Pitch wheel ${message.value} (channel ${message.channel})`;
  }
}

const ENCODING_LABELS: Record<RelativeEncoding, string> = { twosComplement: '1 and 127', offset64: '65 and 63' };

/** How a binding reads its control: a knob as a position or as an endless encoder, and a jog's ticks. */
function BindingOptions({ binding, label }: { binding: MidiBinding; label: string }) {
  const relative = binding.mode === 'relative' || binding.mode === 'jogTurn';
  return (
    <span className="midi-options">
      {(binding.mode === 'absolute' || binding.mode === 'relative') && binding.source.kind === 'cc' && INPUT_ACTIONS[binding.target.action].kind === 'continuous' && (
        <label className="midi-ticks">
          Sends
          <Select
            aria-label={`How the control for ${label} sends`}
            value={binding.mode}
            options={[
              { value: 'absolute', label: 'its position' },
              { value: 'relative', label: 'turns (endless encoder)' },
            ]}
            onChange={(mode) => midi.updateBinding(binding, { mode })}
          />
        </label>
      )}
      {relative && (
        <label className="midi-ticks">
          Ticks
          <Select
            aria-label={`How the control for ${label} counts a tick`}
            value={binding.encoding ?? 'twosComplement'}
            options={RELATIVE_ENCODINGS.map((encoding) => ({ value: encoding, label: ENCODING_LABELS[encoding] }))}
            onChange={(encoding) => midi.updateBinding(binding, { encoding })}
          />
        </label>
      )}
      {binding.mode === 'jogTurn' && (
        <label className="midi-ticks">
          Ticks per turn
          <input
            type="number"
            min={8}
            max={8192}
            step={1}
            value={binding.ticksPerRevolution}
            onChange={(event) => midi.updateBinding(binding, { ticksPerRevolution: Number(event.currentTarget.value) })}
          />
        </label>
      )}
    </span>
  );
}

function Connection({ state }: { state: MidiState }) {
  switch (state.status) {
    case 'unsupported':
      return <p role="status">This browser doesn't support Web MIDI, so it can't use a MIDI controller. Chrome, Edge and Firefox do.</p>;
    case 'off':
      return (
        <p>
          <button type="button" className="primary" onClick={() => void midi.connect()}>
            Connect a MIDI controller
          </button>{' '}
          <span className="muted">The browser may ask you to allow MIDI devices.</span>
        </p>
      );
    case 'connecting':
      return <p role="status">Connecting…</p>;
    case 'denied':
      return (
        <p role="alert">
          MIDI access was refused{state.error ? ` (${state.error})` : ''}.{' '}
          <button type="button" onClick={() => void midi.connect()}>
            Try again
          </button>
        </p>
      );
    case 'on':
      return (
        <p role="status">
          {state.controllers.length === 0
            ? 'No MIDI controller found. Plug one in: it appears here.'
            : `Connected: ${state.controllers.map((controller) => controller.name).join(', ')}.`}
        </p>
      );
  }
}

/**
 * The MIDI mapping screen (PRD §3.7, §10): connect a controller, then pick a
 * control in the list, press Learn and move the control on the controller.
 * Each controller's mapping is saved under its name.
 */
export function MidiMappingScreen({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const state = useMidi();
  const [section, setSection] = useState<Section>('left');
  const ids = useId();
  const names = [...new Set([...state.controllers.map((controller) => controller.name), ...Object.keys(state.mappings)])];

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // Leaving the screen stops learning.
    return () => midi.learn(null);
  }, []);

  return (
    <dialog ref={dialog} className="booth3d-panel midi-screen" aria-labelledby={`${ids}-title`} onClose={onClose}>
      <div className="shortcuts-overlay-header">
        <h2 id={`${ids}-title`}>MIDI mapping</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      <Connection state={state} />
      {names.length > 0 && (
        <label className="midi-field">
          Controller
          <Select
            aria-label="Controller"
            value={state.selected ?? ''}
            placeholder="Pick a controller"
            options={names.map((name) => ({
              value: name,
              label: state.controllers.some((controller) => controller.name === name) ? name : `${name} (not plugged in)`,
            }))}
            onChange={(name) => midi.select(name)}
          />
        </label>
      )}
      {state.selected && (
        <>
          <p className="muted">
            Press Learn, then move a knob, fader or button on the controller. Mappings send the same commands as the 3D controls, and are saved for “{state.selected}”.
          </p>
          <p className="midi-last" aria-live="off">
            Last message: {state.lastMessage ? `${describeMessage(state.lastMessage.message)} from ${state.lastMessage.controller}` : 'none yet'}
          </p>
          <fieldset className="midi-sections">
            <legend>Show</legend>
            {SECTIONS.map(({ id, label }) => (
              <label key={id} className="settings-toggle">
                <input type="radio" name={`${ids}-section`} checked={section === id} onChange={() => setSection(id)} />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="visually-hidden" role="status">
            {state.learning ? `Learning ${rowsFor(section).find((row) => sameRow(state.learning, row.learning))?.label ?? ''}: move a control on the controller.` : ''}
          </p>
          <table className="shortcuts-table midi-table">
            <caption className="visually-hidden">MIDI mapping for the {SECTIONS.find(({ id }) => id === section)!.label}</caption>
            <thead>
              <tr>
                <th scope="col">Control</th>
                <th scope="col">Mapped to</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rowsFor(section).map((row) => {
                const binding = bindingFor(state, row.learning);
                const learning = sameRow(state.learning, row.learning);
                return (
                  <tr key={row.key} data-learning={learning || undefined}>
                    <th scope="row">{row.label}</th>
                    <td>
                      {learning ? (
                        <strong>Listening: move a control…</strong>
                      ) : binding ? (
                        <>
                          {describeSource(binding.source)}
                          <BindingOptions binding={binding} label={row.label} />
                        </>
                      ) : (
                        <span className="muted">Not mapped</span>
                      )}
                    </td>
                    <td className="midi-actions">
                      <button
                        type="button"
                        aria-pressed={learning}
                        disabled={state.status !== 'on'}
                        aria-label={`${learning ? 'Stop learning' : 'Learn'} ${row.label}`}
                        onClick={() => midi.learn(learning ? null : row.learning)}
                      >
                        {learning ? 'Stop' : 'Learn'}
                      </button>
                      {binding && !learning && (
                        <button type="button" aria-label={`Clear ${row.label}`} onClick={() => midi.clear(row.learning.target)}>
                          Clear
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>
            <button type="button" onClick={() => midi.reset()}>
              Forget the mapping for {state.selected}
            </button>
          </p>
        </>
      )}
    </dialog>
  );
}

/** The Settings panel's Controller section: opens the MIDI mapping screen. */
export function ControllerSettings() {
  const [open, setOpen] = useState(false);
  const state = useMidi();
  const saved = Object.keys(state.mappings).length;
  return (
    <>
      <p className="muted settings-hint">
        {state.status === 'unsupported'
          ? "This browser doesn't support Web MIDI."
          : state.status === 'on'
            ? `${state.controllers.length} MIDI controller${state.controllers.length === 1 ? '' : 's'} connected.`
            : 'Play with a MIDI controller.'}
        {saved > 0 ? ` ${saved} saved mapping${saved === 1 ? '' : 's'}.` : ''}
      </p>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        MIDI mapping…
      </button>
      {open && <MidiMappingScreen onClose={() => setOpen(false)} />}
    </>
  );
}
