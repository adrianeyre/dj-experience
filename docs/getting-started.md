# Getting started

How to set up DJ Experience on your computer and run it. To just play, go to https://dj-experience.adrianeyre.co.uk.

## What you need

| Tool | Version | Why |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | Any recent one | Downloads the code |
| [Node](https://nodejs.org) | 26.15.1 or later | Runs the tools. The exact version is in [`.nvmrc`](../.nvmrc) |
| [pnpm](https://pnpm.io) | 12.30.1 or later | Installs the packages. The exact version is in [`package.json`](../package.json) |
| A browser with WebGL 2 | A current Chrome, Edge, Firefox or Safari | Plays the game |

You also need an internet connection the first time you run or build the app, because it downloads the 3D assets. They're then cached in `apps/web/.asset-cache/`.

Node no longer comes with Corepack, so install pnpm with npm, as below.

## 1. Install the tools

### Windows

In PowerShell:

```powershell
winget install --id Git.Git
winget install --id Schniz.fnm
```

Open a new PowerShell window, then install Node and pnpm:

```powershell
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression
fnm install 26.15.1
fnm use 26.15.1
npm install --global pnpm@12.30.1
```

To have `fnm` ready in every window, add its first line above to your PowerShell profile (`notepad $PROFILE`). You can use the [Node installer](https://nodejs.org/en/download) instead of `fnm`.

### macOS

With [Homebrew](https://brew.sh), in Terminal:

```sh
brew install git fnm
echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
source ~/.zshrc
fnm install 26.15.1
fnm use 26.15.1
npm install --global pnpm@12.30.1
```

### Linux

Install Git, curl and unzip with your package manager. On Debian or Ubuntu:

```sh
sudo apt update && sudo apt install -y git curl unzip
```

On Fedora, use `sudo dnf install -y git curl unzip`. Then, for either:

```sh
curl -fsSL https://fnm.vercel.app/install | bash
```

Open a new terminal, then:

```sh
fnm install 26.15.1
fnm use 26.15.1
npm install --global pnpm@12.30.1
```

If you already use `nvm` on macOS or Linux, `nvm install` in the project folder reads `.nvmrc` for you.

## 2. Get the code and run it

The same on every system:

```sh
git clone https://github.com/adrianeyre/dj-experience.git
cd dj-experience
pnpm install
pnpm dev
```

- The info page: http://localhost:5173
- The game: http://localhost:5173/app/

Changes to the code show straight away. Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop.

## 3. Run the production build

This is what gets deployed:

```sh
pnpm build
pnpm --filter @dj-experience/web preview
```

Then open http://localhost:4173.

## Optional tools

| For | Install |
| --- | --- |
| The browser tests | `pnpm --filter @dj-experience/web exec playwright install`. On Linux, add `--with-deps` |
| Rendering the bundled Tracks again | [ffmpeg](https://ffmpeg.org/download.html) with `libopus`: `winget install --id Gyan.FFmpeg`, `brew install ffmpeg` or `sudo apt install ffmpeg` |

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `Unsupported engine` or a Node syntax error | Your Node is too old. Check `node --version`, then run `fnm use 26.15.1` |
| `pnpm` isn't found | Run `npm install --global pnpm@12.30.1` again. Each Node version has its own global packages |
| PowerShell says running scripts is disabled | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then open a new window |
| Port 5173 is in use | Vite picks the next free port. Use the address it prints |
| The gear looks simple, or people look like mannequins | The 3D assets didn't download. Check your connection and restart `pnpm dev`. The Low Graphics Preset always shows mannequins |
| The 3D view is blank or very slow | Turn on hardware acceleration in your browser's settings, or pick the Low Graphics Preset in Settings |
| There's no sound | Press **Start the night** first. Browsers only play sound after you interact with a page |

Next: [Development](development.md), or [How to play](how-to-play.md).
