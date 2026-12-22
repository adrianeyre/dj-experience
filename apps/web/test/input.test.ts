import { describe, expect, it } from 'vitest';
import { createEngine, type EngineCommand } from '@dj-experience/audio-engine';
import { createFakeBackend } from '../../../packages/audio-engine/src/testing/fake-backend.ts';
import { createBoothUi } from '../src/app/gear/booth-ui.ts';
import { loadBooth, type BoothChoice } from '../src/app/gear/booth.ts';
import { describeTarget, findControl, INPUT_ACTION_IDS, INPUT_ACTIONS } from '../src/app/input/actions.ts';
import { createBoothInput } from '../src/app/input/booth-input.ts';
import { createDeckFocus } from '../src/app/input/deck-focus.ts';
import { createKeyboardShortcuts, focusKind, matchShortcut, SHORTCUTS, shortcutApplies, STEP, type ShortcutKeyEvent } from '../src/app/input/keyboard.ts';

const noDecode = () => Promise.reject(new Error('These tests load no audio'));
const TURNTABLES: BoothChoice = { decks: { left: 'vinyl-turntable', right: 'battle-turntable' }, mixer: 'battle-mixer' };

function setup(choice?: BoothChoice) {
  const sent: EngineCommand[] = [];
  const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
  const send = engine.send.bind(engine);
  engine.send = (command) => {
    sent.push(command);
    send(command);
  };
  const ui = createBoothUi();
  const loads: string[] = [];
  ui.onLoadRequest((deck) => loads.push(deck));
  const gear = loadBooth(choice);
  const input = createBoothInput({ engine, ui, gear: () => gear });
  return { sent, engine, ui, input, loads };
}

describe('Input Actions', () => {
  it('find their control on every Deck Model and Mixer Model they belong to', () => {
    const digital = loadBooth();
    expect(findControl(digital, { action: 'playPause', deck: 'left' })?.control.id).toBe('play');
    expect(findControl(digital, { action: 'channelFader', deck: 'right' })?.control.id).toBe('right.fader');
    expect(findControl(digital, { action: 'crossfader', deck: null })?.control.id).toBe('crossfader');
    // The club Mixer Model has a 4-band EQ: no plain mid.
    expect(findControl(digital, { action: 'eqMid', deck: 'left' })).toBeNull();
    expect(findControl(digital, { action: 'eqHighMid', deck: 'left' })?.control.id).toBe('left.eq.high-mid');

    const vinyl = loadBooth(TURNTABLES);
    // A turntable's play is its start/stop button.
    expect(findControl(vinyl, { action: 'playPause', deck: 'left' })?.control.id).toBe('start-stop');
    expect(findControl(vinyl, { action: 'sync', deck: 'left' })).toBeNull();
    expect(findControl(vinyl, { action: 'cue', deck: 'right' })).toBeNull();
    expect(findControl(vinyl, { action: 'eqMid', deck: 'left' })?.control.id).toBe('left.eq.mid');
  });

  it('need a Deck for a Deck action', () => {
    expect(findControl(loadBooth(), { action: 'playPause', deck: null })).toBeNull();
  });

  it('every one has a label and a binding (but Pitch Bend, which goes straight to the engine)', () => {
    for (const id of INPUT_ACTION_IDS) {
      expect(INPUT_ACTIONS[id].label).not.toBe('');
      expect(INPUT_ACTIONS[id].bindings.length === 0).toBe(INPUT_ACTIONS[id].kind === 'pitchBend');
    }
    expect(describeTarget({ action: 'playPause', deck: 'right' })).toBe('Right Deck: Play/pause');
    expect(describeTarget({ action: 'crossfader', deck: null })).toBe('Crossfader');
  });
});

describe('Booth input', () => {
  it('presses a Deck Model’s buttons through their behaviours, sending the same commands as the 3D controls', () => {
    const { sent, input } = setup();
    expect(input.press({ action: 'playPause', deck: 'left' })).toBe(true);
    expect(sent.at(-1)).toEqual({ type: 'deck.play', deck: 'left' });
    input.press({ action: 'sync', deck: 'right' });
    expect(sent.at(-1)).toEqual({ type: 'deck.sync', deck: 'right' });
    input.press({ action: 'hotCueC', deck: 'left' });
    expect(sent.at(-1)).toEqual({ type: 'deck.setHotCue', deck: 'left', index: 2 });
    input.press({ action: 'hotCueC', deck: 'left' }, { shift: true });
    expect(sent.at(-1)).toEqual({ type: 'deck.clearHotCue', deck: 'left', index: 2 });
  });

  it('holds a momentary button such as Cue until it is let go, and lets go of nothing else', () => {
    const { sent, input } = setup();
    input.press({ action: 'cue', deck: 'left' });
    expect(sent.at(-1)).toEqual({ type: 'deck.cue', deck: 'left', pressed: true });
    input.release({ action: 'cue', deck: 'left' });
    expect(sent.at(-1)).toEqual({ type: 'deck.cue', deck: 'left', pressed: false });
    const before = sent.length;
    input.release({ action: 'sync', deck: 'left' });
    expect(sent).toHaveLength(before);
  });

  it('starts a turntable with its motor ramp, as its start/stop button does', () => {
    const { sent, input } = setup(TURNTABLES);
    input.press({ action: 'playPause', deck: 'left' });
    expect(sent.at(-1)).toEqual({ type: 'deck.play', deck: 'left', motorRampSeconds: 0.6 });
  });

  it('does nothing for a control the gear doesn’t have', () => {
    const { sent, input } = setup(TURNTABLES);
    expect(input.available({ action: 'sync', deck: 'left' })).toBe(false);
    expect(input.press({ action: 'sync', deck: 'left' })).toBe(false);
    expect(input.set({ action: 'effectLevel', deck: null }, 1)).toBe(false);
    expect(sent).toEqual([]);
  });

  it('sets, steps and resets knobs and faders within their range', () => {
    const { sent, input, engine } = setup();
    input.set({ action: 'crossfader', deck: null }, 1);
    expect(sent.at(-1)).toEqual({ type: 'mixer.setCrossfader', position: 1 });
    input.set({ action: 'crossfader', deck: null }, 0.25);
    expect(sent.at(-1)).toEqual({ type: 'mixer.setCrossfader', position: -0.5 });
    input.step({ action: 'crossfader', deck: null }, -STEP.crossfader);
    expect(engine.getSnapshot().mixer.crossfader.position).toBeCloseTo(-0.6, 9);
    input.step({ action: 'crossfader', deck: null }, -10);
    expect(engine.getSnapshot().mixer.crossfader.position).toBe(-1);
    expect(input.fraction({ action: 'crossfader', deck: null })).toBe(0);
    input.reset({ action: 'crossfader', deck: null });
    expect(engine.getSnapshot().mixer.crossfader.position).toBe(0);
    // Ten steps down close a fader exactly, with no floating-point remainder.
    for (let step = 0; step < 10; step += 1) input.step({ action: 'channelFader', deck: 'left' }, -STEP.fader);
    expect(engine.getSnapshot().mixer.channels.left.fader).toBe(0);
    input.set({ action: 'channelFader', deck: 'right' }, 0);
    expect(sent.at(-1)).toEqual({ type: 'mixer.setFader', deck: 'right', position: 0 });
  });

  it('works the jog and Pitch Bend', () => {
    const { sent, input } = setup();
    expect(input.jogTouch('left', 'edge')).toBe(true);
    input.jogMove('left', 0.1);
    input.jogRelease('left');
    expect(sent.slice(-3)).toEqual([
      { type: 'deck.jog', deck: 'left', action: 'touch', zone: 'edge' },
      { type: 'deck.jog', deck: 'left', action: 'move', revolutions: 0.1 },
      { type: 'deck.jog', deck: 'left', action: 'release' },
    ]);
    input.pitchBend('right', 2);
    expect(sent.at(-1)).toEqual({ type: 'deck.pitchBend', deck: 'right', amount: 1 });
  });

  it('opens the Track picker for Load', () => {
    const { input, loads } = setup();
    input.press({ action: 'load', deck: 'right' });
    expect(loads).toEqual(['right']);
  });

  it('does nothing before the Booth is built', () => {
    const engine = createEngine({ backend: createFakeBackend({ decode: noDecode }) });
    const input = createBoothInput({ engine, ui: createBoothUi(), gear: () => null });
    expect(input.press({ action: 'playPause', deck: 'left' })).toBe(false);
    expect(input.available({ action: 'crossfader', deck: null })).toBe(false);
  });
});

const key = (code: string, extra: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent & { prevented: boolean } => {
  const event = {
    code,
    key: '',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    repeat: false,
    focus: 'none' as const,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
    ...extra,
  };
  return event;
};

function keyboard(choice?: BoothChoice) {
  const booth = setup(choice);
  const focus = createDeckFocus();
  const unavailable: string[] = [];
  let overlays = 0;
  const shortcuts = createKeyboardShortcuts({ input: booth.input, focus, openOverlay: () => (overlays += 1), onUnavailable: (description) => unavailable.push(description) });
  return { ...booth, focus, shortcuts, unavailable, overlays: () => overlays };
}

const run = (code: string, shift = false) => matchShortcut({ code, key: '', shiftKey: shift, altKey: false, ctrlKey: false, metaKey: false })?.run;

describe('keyboard shortcuts', () => {
  it('have one meaning per key', () => {
    const seen = new Set<string>();
    for (const shortcut of SHORTCUTS) {
      const id = `${shortcut.code}:${Boolean(shortcut.shift)}:${Boolean(shortcut.alt)}`;
      expect(seen.has(id), `${shortcut.keys} is used twice`).toBe(false);
      seen.add(id);
    }
  });

  it('cover play, cue, sync, loops, the crossfader nudge and Deck Focus', () => {
    expect(run('Space')).toEqual({ kind: 'button', actions: ['playPause'] });
    expect(run('KeyC')).toEqual({ kind: 'button', actions: ['cue'] });
    expect(run('KeyY')).toEqual({ kind: 'button', actions: ['sync'] });
    expect(run('KeyI')).toEqual({ kind: 'button', actions: ['loopIn'] });
    expect(run('KeyO')).toEqual({ kind: 'button', actions: ['loopOut'] });
    expect(run('KeyP')).toEqual({ kind: 'button', actions: ['reloopExit'] });
    expect(run('ArrowLeft')).toEqual({ kind: 'step', actions: ['crossfader'], by: -STEP.crossfader });
    expect(run('ArrowRight', true)).toEqual({ kind: 'step', actions: ['crossfader'], by: STEP.coarseCrossfader });
    expect(run('Digit2')).toEqual({ kind: 'focus', deck: 'right' });
    expect(run('Digit2', true)).toEqual({ kind: 'button', actions: ['hotCueB'], shift: undefined });
    expect(matchShortcut({ code: 'Slash', key: '?', shiftKey: true, altKey: false, ctrlKey: false, metaKey: false })?.run).toEqual({ kind: 'overlay' });
    // Ctrl and Cmd belong to the browser.
    expect(matchShortcut({ code: 'KeyC', key: 'c', shiftKey: false, altKey: false, ctrlKey: true, metaKey: false })).toBeNull();
  });

  it('play and cue the Deck with Deck Focus, holding Cue until the key comes up', () => {
    const { shortcuts, sent, focus } = keyboard();
    const space = key('Space');
    shortcuts.keydown(space);
    expect(space.prevented).toBe(true);
    expect(sent.at(-1)).toEqual({ type: 'deck.play', deck: 'left' });
    shortcuts.keydown(key('Digit2'));
    expect(focus.get()).toBe('right');
    shortcuts.keydown(key('KeyC'));
    expect(sent.at(-1)).toEqual({ type: 'deck.cue', deck: 'right', pressed: true });
    // Holding the key doesn't press it again.
    shortcuts.keydown(key('KeyC', { repeat: true }));
    expect(sent.filter((command) => command.type === 'deck.cue')).toHaveLength(1);
    shortcuts.keyup({ code: 'KeyC' });
    expect(sent.at(-1)).toEqual({ type: 'deck.cue', deck: 'right', pressed: false });
  });

  it('let go of the Deck the key went down on, even if Deck Focus moves meanwhile', () => {
    const { shortcuts, sent } = keyboard();
    shortcuts.keydown(key('KeyC'));
    shortcuts.keydown(key('Digit2'));
    shortcuts.keyup({ code: 'KeyC' });
    expect(sent.at(-1)).toEqual({ type: 'deck.cue', deck: 'left', pressed: false });
  });

  it('nudge the crossfader, repeating while held, and centre it', () => {
    const { shortcuts, engine } = keyboard();
    shortcuts.keydown(key('ArrowRight'));
    shortcuts.keydown(key('ArrowRight', { repeat: true }));
    expect(engine.getSnapshot().mixer.crossfader.position).toBeCloseTo(0.2, 9);
    shortcuts.keydown(key('ArrowLeft', { shiftKey: true }));
    expect(engine.getSnapshot().mixer.crossfader.position).toBeCloseTo(-0.3, 9);
    shortcuts.keydown(key('KeyX'));
    expect(engine.getSnapshot().mixer.crossfader.position).toBe(0);
  });

  it('bend the pitch while held, and let go when the window loses focus', () => {
    const { shortcuts, sent } = keyboard();
    shortcuts.keydown(key('Period'));
    expect(sent.at(-1)).toEqual({ type: 'deck.pitchBend', deck: 'left', amount: 0.5 });
    shortcuts.releaseAll();
    expect(sent.at(-1)).toEqual({ type: 'deck.pitchBend', deck: 'left', amount: 0 });
  });

  it('use the 4-band EQ’s high-mid for the mid keys, and say when the gear has no such control', () => {
    const { shortcuts, sent, unavailable } = keyboard();
    shortcuts.keydown(key('KeyS'));
    expect(sent.at(-1)).toMatchObject({ type: 'mixer.setEq', deck: 'left', band: 'highMid' });
    const turntables = keyboard(TURNTABLES);
    turntables.shortcuts.keydown(key('KeyY'));
    expect(turntables.sent).toEqual([]);
    expect(turntables.unavailable).toEqual(['Sync to the other Deck']);
    expect(unavailable).toEqual([]);
  });

  it('open the overlay with ?', () => {
    const { shortcuts, overlays } = keyboard();
    shortcuts.keydown(key('Slash', { key: '?', shiftKey: true }));
    expect(overlays()).toBe(1);
  });

  it('hide the HUD with U and go full screen with Shift+F, leaving F to the filter', () => {
    const booth = setup();
    const views: string[] = [];
    const shortcuts = createKeyboardShortcuts({
      input: booth.input,
      focus: createDeckFocus(),
      openOverlay: () => {},
      toggleHud: () => views.push('hud'),
      toggleFullScreen: () => views.push('fullScreen'),
    });
    shortcuts.keydown(key('KeyU'));
    shortcuts.keydown(key('KeyF', { shiftKey: true }));
    expect(views).toEqual(['hud', 'fullScreen']);
    expect(run('KeyF')).toMatchObject({ kind: 'step', actions: ['filter'] });
  });

  it('leave text fields alone, and leave a focused button or slider its own keys', () => {
    expect(shortcutApplies('KeyC', 'text')).toBe(false);
    expect(shortcutApplies('Space', 'control')).toBe(false);
    expect(shortcutApplies('ArrowLeft', 'control')).toBe(false);
    expect(shortcutApplies('KeyC', 'control')).toBe(true);
    expect(shortcutApplies('Space', 'none')).toBe(true);
    expect(focusKind(null)).toBe('none');
    const { shortcuts, sent } = keyboard();
    shortcuts.keydown(key('Space', { focus: 'control' }));
    shortcuts.keydown(key('KeyC', { focus: 'text' }));
    expect(sent).toEqual([]);
  });
});
