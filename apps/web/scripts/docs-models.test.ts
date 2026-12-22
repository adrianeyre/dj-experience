import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAGES } from './docs-models.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));

describe('the docs written from the game’s data', () => {
  it.each(Object.entries(PAGES))('%s is up to date (run `pnpm --filter @dj-experience/web docs:pages`)', (path, page) => {
    expect(readFileSync(join(repo, path), 'utf8')).toBe(page());
  });
});

describe('links in the README and the docs', () => {
  const files = ['README.md', 'CONTRIBUTING.md', ...readdirSync(join(repo, 'docs')).filter((file) => file.endsWith('.md')).map((file) => `docs/${file}`)];
  it.each(files)('%s links only to files that exist', (file) => {
    const text = readFileSync(join(repo, file), 'utf8');
    const links = [...text.matchAll(/\]\(([^)\s]+)\)|src="([^"]+)"/g)].map((match) => (match[1] ?? match[2]!).split('#')[0]!).filter((link) => link !== '' && !/^[a-z]+:/.test(link));
    expect(links.filter((link) => !existsSync(join(repo, dirname(file), link)))).toEqual([]);
  });
});
