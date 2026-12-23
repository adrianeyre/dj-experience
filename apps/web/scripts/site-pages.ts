// Writes the shared parts of the site's two pages at build time (ADR-0006):
// the `<head>` (search, share cards, icons and structured data) and the footer
// with its dialogs. Both come from `src/site/`, so the info page and the app
// can't drift apart, and the info page needs no script to show either.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { escapeHtml, renderMarkdown, splitTitle } from '../src/site/markdown.ts';
import { absoluteUrl, FOOTER_DOCUMENTS, SITE, type FooterDocumentName } from '../src/site/site.ts';

export const HEAD_PLACEHOLDER = '<!-- site-head -->';
export const FOOTER_PLACEHOLDER = '<!-- site-footer -->';

/**
 * Which scripts the built pages may run: the site's own, and its workers and
 * worklets (made from blobs). `unsafe-eval` is for WebAssembly and the texture
 * transcoder, which builds functions from strings. Cloudflare serves the site and
 * can add its analytics script to every page; this stops browsers running it,
 * so the Privacy Policy holds whatever Cloudflare's settings say (ADR-0063).
 */
export const SCRIPT_POLICY = "script-src 'self' blob: 'unsafe-eval'";

export interface PageMeta {
  /** The page's path on the site. */
  path: string;
  title: string;
  description: string;
  /** Structured data (schema.org JSON-LD) for the page, if it has any. */
  structuredData?: boolean;
}

/** The pages, keyed by the HTML file Vite builds them from. */
export const PAGES: Record<string, PageMeta> = {
  '/index.html': {
    path: '/',
    title: `${SITE.name}: ${SITE.tagline}`,
    description: SITE.description,
    structuredData: true,
  },
  '/app/index.html': {
    path: '/app/',
    title: `Play ${SITE.name}: the 3D DJ Booth`,
    description:
      'Step into the Booth: two Decks, a Mixer and a live crowd. Load your own music or the Bundled Tracks and play a Set, right in your browser.',
  },
};

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The site's version, shown in the footer next to the Changelog. */
export function siteVersion(): string {
  return (JSON.parse(readFileSync(root('package.json'), 'utf8')) as { version: string }).version;
}

function documentSource(name: FooterDocumentName): string {
  return readFileSync(name === 'changelog' ? root('../../CHANGELOG.md') : root(`src/site/documents/${name}.md`), 'utf8');
}

/** schema.org data: the website, its author and the game itself. */
export function structuredData(page: PageMeta, version: string): object {
  const url = absoluteUrl(page.path);
  const image = absoluteUrl(SITE.ogImage.path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${absoluteUrl('/')}#website`,
        url: absoluteUrl('/'),
        name: SITE.name,
        description: SITE.description,
        inLanguage: SITE.language,
        publisher: { '@id': `${absoluteUrl('/')}#author` },
      },
      { '@type': 'Person', '@id': `${absoluteUrl('/')}#author`, name: SITE.author, url: SITE.authorUrl },
      {
        '@type': ['VideoGame', 'WebApplication'],
        '@id': `${absoluteUrl('/')}#game`,
        name: SITE.name,
        url: absoluteUrl('/app/'),
        description: SITE.description,
        image,
        screenshot: absoluteUrl('/images/booth-1600.webp'),
        softwareVersion: version,
        genre: ['Music', 'Simulation'],
        gamePlatform: 'Web browser',
        playMode: 'SinglePlayer',
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript and WebGL. Best with a mouse and keyboard.',
        isAccessibleForFree: true,
        inLanguage: SITE.language,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
        author: { '@id': `${absoluteUrl('/')}#author` },
        accessibilitySummary:
          'Built to meet WCAG 2.2 Level AA: keyboard and MIDI play, screen reader labels and announcements, sufficient contrast and a reduced-flash mode.',
        accessibilityFeature: ['alternativeText', 'highContrastDisplay', 'readingOrder', 'structuralNavigation', 'reducedMotion'],
        accessibilityHazard: ['flashing'],
        accessMode: ['visual', 'auditory', 'textual'],
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: page.title,
        description: page.description,
        isPartOf: { '@id': `${absoluteUrl('/')}#website` },
        about: { '@id': `${absoluteUrl('/')}#game` },
        primaryImageOfPage: { '@type': 'ImageObject', url: image, width: SITE.ogImage.width, height: SITE.ogImage.height },
        inLanguage: SITE.language,
      },
    ],
  };
}

/** Everything in a page's `<head>` after its charset and viewport. */
export function headHtml(page: PageMeta, version: string): string {
  const url = absoluteUrl(page.path);
  const image = absoluteUrl(SITE.ogImage.path);
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const alt = escapeHtml(SITE.ogImage.alt);
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta name="keywords" content="${escapeHtml(SITE.keywords.join(', '))}" />`,
    `<meta name="author" content="${escapeHtml(SITE.author)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<meta name="referrer" content="strict-origin-when-cross-origin" />`,
    `<meta name="format-detection" content="telephone=no" />`,
    // Toolbar colour on Android, Safari and installed apps.
    `<meta name="theme-color" content="${SITE.themeColor}" />`,
    `<meta name="application-name" content="${SITE.name}" />`,
    `<meta name="apple-mobile-web-app-title" content="${SITE.name}" />`,
    `<meta name="mobile-web-app-capable" content="yes" />`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`,
    `<meta name="msapplication-TileColor" content="${SITE.themeColor}" />`,
    `<meta name="msapplication-config" content="/browserconfig.xml" />`,
    // Icons: the .ico for old browsers and crawlers, the SVG where it's supported, PNGs for the rest.
    `<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />`,
    `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`,
    `<link rel="icon" href="/icons/favicon-96x96.png" type="image/png" sizes="96x96" />`,
    `<link rel="icon" href="/icons/favicon-32x32.png" type="image/png" sizes="32x32" />`,
    `<link rel="icon" href="/icons/favicon-16x16.png" type="image/png" sizes="16x16" />`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />`,
    `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-167x167.png" sizes="167x167" />`,
    `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-152x152.png" sizes="152x152" />`,
    `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-120x120.png" sizes="120x120" />`,
    `<link rel="mask-icon" href="/icons/safari-pinned-tab.svg" color="${SITE.accent}" />`,
    `<link rel="manifest" href="/site.webmanifest" />`,
    `<link rel="sitemap" type="application/xml" href="/sitemap.xml" />`,
    `<link rel="author" href="${SITE.authorUrl}" />`,
    // Share cards: Open Graph (Facebook, LinkedIn, WhatsApp, Slack, Discord, iMessage…) and X/Twitter.
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE.name}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:locale" content="${SITE.locale}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:secure_url" content="${image}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="${SITE.ogImage.width}" />`,
    `<meta property="og:image:height" content="${SITE.ogImage.height}" />`,
    `<meta property="og:image:alt" content="${alt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<meta name="twitter:image:alt" content="${alt}" />`,
  ];
  if (page.structuredData) {
    // `<` is escaped so the JSON can never close the script element.
    tags.push(`<script type="application/ld+json">${JSON.stringify(structuredData(page, version)).replace(/</g, '\\u003c')}</script>`);
  }
  return tags.join('\n    ');
}

const ICONS: Record<FooterDocumentName | 'design' | 'close', string> = {
  // Lucide icons (ISC licence), drawn at 24 by 24.
  design: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  changelog: '<path d="M12 8v4l3 3"/><path d="M3.05 11a9 9 0 1 1 .5 4"/><path d="M3 4v5h5"/>',
  privacy: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  terms: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  cookies: '<path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/><path d="M8.5 8.5v.01"/><path d="M16 15.5v.01"/><path d="M12 12v.01"/><path d="M11 17v.01"/><path d="M7 14v.01"/>',
  accessibility: '<circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1"/><path d="m5 8 3-3 5.5 3-2.36 3.5"/><path d="M4.24 14.5a5 5 0 0 0 6.88 6"/><path d="M13.76 17.5a5 5 0 0 0-6.88-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

export function icon(name: keyof typeof ICONS, size = 18): string {
  return `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
}

/** One footer document's dialog: a heading, the document, and two ways to close it. */
export function dialogHtml(name: FooterDocumentName, title: string, markdown: string): string {
  const id = `site-doc-${name}`;
  // The dialog's own heading is the document's title, so the document's headings move down a level.
  const body = renderMarkdown(splitTitle(markdown).body, { headingOffset: 1 });
  return `<dialog class="site-dialog" id="${id}" aria-labelledby="${id}-title" data-testid="dialog-${name}">
      <div class="site-dialog-frame">
        <header class="site-dialog-header">
          <h2 id="${id}-title">${escapeHtml(title)}</h2>
          <button type="button" class="site-dialog-icon" data-close aria-label="Close ${escapeHtml(title)}">${icon('close', 22)}</button>
        </header>
        <div class="site-dialog-body site-doc" role="region" aria-labelledby="${id}-title" tabindex="0">
          ${body}
        </div>
        <div class="site-dialog-footer"><button type="button" class="site-dialog-close" data-close>Close</button></div>
      </div>
    </dialog>`;
}

/** The footer and its dialogs. */
export function footerHtml(version: string, documents: Record<FooterDocumentName, string> = loadDocuments()): string {
  const items = [
    `<li><a class="site-footer-item" href="${SITE.repository}" target="_blank" rel="noopener noreferrer" data-testid="footer-design">${icon('design')}<span>Website design<span class="visually-hidden"> (source on GitHub, opens in a new tab)</span></span></a></li>`,
    ...FOOTER_DOCUMENTS.map(({ name, label }) => {
      // The version's button says what it opens; its name starts with the visible text (WCAG 2.5.3).
      const text = name === 'changelog' ? `Version <span class="site-footer-version">${escapeHtml(version)}</span>` : escapeHtml(label);
      const named = name === 'changelog' ? ` aria-label="Version ${escapeHtml(version)}, changelog"` : '';
      return `<li><button type="button" class="site-footer-item"${named} aria-haspopup="dialog" aria-controls="site-doc-${name}" data-dialog="site-doc-${name}" data-testid="footer-${name}">${icon(name)}<span>${text}</span></button></li>`;
    }),
  ];
  const dialogs = FOOTER_DOCUMENTS.map(({ name, title }) => dialogHtml(name, title, documents[name]));
  return `<footer class="site-footer" data-testid="site-footer">
      <ul class="site-footer-list" aria-label="About ${SITE.name}">
        ${items.join('\n        ')}
      </ul>
    </footer>
    ${dialogs.join('\n    ')}`;
}

export function loadDocuments(): Record<FooterDocumentName, string> {
  return Object.fromEntries(FOOTER_DOCUMENTS.map(({ name }) => [name, documentSource(name)])) as Record<FooterDocumentName, string>;
}

/** Replaces the placeholders in a page, failing loudly if one is missing. */
export function injectSitePage(html: string, page: PageMeta, version: string, documents?: Record<FooterDocumentName, string>): string {
  for (const placeholder of [HEAD_PLACEHOLDER, FOOTER_PLACEHOLDER]) {
    if (!html.includes(placeholder)) throw new Error(`${page.path} has no ${placeholder} placeholder`);
  }
  return html.replace(HEAD_PLACEHOLDER, () => headHtml(page, version)).replace(FOOTER_PLACEHOLDER, () => footerHtml(version, documents));
}

/** The sitemap: both pages, last changed when the site was built. */
export function sitemapXml(date: string): string {
  const urls = Object.values(PAGES).map(
    (page) => `  <url>\n    <loc>${absoluteUrl(page.path)}</loc>\n    <lastmod>${date}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${page.path === '/' ? '1.0' : '0.8'}</priority>\n  </url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Vite plugin: writes the head and footer into both pages, and emits the sitemap. */
export function sitePages(): Plugin {
  return {
    name: 'dj-experience:site-pages',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        const page = PAGES[context.path];
        if (!page) return html;
        const written = injectSitePage(html, page, siteVersion());
        // Vite's dev server runs inline scripts, for hot reloading, so only builds have the policy.
        if (context.server) return written;
        // First in the <head>, because it only covers what comes after it.
        return { html: written, tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: SCRIPT_POLICY }, injectTo: 'head-prepend' }] };
      },
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(new Date().toISOString().slice(0, 10)) });
    },
  };
}
