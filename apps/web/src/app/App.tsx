import { lazy, Suspense, useEffect } from 'react';
import { AchievementsPage } from './achievements/AchievementsPage.tsx';
import { connectMasterVolume } from './audio/master-volume.ts';
import { connectVenueAudio } from './audio/venue-audio.ts';
import { useSetState } from './game.ts';
import { hrefFor, isBoothRoute, useHashRoute } from './router.ts';
import { SettingsPage } from './settings/SettingsPage.tsx';
import { StorageNotice } from './storage/StorageNotice.tsx';
import { DEFAULT_VENUE, VENUE_NAMES } from './venue/venues.ts';
import { VenueLoadingScreen } from './venue/VenueLoadingScreen.tsx';

/** Three.js and React Three Fiber load lazily, behind the Booth's loading screen. */
const BoothScene = lazy(() => import('./booth3d/BoothScene.tsx').then((module) => ({ default: module.BoothScene })));

// The game simulation and the crowd's voice start with the engine, whichever page is open.
connectVenueAudio();
connectMasterVolume();

/**
 * The dev-only tools (Engine Debug Panel, FPS overlay and the unlock-everything
 * toggle). `DJ_DEV_TOOLS` is false in production builds, so the bundler drops
 * this import and none of their code ships (checked by
 * `scripts/check-dev-tools-bundle.ts`).
 */
const DevTools = DJ_DEV_TOOLS ? lazy(() => import('./dev/DevTools.tsx')) : null;

/**
 * Marks the page as in "game" mode while a Set is playing or its Set Summary is
 * up, and in "menu" mode otherwise. The app header and the site footer only
 * show in menu mode, so they never cover the Booth during play.
 */
function useSiteMode(inBooth: boolean): void {
  const { phase } = useSetState();
  const mode = inBooth && phase !== 'menu' ? 'game' : 'menu';
  useEffect(() => {
    document.documentElement.dataset['mode'] = mode;
  }, [mode]);
}

export function App() {
  const match = useHashRoute();
  const inBooth = match.kind === 'route' && isBoothRoute(match.route);
  const current = (route: '/achievements' | '/settings') => (match.kind === 'route' && match.route === route ? 'page' : undefined);
  useSiteMode(inBooth);

  return (
    <div className="app">
      {/* Hidden while a Set is playing (`html[data-mode='game']`), so it never covers the Booth. */}
      <header className="app-header">
        <a href={hrefFor('/')} className="brand">
          <img src="/favicon.svg" alt="" width={24} height={24} />
          DJ Experience
        </a>
        <nav className="app-nav" aria-label="App">
          <a href={hrefFor('/achievements')} aria-current={current('/achievements')}>
            Achievements
          </a>
          <a href={hrefFor('/settings')} aria-current={current('/settings')}>
            Settings
          </a>
        </nav>
      </header>
      <StorageNotice />
      <main className="app-main">
        {match.kind === 'not-found' ? (
          <section>
            <h1>Page not found</h1>
            <p>
              There is nothing at <code>#{match.path}</code>. <a href={hrefFor('/')}>Go to the Booth</a>.
            </p>
          </section>
        ) : match.route === '/achievements' ? (
          <AchievementsPage />
        ) : match.route === '/settings' ? (
          <SettingsPage />
        ) : (
          <Suspense fallback={<VenueLoadingScreen venueName={VENUE_NAMES[DEFAULT_VENUE]} fraction={0} step="Loading the 3D Booth" />}>
            <BoothScene />
          </Suspense>
        )}
      </main>
      {DevTools && (
        <Suspense fallback={null}>
          <DevTools onHomeScreen={inBooth} />
        </Suspense>
      )}
    </div>
  );
}
