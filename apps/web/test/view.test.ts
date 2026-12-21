import { describe, expect, it } from 'vitest';
import { createViewStore, type FullScreenDocument } from '../src/app/hud/view.ts';

/** Hiding the HUD and going full screen in game mode. */

function fakeDocument({ enabled = true }: { enabled?: boolean } = {}) {
  const listeners: (() => void)[] = [];
  const doc: FullScreenDocument & { leave(): void } = {
    fullscreenEnabled: enabled,
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: async () => {
        (doc as { fullscreenElement: Element | null }).fullscreenElement = {} as Element;
      },
    },
    exitFullscreen: async () => {
      (doc as { fullscreenElement: Element | null }).fullscreenElement = null;
    },
    addEventListener: (_type, listener) => void listeners.push(listener),
    // The player presses Escape: the browser leaves full screen without asking the page.
    leave() {
      (doc as { fullscreenElement: Element | null }).fullscreenElement = null;
      for (const listener of listeners) listener();
    },
  };
  return doc;
}

describe('the view', () => {
  it('hides and shows the HUD', () => {
    const view = createViewStore(fakeDocument());
    let changes = 0;
    view.subscribe(() => (changes += 1));
    expect(view.get().hudHidden).toBe(false);
    view.toggleHud();
    expect(view.get().hudHidden).toBe(true);
    view.setHudHidden(true);
    expect(changes).toBe(1);
    view.toggleHud();
    expect(view.get().hudHidden).toBe(false);
  });

  it('goes full screen and back, and follows the browser leaving it', async () => {
    const doc = fakeDocument();
    const view = createViewStore(doc);
    expect(view.canFullScreen()).toBe(true);
    await view.toggleFullScreen();
    expect(view.get().fullScreen).toBe(true);
    await view.toggleFullScreen();
    expect(view.get().fullScreen).toBe(false);
    await view.toggleFullScreen();
    doc.leave();
    expect(view.get().fullScreen).toBe(false);
  });

  it('offers no full screen where the browser has none', async () => {
    const view = createViewStore(fakeDocument({ enabled: false }));
    expect(view.canFullScreen()).toBe(false);
    await view.toggleFullScreen();
    expect(view.get().fullScreen).toBe(false);
    expect(createViewStore(null).canFullScreen()).toBe(false);
  });
});
