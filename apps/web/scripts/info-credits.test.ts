import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '../src/app/tracks/bundled-tracks.json' with { type: 'json' };
import type { BundledManifest } from '../src/app/tracks/manifest.ts';
import { CREDITS_PLACEHOLDER, creditsHtml, injectCredits } from './info-credits.ts';

const bundled = manifest as BundledManifest;

describe('info page credits', () => {
  it('credits every Bundled Track with its attribution and licence', () => {
    const html = creditsHtml(bundled);
    expect(bundled.tracks.length).toBeGreaterThan(0);
    expect(html.match(/<li>/g)).toHaveLength(bundled.tracks.length);
    for (const track of bundled.tracks) {
      expect(html).toContain(track.attribution.replace(/&/g, '&#38;'));
      expect(html).toContain(`href="/${track.licence.path}"`);
    }
  });

  it('escapes HTML in a credit', () => {
    const track = { ...bundled.tracks[0]!, attribution: '<b>"Hi" & bye</b>' };
    expect(creditsHtml({ ...bundled, tracks: [track] })).toContain('&#60;b&#62;&#34;Hi&#34; &#38; bye&#60;/b&#62;');
  });

  it('fills the placeholder in the real info page', () => {
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(page).toContain(CREDITS_PLACEHOLDER);
    const built = injectCredits(page, bundled);
    expect(built).not.toContain(CREDITS_PLACEHOLDER);
    expect(built).toContain(bundled.tracks[0]!.attribution);
  });

  it('fails when the placeholder is missing', () => {
    expect(() => injectCredits('<html></html>', bundled)).toThrow(/placeholder/);
  });
});
