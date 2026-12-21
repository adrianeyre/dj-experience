// The info page credits each Bundled Track (issue #92, ADR-0035). The credits
// are written into the static HTML at build time from the Tracks' manifest, so
// they never drift from what ships and the page needs no script to show them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { BundledManifest } from '../src/app/tracks/manifest.ts';

/** The placeholder in `index.html` that the credits replace. */
export const CREDITS_PLACEHOLDER = '<!-- bundled-track-credits -->';

const MANIFEST_PATH = fileURLToPath(new URL('../src/app/tracks/bundled-tracks.json', import.meta.url));

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** One list item per Bundled Track: its attribution and a link to its licence. */
export function creditsHtml(manifest: BundledManifest): string {
  const items = manifest.tracks.map(
    (track) => `<li>${escapeHtml(track.attribution)} (<a href="/${escapeHtml(track.licence.path)}">licence text</a>)</li>`,
  );
  return `<ul class="credits-list">${items.join('')}</ul>`;
}

/** Replaces the placeholder in the info page, failing loudly if it's missing. */
export function injectCredits(html: string, manifest: BundledManifest): string {
  if (!html.includes(CREDITS_PLACEHOLDER)) {
    throw new Error(`The info page has no ${CREDITS_PLACEHOLDER} placeholder for the Bundled Track credits`);
  }
  return html.replace(CREDITS_PLACEHOLDER, () => creditsHtml(manifest));
}

/** Vite plugin: writes the credits into the info page (`/index.html`) only. */
export function infoCredits(): Plugin {
  return {
    name: 'dj-experience:info-credits',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        if (context.path !== '/index.html') return html;
        const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as BundledManifest;
        return injectCredits(html, manifest);
      },
    },
  };
}
