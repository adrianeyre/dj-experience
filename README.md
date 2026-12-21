# DJ Experience

A first-person 3D DJ game in the browser: mix your own music on realistic gear in front of a crowd that reacts to how well you play.

**[Play it now](https://dj-experience.adrianeyre.co.uk)**. It's free, with no account and nothing to install.

![Two Decks and a Mixer in the Club, in front of a dancing crowd](apps/web/public/images/booth-1600.webp)

## What you can do

- **Mix for real.** Beat match, EQ, filter, loop, scratch, cue in your headphones and add effects on CDJ-style Decks, turntables, Mixers and a Sampler.
- **Play your own music.** Load MP3, AAC, WAV or FLAC files, or use the twelve Tracks that come with the game. Your files are analysed in your browser and never uploaded.
- **Win over the crowd.** Crowd Energy rises with a clean mix and falls with a Trainwreck, and the lights follow the beat.
- **Build a career.** Earn XP, Reputation and 17 Achievements, and unlock gear, Cosmetics and 21 Venues, from a house party to a festival main stage.
- **Play your way.** Use a mouse, the keyboard, a MIDI controller, touch on a tablet, or a VR headset (preview).
- **Keep the moment.** Record your Set, save highlight clips and take pictures in Photo Mode.

> [!WARNING]
> The game has flashing lights and strobes, which can trigger seizures in people with photosensitive epilepsy. Reduced-flash mode is on until you acknowledge the warning in Settings.

## Screenshots

| Set up your night | Mix in the Club |
| --- | --- |
| ![The start screen: Mode, Venue, Booth and Cosmetics](docs/images/screenshots/start-the-night.webp) | ![Behind two digital Decks and a Mixer, with the crowd jumping](docs/images/screenshots/club.webp) |
| **Turntables at the Festival** | **Achievements** |
| ![Two turntables and a battle Mixer on the Festival main stage](docs/images/screenshots/festival-turntables.webp) | ![The Achievements page, with some medals unlocked](docs/images/screenshots/achievements.webp) |
| **The Roller Disco** | **The Forest Rave** |
| ![A neon rink full of skaters under a mirror ball](docs/images/venues/roller-disco.webp) | ![Lasers over a crowd in a woodland clearing](docs/images/venues/forest-rave.webp) |

See every Deck, Mixer, Venue and medal in [3D models](docs/3d-models.md).

## Run it on your computer

It works the same on Windows, macOS and Linux. You need [Git](https://git-scm.com/downloads), [Node](https://nodejs.org) 26.15.1 or later, and pnpm 12.30.1 or later.

```sh
npm install --global pnpm@12.30.1
git clone https://github.com/adrianeyre/dj-experience.git
cd dj-experience
pnpm install
pnpm dev
```

Then open http://localhost:5173. The game itself is at http://localhost:5173/app/.

[Getting started](docs/getting-started.md) has step-by-step instructions for each system, and fixes for common problems.

## Documentation

**Playing**

- [How to play](docs/how-to-play.md): your first mix, Modes, scoring and progress
- [Keyboard shortcuts](docs/keyboard-shortcuts.md)
- [3D models](docs/3d-models.md): gear, Venues, lights, Cosmetics and Achievement medals

**Developing**

- [Getting started](docs/getting-started.md): set up and run on Windows, macOS and Linux
- [Development](docs/development.md): how the code is organised, commands, tests and dev tools
- [CI and deployment](docs/ci-and-deployment.md)
- [Contributing](CONTRIBUTING.md)

**Reference**

- [Product requirements](docs/product-requirements-document/dj-experience.md)
- [Architecture decisions](docs/architectural-decision-record/)
- [Glossary](GLOSSARY.md)
- [Sound sources and licences](docs/sound-sources.md)
- [Changelog](CHANGELOG.md)

## Built with

TypeScript, React, Three.js with React Three Fiber, the Web Audio API with AudioWorklets, and Vite, in a pnpm workspace. It's a static site on GitHub Pages, with no server or database.

## Licence

[MIT](LICENSE). Only permissively licensed dependencies may ship with the game ([ADR-0001](docs/architectural-decision-record/0001-mit-licence-permissive-dependencies-only.md)).
