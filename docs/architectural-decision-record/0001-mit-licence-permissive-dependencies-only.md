# MIT licence, permissive dependencies only

The project is a public repo under the MIT licence, and everything shipped in the static bundle must be under a permissive licence (MIT, BSD, Apache-2.0, ISC, CC0 or similar). Because the site distributes its JavaScript and WebAssembly to every visitor, a copyleft dependency would force its terms onto the whole app. This rules out several otherwise attractive audio libraries (see ADR-0008 and ADR-0009).

## Consequences

- GPL, AGPL and LGPL packages are not allowed in the shipped bundle. Dev-only tooling is not affected.
- Bundled Tracks and 3D assets need licences that allow redistribution on the web, recorded alongside the files.
