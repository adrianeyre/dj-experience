import { useSyncExternalStore } from 'react';

/**
 * Routes inside the app use hash routing (`/app/#/booth`), so deep links work
 * on GitHub Pages without server rewrites (ADR-0006).
 *
 * `/` and `/booth` are the 3D Booth, `/achievements` is the Achievements
 * page and `/settings` is the Settings page. Debugging is the dev-only Engine Debug
 * Panel, an overlay opened with ` rather than a route (PRD §13).
 */
export const ROUTES = ['/', '/booth', '/achievements', '/settings'] as const;

export type Route = (typeof ROUTES)[number];

export type RouteMatch = { kind: 'route'; route: Route } | { kind: 'not-found'; path: string };

export function parseHash(hash: string): RouteMatch {
  const raw = hash.replace(/^#/, '');
  const path = raw === '' ? '/' : raw.split('?')[0]!.replace(/\/+$/, '') || '/';
  const route = ROUTES.find((candidate) => candidate === path);
  return route ? { kind: 'route', route } : { kind: 'not-found', path };
}

/** Whether a route shows the 3D Booth, rather than a page of its own. */
export const isBoothRoute = (route: Route): boolean => route === '/' || route === '/booth';

export function hrefFor(route: Route): string {
  return `#${route}`;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function currentHash(): string {
  return window.location.hash;
}

export function useHashRoute(): RouteMatch {
  return parseHash(useSyncExternalStore(subscribe, currentHash, () => ''));
}
