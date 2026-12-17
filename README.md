<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
  <img width="100%" alt="Mnemosyne OS, AI memory under human control. The official addresses: mnemosyne-os.io, docs.mnemosyne-os.io and github.com/Mnemosyne-OS." src="assets/banner-light.svg">
</picture>

# Mnemosyne OS

AI memory under human control.

Mnemosyne OS is a desktop app for Windows, macOS and Linux. It turns your
files and conversations into memory that any AI model you connect can draw
on. You decide what enters, what moves and what leaves. Your vaults live on
your own computer.

XPACEGEMS LLC publishes Mnemosyne OS. This repository holds the source of its
interface, and lists its official addresses.

## Download the app

The latest version is on the releases page:
https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest

The Personal tier is free.

## Official addresses

| What | Where |
|---|---|
| Product site | https://mnemosyne-os.io |
| Organizations: enterprise, research, public sector | https://mnemosyne-os.com |
| Documentation | https://docs.mnemosyne-os.io |
| Releases and public packages | https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS |
| GitHub organization | https://github.com/Mnemosyne-OS |
| npm packages, scope `@mnemosyne_os` | https://www.npmjs.com/org/mnemosyne_os |
| Benchmark results and verifier | https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks |
| X | https://x.com/MNEMOSYNE_OS |
| YouTube | https://www.youtube.com/@MNEMOSYNE-OS |
| Discord | https://mnemosyne-os.io/discord |

## Start here

- [Ask questions about your PDFs, Word files and notes](https://mnemosyne-os.io/chat-with-your-documents).
- [Give Claude Code, Cursor or any MCP client your memory](https://mnemosyne-os.io/mcp).
- [See your coding agents as cards on your desktop](https://mnemosyne-os.io/agents).
- [Read how the memory works](https://mnemosyne-os.io/how-it-works).

## Benchmark

On LongMemEval-M, Mnemosyne OS answers 37 of 48 unseen questions correctly
(77.1%). The official LongMemEval judge (gpt-4o) scored them. Every answer and
every judge reply is published, with a verifier you run in one command:
https://mnemosyne-os.io/benchmark

# The interface

This repository holds the source of the Mnemosyne OS interface: the board,
the windows, the widgets and the settings pages. It is written in React and
TypeScript.

Mnemosyne OS is open core. This interface is under the AGPL. The memory engine
is closed. It ships inside the installed app, and on npm under the Elastic
License 2.0.

You can change this interface and run your version inside your own installed
copy of Mnemosyne OS.

## What you need

- Node.js 20 or later.
- Mnemosyne OS 2.5 or later, installed on your machine, to run the interface
  on your own data.

The window, the bridge to the engine (`window.mnemo`) and the engine itself
come from the installed app.

## Try it in your browser

You can look at the interface without the app:

```sh
npm install --ignore-scripts
npm run dev
```

Then open `http://localhost:5179` in your browser. With no app there, the page
uses a stand-in bridge with empty data. The vaults are empty, no model answers,
and what you save stays in your browser's storage. The code of that bridge is
in `apps/infinity-edition/src/renderer/src/preview/`.

## Run your interface in the app

1. Install the dependencies:

   ```sh
   npm install --ignore-scripts
   ```

   The interface needs no native build. The flag skips the download of the
   Electron binary, which only the private app uses.

2. Start the dev server:

   ```sh
   npm run dev
   ```

   It serves the interface at `http://localhost:5179`.

3. In Mnemosyne OS, open Settings › About and click the version number until
   developer mode unlocks.

4. Open Settings › Developers › Personal interface. Enter
   `http://localhost:5179` in the address field, then turn the switch on.

5. Restart the app. It asks whether to load your interface. Choose
   "Load my interface".

Your changes reload as you save, like in any Vite project.

## Before you load an interface

- Your interface gets the same access as the built-in one: your vaults, your
  keys and your credits. Load only code you have read.
- The app asks again at every launch. To stop, choose "Turn off" in that
  dialog, or turn the switch off in Settings › Developers.
- If your server does not answer, the app loads its built-in interface and
  tells you so.
- Your interface runs on its own address, so its browser storage starts
  empty. Theme, language and window layout start from their defaults.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Serves the interface at `http://localhost:5179`, with hot reload. |
| `npm run build` | Builds the interface into `apps/infinity-edition/dist`. |
| `npm run preview` | Serves that build at `http://localhost:5179`. |
| `npm run typecheck` | Checks the types of the interface, the bridge and the shared code. |

## What is where

| Folder | What it holds |
|---|---|
| `apps/infinity-edition/src/renderer` | The interface. |
| `apps/infinity-edition/src/preload` | The bridge the app gives the interface, kept here for its types. The installed app uses its own copy, so a change here has no effect there. |
| `apps/infinity-edition/src/shared` | Types and logic the interface shares with the closed part of the app. |
| `packages/widget-docs` | The agenda and task files. |
| `packages/avatar` | The particle avatar, under its own licence. |
| `tools/mascot-lib` | The mascot engine, under its own licence. |

The test files come from the private repository, where they run. This copy
does not configure a test runner yet.

## Licence

Mnemosyne OS is open core. The memory engine is sealed. The SDK, the CLI and
the npm packages are MIT.

The interface in this repository is under the GNU AGPL version 3, with one
additional permission. Read `LICENSE` and `LICENSE-EXCEPTION`.

A folder with its own `LICENSE` file keeps that licence. The MediaPipe models
in `apps/infinity-edition/src/renderer/src/assets/gesture` are Google's, under
the Apache License 2.0: see the `NOTICE.md` file in that folder.

## Contributing

Read `CONTRIBUTING.md`.

## Cite

Tony Trochet, XPACEGEMS LLC. *The Resonance Engine*, technical whitepaper,
CC BY 4.0. DOI: https://doi.org/10.5281/zenodo.21728283
