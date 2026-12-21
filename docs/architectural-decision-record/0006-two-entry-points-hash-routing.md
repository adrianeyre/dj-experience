# Two entry points: a static info page and an app SPA with hash routing

The site is built by Vite with two entry points: a lightweight info page at `/` that loads no 3D or audio code, and the app SPA at `/app/`. Routes inside the app use hash routing (`/app/#/booth`). GitHub Pages cannot rewrite deep links to the SPA, and hash routing works without relying on a `404.html` fallback, which returns a 404 status and differs subtly between hosts.

## Considered Options

- One SPA for everything with a `404.html` redirect trick: rejected. The info page would pay the cost of loading the app bundle, and deep links would depend on a workaround.
