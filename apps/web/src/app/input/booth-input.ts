/**
 * Works the Booth's controls for keyboard shortcuts and MIDI mappings
 * (ADR-0051): each Input Action finds its control on the gear in the Booth
 * and calls that control's behaviour, exactly as the 3D control does, so
 * every input source sends the same engine commands (ADR-0010).
 *
 * Framework-free, so it runs in Vitest with a fake engine.
 */
import type { DeckId, Engine, JogZone } from '@dj-experience/audio-engine';
import { resolveBehaviour, type BehaviourContext, type ButtonBehaviour, type ContinuousBehaviour, type JogBehaviour } from '../gear/behaviours.ts';
import type { BoothUi } from '../gear/booth-ui.ts';
import type { BoothGear } from '../gear/booth.ts';
import type { ControlManifest } from '../gear/manifest.ts';
import { findControl, INPUT_ACTIONS, type FoundControl, type InputTarget } from './actions.ts';

export interface BoothInputOptions {
  engine: Engine;
  ui: BoothUi;
  /** The gear in the Booth now: it changes when the player picks other gear. */
  gear(): BoothGear | null;
  /** The Deck with Deck Focus, which Sampler actions without a side of their own follow (ADR-0056). The Left Deck if not given. */
  focus?(): DeckId;
}

export interface BoothInput {
  /** Whether the gear in the Booth has a control for this Input Action. */
  available(target: InputTarget): boolean;
  /** Presses a button. `shift` uses its second function, such as clearing a Hot Cue. Returns whether the gear has the button. */
  press(target: InputTarget, modifiers?: { shift?: boolean }): boolean;
  /** Lets go of a button: a momentary one, such as Cue, acts until then. */
  release(target: InputTarget): void;
  /** Sets a knob, fader or touch strip to a fraction of its travel, from 0 (minimum) to 1 (maximum). A touch strip at 0 is let go. */
  set(target: InputTarget, fraction: number): boolean;
  /** Moves a knob or fader by a fraction of its travel, such as 0.05 or -0.05. */
  step(target: InputTarget, by: number): boolean;
  /**
   * Turns a stepped knob, such as a Sampler Model's kit select, by whole notches, going round from
   * the last to the first. A knob without notches moves by one unit of its range. Returns whether the gear has it.
   */
  notch(target: InputTarget, by: number): boolean;
  /** Returns a knob or fader to where a double-click puts it: the centre of the crossfader, say. */
  reset(target: InputTarget): boolean;
  /** Where a knob or fader is, as a fraction of its travel, or null if the gear has none. */
  fraction(target: InputTarget): number | null;
  /** Touches the jog: its top (scratch in Vinyl Mode) or its edge (Nudge). */
  jogTouch(deck: DeckId, zone: JogZone): boolean;
  /** Turns the jog by `revolutions`, clockwise positive. */
  jogMove(deck: DeckId, revolutions: number): void;
  jogRelease(deck: DeckId): void;
  /** Bends the Deck's pitch, from -1 (slow down) to 1 (speed up); 0 lets go. */
  pitchBend(deck: DeckId, amount: number): void;
}

interface Resolved {
  control: ControlManifest;
  context: BehaviourContext;
}

/** Stepped values are rounded to a millionth of a unit. */
const STEP_PRECISION = 1e6;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function createBoothInput({ engine, ui, gear, focus = () => 'left' }: BoothInputOptions): BoothInput {
  const resolve = (target: InputTarget): Resolved | null => {
    const booth = gear();
    if (!booth) return null;
    const found = findControl(booth, target, focus());
    if (!found) return null;
    return { control: found.control, context: contextFor(engine, ui, found, target) };
  };
  const button = (target: InputTarget) => {
    const resolved = resolve(target);
    return resolved && resolved.control.type === 'button' ? { ...resolved, control: resolved.control, behaviour: resolveBehaviour(resolved.control.behaviour) as ButtonBehaviour } : null;
  };
  const continuous = (target: InputTarget) => {
    const resolved = resolve(target);
    if (!resolved || (resolved.control.type !== 'knob' && resolved.control.type !== 'fader' && resolved.control.type !== 'strip')) return null;
    const { min, max, default: home } = resolved.control.range;
    const behaviour = resolveBehaviour(resolved.control.behaviour) as ContinuousBehaviour;
    const read = () => behaviour.read(engine.getSnapshot(), resolved.context);
    const write = (value: number) => behaviour.write(Math.min(max, Math.max(min, value)), resolved.context);
    const notches = resolved.control.type === 'knob' ? resolved.control.steps : undefined;
    return { min, max, home, read, write, notches };
  };
  const jog = (deck: DeckId) => {
    const resolved = resolve({ action: 'jog', deck });
    return resolved && resolved.control.type === 'jog' ? { context: resolved.context, behaviour: resolveBehaviour(resolved.control.behaviour) as JogBehaviour } : null;
  };

  return {
    available: (target) => (INPUT_ACTIONS[target.action].kind === 'pitchBend' ? target.deck !== null : resolve(target) !== null),
    press(target, { shift = false } = {}) {
      const found = button(target);
      found?.behaviour.press(found.context, { shift });
      return found !== null;
    },
    release(target) {
      const found = button(target);
      if (found?.control.type === 'button' && found.control.mode === 'momentary') found.behaviour.release?.(found.context);
    },
    set(target, fraction) {
      const found = continuous(target);
      found?.write(found.min + clamp01(fraction) * (found.max - found.min));
      return found !== null;
    },
    step(target, by) {
      const found = continuous(target);
      // Rounded, so ten steps of 0.1 land on 0 exactly rather than 1e-16: a fader stepped down is closed.
      found?.write(Math.round((found.read() + by * (found.max - found.min)) * STEP_PRECISION) / STEP_PRECISION);
      return found !== null;
    },
    notch(target, by) {
      const found = continuous(target);
      if (!found) return false;
      const notches = found.notches ?? Array.from({ length: Math.floor(found.max - found.min) + 1 }, (_, index) => found.min + index);
      const now = found.read();
      // The notch nearest where the knob is, then round the dial.
      const at = notches.reduce((best, value, index) => (Math.abs(value - now) < Math.abs(notches[best]! - now) ? index : best), 0);
      const next = (((at + Math.round(by)) % notches.length) + notches.length) % notches.length;
      found.write(notches[next]!);
      return true;
    },
    reset(target) {
      const found = continuous(target);
      found?.write(found.home);
      return found !== null;
    },
    fraction(target) {
      const found = continuous(target);
      return found ? (found.read() - found.min) / (found.max - found.min) : null;
    },
    jogTouch(deck, zone) {
      const found = jog(deck);
      found?.behaviour.touch(zone, found.context);
      return found !== null;
    },
    jogMove(deck, revolutions) {
      const found = jog(deck);
      found?.behaviour.move(revolutions, found.context);
    },
    jogRelease(deck) {
      const found = jog(deck);
      found?.behaviour.release(found.context);
    },
    pitchBend(deck, amount) {
      engine.send({ type: 'deck.pitchBend', deck, amount: Math.min(1, Math.max(-1, amount)) });
    },
  };
}

function contextFor(engine: Engine, ui: BoothUi, { control, model, sampler }: FoundControl, target: InputTarget): BehaviourContext {
  return { engine, ui, model, deck: model.kind === 'deck' ? target.deck : null, sampler, params: control.behaviour.params ?? {} };
}
