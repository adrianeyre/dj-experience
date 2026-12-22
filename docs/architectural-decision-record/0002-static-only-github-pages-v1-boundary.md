# Static-only on GitHub Pages as a v1 boundary

v1 is a fully static site on GitHub Pages with no backend, database or accounts. That keeps hosting free and means there are no servers to run. This is a boundary for v1, not a permanent principle: cloud saves, global leaderboards and shareable set links could come later as a separate backend addendum. The only seam we build for that now is persistence. All saved data goes through a small repository interface whose one implementation uses IndexedDB/localStorage. We add no other speculative abstractions.

## Consequences

- The site is served from the root of the custom domain `https://dj-experience.adrianeyre.co.uk`, so Vite's `base` is `/`. URLs don't depend on the repo name: the repo will be renamed to `adrianeyre/dj-experience` once coding is done, and nothing needs to change when it is.

- GitHub Pages cannot set custom response headers, which shapes ADR-0003 and ADR-0006.
- Design within the Pages limits: about 1 GB site, 100 MB per file, and a soft bandwidth limit of about 100 GB per month.
