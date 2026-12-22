/**
 * The site footer's behaviour, shared by the info page and the app. The
 * footer and its dialogs are already in the HTML (written at build time by
 * `scripts/site-pages.ts`); this opens each dialog from its button, closes it
 * from its buttons or the backdrop, and keeps focus from hiding behind the
 * footer while it is sticky (WCAG 2.4.11). Native `<dialog>` traps focus,
 * closes on Escape and makes the page behind inert.
 */
export interface SiteFooterOptions {
  /** Open the dialog named in the URL's hash on load, such as `#privacy`. The app uses the hash for routing, so it doesn't. */
  openFromHash?: boolean;
}

const OPEN_CLASS = 'site-dialog-open';

export function initSiteFooter(options: SiteFooterOptions = {}): () => void {
  const footer = document.querySelector<HTMLElement>('.site-footer');
  if (!footer) return () => {};
  const cleanups: (() => void)[] = [];
  let opener: HTMLElement | null = null;

  const open = (dialog: HTMLDialogElement, from: HTMLElement | null) => {
    if (dialog.open) return;
    opener = from;
    dialog.showModal();
    document.documentElement.classList.add(OPEN_CLASS);
    // The document starts at the top each time.
    dialog.querySelector('.site-dialog-body')?.scrollTo(0, 0);
  };

  for (const button of footer.querySelectorAll<HTMLButtonElement>('[data-dialog]')) {
    const dialog = document.getElementById(button.dataset['dialog']!);
    if (!(dialog instanceof HTMLDialogElement)) continue;
    const onClick = () => open(dialog, button);
    button.addEventListener('click', onClick);
    cleanups.push(() => button.removeEventListener('click', onClick));
  }

  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog.site-dialog')) {
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element;
      // A click on a close button, or on the backdrop (the dialog itself, outside its frame).
      if (target.closest('[data-close]') || target === dialog) dialog.close();
    };
    const onClose = () => {
      document.documentElement.classList.remove(OPEN_CLASS);
      // Back to the button that opened it (browsers mostly do this, but not all).
      opener?.focus();
      opener = null;
    };
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('close', onClose);
    cleanups.push(() => {
      dialog.removeEventListener('click', onClick);
      dialog.removeEventListener('close', onClose);
    });
  }

  if (options.openFromHash) {
    const fromHash = () => {
      const name = window.location.hash.slice(1);
      const dialog = name ? document.getElementById(`site-doc-${name}`) : null;
      if (dialog instanceof HTMLDialogElement) open(dialog, footer.querySelector<HTMLElement>(`[data-dialog="site-doc-${name}"]`));
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    cleanups.push(() => window.removeEventListener('hashchange', fromHash));
  }

  // While the footer is over the page (sticky on the info page, fixed in the app), the page leaves room for it.
  const root = document.documentElement;
  const measure = () => {
    const over = ['sticky', 'fixed'].includes(getComputedStyle(footer).position) && footer.getClientRects().length > 0;
    root.style.setProperty('--site-footer-height', `${over ? footer.offsetHeight : 0}px`);
  };
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(measure);
    observer.observe(footer);
    cleanups.push(() => observer.disconnect());
  }
  window.addEventListener('resize', measure);
  cleanups.push(() => window.removeEventListener('resize', measure));
  measure();

  return () => {
    for (const cleanup of cleanups) cleanup();
    root.style.removeProperty('--site-footer-height');
  };
}
