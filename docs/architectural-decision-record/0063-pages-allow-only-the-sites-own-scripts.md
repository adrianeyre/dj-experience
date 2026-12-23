# Pages allow only the site's own scripts

The live site's domain goes through Cloudflare, whose Web Analytics can add a script (`static.cloudflareinsights.com/beacon.min.js`) to every page it serves. It isn't in our code or our build, so only the browser tests against the live site saw it. It breaks the Privacy Policy, which promises no analytics and no third-party services.

**Decision:** every built page starts with a Content Security Policy that allows scripts from the site itself and its blobs, and no other site: `script-src 'self' blob: 'unsafe-eval'`.

- **In a `<meta>` tag**, because GitHub Pages can't set response headers (ADR-0002).
- **Blobs** are how the texture transcoder's workers and the audio worklet load.
- **`unsafe-eval`** is for the Basis texture transcoder, which builds functions from strings: without it, no 3D model with textures loads. It also allows the WebAssembly that key lock and the decoders run.
- **Only scripts are limited.** The assets can still come from another site (ADR-0048).
- **Not in Vite's dev server**, whose hot reloading runs inline scripts.

## Consequences

- The promise no longer depends on a setting in Cloudflare. Web Analytics should still be turned off there: while it's on, browsers log a blocked script on every page.
- An inline script, or one from another site, doesn't run in a build. Bundle it instead.
