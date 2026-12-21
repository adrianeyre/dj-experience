// The info page stays tiny: no React, Three.js or audio engine in what it
// loads first (ADR-0006). The footer and its dialogs are in the HTML already;
// this only wires them up.
//
// The page's Stageshow demos are the one exception, and only after the page
// has loaded (ADR-0059): React and the demos come as a separate chunk once a
// demo slot is near the viewport and the browser is idle. Without scripts, or
// if the chunk fails, the page reads the same without them.
import { initSiteFooter } from '../site/footer.ts';

initSiteFooter({ openFromHash: true });

const slots = document.querySelectorAll<HTMLElement>('[data-demo]');

function whenIdle(run: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 200);
}

function loadDemos(): void {
  import('./demos/mount.tsx')
    .then(({ mountDemos }) => mountDemos())
    .catch((error: unknown) => console.warn('The demos did not load', error));
}

function watchSlots(): void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      whenIdle(loadDemos);
    },
    { rootMargin: '600px 0px' },
  );
  for (const slot of slots) observer.observe(slot);
}

if (slots.length > 0) {
  if (document.readyState === 'complete') watchSlots();
  else window.addEventListener('load', watchSlots, { once: true });
}
