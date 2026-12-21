/**
 * Licence policy for the shipped bundle (ADR-0001): production dependencies
 * must be permissively licensed. GPL, AGPL and LGPL are never allowed; any
 * other licence not on the allowlist also fails, so it gets a human look.
 */

export const PERMISSIVE_LICENCES = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Unlicense',
  'Zlib',
]);

const COPYLEFT = /\b(?:A|L)?GPL\b/i;

export interface PackageLicence {
  name: string;
  version: string;
  licence: string;
}

export interface LicenceProblem extends PackageLicence {
  reason: 'copyleft' | 'not-allowlisted';
}

/**
 * True when the SPDX expression allows permissive use: at least one `OR`
 * alternative whose `AND` parts are all on the allowlist.
 */
export function isPermissive(expression: string): boolean {
  const alternatives = expression.replace(/[()]/g, ' ').split(/\s+OR\s+/i);
  return alternatives.some((alternative) =>
    alternative
      .split(/\s+AND\s+/i)
      .map((part) => part.trim().replace(/\s+WITH\s+.*$/i, ''))
      .every((part) => PERMISSIVE_LICENCES.has(part)),
  );
}

export function checkLicences(packages: PackageLicence[]): LicenceProblem[] {
  return packages
    .filter((pkg) => !isPermissive(pkg.licence))
    .map((pkg) => ({ ...pkg, reason: COPYLEFT.test(pkg.licence) ? 'copyleft' : 'not-allowlisted' }));
}

/** Flattens the output of `pnpm licenses list --json`. */
export function fromPnpmLicences(json: Record<string, { name: string; versions: string[]; license?: string }[]>): PackageLicence[] {
  return Object.entries(json).flatMap(([group, packages]) =>
    packages.flatMap((pkg) => pkg.versions.map((version) => ({ name: pkg.name, version, licence: pkg.license ?? group }))),
  );
}
