import { describe, expect, it } from 'vitest';
import { edgeOption, stepOption, typeaheadOption } from '../src/app/ui/select-nav.ts';

const options = [{ label: 'Forgiving' }, { label: 'Normal', disabled: true }, { label: 'Tough' }, { label: 'Tougher' }];

describe('dropdown keyboard movement', () => {
  it('steps over disabled options and stops at the ends', () => {
    expect(stepOption(options, 0, 1)).toBe(2);
    expect(stepOption(options, 2, -1)).toBe(0);
    expect(stepOption(options, 3, 1)).toBe(3);
    expect(stepOption(options, 0, -1)).toBe(0);
  });

  it('finds the first and last enabled options', () => {
    expect(edgeOption(options)).toBe(0);
    expect(edgeOption(options, true)).toBe(3);
    expect(edgeOption([{ label: 'Locked', disabled: true }])).toBe(-1);
  });

  it('jumps to an option by the letters typed, skipping disabled ones', () => {
    expect(typeaheadOption(options, 0, 'n')).toBe(0);
    expect(typeaheadOption(options, 0, 't')).toBe(2);
    expect(typeaheadOption(options, 2, 't')).toBe(3);
    expect(typeaheadOption(options, 3, 'tt')).toBe(2);
    expect(typeaheadOption(options, 0, 'tougher')).toBe(3);
  });

  it('ignores a leading "the" when matching', () => {
    expect(typeaheadOption([{ label: 'the Club' }, { label: 'the Warehouse' }], 0, 'w')).toBe(1);
  });
});
