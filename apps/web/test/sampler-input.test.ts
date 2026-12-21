import { describe, expect, it } from 'vitest';
import { createEngine, SAMPLER_KIT_NAMES, SAMPLER_SYNC_SOURCES, type EngineCommand, type SamplerId } from '@dj-experience/audio-engine';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { createBoothUi } from '../src/app/gear/booth-ui.ts';
import { DEFAULT_BOOTH, loadBooth, type BoothChoice } from '../src/app/gear/booth.ts';
import { describeTarget, findControl, INPUT_ACTION_IDS, INPUT_ACTIONS, PAD_NUMBERS, samplerFor, type InputTarget } from '../src/app/input/actions.ts';
import { createBoothInput } from '../src/app/input/booth-input.ts';
import { createDeckFocus } from '../src/app/input/deck-focus.ts';
import { createKeyboardShortcuts, matchShortcut, PAD_KEYS, SHORTCUTS, type ShortcutKeyEvent } from '../src/app/input/keyboard.ts';
import { createMidiMapper, learnBinding, readMidiMappings, withBinding, type MidiMapping } from '../src/app/input/midi.ts';
import { applyMidiOperation } from '../src/app/input/midi-access.ts';

/**
 * Input Actions for Sampler Models (#179, ADR-0056): they work the Sampler
 * Model on the Deck Focus side, or the only one in the Booth, through the
 * same behaviours as its 3D controls, so they send the same engine commands.
 */

const noDecode = () => Promise.reject(new Error('These tests load no audio'));
const booth = (samplers: Partial<Record<SamplerId, string>>): BoothChoice => ({ ...DEFAULT_BOOTH, samplers });
const BOTH = booth({ left: 'step-sampler', right: 'step-sampler' });
const RIGHT_ONLY = booth({ right: 'step-sampler' });
const LEFT_ONLY = booth({ left: 'step-sampler' });

function setup(choice: BoothChoice = BOTH) {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const ui = createBoothUi();
  const focus = createDeckFocus();
  const gear = loadBooth(choice);
  const input = createBoothInput({ engine, ui, gear: () => gear, focus: () => focus.get() });
  const unavailable: string[] = [];
  const shortcuts = createKeyboardShortcuts({ input, focus, openOverlay: () => {}, onUnavailable: (description) => unavailable.push(description) });
  return { sent, engine, ui, focus, gear, input, shortcuts, unavailable };
}

const key = (code: string, extra: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  code,
  key: '',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  focus: 'none',
  preventDefault() {},
  ...extra,
});
const pad = (number: number, deck: InputTarget['deck'] = null): InputTarget => ({ action: `samplerPad${number}` as InputTarget['action'], deck });

describe('Sampler Input Actions', () => {
  it('cover pads 1 to 16, the sequencer, level, kit, sync source, the touch strip and the effect', () => {
    const sampler = INPUT_ACTION_IDS.filter((id) => INPUT_ACTIONS[id].scope === 'sampler');
    expect(sampler).toEqual([...PAD_NUMBERS.map((number) => `samplerPad${number}`), 'samplerStartStop', 'samplerLevel', 'samplerKit', 'samplerSync', 'samplerRoll', 'samplerEffectOn']);
    expect(INPUT_ACTIONS.samplerRoll.kind).toBe('continuous');
    expect(INPUT_ACTIONS.samplerEffectOn.kind).toBe('button');
    expect(PAD_NUMBERS.map((number) => INPUT_ACTIONS[`samplerPad${number}`].params)).toEqual(PAD_NUMBERS.map((number) => ({ pad: number - 1 })));
    expect(INPUT_ACTIONS.samplerStartStop.kind).toBe('button');
    for (const id of ['samplerLevel', 'samplerKit', 'samplerSync'] as const) expect(INPUT_ACTIONS[id].kind).toBe('continuous');
    expect(describeTarget(pad(1))).toBe('Sampler: Sample Pad 1');
    expect(describeTarget({ action: 'samplerKit', deck: 'right' })).toBe('Right Sampler: Sampler Kit');
  });

  it('use the Sampler Model on the Deck Focus side, else the only one placed, else none', () => {
    expect(samplerFor(loadBooth(BOTH), 'left')).toBe('left');
    expect(samplerFor(loadBooth(BOTH), 'right')).toBe('right');
    expect(samplerFor(loadBooth(RIGHT_ONLY), 'left')).toBe('right');
    expect(samplerFor(loadBooth(LEFT_ONLY), 'right')).toBe('left');
    expect(samplerFor(loadBooth(DEFAULT_BOOTH), 'left')).toBeNull();
    // A target with no side follows Deck Focus.
    expect(findControl(loadBooth(BOTH), pad(5), 'right')).toMatchObject({ control: { id: 'pad.5' }, sampler: 'right' });
    expect(findControl(loadBooth(BOTH), pad(5, 'left'), 'right')).toMatchObject({ sampler: 'left' });
    expect(findControl(loadBooth(RIGHT_ONLY), pad(16, 'left'))).toMatchObject({ control: { id: 'pad.16' }, sampler: 'right' });
    expect(findControl(loadBooth(DEFAULT_BOOTH), pad(1, 'left'))).toBeNull();
    expect(findControl(loadBooth(BOTH), { action: 'samplerStartStop', deck: 'left' })?.control.id).toBe('transport');
    expect(findControl(loadBooth(BOTH), { action: 'samplerSync', deck: 'left' })?.control.id).toBe('sync');
  });

  it('send the same engine commands as the 3D controls, for the unit on the Deck Focus side', () => {
    const { input, sent, focus, ui } = setup();
    input.press(pad(3));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'left', pad: 2 });
    // The pad pressed is the one whose steps the step buttons show, as when clicked.
    expect(ui.selectedPad('left')).toBe(2);
    focus.set('right');
    input.press(pad(16));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'right', pad: 15 });
    input.press({ action: 'samplerStartStop', deck: null });
    expect(sent.at(-1)).toEqual({ type: 'sampler.setPlaying', sampler: 'right', playing: true });
    input.press({ action: 'samplerStartStop', deck: null });
    expect(sent.at(-1)).toEqual({ type: 'sampler.setPlaying', sampler: 'right', playing: false });
    input.set({ action: 'samplerLevel', deck: null }, 0.25);
    expect(sent.at(-1)).toEqual({ type: 'sampler.setLevel', sampler: 'right', level: 0.25 });
  });

  it('fall back to the only Sampler Model when the Deck Focus side is empty', () => {
    const { input, sent, focus } = setup(RIGHT_ONLY);
    expect(focus.get()).toBe('left');
    expect(input.press(pad(1))).toBe(true);
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'right', pad: 0 });
  });

  it('do nothing, and say so, with no Sampler Model in the Booth', () => {
    const { input, sent, shortcuts, unavailable } = setup(DEFAULT_BOOTH);
    expect(input.available(pad(1))).toBe(false);
    expect(input.press(pad(1))).toBe(false);
    shortcuts.keydown(key('KeyQ', { altKey: true }));
    expect(sent).toEqual([]);
    expect(unavailable).toEqual(['Sample Pad 5']);
  });

  it('turn the kit and sync switches a notch at a time, round from the last to the first', () => {
    const { input, engine } = setup();
    const unit = () => engine.getSnapshot().sampler.units.left;
    const kit = { action: 'samplerKit', deck: 'left' } as const;
    const sync = { action: 'samplerSync', deck: 'left' } as const;
    expect(unit().kit).toBe(SAMPLER_KIT_NAMES[0]);
    for (const expected of [...SAMPLER_KIT_NAMES.slice(1), SAMPLER_KIT_NAMES[0]]) {
      input.notch(kit, 1);
      expect(unit().kit).toBe(expected);
    }
    input.notch(kit, -1);
    expect(unit().kit).toBe(SAMPLER_KIT_NAMES.at(-1));
    expect(unit().sync).toBe('auto');
    for (const expected of [...SAMPLER_SYNC_SOURCES.slice(1), 'auto']) {
      input.notch(sync, 1);
      expect(unit().sync).toBe(expected);
    }
    // A MIDI knob sets them by position across their travel.
    input.set(sync, 1);
    expect(unit().sync).toBe('free');
    input.set(kit, 0.5);
    expect(unit().kit).toBe(SAMPLER_KIT_NAMES[1]);
  });
});

describe('the touch strip’s Input Action (#182)', () => {
  const roll = { action: 'samplerRoll', deck: null } as const;

  it('rolls the selected pad at the zone touched, follows a slide, and stops when let go', () => {
    const { input, sent, ui, engine } = setup();
    input.press(pad(6));
    expect(ui.selectedPad('left')).toBe(5);
    expect(input.available(roll)).toBe(true);
    input.set(roll, 0.1);
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'left', pad: 5, division: 4 });
    input.set(roll, 0.4);
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'left', pad: 5, division: 8 });
    const count = sent.length;
    // Moving within the same zone sends nothing new.
    input.set(roll, 0.45);
    expect(sent).toHaveLength(count);
    input.set(roll, 1);
    expect(engine.getSnapshot().sampler.units.left.roll).toEqual({ pad: 5, division: 32 });
    // The roll keeps its pad even if another pad is pressed mid-roll.
    input.press(pad(1));
    input.set(roll, 0.6);
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'left', pad: 5, division: 16 });
    expect(input.fraction(roll)).toBeCloseTo(0.625);
    input.set(roll, 0);
    expect(sent.at(-1)).toEqual({ type: 'sampler.stopRoll', sampler: 'left' });
    expect(input.fraction(roll)).toBe(0);
  });

  it('is held on the keyboard with G (sixteenths) or Shift+G (thirty-seconds), on the Deck Focus side', () => {
    const { shortcuts, sent, focus } = setup();
    focus.set('right');
    shortcuts.keydown(key('KeyG'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'right', pad: 0, division: 16 });
    shortcuts.keyup({ code: 'KeyG' });
    expect(sent.at(-1)).toEqual({ type: 'sampler.stopRoll', sampler: 'right' });
    shortcuts.keydown(key('KeyG', { shiftKey: true }));
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'right', pad: 0, division: 32 });
    // Losing focus lets go of the strip too.
    shortcuts.releaseAll();
    expect(sent.at(-1)).toEqual({ type: 'sampler.stopRoll', sampler: 'right' });
  });

  it('turns the effect on and off with B', () => {
    const { shortcuts, sent } = setup();
    shortcuts.keydown(key('KeyB'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setEffectOn', sampler: 'left', on: true });
    shortcuts.keyup({ code: 'KeyB' });
    shortcuts.keydown(key('KeyB'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setEffectOn', sampler: 'left', on: false });
  });

  it('says so when there is no Sampler Model', () => {
    const { shortcuts, sent, unavailable } = setup(DEFAULT_BOOTH);
    shortcuts.keydown(key('KeyG'));
    expect(sent).toEqual([]);
    expect(unavailable).toEqual(['Pad Roll in sixteenths (hold)']);
  });
});

describe('Sampler keyboard shortcuts', () => {
  it("don't clash with any other shortcut", () => {
    const seen = new Set<string>();
    for (const shortcut of SHORTCUTS) {
      const id = `${shortcut.code}:${Boolean(shortcut.shift)}:${Boolean(shortcut.alt)}`;
      expect(seen.has(id), `${shortcut.keys} is used twice`).toBe(false);
      seen.add(id);
    }
  });

  it('put the 16 pads on a 4×4 block with Alt, row by row as on the gear', () => {
    expect(PAD_KEYS.map(([code]) => code)).toEqual(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV']);
    PAD_KEYS.forEach(([code], index) => {
      const shortcut = matchShortcut({ code, key: '', shiftKey: false, altKey: true, ctrlKey: false, metaKey: false });
      expect(shortcut?.group).toBe('Sampler');
      expect(shortcut?.run).toEqual({ kind: 'button', actions: [`samplerPad${index + 1}`] });
    });
    // Without Alt, the same keys keep their Deck and Booth meanings.
    expect(matchShortcut({ code: 'Digit1', key: '1', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false })?.run).toEqual({ kind: 'focus', deck: 'left' });
    expect(matchShortcut({ code: 'KeyC', key: 'c', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false })?.run).toEqual({ kind: 'button', actions: ['cue'] });
  });

  it('play the pad on the Deck Focus side, and follow Deck Focus as it moves', () => {
    const { shortcuts, sent } = setup();
    shortcuts.keydown(key('Digit1', { altKey: true }));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    shortcuts.keyup({ code: 'Digit1' });
    shortcuts.keydown(key('Digit2'));
    shortcuts.keydown(key('KeyV', { altKey: true }));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'right', pad: 15 });
    // Holding a pad's key doesn't play it again.
    shortcuts.keydown(key('KeyV', { altKey: true, repeat: true }));
    expect(sent.filter((command) => command.type === 'sampler.trigger')).toHaveLength(2);
  });

  it('start and stop the sequencer, step the level, and turn the kit and sync switches', () => {
    const { shortcuts, sent, engine } = setup();
    shortcuts.keydown(key('KeyT'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setPlaying', sampler: 'left', playing: true });
    const level = engine.getSnapshot().sampler.units.left.level;
    shortcuts.keydown(key('ArrowDown', { altKey: true }));
    expect(engine.getSnapshot().sampler.units.left.level).toBeCloseTo(level - 0.1, 9);
    shortcuts.keydown(key('ArrowUp', { altKey: true }));
    expect(engine.getSnapshot().sampler.units.left.level).toBeCloseTo(level, 9);
    shortcuts.keydown(key('KeyN'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setKit', sampler: 'left', kit: SAMPLER_KIT_NAMES[1] });
    shortcuts.keydown(key('KeyN', { shiftKey: true }));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setKit', sampler: 'left', kit: SAMPLER_KIT_NAMES[0] });
    shortcuts.keydown(key('KeyM'));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setSync', sampler: 'left', sync: 'left' });
    shortcuts.keydown(key('KeyM', { shiftKey: true }));
    expect(sent.at(-1)).toEqual({ type: 'sampler.setSync', sampler: 'left', sync: 'auto' });
    // The other unit is untouched.
    expect(sent.every((command) => !('sampler' in command) || command.sampler === 'left')).toBe(true);
  });
});

const noteOn = (note: number) => ({ kind: 'noteOn', channel: 10, note, velocity: 100 }) as const;
const noteOff = (note: number) => ({ kind: 'noteOff', channel: 10, note }) as const;

describe('Sampler MIDI mappings', () => {
  it('are learned like any other Input Action, and follow Deck Focus when played', () => {
    const { input, sent, focus } = setup();
    let mapping: MidiMapping = { bindings: [] };
    mapping = withBinding(mapping, learnBinding(noteOn(36), pad(1))!);
    mapping = withBinding(mapping, learnBinding({ kind: 'cc', channel: 10, controller: 20, value: 64 }, { action: 'samplerLevel', deck: null })!);
    const mapper = createMidiMapper(() => mapping);
    const play = (message: Parameters<typeof mapper.handle>[0]) => mapper.handle(message, 0).forEach((operation) => applyMidiOperation(input, operation));

    play(noteOn(36));
    play(noteOff(36));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'left', pad: 0 });
    focus.set('right');
    play(noteOn(36));
    expect(sent.at(-1)).toEqual({ type: 'sampler.trigger', sampler: 'right', pad: 0 });
    play({ kind: 'cc', channel: 10, controller: 20, value: 0 });
    expect(sent.at(-1)).toEqual({ type: 'sampler.setLevel', sampler: 'right', level: 0 });
  });

  it('play the touch strip from a controller’s strip or a CC, letting go at 0', () => {
    const { input, sent } = setup();
    const mapping = withBinding({ bindings: [] }, learnBinding({ kind: 'cc', channel: 10, controller: 30, value: 64 }, { action: 'samplerRoll', deck: null })!);
    const mapper = createMidiMapper(() => mapping);
    const play = (value: number) => mapper.handle({ kind: 'cc', channel: 10, controller: 30, value }, 0).forEach((operation) => applyMidiOperation(input, operation));
    play(127);
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'left', pad: 0, division: 32 });
    play(20);
    expect(sent.at(-1)).toEqual({ type: 'sampler.startRoll', sampler: 'left', pad: 0, division: 4 });
    play(0);
    expect(sent.at(-1)).toEqual({ type: 'sampler.stopRoll', sampler: 'left' });
  });

  it('are saved and read back, with no Deck of their own', () => {
    const saved = { pads: { bindings: [{ source: { kind: 'note', channel: 10, number: 36 }, target: { action: 'samplerPad1', deck: null }, mode: 'button' }] } };
    expect(readMidiMappings(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    // A Sampler mapping tied to one Deck isn't one the app writes, so it's dropped.
    const tied = { pads: { bindings: [{ ...saved.pads.bindings[0], target: { action: 'samplerPad1', deck: 'left' } }] } };
    expect(readMidiMappings(tied)).toEqual({ pads: { bindings: [] } });
  });
});
