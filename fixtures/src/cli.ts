// Generates the synthetic audio fixtures into fixtures/audio.
//   pnpm fixtures:generate   write every fixture (files whose content is unchanged are left alone)
//   pnpm fixtures:check      fail if the committed files differ from a fresh render
//
// Audio is committed as gzipped WAV (`.wav.gz`): the clips are mostly silence,
// so they compress about tenfold. Comparisons use the decompressed content, so
// a different zlib build never makes the fixtures look out of date.
//
// With `--bpm` it renders one custom fixture instead (see `--help`).
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CUSTOM_USAGE, parseCustomArgs } from './custom.ts';
import { decodeFixtureFile, encodeFixtureFile, renderFixtureFiles } from './files.ts';
import { FIXTURES_DIR } from './index.ts';
import { FIXTURE_SPECS } from './specs.ts';

const argv = process.argv.slice(2);
if (argv.includes('--help')) {
  console.log(CUSTOM_USAGE);
  process.exit(0);
}

let custom: ReturnType<typeof parseCustomArgs>;
try {
  custom = parseCustomArgs(argv);
} catch (error) {
  console.error(`${(error as Error).message}\n\n${CUSTOM_USAGE}`);
  process.exit(1);
}

if (custom) {
  await mkdir(custom.outDir, { recursive: true });
  for (const fixtureFile of renderFixtureFiles(custom.spec)) {
    const path = join(custom.outDir, fixtureFile.file);
    await writeFile(path, encodeFixtureFile(fixtureFile));
    console.log(`Wrote ${path}`);
  }
  process.exit(0);
}

const check = argv.includes('--check');
const expected = FIXTURE_SPECS.flatMap(renderFixtureFiles);
const expectedNames = new Set(expected.map(({ file }) => file));

// Anything audio- or sidecar-like in the directory that no spec produces is stale.
const existing = (await readdir(FIXTURES_DIR)).filter((file) => /\.(wav|wav\.gz|json)$/.test(file));
const problems: string[] = [];
let written = 0;

for (const file of existing) {
  if (expectedNames.has(file)) continue;
  if (check) problems.push(`${file} is not produced by any fixture spec`);
  else await rm(`${FIXTURES_DIR}${file}`);
}

for (const fixtureFile of expected) {
  const path = `${FIXTURES_DIR}${fixtureFile.file}`;
  const current = await readFile(path)
    .then((bytes) => decodeFixtureFile(fixtureFile.file, bytes))
    .catch(() => null);
  if (current && Buffer.compare(current, fixtureFile.content) === 0) continue;
  if (check) {
    problems.push(`${fixtureFile.file} is missing or out of date`);
  } else {
    await writeFile(path, encodeFixtureFile(fixtureFile));
    written++;
  }
}

if (problems.length > 0) {
  console.error(`Fixtures are out of date. Run \`pnpm fixtures:generate\`.\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(
  check
    ? `All ${expected.length} fixture files are up to date.`
    : `${written} of ${expected.length} fixture files written to ${FIXTURES_DIR}`,
);
