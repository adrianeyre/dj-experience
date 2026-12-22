// Fails if any production dependency of the workspace (everything that can end
// up in the shipped bundle) is GPL, AGPL, LGPL or otherwise not permissive (ADR-0001).
// Dev-only tooling is not checked.
import { execFileSync } from 'node:child_process';
import { checkLicences, fromPnpmLicences } from './licences.ts';

const output = execFileSync('pnpm', ['licenses', 'list', '--prod', '--recursive', '--json'], { encoding: 'utf8' });
const packages = fromPnpmLicences(output.trim() === '' ? {} : JSON.parse(output));
const problems = checkLicences(packages);

if (problems.length > 0) {
  console.error('Licence check failed. Only permissive licences may ship (ADR-0001):');
  for (const { name, version, licence, reason } of problems) {
    console.error(`  - ${name}@${version}: ${licence}${reason === 'copyleft' ? ' (copyleft, never allowed)' : ' (not on the allowlist)'}`);
  }
  process.exit(1);
}
console.log(`Licence check OK: ${packages.length} production dependencies, all permissive.`);
