import { describe, expect, it } from 'vitest';
import { FOOTER_DOCUMENTS, SITE } from '../src/site/site.ts';
import { FOOTER_PLACEHOLDER, footerHtml, HEAD_PLACEHOLDER, headHtml, injectSitePage, loadDocuments, PAGES, sitemapXml, structuredData } from './site-pages.ts';

const home = PAGES['/index.html']!;
const app = PAGES['/app/index.html']!;

describe('the shared <head>', () => {
  const head = headHtml(home, '1.2.3');

  it('gives search engines a title, description and canonical URL', () => {
    expect(head).toContain(`<title>${SITE.name}: ${SITE.tagline}</title>`);
    expect(head).toContain('<meta name="description" content="Mix your own music');
    expect(head).toContain(`<link rel="canonical" href="${SITE.url}/" />`);
  });

  it('keeps titles and descriptions to lengths search results show in full', () => {
    for (const page of Object.values(PAGES)) {
      expect(page.title.length).toBeLessThanOrEqual(60);
      expect(page.description.length).toBeGreaterThanOrEqual(70);
      expect(page.description.length).toBeLessThanOrEqual(170);
    }
  });

  it('gives social sites a share card with an absolute 1200 by 630 image', () => {
    for (const tag of [
      `<meta property="og:title" content="${SITE.name}: ${SITE.tagline}" />`,
      `<meta property="og:url" content="${SITE.url}/" />`,
      `<meta property="og:image" content="${SITE.url}/og-image.jpg" />`,
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="summary_large_image" />',
      `<meta name="twitter:image" content="${SITE.url}/og-image.jpg" />`,
    ]) {
      expect(head).toContain(tag);
    }
  });

  it('links icons for every major platform and the web app manifest', () => {
    for (const href of ['/favicon.ico', '/favicon.svg', '/icons/favicon-96x96.png', '/apple-touch-icon.png', '/icons/safari-pinned-tab.svg', '/site.webmanifest']) {
      expect(head).toContain(`href="${href}"`);
    }
  });

  it('includes structured data on the home page only', () => {
    expect(head).toContain('<script type="application/ld+json">');
    expect(headHtml(app, '1.2.3')).not.toContain('application/ld+json');
    expect(headHtml(app, '1.2.3')).toContain(`<link rel="canonical" href="${SITE.url}/app/" />`);
  });

  it('describes the game as a free VideoGame in its structured data', () => {
    const graph = (structuredData(home, '1.2.3') as { '@graph': Record<string, unknown>[] })['@graph'];
    const game = graph.find((node) => Array.isArray(node['@type']) && (node['@type'] as string[]).includes('VideoGame'))!;
    expect(game).toMatchObject({ name: SITE.name, softwareVersion: '1.2.3', isAccessibleForFree: true, offers: { price: '0' } });
  });
});

describe('the site footer', () => {
  const html = footerHtml('1.2.3');

  it('has the website design link, the version and a button for each document', () => {
    expect(html).toContain(`href="${SITE.repository}" target="_blank" rel="noopener noreferrer"`);
    expect(html).toContain('aria-label="Version 1.2.3, changelog"');
    expect(html).toContain('Version <span class="site-footer-version">1.2.3</span>');
    for (const { name } of FOOTER_DOCUMENTS) {
      expect(html).toContain(`data-dialog="site-doc-${name}"`);
      expect(html).toContain(`<dialog class="site-dialog" id="site-doc-${name}" aria-labelledby="site-doc-${name}-title"`);
    }
  });

  it('puts each document in its dialog, under the dialog’s heading', () => {
    expect(html).toContain('<h2 id="site-doc-privacy-title">Privacy Policy</h2>');
    expect(html).toContain('<h3>The short version</h3>');
    expect(html).toContain('<h2 id="site-doc-accessibility-title">Accessibility Statement</h2>');
    expect(html).toContain('WCAG) 2.2 at Level AA');
  });

  it('has a Changelog entry for the version in package.json', async () => {
    const { siteVersion } = await import('./site-pages.ts');
    expect(loadDocuments().changelog).toContain(`## ${siteVersion()} `);
  });
});

describe('injectSitePage', () => {
  it('fills both placeholders', () => {
    const html = injectSitePage(`<head>${HEAD_PLACEHOLDER}</head><body>${FOOTER_PLACEHOLDER}</body>`, home, '1.2.3');
    expect(html).not.toContain(HEAD_PLACEHOLDER);
    expect(html).not.toContain(FOOTER_PLACEHOLDER);
    expect(html).toContain('class="site-footer"');
  });

  it('fails loudly if a placeholder is missing', () => {
    expect(() => injectSitePage(`<head>${HEAD_PLACEHOLDER}</head>`, home, '1.2.3')).toThrow(FOOTER_PLACEHOLDER);
  });
});

describe('sitemapXml', () => {
  it('lists both pages with the build date', () => {
    const xml = sitemapXml('2026-12-18');
    expect(xml).toContain(`<loc>${SITE.url}/</loc>`);
    expect(xml).toContain(`<loc>${SITE.url}/app/</loc>`);
    expect(xml.match(/<lastmod>2026-12-18<\/lastmod>/g)).toHaveLength(2);
  });
});
