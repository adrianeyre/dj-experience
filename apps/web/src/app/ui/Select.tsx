import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { edgeOption, stepOption, typeaheadOption } from './select-nav.ts';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  /** A second line under the label, such as why a choice is locked. */
  detail?: string | undefined;
  disabled?: boolean | undefined;
}

export interface SelectProps<V extends string = string> {
  value: V;
  options: readonly SelectOption<V>[];
  onChange: (value: V) => void;
  /** The button's id, so a `<label htmlFor>` can point at it (clicking the label opens the list). */
  id?: string;
  /** The id of the visible label. Use this or `aria-label`. */
  'aria-labelledby'?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  disabled?: boolean;
  className?: string;
  /** Shown when the value isn't one of the options. */
  placeholder?: string;
}

interface Place {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

const GAP = 6;
const MARGIN = 8;
const PREFERRED_HEIGHT = 320;

/** Where the list goes: under the button, or above it when there's more room there. */
function placeFor(button: HTMLElement): Place {
  const rect = button.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;
  const width = Math.max(rect.width, 176);
  const left = Math.min(Math.max(MARGIN, rect.left), window.innerWidth - width - MARGIN);
  if (below >= Math.min(PREFERRED_HEIGHT, 200) || below >= above) {
    return { left, width, top: rect.bottom + GAP, maxHeight: Math.min(PREFERRED_HEIGHT, below) };
  }
  return { left, width, bottom: window.innerHeight - rect.top + GAP, maxHeight: Math.min(PREFERRED_HEIGHT, above) };
}

function Chevron() {
  return (
    <svg className="select-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Tick() {
  return (
    <svg className="select-tick" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The app's dropdown, used instead of the browser's own `<select>` so it
 * looks the same in every browser and fits the app. It follows the WAI-ARIA
 * select-only combobox pattern: a button with `role="combobox"` that opens a
 * listbox. Focus stays on the button; the arrow keys, Home, End, Page Up and
 * Page Down move through the options, typing jumps to one, Enter, Space or
 * Tab picks it, and Escape closes the list. Disabled options are shown but
 * skipped. The list is drawn in a portal, so a scrolling panel never clips it:
 * in the open modal dialog the button is in, if any, or the body.
 */
export function Select<V extends string>({
  value,
  options,
  onChange,
  id,
  disabled = false,
  className,
  placeholder = 'Choose…',
  'aria-labelledby': labelledBy,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
}: SelectProps<V>) {
  const generated = useId();
  const buttonId = id ?? `${generated}-button`;
  const listId = `${generated}-list`;
  const optionId = (index: number) => `${generated}-option-${index}`;
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [expanded, setOpen] = useState(false);
  // A dropdown disabled while open (a Set starting, say) shows closed.
  const open = expanded && !disabled;
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<Place | null>(null);
  // Where the list is drawn, and its name when the button is labelled by a <label for>, found as it opens.
  const [host, setHost] = useState<{ root: Element; name: string | undefined } | null>(null);
  const typed = useRef({ text: '', at: 0 });

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];

  const openList = useCallback(
    (at?: number) => {
      if (disabled || !button.current) return;
      // Safari doesn't focus a button that's clicked; the keyboard needs it focused while the list is open.
      button.current.focus({ preventScroll: true });
      setPlace(placeFor(button.current));
      // Inside a modal <dialog> everything outside it is inert, so the list goes in the dialog.
      setHost({ root: button.current.closest('dialog[open]') ?? document.body, name: button.current.labels?.[0]?.textContent?.trim() || undefined });
      setActive(at ?? (selectedIndex >= 0 && !options[selectedIndex]!.disabled ? selectedIndex : edgeOption(options)));
      setOpen(true);
    },
    [disabled, options, selectedIndex],
  );

  const close = useCallback(() => {
    setOpen(false);
    setActive(-1);
  }, []);

  const pick = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) return;
      close();
      if (option.value !== value) onChange(option.value);
    },
    [close, onChange, options, value],
  );

  // Closes on a press outside, and follows the button when the page scrolls or resizes.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !list.current?.contains(target)) close();
    };
    const follow = (event: Event) => {
      if (list.current && event.target instanceof Node && list.current.contains(event.target)) return;
      if (button.current) setPlace(placeFor(button.current));
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open, close]);

  // Keeps the active option in view.
  useLayoutEffect(() => {
    if (!open || active < 0) return;
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  /** Adds a key to what's been typed in the last half-second. */
  const rememberTyped = (key: string): string => {
    const now = performance.now();
    typed.current = { text: now - typed.current.at < 500 ? typed.current.text + key : key, at: now };
    return typed.current.text;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const { key } = event;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openList();
      } else if (key === 'Home' || key === 'End') {
        event.preventDefault();
        openList(edgeOption(options, key === 'End'));
      } else if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        openList(typeaheadOption(options, selectedIndex, rememberTyped(key)));
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((index) => stepOption(options, index, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey) pick(active);
        else setActive((index) => stepOption(options, index, -1));
        break;
      case 'PageDown':
      case 'PageUp': {
        event.preventDefault();
        const step = key === 'PageDown' ? 1 : -1;
        setActive((index) => {
          let next = index;
          for (let count = 0; count < 10; count += 1) next = stepOption(options, next, step);
          return next;
        });
        break;
      }
      case 'Home':
      case 'End':
        event.preventDefault();
        setActive(edgeOption(options, key === 'End'));
        break;
      case 'Enter':
      case ' ':
        if (key === ' ' && typed.current.text && performance.now() - typed.current.at < 500) {
          event.preventDefault();
          setActive((index) => typeaheadOption(options, index, rememberTyped(key)));
          break;
        }
        event.preventDefault();
        pick(active);
        break;
      case 'Tab':
        pick(active);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close();
        break;
      default:
        if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          setActive((index) => typeaheadOption(options, index, rememberTyped(key)));
        }
    }
  };

  return (
    <>
      <button
        ref={button}
        id={buttonId}
        type="button"
        role="combobox"
        className={['select-button', className].filter(Boolean).join(' ')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-labelledby={labelledBy}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        disabled={disabled}
        data-value={value}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!list.current?.contains(event.relatedTarget as Node | null)) close();
        }}
      >
        <span className="select-value" data-placeholder={selected ? undefined : true}>
          {selected?.label ?? placeholder}
        </span>
        <Chevron />
      </button>
      {open &&
        place &&
        host &&
        createPortal(
          <ul
            ref={list}
            id={listId}
            role="listbox"
            className="select-list"
            tabIndex={-1}
            aria-labelledby={labelledBy}
            aria-label={labelledBy ? undefined : (ariaLabel ?? host.name)}
            style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
            data-placement={place.top === undefined ? 'above' : 'below'}
          >
            {options.map((option, index) => (
              <li
                key={option.value}
                id={optionId(index)}
                role="option"
                className="select-option"
                aria-label={option.label}
                aria-selected={index === selectedIndex}
                aria-disabled={option.disabled || undefined}
                aria-describedby={option.detail ? `${optionId(index)}-detail` : undefined}
                data-value={option.value}
                data-index={index}
                data-active={index === active || undefined}
                // Keeps focus on the button, so the keyboard keeps working.
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => {
                  if (!option.disabled && index !== active) setActive(index);
                }}
                onClick={() => pick(index)}
              >
                <span className="select-option-text">
                  <span className="select-option-label">{option.label}</span>
                  {option.detail && (
                    <span id={`${optionId(index)}-detail`} className="select-option-detail">
                      {option.detail}
                    </span>
                  )}
                </span>
                {index === selectedIndex && <Tick />}
              </li>
            ))}
          </ul>,
          host.root,
        )}
    </>
  );
}
