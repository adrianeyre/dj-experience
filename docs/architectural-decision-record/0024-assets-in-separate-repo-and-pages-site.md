# 3D assets in a separate repo and Pages site

Compressed 3D assets (glTF with Draco/Meshopt and KTX2 textures) live in a separate assets repo published to its own GitHub Pages site. The app pins an asset version through a versioned asset manifest. (Amended by ADR-0048: rather than loading across origins from a sibling custom domain, as first proposed, the app's build copies the pinned version onto the app's own site.) Models of tens of MB that get re-committed would otherwise bloat the app repo's history for good. The assets repo's history can be squashed when needed without touching the code. Source `.blend` files and raw textures are never committed to either repo.

## Considered Options

- **Keeping the assets in the app repo** (`apps/web/public/assets`): rejected because of permanent history growth.
- **Git LFS**: rejected because it works poorly with Pages and uses up LFS bandwidth quota.
