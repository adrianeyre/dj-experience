import { useThree } from '@react-three/fiber';
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { crowdAssetsLoad, loadCrowdAssets, subscribeToCrowdAssets, type CrowdAssetsLoad } from '../assets/crowd.ts';
import type { GraphicsPresetId } from '../graphics/presets.ts';
import type { Audience } from '../venue/config.ts';
import { Crowd, type CrowdProps } from './Crowd.tsx';
import { crowdChoice } from './people-crowd.ts';

/** The crowd drawn from its assets: its own chunk, fetched with them. */
const PeopleCrowd = lazy(() => import('./PeopleCrowd.tsx'));

export interface VenueCrowdProps extends CrowdProps {
  preset: GraphicsPresetId;
  audience: Audience;
}

/**
 * A Venue's crowd (ADR-0054). With a crowd in the room, on the Medium and
 * High presets, it starts fetching the crowd's assets once the Booth is up
 * and draws the Mannequin Crowd until they arrive, then swaps to the people
 * drawn from them. If they fail, the mannequins stay. The Low preset keeps
 * the mannequins and never fetches the assets, and a Stream has no crowd.
 * The assets load once a session; every Venue after the first reuses them.
 */
export function VenueCrowd({ preset, audience, ...props }: VenueCrowdProps) {
  const renderer = useThree((state) => state.gl);
  const load = useSyncExternalStore<CrowdAssetsLoad>(subscribeToCrowdAssets, crowdAssetsLoad, crowdAssetsLoad);
  const choice = crowdChoice(preset, audience, load.status);
  useEffect(() => {
    if (choice.fetch) loadCrowdAssets(renderer);
  }, [choice.fetch, renderer]);
  if (choice.draw === 'none') return null;
  const mannequins = <Crowd {...props} />;
  if (choice.draw === 'mannequins' || load.status !== 'ready') return mannequins;
  return (
    <Suspense fallback={mannequins}>
      <PeopleCrowd assets={load.assets} {...props} />
    </Suspense>
  );
}
