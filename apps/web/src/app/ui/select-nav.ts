/**
 * Keyboard movement through a dropdown's options (the WAI-ARIA select-only
 * combobox pattern): skips disabled options, stops at the ends, and finds an
 * option by the letters typed.
 */

export interface NavOption {
  label: string;
  disabled?: boolean | undefined;
}

/** The next enabled option from `from` in `step` direction (1 or -1), or `from` if there's none. */
export function stepOption(options: readonly NavOption[], from: number, step: 1 | -1): number {
  for (let index = from + step; index >= 0 && index < options.length; index += step) {
    if (!options[index]!.disabled) return index;
  }
  return from;
}

/** The first enabled option, or the last one when `last` is set; -1 if every option is disabled. */
export function edgeOption(options: readonly NavOption[], last = false): number {
  const start = last ? options.length : -1;
  const found = stepOption(options, start, last ? -1 : 1);
  return found === start ? -1 : found;
}

/**
 * The enabled option whose label starts with `typed`, looking after `from` and
 * wrapping round. Typing one letter again moves on to the next match.
 */
export function typeaheadOption(options: readonly NavOption[], from: number, typed: string): number {
  const query = typed.toLocaleLowerCase();
  if (!query) return from;
  const repeated = [...query].every((letter) => letter === query[0]);
  const search = repeated ? query[0]! : query;
  const startOffset = repeated || query.length === 1 ? 1 : 0;
  for (let offset = 0; offset < options.length; offset += 1) {
    const index = (Math.max(from, 0) + startOffset + offset) % options.length;
    const option = options[index]!;
    const label = option.label.toLocaleLowerCase();
    if (!option.disabled && (label.startsWith(search) || label.replace(/^the /, '').startsWith(search))) return index;
  }
  return from;
}
