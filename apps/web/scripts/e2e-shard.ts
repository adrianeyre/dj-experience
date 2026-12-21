/**
 * Runs one shard of the browser tests, sharing them out by how long each takes
 * rather than by how many there are, so CI's shards finish together (ADR-0055).
 *
 *   node scripts/e2e-shard.ts 2/6 --project=chromium
 *     runs the second of six shards. Everything after the shard goes to Playwright.
 *   node scripts/e2e-shard.ts --update <folder>
 *     rewrites e2e/timings.json from CI's `playwright-timings-*` artifacts, downloaded into the folder.
 *
 * Every test Playwright lists goes to exactly one shard, whether or not it has
 * been timed: a new test counts as an average one until the next update.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const TIMINGS = join(root, 'e2e/timings.json');

/** Seconds by test: its file and titles, without the browser or line number. */
export type Timings = Readonly<Record<string, number>>;

/** One line of `playwright test --list`, such as `[chromium] › booth.spec.ts:116:3 › 3D Booth scene (#37) › zooms`, as its key in the timings. */
export function timingKey(line: string): string {
  return line
    .trim()
    .replace(/^\[[^\]]*\] › /, '')
    .replace(/^(\S+?):\d+:\d+ › /, '$1 › ');
}

/** Shares the tests out, longest first, each to the shard with the least to do so far. */
export function shareOut(tests: readonly string[], timings: Timings, total: number): string[][] {
  const known = Object.values(timings);
  const average = known.length > 0 ? known.reduce((sum, seconds) => sum + seconds, 0) / known.length : 1;
  const shards = Array.from({ length: total }, () => ({ seconds: 0, tests: [] as string[] }));
  const timed = tests.map((test) => ({ test, seconds: timings[timingKey(test)] ?? average }));
  for (const { test, seconds } of timed.toSorted((a, b) => b.seconds - a.seconds || a.test.localeCompare(b.test, 'en'))) {
    const least = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
    least.tests.push(test);
    least.seconds += seconds;
  }
  return shards.map((shard) => shard.tests);
}

interface ReportSuite {
  title: string;
  suites?: ReportSuite[];
  specs?: { title: string; tests: { results: { duration: number; status: string }[] }[] }[];
}

/** How long each passing test took in one of Playwright's JSON reports, in seconds, by timing key. */
export function readReport(report: { suites: ReportSuite[] }): [key: string, seconds: number][] {
  const found: [string, number][] = [];
  const walk = (suite: ReportSuite, path: string[]) => {
    const here = [...path, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const passed = test.results.find((result) => result.status === 'passed');
        if (passed) found.push([[...here, spec.title].join(' › '), passed.duration / 1000]);
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites) walk(suite, []);
  return found;
}

function update(folder: string): void {
  const all = new Map<string, number[]>();
  for (const file of globSync('**/timings.json', { cwd: folder })) {
    for (const [key, seconds] of readReport(JSON.parse(readFileSync(join(folder, file), 'utf8')) as { suites: ReportSuite[] })) all.set(key, [...(all.get(key) ?? []), seconds]);
  }
  if (all.size === 0) throw new Error(`No timings in ${folder}`);
  const averages = [...all].toSorted(([a], [b]) => a.localeCompare(b, 'en')).map(([key, seconds]) => [key, Math.round((seconds.reduce((sum, each) => sum + each, 0) / seconds.length) * 10) / 10]);
  writeFileSync(TIMINGS, `${JSON.stringify(Object.fromEntries(averages), null, 2)}\n`);
  console.log(`${averages.length} tests timed in e2e/timings.json`);
}

function run(shard: string, args: string[]): number {
  const [index, total] = shard.split('/').map(Number) as [number, number];
  if (!(index >= 1 && index <= total)) throw new Error(`"${shard}" isn't a shard, such as 2/6`);
  const listed = execFileSync('pnpm', ['exec', 'playwright', 'test', ...args, '--list', '--reporter=list'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const tests = listed.split('\n').filter((line) => /^\s*\[[^\]]+\] › /.test(line)).map((line) => line.trim());
  const count = Number(/^Total: (\d+) test/m.exec(listed)?.[1]);
  if (tests.length === 0 || tests.length !== count) throw new Error(`Read ${tests.length} tests of the ${count} Playwright listed`);
  const mine = shareOut(tests, JSON.parse(readFileSync(TIMINGS, 'utf8')) as Timings, total)[index - 1]!;
  const list = join(mkdtempSync(join(tmpdir(), 'e2e-shard-')), 'tests.txt');
  writeFileSync(list, `${mine.join('\n')}\n`);
  console.log(`Shard ${shard}: ${mine.length} of ${tests.length} tests`);
  return spawnSync('pnpm', ['exec', 'playwright', 'test', ...args, `--test-list=${list}`], { cwd: root, stdio: 'inherit' }).status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [first, ...rest] = process.argv.slice(2);
  if (first === '--update' && rest[0]) update(resolve(rest[0]));
  else if (first) process.exitCode = run(first, rest);
  else throw new Error('Say which shard to run, such as 2/6');
}
