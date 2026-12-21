import { describe, expect, it } from 'vitest';
import { listFixtures } from '#fixtures';
import { hrefFor, isBoothRoute, parseHash } from '../src/app/router.ts';

describe('hash router', () => {
  it('treats an empty hash as the Booth', () => {
    expect(parseHash('')).toEqual({ kind: 'route', route: '/' });
    expect(parseHash('#/')).toEqual({ kind: 'route', route: '/' });
  });

  it('resolves deep links', () => {
    expect(parseHash('#/booth')).toEqual({ kind: 'route', route: '/booth' });
    expect(parseHash('#/booth/')).toEqual({ kind: 'route', route: '/booth' });
    expect(parseHash('#/booth?x=1')).toEqual({ kind: 'route', route: '/booth' });
    expect(parseHash('#/achievements')).toEqual({ kind: 'route', route: '/achievements' });
    expect(parseHash('#/settings')).toEqual({ kind: 'route', route: '/settings' });
  });

  it('reports unknown routes', () => {
    expect(parseHash('#/nope')).toEqual({ kind: 'not-found', path: '/nope' });
    // The 2D prototype is now the dev-only Engine Debug Panel, not a route.
    expect(parseHash('#/prototype')).toEqual({ kind: 'not-found', path: '/prototype' });
    // So is the old Debug page: its details are in the panel too.
    expect(parseHash('#/debug')).toEqual({ kind: 'not-found', path: '/debug' });
  });

  it('builds hash links', () => {
    expect(hrefFor('/')).toBe('#/');
    expect(hrefFor('/booth')).toBe('#/booth');
    expect(hrefFor('/achievements')).toBe('#/achievements');
    expect(hrefFor('/settings')).toBe('#/settings');
  });

  it('knows which routes show the Booth', () => {
    expect(isBoothRoute('/')).toBe(true);
    expect(isBoothRoute('/booth')).toBe(true);
    expect(isBoothRoute('/achievements')).toBe(false);
    expect(isBoothRoute('/settings')).toBe(false);
  });

  it('can see the synthetic audio fixtures', async () => {
    expect(await listFixtures()).toContain('constant-128');
  });
});
