import { describe, expect, it } from 'vitest';
import { checkLicences, fromPnpmLicences, isPermissive } from './licences.ts';

describe('licence policy (ADR-0001)', () => {
  it.each(['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause', '(MIT OR GPL-3.0)', 'MIT AND ISC', 'Apache-2.0 WITH LLVM-exception'])(
    'allows %s',
    (licence) => expect(isPermissive(licence)).toBe(true),
  );

  it.each(['GPL-3.0', 'AGPL-3.0-only', 'LGPL-2.1-or-later', 'MIT AND GPL-2.0', 'UNKNOWN', 'SEE LICENSE IN LICENSE'])(
    'rejects %s',
    (licence) => expect(isPermissive(licence)).toBe(false),
  );

  it('fails on GPL, AGPL and LGPL dependencies and labels them as copyleft', () => {
    const problems = checkLicences([
      { name: 'ok', version: '1.0.0', licence: 'MIT' },
      { name: 'gpl', version: '1.0.0', licence: 'GPL-3.0' },
      { name: 'agpl', version: '1.0.0', licence: 'AGPL-3.0' },
      { name: 'lgpl', version: '1.0.0', licence: 'LGPL-2.1' },
      { name: 'odd', version: '1.0.0', licence: 'WTFPL' },
    ]);
    expect(problems.map((p) => [p.name, p.reason])).toEqual([
      ['gpl', 'copyleft'],
      ['agpl', 'copyleft'],
      ['lgpl', 'copyleft'],
      ['odd', 'not-allowlisted'],
    ]);
  });

  it('reads pnpm licenses JSON', () => {
    expect(
      fromPnpmLicences({ MIT: [{ name: 'react', versions: ['19.3.1'], license: 'MIT' }], Unknown: [{ name: 'x', versions: ['1.0.0', '2.0.0'] }] }),
    ).toEqual([
      { name: 'react', version: '19.3.1', licence: 'MIT' },
      { name: 'x', version: '1.0.0', licence: 'Unknown' },
      { name: 'x', version: '2.0.0', licence: 'Unknown' },
    ]);
  });
});
