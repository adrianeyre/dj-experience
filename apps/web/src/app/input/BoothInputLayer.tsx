import { DECK_IDS, type DeckId } from '@dj-experience/audio-engine';
import { useEffect, useId, useRef, useState } from 'react';
import { useSetState } from '../game.ts';
import type { BoothInput } from './booth-input.ts';
import { deckFocus, useDeckFocus } from './deck-focus.ts';
import { toggleLaserShow } from '../lighting/laser-show.ts';
import { createKeyboardShortcuts, focusKind, SHORTCUTS, type Shortcut, type ShortcutGroup } from './keyboard.ts';
import { midi } from './midi-access.ts';
import { view } from '../hud/view.ts';

const DECK_NAMES: Record<DeckId, string> = { left: 'Left Deck', right: 'Right Deck' };
const GROUPS: readonly { group: ShortcutGroup; heading: string }[] = [
  { group: 'Deck', heading: 'The Deck with Deck Focus' },
  { group: 'Mixer', heading: 'The Mixer' },
  { group: 'Sampler', heading: 'The Sampler Model on the Deck Focus side' },
  { group: 'Booth', heading: 'The Booth' },
];

/** Whether a modal dialog (the Track picker, the shortcuts overlay) has the keyboard. */
const modalOpen = () => document.querySelector('dialog[open]:modal') !== null;

/** Shows each key in a `<kbd>`: "Shift+1" is Shift, then 1. */
function Keys({ keys }: { keys: string }) {
  const parts = keys === '+' ? ['+'] : keys.split('+');
  return (
    <>
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && '+'}
          <kbd>{part}</kbd>
        </span>
      ))}
    </>
  );
}

/** The overlay's rows: the eight Hot Cue shortcuts share one, "Shift+1 to Shift+8", and each row of four Sample Pads one, "Alt+1 to Alt+4". */
function rowsFor(shortcuts: readonly Shortcut[]): { keys: string[]; description: string }[] {
  const rows: { keys: string[]; description: string }[] = [];
  for (const shortcut of shortcuts) {
    const pad = /^Sample Pad (\d+)$/.exec(shortcut.description);
    if (pad) {
      const number = Number(pad[1]);
      if (number % 4 !== 1) continue;
      const last = shortcuts.find((other) => other.description === `Sample Pad ${number + 3}`);
      rows.push({ keys: [shortcut.keys, last?.keys ?? shortcut.keys], description: `Sample Pads ${number} to ${number + 3}` });
      continue;
    }
    const hotCue = /^(Clear )?Hot Cue ([A-H])(.*)$/.exec(shortcut.description);
    if (hotCue) {
      if (hotCue[2] !== 'A') continue;
      rows.push({ keys: [shortcut.keys, shortcut.keys.replace(/1$/, '8')], description: `${hotCue[1] ?? ''}Hot Cues A to H${hotCue[3]}` });
      continue;
    }
    rows.push({ keys: [shortcut.keys], description: shortcut.description });
  }
  return rows;
}

/** The keyboard shortcuts overlay (PRD §3.5): every shortcut, opened with ? or the HUD's button. */
function ShortcutsOverlay({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="booth3d-panel shortcuts-overlay" aria-labelledby={titleId} onClose={onClose}>
      <div className="shortcuts-overlay-header">
        <h2 id={titleId}>Keyboard shortcuts</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      <p className="muted">
        Deck shortcuts work on the Deck with Deck Focus: press <kbd>1</kbd> for the Left Deck or <kbd>2</kbd> for the Right Deck. Sampler shortcuts work the Sampler Model on
        that side, or the only one in your Booth. Each shortcut works the control on your gear,
        so one your gear doesn't have does nothing (turntables have no Sync, for one). Press <kbd>Tab</kbd> to reach the menus and settings.
      </p>
      <div className="shortcuts-overlay-groups">
        {GROUPS.map(({ group, heading }) => (
          <section key={group} aria-labelledby={`${titleId}-${group}`}>
            <h3 id={`${titleId}-${group}`}>{heading}</h3>
            <table className="shortcuts-table">
              <thead>
                <tr>
                  <th scope="col">Keys</th>
                  <th scope="col">What it does</th>
                </tr>
              </thead>
              <tbody>
                {rowsFor(SHORTCUTS.filter((shortcut) => shortcut.group === group)).map((row) => (
                  <tr key={row.keys.join()}>
                    <td>
                      {row.keys.map((keys, index) => (
                        <span key={keys}>
                          {index > 0 && ' to '}
                          <Keys keys={keys} />
                        </span>
                      ))}
                    </td>
                    <td>{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </dialog>
  );
}

/**
 * The Booth's keyboard and MIDI input (PRD §3.5, §3.7): connects keyboard
 * shortcuts and MIDI mappings to the Booth's controls while a Set is on, and
 * shows Deck Focus, the shortcuts button and the overlay.
 */
export function BoothInputLayer({ input }: { input: BoothInput }) {
  const { phase } = useSetState();
  const focused = useDeckFocus();
  const [overlay, setOverlay] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Shortcuts work while a Set is played: not behind the menu or the Set Summary.
  const active = phase === 'playing';

  // MIDI works the Booth while it's open, whatever the Set's phase.
  useEffect(() => {
    midi.attach(input);
    return () => midi.attach(null);
  }, [input]);

  useEffect(() => {
    if (!active) return;
    let clearNotice: ReturnType<typeof setTimeout> | undefined;
    const shortcuts = createKeyboardShortcuts({
      input,
      focus: deckFocus,
      openOverlay: () => setOverlay(true),
      toggleHud: () => view.toggleHud(),
      toggleFullScreen: () => void view.toggleFullScreen(),
      toggleLaserShow,
      onUnavailable: (description) => {
        setNotice(`${description}: your gear has no control for that.`);
        clearTimeout(clearNotice);
        clearNotice = setTimeout(() => setNotice(null), 3000);
      },
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalOpen()) return;
      shortcuts.keydown({
        code: event.code,
        key: event.key,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        repeat: event.repeat,
        focus: focusKind(document.activeElement),
        preventDefault: () => event.preventDefault(),
      });
    };
    const onKeyUp = (event: KeyboardEvent) => shortcuts.keyup({ code: event.code });
    const releaseAll = () => shortcuts.releaseAll();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
      clearTimeout(clearNotice);
      releaseAll();
    };
  }, [active, input]);

  return (
    <>
      {active && (
        <div className="deck-focus" role="group" aria-label="Deck Focus">
          <span className="deck-focus-label">Deck Focus</span>
          {DECK_IDS.map((deck, index) => (
            <button key={deck} type="button" className="deck-focus-deck" aria-pressed={deck === focused} onClick={() => deckFocus.set(deck)}>
              <span aria-hidden="true">{deck === focused ? '▶ ' : ''}</span>
              {DECK_NAMES[deck]} <kbd aria-hidden="true">{index + 1}</kbd>
            </button>
          ))}
          <button type="button" className="shortcuts-button" aria-haspopup="dialog" onClick={() => setOverlay(true)}>
            Keyboard shortcuts <kbd aria-hidden="true">?</kbd>
          </button>
          <p className="deck-focus-notice" role="status">
            {notice}
          </p>
        </div>
      )}
      {overlay && <ShortcutsOverlay onClose={() => setOverlay(false)} />}
    </>
  );
}
