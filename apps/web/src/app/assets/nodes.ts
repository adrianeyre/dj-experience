/**
 * The nodes a gear asset is expected to have (ADR-0011, ADR-0024): `body`,
 * everything that doesn't move, and one node per control named by the
 * control's `mesh.node`, centred where its primitive would be. A jog's top,
 * which turns with the Track, is `<node>-top`.
 */
import type { GearManifest } from '../gear/manifest.ts';

export const BODY_NODE = 'body';

/** The nodes a model's controls ask its asset for. */
export function assetNodes(model: GearManifest): string[] {
  return model.controls.flatMap((control) => {
    const node = control.mesh.node;
    if (!node) return [];
    return control.type === 'jog' ? [node, `${node}-top`] : [node];
  });
}
