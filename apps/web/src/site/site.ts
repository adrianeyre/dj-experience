/**
 * Facts about the site shared by the info page, the app, the build plugins
 * that write their `<head>` and footer, and the brand asset renderer. Keep it
 * free of imports so every one of them can use it.
 */
export const SITE = {
  name: 'DJ Experience',
  url: 'https://dj-experience.adrianeyre.co.uk',
  tagline: 'Free 3D DJ Game in Your Browser',
  description:
    'Mix your own music on realistic decks in a 3D club, in front of a crowd that cheers a clean mix and boos a Trainwreck. Free, with no ads, accounts or tracking.',
  keywords: [
    'DJ game',
    '3D DJ game',
    'browser DJ game',
    'online DJ simulator',
    'DJ mixer online',
    'virtual turntables',
    'beat matching',
    'learn to DJ',
    'free DJ game',
    'WebXR DJ',
  ],
  author: 'Adrian Eyre',
  authorUrl: 'https://github.com/adrianeyre',
  repository: 'https://github.com/adrianeyre/dj-experience',
  locale: 'en_GB',
  language: 'en-GB',
  /** The brand colour behind the icon and in the browser's toolbar. */
  themeColor: '#0d0d12',
  accent: '#ff4f8b',
  /** The share card for social sites: 1200 by 630, the size every major site shows full width. */
  ogImage: { path: '/og-image.jpg', width: 1200, height: 630, alt: 'DJ Experience: two decks and a mixer in a 3D club, in front of a dancing crowd.' },
} as const;

/** An absolute URL on the site, for canonical links, share cards and structured data. */
export function absoluteUrl(path: string): string {
  return new URL(path, `${SITE.url}/`).href;
}

/** The documents behind the footer's buttons, in the order the footer shows them. */
export const FOOTER_DOCUMENTS = [
  { name: 'changelog', label: 'Changelog', title: 'Changelog' },
  { name: 'privacy', label: 'Privacy Policy', title: 'Privacy Policy' },
  { name: 'terms', label: 'Terms and Conditions', title: 'Terms and Conditions' },
  { name: 'cookies', label: 'Cookie Policy', title: 'Cookie Policy' },
  { name: 'accessibility', label: 'Accessibility', title: 'Accessibility Statement' },
] as const;

export type FooterDocumentName = (typeof FOOTER_DOCUMENTS)[number]['name'];
