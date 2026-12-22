/**
 * Keyboard shortcuts (PRD §3.5, §10): the Booth's key actions on keys, so a
 * Set can be played with the keyboard alone. Deck shortcuts work on the Deck
 * with Deck Focus, which 1 and 2 move. Each shortcut works an Input Action
 * (ADR-0051), so it sends the same engine commands as the 3D control.
 *
 * Sampler shortcuts work the Sampler Model on the Deck Focus side (or the only
 * one in the Booth, ADR-0056). Its 16 Sample Pads are a 4×4 block under the left
 * hand with Alt (Option on a Mac) held: Alt+1 to Alt+4 is the top row, then
 * Q to R, A to F and Z to V, as the pads are laid out on the gear.
 *
 * Keys are matched by `KeyboardEvent.code`, the key's place on the keyboard,
 * so they sit in the same spots on any layout.
 */
import type { DeckId } from '@dj-experience/audio-engine';
import { INPUT_ACTIONS, PAD_NUMBERS, type InputActionId, type InputTarget } from './actions.ts';
import type { BoothInput } from './booth-input.ts';
import type { DeckFocusStore } from './deck-focus.ts';
import { rollZoneCentre } from '../gear/behaviours.ts';

export type ShortcutGroup = 'Deck' | 'Mixer' | 'Sampler' | 'Booth';

/** What a shortcut does. Deck actions work on the Deck with Deck Focus. */
export type ShortcutRun =
  /** Presses the first of these the gear has, and lets go when the key comes up. */
  | { kind: 'button'; actions: readonly InputActionId[]; shift?: boolean }
  /** Moves a knob or fader by a fraction of its travel; holding the key repeats it. */
  | { kind: 'step'; actions: readonly InputActionId[]; by: number }
  /** Returns a knob or fader to its default, such as the crossfader's centre. */
  | { kind: 'reset'; actions: readonly InputActionId[] }
  /** Turns a stepped knob, such as the kit select, a notch at a time, round from the last to the first. */
  | { kind: 'notch'; actions: readonly InputActionId[]; by: number }
  /** Pitch Bend while the key is held. */
  | { kind: 'pitchBend'; amount: number }
  /** Holds a touch strip at a fraction of its length while the key is held, and lets go when it comes up. */
  | { kind: 'hold'; actions: readonly InputActionId[]; fraction: number }
  | { kind: 'focus'; deck: DeckId }
  | { kind: 'overlay' }
  /** Hides or shows the HUD, or goes full screen or back. */
  | { kind: 'view'; view: 'hud' | 'fullScreen' }
  /** Turns the Laser Show on or off. */
  | { kind: 'laserShow' };

export interface Shortcut {
  /** The key as the player sees it, for the overlay: "Space", "Shift+1". */
  keys: string;
  /** `KeyboardEvent.code` values that trigger it. */
  code: string;
  shift?: boolean;
  alt?: boolean;
  /** Also triggered by this `KeyboardEvent.key`, for keys that move between layouts, such as "?". */
  key?: string;
  group: ShortcutGroup;
  description: string;
  run: ShortcutRun;
}

const HOT_CUES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

/** How far one press of a step shortcut moves a knob or fader, as a fraction of its travel. */
export const STEP = { fader: 0.1, crossfader: 0.05, coarseCrossfader: 0.25, eq: 0.1, tempo: 0.005, coarseTempo: 0.05, samplerLevel: 0.1 } as const;
/** How hard the Pitch Bend keys bend, from 0 to 1 (1 is the jog's ±4 %). */
export const KEY_PITCH_BEND = { gentle: 0.5, hard: 1 } as const;

const press = (description: string, keys: string, code: string, actions: readonly InputActionId[], extra: Partial<Shortcut> = {}): Shortcut => ({
  keys,
  code,
  group: 'Deck',
  description,
  run: { kind: 'button', actions },
  ...extra,
});

const step = (description: string, keys: string, code: string, actions: readonly InputActionId[], by: number, extra: Partial<Shortcut> = {}): Shortcut => ({
  keys,
  code,
  group: 'Deck',
  description,
  run: { kind: 'step', actions, by },
  ...extra,
});

/** The keys of the Sampler Model's 4×4 pads, held with Alt: row by row from the top, as on the gear. */
export const PAD_KEYS = [
  ['Digit1', '1'],
  ['Digit2', '2'],
  ['Digit3', '3'],
  ['Digit4', '4'],
  ['KeyQ', 'Q'],
  ['KeyW', 'W'],
  ['KeyE', 'E'],
  ['KeyR', 'R'],
  ['KeyA', 'A'],
  ['KeyS', 'S'],
  ['KeyD', 'D'],
  ['KeyF', 'F'],
  ['KeyZ', 'Z'],
  ['KeyX', 'X'],
  ['KeyC', 'C'],
  ['KeyV', 'V'],
] as const;

const sampler = (description: string, keys: string, code: string, run: ShortcutRun, extra: Partial<Shortcut> = {}): Shortcut => ({ keys, code, group: 'Sampler', description, run, ...extra });

export const SHORTCUTS: readonly Shortcut[] = [
  // ---- The Deck with Deck Focus ----
  press('Play/pause', 'Space', 'Space', ['playPause']),
  press('Cue (hold to preview from the Cue Point)', 'C', 'KeyC', ['cue']),
  press('Sync to the other Deck', 'Y', 'KeyY', ['sync']),
  press('Load a Track', 'L', 'KeyL', ['load']),
  press('Headphone cue for its Channel', 'H', 'KeyH', ['headphoneCue']),
  press('Loop in', 'I', 'KeyI', ['loopIn']),
  press('Loop out', 'O', 'KeyO', ['loopOut']),
  press('Reloop/exit the Loop', 'P', 'KeyP', ['reloopExit']),
  press('Halve the Loop', '[', 'BracketLeft', ['loopHalve']),
  press('Double the Loop', ']', 'BracketRight', ['loopDouble']),
  press('Beat Jump back', 'J', 'KeyJ', ['beatJumpBack']),
  press('Beat Jump forward', 'K', 'KeyK', ['beatJumpForward']),
  ...HOT_CUES.map((letter, index) => press(`Hot Cue ${letter}: set it, or jump to it`, `Shift+${index + 1}`, `Digit${index + 1}`, [`hotCue${letter}`], { shift: true })),
  ...HOT_CUES.map((letter, index) =>
    press(`Clear Hot Cue ${letter}`, `Alt+Shift+${index + 1}`, `Digit${index + 1}`, [`hotCue${letter}`], { shift: true, alt: true, run: { kind: 'button', actions: [`hotCue${letter}`], shift: true } }),
  ),
  step('Tempo fader down', '-', 'Minus', ['tempo'], -STEP.tempo),
  step('Tempo fader up', '=', 'Equal', ['tempo'], STEP.tempo),
  step('Tempo fader down a long way', 'Shift+-', 'Minus', ['tempo'], -STEP.coarseTempo, { shift: true }),
  step('Tempo fader up a long way', 'Shift+=', 'Equal', ['tempo'], STEP.coarseTempo, { shift: true }),
  { keys: ',', code: 'Comma', group: 'Deck', description: 'Pitch Bend: slow down while held', run: { kind: 'pitchBend', amount: -KEY_PITCH_BEND.gentle } },
  { keys: '.', code: 'Period', group: 'Deck', description: 'Pitch Bend: speed up while held', run: { kind: 'pitchBend', amount: KEY_PITCH_BEND.gentle } },
  { keys: 'Shift+,', code: 'Comma', shift: true, group: 'Deck', description: 'Pitch Bend hard: slow down while held', run: { kind: 'pitchBend', amount: -KEY_PITCH_BEND.hard } },
  { keys: 'Shift+.', code: 'Period', shift: true, group: 'Deck', description: 'Pitch Bend hard: speed up while held', run: { kind: 'pitchBend', amount: KEY_PITCH_BEND.hard } },
  step('Channel fader up', '↑', 'ArrowUp', ['channelFader'], STEP.fader),
  step('Channel fader down', '↓', 'ArrowDown', ['channelFader'], -STEP.fader),
  step('EQ high up', 'Q', 'KeyQ', ['eqHigh'], STEP.eq),
  step('EQ high down', 'A', 'KeyA', ['eqHigh'], -STEP.eq),
  // A 4-band EQ has no mid: its mid keys work the high-mid.
  step('EQ mid up', 'W', 'KeyW', ['eqMid', 'eqHighMid'], STEP.eq),
  step('EQ mid down', 'S', 'KeyS', ['eqMid', 'eqHighMid'], -STEP.eq),
  step('EQ low up', 'E', 'KeyE', ['eqLow'], STEP.eq),
  step('EQ low down', 'D', 'KeyD', ['eqLow'], -STEP.eq),
  step('Filter towards high-pass', 'R', 'KeyR', ['filter'], STEP.eq),
  step('Filter towards low-pass', 'F', 'KeyF', ['filter'], -STEP.eq),
  // ---- The Mixer ----
  step('Crossfader nudge left', '←', 'ArrowLeft', ['crossfader'], -STEP.crossfader, { group: 'Mixer' }),
  step('Crossfader nudge right', '→', 'ArrowRight', ['crossfader'], STEP.crossfader, { group: 'Mixer' }),
  step('Crossfader a long way left', 'Shift+←', 'ArrowLeft', ['crossfader'], -STEP.coarseCrossfader, { group: 'Mixer', shift: true }),
  step('Crossfader a long way right', 'Shift+→', 'ArrowRight', ['crossfader'], STEP.coarseCrossfader, { group: 'Mixer', shift: true }),
  { keys: 'X', code: 'KeyX', group: 'Mixer', description: 'Centre the crossfader', run: { kind: 'reset', actions: ['crossfader'] } },
  // ---- The Sampler Model on the Deck Focus side ----
  ...PAD_NUMBERS.map((number, index) => {
    const [code, key] = PAD_KEYS[index]!;
    return sampler(`Sample Pad ${number}`, `Alt+${key}`, code, { kind: 'button', actions: [`samplerPad${number}`] }, { alt: true });
  }),
  sampler('Start or stop the Step Sequencer', 'T', 'KeyT', { kind: 'button', actions: ['samplerStartStop'] }),
  sampler('Sampler level up', 'Alt+↑', 'ArrowUp', { kind: 'step', actions: ['samplerLevel'], by: STEP.samplerLevel }, { alt: true }),
  sampler('Sampler level down', 'Alt+↓', 'ArrowDown', { kind: 'step', actions: ['samplerLevel'], by: -STEP.samplerLevel }, { alt: true }),
  sampler('Next Sampler Kit', 'N', 'KeyN', { kind: 'notch', actions: ['samplerKit'], by: 1 }),
  sampler('Previous Sampler Kit', 'Shift+N', 'KeyN', { kind: 'notch', actions: ['samplerKit'], by: -1 }, { shift: true }),
  sampler('Next Sync Source (Auto, Left Deck, Right Deck, Free)', 'M', 'KeyM', { kind: 'notch', actions: ['samplerSync'], by: 1 }),
  sampler('Previous Sync Source', 'Shift+M', 'KeyM', { kind: 'notch', actions: ['samplerSync'], by: -1 }, { shift: true }),
  // The touch strip's Pad Roll on the selected pad, held: G for sixteenths, Shift+G for thirty-seconds (ADR-0057).
  sampler('Pad Roll in sixteenths (hold)', 'G', 'KeyG', { kind: 'hold', actions: ['samplerRoll'], fraction: rollZoneCentre(16) }),
  sampler('Pad Roll in thirty-second notes (hold)', 'Shift+G', 'KeyG', { kind: 'hold', actions: ['samplerRoll'], fraction: rollZoneCentre(32) }, { shift: true }),
  sampler('Sampler effect on or off', 'B', 'KeyB', { kind: 'button', actions: ['samplerEffectOn'] }),
  // ---- The Booth ----
  { keys: '1', code: 'Digit1', group: 'Booth', description: 'Deck Focus on the Left Deck', run: { kind: 'focus', deck: 'left' } },
  { keys: '2', code: 'Digit2', group: 'Booth', description: 'Deck Focus on the Right Deck', run: { kind: 'focus', deck: 'right' } },
  { keys: '?', code: 'Slash', shift: true, key: '?', group: 'Booth', description: 'Show these keyboard shortcuts', run: { kind: 'overlay' } },
  { keys: 'U', code: 'KeyU', group: 'Booth', description: 'Hide or show the HUD', run: { kind: 'view', view: 'hud' } },
  { keys: 'Shift+F', code: 'KeyF', shift: true, group: 'Booth', description: 'Full screen, or back', run: { kind: 'view', view: 'fullScreen' } },
  { keys: 'Shift+L', code: 'KeyL', shift: true, group: 'Booth', description: 'Laser Show: lights off and lasers on, or back again', run: { kind: 'laserShow' } },
];

/** The parts of a key event a shortcut is matched on. */
export interface KeyPress {
  code: string;
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** The shortcut for a key press, if there is one. Ctrl and Cmd are left to the browser. */
export function matchShortcut(event: KeyPress, shortcuts: readonly Shortcut[] = SHORTCUTS): Shortcut | null {
  if (event.ctrlKey || event.metaKey) return null;
  return (
    shortcuts.find((shortcut) => shortcut.key !== undefined && shortcut.key === event.key) ??
    shortcuts.find((shortcut) => shortcut.code === event.code && Boolean(shortcut.shift) === event.shiftKey && Boolean(shortcut.alt) === event.altKey) ??
    null
  );
}

/** Keys a focused form control or button needs for itself, so shortcuts leave them alone there. */
const CONTROL_KEYS = new Set(['Space', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/** What has keyboard focus when a key is pressed. */
export type FocusKind = 'text' | 'control' | 'none';

/** Text fields take every key; buttons, sliders, checkboxes and links take their own keys (Space, Enter, the arrows). */
export function focusKind(element: Element | null): FocusKind {
  if (!element || typeof HTMLElement === 'undefined' || !(element instanceof HTMLElement)) return 'none';
  if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return 'text';
  if (element.tagName === 'INPUT') {
    const type = (element as HTMLInputElement).type;
    return ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(type) ? 'control' : 'text';
  }
  if (element.tagName === 'BUTTON' || element.tagName === 'A' || element.tagName === 'SUMMARY' || element.getAttribute('role') === 'button' || element.tabIndex >= 0) return 'control';
  return 'none';
}

/** Whether a shortcut should act on this key, given what has focus. */
export function shortcutApplies(code: string, focus: FocusKind): boolean {
  if (focus === 'text') return false;
  return focus === 'none' || !CONTROL_KEYS.has(code);
}

export interface KeyboardShortcutsOptions {
  input: BoothInput;
  focus: DeckFocusStore;
  /** Shows the keyboard shortcuts overlay. */
  openOverlay(): void;
  /** Hides or shows the HUD. */
  toggleHud?(): void;
  /** Goes full screen, or back. */
  toggleFullScreen?(): void;
  /** Turns the Laser Show on or off. */
  toggleLaserShow?(): void;
  /** Called when a shortcut does nothing because the gear has no such control, with what it would have done. */
  onUnavailable?(description: string): void;
}

/** The parts of a keyboard event the shortcuts read and act on. */
export interface ShortcutKeyEvent extends KeyPress {
  repeat: boolean;
  /** What has focus: `focusKind(event.target)` in the browser. */
  focus: FocusKind;
  preventDefault(): void;
}

export interface KeyboardShortcuts {
  keydown(event: ShortcutKeyEvent): void;
  keyup(event: Pick<ShortcutKeyEvent, 'code'>): void;
  /** Lets go of every held key, as when the window loses focus. */
  releaseAll(): void;
}

/** Runs shortcuts against the Booth. Framework-free: the Booth connects it to `window`. */
export function createKeyboardShortcuts({ input, focus, openOverlay, toggleHud, toggleFullScreen, toggleLaserShow, onUnavailable }: KeyboardShortcutsOptions): KeyboardShortcuts {
  /** What to do when a held key comes up, by its code. */
  const held = new Map<string, () => void>();
  // Deck and Sampler actions work on the Deck Focus side.
  const target = (action: InputActionId): InputTarget => ({ action, deck: INPUT_ACTIONS[action].scope === 'mixer' ? null : focus.get() });
  const firstAvailable = (actions: readonly InputActionId[]) => actions.map(target).find((candidate) => input.available(candidate)) ?? null;

  return {
    keydown(event) {
      const shortcut = matchShortcut(event);
      if (!shortcut || !shortcutApplies(event.code, event.focus)) return;
      event.preventDefault();
      const { run } = shortcut;
      // Holding a key repeats a step, and nothing else.
      if (event.repeat && run.kind !== 'step') return;
      switch (run.kind) {
        case 'focus':
          focus.set(run.deck);
          return;
        case 'overlay':
          openOverlay();
          return;
        case 'view':
          if (run.view === 'hud') toggleHud?.();
          else toggleFullScreen?.();
          return;
        case 'laserShow':
          toggleLaserShow?.();
          return;
        case 'pitchBend': {
          const deck = focus.get();
          input.pitchBend(deck, run.amount);
          held.set(event.code, () => input.pitchBend(deck, 0));
          return;
        }
        case 'button': {
          const found = firstAvailable(run.actions);
          if (!found) {
            onUnavailable?.(shortcut.description);
            return;
          }
          input.press(found, { shift: run.shift ?? false });
          held.set(event.code, () => input.release(found));
          return;
        }
        case 'hold': {
          const found = firstAvailable(run.actions);
          if (!found) {
            onUnavailable?.(shortcut.description);
            return;
          }
          input.set(found, run.fraction);
          held.set(event.code, () => input.set(found, 0));
          return;
        }
        case 'step':
        case 'reset':
        case 'notch': {
          const found = firstAvailable(run.actions);
          if (!found) {
            if (!event.repeat) onUnavailable?.(shortcut.description);
            return;
          }
          if (run.kind === 'step') input.step(found, run.by);
          else if (run.kind === 'notch') input.notch(found, run.by);
          else input.reset(found);
          return;
        }
      }
    },
    keyup(event) {
      const release = held.get(event.code);
      held.delete(event.code);
      release?.();
    },
    releaseAll() {
      const releases = [...held.values()];
      held.clear();
      for (const release of releases) release();
    },
  };
}
