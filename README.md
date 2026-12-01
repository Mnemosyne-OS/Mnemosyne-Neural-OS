<div align="center">

<img src="assets/banner-mnemosyne-os.png" width="100%" alt="Mnemosyne OS Infinity Edition. Your memory. Your machine. Your rules." />

# Mnemosyne OS

**AI memory under human control.**

Mnemosyne OS turns your files and conversations into memory that any AI model
you connect can draw on. You decide what enters, what moves and what leaves.
Your vaults live on your own computer.

<!-- Download + MnemoForge badges: auto-updated by `.github/workflows/sync-readme-release-badges.yml` on Release (tags `v…` = OS setup, `cli-…` = CLI). Keep the Download line on one line, the workflow matches it with a regex. -->
[![Download Mnemosyne OS](https://img.shields.io/static/v1?label=Download&message=Mnemosyne+OS+%28v2.4.0-infinity%29+%C2%B7+NEW&color=111827&logo=github&style=for-the-badge)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.4.0-infinity)

**[Website](https://mnemosyne-os.io)** ·
**[Documentation](https://docs.mnemosyne-os.io)** ·
**[Releases](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)** ·
**[Discord](https://mnemosyne-os.io/discord)** ·
**[Benchmark](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/)**

<!-- RELEASE REMINDER: these badges are static, nothing updates them. At every release, bump by hand: the version badge, the "New in" box and the release table. -->

[![CI](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions/workflows/ci.yml/badge.svg)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions)
[![version](https://img.shields.io/badge/version-v2.4.0--infinity-f59e0b)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows_·_macOS_·_Linux-111827)
![Interface languages](https://img.shields.io/badge/interface-7_languages-a98bff)
[![LongMemEval-M](https://img.shields.io/badge/LongMemEval--M-77.1%25_holdout_·_auditable-33ffd6)](#benchmark)
![License](https://img.shields.io/badge/license-open_core-8b5cf6)

<img src="assets/flags/en.svg" height="14" alt="English" /> English&ensp;·&ensp;<img src="assets/flags/fr.svg" height="14" alt="Français" /> Français&ensp;·&ensp;<img src="assets/flags/es.svg" height="14" alt="Español" /> Español&ensp;·&ensp;<img src="assets/flags/de.svg" height="14" alt="Deutsch" /> Deutsch&ensp;·&ensp;<img src="assets/flags/br.svg" height="14" alt="Português" /> Português&ensp;·&ensp;<img src="assets/flags/ru.svg" height="14" alt="Русский" /> Русский&ensp;·&ensp;<img src="assets/flags/zh.svg" height="14" alt="中文" /> 中文

</div>

<br/>

<div align="center">
<img src="assets/infinite-canvas.gif" width="820" alt="The Mnemosyne OS board: an infinite canvas panned, zoomed and decorated live, with the image gallery, MnemoHub, world clocks, weather and stickers" />
</div>

> [!NOTE]
> **New in 2.4.0, Every Language.** Ask in English and Mnemosyne OS also finds
> the document you wrote in French or Spanish. A new search engine written in
> Rust is faster in large vaults. Local models run on llama.cpp v1.1.0 and
> start even when the graphics card is full. Piper voices now speak on macOS.
> **[Read the release notes](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.4.0-infinity)**

## Contents

- [What Mnemosyne OS does](#what-mnemosyne-os-does)
- [Install](#install)
- [Connect your coding agent](#connect-your-coding-agent)
- [Build on Mnemosyne OS](#build-on-mnemosyne-os)
- [Benchmark](#benchmark)
- [Architecture and security](#architecture-and-security)
- [Open core and licensing](#open-core-and-licensing)
- [Releases](#releases)
- [Roadmap](#roadmap)
- [About](#about)

## What Mnemosyne OS does

Mnemosyne OS is a desktop app for Windows, macOS and Linux. You drop in your
documents, notes, images and past AI conversations. The app stores them in
vaults on your disk and indexes them. Then any model you connect answers from
your own memory: a local model, a cloud model, or your coding agent.

| | |
|---|---|
| 🗄️ **Vaults** | Your memory, split by domain. Each vault has its own protection level and its own consent rules. AES-256 encryption at rest, when you turn it on. |
| 💬 **Chat with your memory** | Text, voice and files. Every answer draws on your vaults, with the sources shown. |
| 🌍 **Search across languages** | Ask in one language and find documents written in another. The interface speaks seven languages. |
| 🧠 **Any model** | Claude, GPT, Gemini, Mistral, DeepSeek, Groq, OpenRouter, or a local model through llama.cpp or Ollama. Switch per task. |
| 🖼️ **Image memory** | Theia indexes your photos on your machine. Ask for "the pieces that look like a blue cup" and your own photos answer. |
| 💤 **Dream State** | While the app is idle, it links related memories and resolves contradictions. It adds to your memory and never overwrites it. |
| 🧭 **Neural Map** | Your vault drawn as a graph. Each node is a memory, each edge a measured similarity. |
| 🎙️ **Voice and avatar** | Local speech recognition and voices, a wake word, and an avatar with a face, a voice and a personality. |
| 🧩 **MnemoHub** | A store of cartridges, small apps that run inside Mnemosyne OS: a CRM, a PDF reader, a translator, knowledge libraries. |
| 🕸️ **Synaptic P2P** (beta) | Pair your machines on your network. Share a vault read-only, or keep one together. |

The full guide, with every engine explained step by step, is at
**[docs.mnemosyne-os.io](https://docs.mnemosyne-os.io)** in English,
[French](https://docs.mnemosyne-os.io/fr/) and
[Spanish](https://docs.mnemosyne-os.io/es/).

### Why call it an "OS"?

An operating system manages resources for the programs that run on it.
Mnemosyne OS does the same for AI agents. It gives them memory, context,
compute routing, hardware access for local speech, and access control. The
idea follows MemGPT (Packer et al., 2023,
[arXiv:2310.08560](https://arxiv.org/abs/2310.08560)), which modelled LLM
context on OS memory. Mnemosyne OS runs continuously on your machine and keeps
that memory between sessions.

## Install

Download the installer for your system from the
**[latest release](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest)**.

| System | File | Signing |
|---|---|---|
| Windows 10 and 11, x64 | `Setup-x64.exe` or `Portable-x64.exe` | Code-signed (Certum OV) |
| macOS, Apple silicon | `.dmg` | Apple Developer ID, notarized |
| Linux, x64 | `.AppImage` or `.deb` | Build provenance attestation |

You need 8 GB of RAM to start, and 32 GB to run everything locally. Installed
builds update themselves. The Personal tier is free.

Every installer carries a
[build provenance attestation](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/attestations).
It ties the file to this repository, its workflow and its commit. Check the
file you downloaded with the GitHub CLI:

```bash
gh attestation verify <downloaded-file> -R Mnemosyne-OS/Mnemosyne-Neural-OS
```

## Connect your coding agent

Your coding agent starts every session without the history of your project.
The MCP server gives it that history. One entry in your client config, and
Claude Code, Cursor, Codex or Claude Desktop can search a vault, ask it a
question and write back what it learned.

```bash
npx -y @mnemosyne_os/mcp
```

Setup guide: **[Connect Claude to Mnemosyne OS](https://docs.mnemosyne-os.io/connect-claude-mcp)**.

The other direction works too. Point a vault at your agent's own notes
(`.claude`, `.cursor`, `.aider`) and what it wrote becomes searchable next to
your documents and your code.
[Connect your coding agent's memory](https://docs.mnemosyne-os.io/developers/agent-memory).

## Build on Mnemosyne OS

Your apps talk to the memory through a public contract, the **Gateway**. The
SDK, the CLI, the examples and the handbook are MIT.

```bash
npm create @mnemosyne_os/app   # a separate program (a Layer 2 app)
```

To build an app that runs inside the Mnemosyne OS window, start from the
[cartridge boilerplate](examples/cartridge-boilerplate).

| Package | What it does |
|---|---|
| [`@mnemosyne_os/cartridge-sdk`](https://www.npmjs.com/package/@mnemosyne_os/cartridge-sdk) | Build a cartridge, an app inside the Mnemosyne OS window, in a sandboxed iframe |
| [`@mnemosyne_os/sdk`](https://www.npmjs.com/package/@mnemosyne_os/sdk) | Connect a separate program to the memory over WebSocket or Electron IPC |
| [`@mnemosyne_os/mcp`](https://www.npmjs.com/package/@mnemosyne_os/mcp) | The MCP server for coding agents |
| [`@mnemosyne_os/public-contracts`](https://www.npmjs.com/package/@mnemosyne_os/public-contracts) | Shared types and Zod schemas |
| [`@mnemosyne_os/design-sdk`](https://www.npmjs.com/package/@mnemosyne_os/design-sdk) | Custom UI skins in JSON |
| [`@mnemosyne_os/forge`](https://www.npmjs.com/package/@mnemosyne_os/forge) | MnemoForge, the developer CLI ([docs](cli/README.md)) |
| [`@mnemosyne_os/create-app`](packages/create-app) | Scaffold a Layer 2 app in one command |

Every SDK connection uses a short-lived JWT, listens on `127.0.0.1` only, and
stays within the scopes your app manifest declares.

### The cartridges are real, and readable

The cartridges in MnemoHub publish their source. Clone one to see how a real
app reads and writes a vault through the SDK.

| Cartridge | What it is | License |
|---|---|---|
| [MnemoArchipel](https://github.com/Mnemosyne-OS/MnemoArchipel---Mnemosyne-OS) | A personal CRM that works offline | Cartridge License |
| [MnemoResto](https://github.com/Mnemosyne-OS/MnemoResto---MnemosyneOS) | A restaurant suite: till, bookings, tips, stock | Cartridge License |
| [BMAD 2.0](https://github.com/Mnemosyne-OS/mnemosyne_OS-bmad) | Turns an idea into a project blueprint, step by step | Cartridge License |
| [MnemoReader](https://github.com/Mnemosyne-OS/MnemoReader---MnemosyneOS) | A PDF library that reads aloud, word by word | MIT |
| [Translator](https://github.com/Mnemosyne-OS/mnemosyne_OS-translator) | Batch translation with your own AI key | MIT |

You can fork an MIT cartridge and ship it anywhere. The Cartridge License lets
you read, learn from and modify the code, for use inside Mnemosyne OS.

## Benchmark

[LongMemEval](https://github.com/xiaowu0162/LongMemEval) is a public benchmark
for long-term memory. We run its full-haystack variant: each question hides its
evidence among about 480 unrelated sessions.

| Score | Questions | Judge |
|---|---|---|
| **77.1 %** (37/48) | Holdout, never used to tune the engine | Official LongMemEval judge |
| **85.4 %** (41/48) | The 48 questions used to tune the engine | Strict judge |

The run of September 2026 uses the hybrid mode. Embeddings and search run on
the machine, and gemini-3.8-flash writes the answers. A question counts only
when two passes both get it right. We published the protocol before the run.

An [outside audit](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/pull/47)
found a wrong verdict in our August result. The
[erratum](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/blob/main/ERRATUM.md)
corrects it. The reader, the engine and the judges changed between runs, so
the figures sit side by side and do not form a progression.

You can recompute every figure yourself, offline, with one command.

**[Every answer and verify.js](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/tree/main/longmemeval-rerun-2026-10)** ·
[live results page](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/) ·
[raw logs and methodology](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks).

| Citable artifact | DOI |
|---|---|
| Verification kit, ledgers, grader, raw logs | [10.5281/zenodo.21727140](https://doi.org/10.5281/zenodo.21727140) |
| The Resonance Engine, technical whitepaper | [10.5281/zenodo.21728283](https://doi.org/10.5281/zenodo.21728283) |

## Architecture and security

```mermaid
flowchart LR
    A["Document · conversation · image"] --> B["Vault<br/>per domain, encrypted at rest"]
    B --> C["Chronicle<br/>content + semantic type + vector"]
    C --> D["Retrieval<br/>semantic + exact words"]
    D --> E["Chat · MCP · SDK"]
    F["Dream State"] -. links and consolidates .-> C

    style B fill:#1a1a2e,stroke:#7c3aed,color:#fff
    style F fill:#1a0e1a,stroke:#ff6b9d,color:#fff
```

- **Electron hardening.** Context isolation on every window, no Node in the
  renderer, a strict Content Security Policy.
- **Validated IPC.** 851 IPC channels, each declared and validated with Zod.
- **Access control.** FGAC decides what each agent or app may read, write or
  sync. Access grants expire after 24 hours.
- **Local network only.** The SDK and MCP servers listen on `127.0.0.1`.
- **No telemetry without consent.**
- **License check without an account.** Your Engramm license is bound to your
  wallet. You never hold crypto or pay a network fee.

The memory engine is described in
**[the Resonance Engine whitepaper](doc/RESONANCE_ENGINE_WHITEPAPER.md)**.
Concepts, architecture and governance are in [`doc/`](doc/).

Stack: Electron 43, Node.js 24, React 18, TypeScript in strict mode, Vite,
Zustand, Vitest.

## Open core and licensing

| Component | License |
|---|---|
| Developer SDK (`packages/`) | [MIT](./LICENSE) |
| MnemoForge CLI (`cli/`) | [MIT](./cli/LICENSE) |
| Examples (`examples/`) and handbook (`handbook/`) | [MIT](./LICENSE) |
| The Mnemosyne OS desktop app and its memory engine | Proprietary, © 2026 XPACEGEMS LLC |

The tools you build with are open. The memory engine inside the app stays
closed. App licenses fund that engine and the open tools around it. Your
vaults and your files stay yours, on your machine.

Licensing questions: [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com).

## Releases

A new build ships most weeks.

| Date | Release | Highlights |
|---|---|---|
| Nov 27, 2026 | [**v2.4.0 · Every Language**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.4.0-infinity) | Search across languages, a Rust search engine, Piper voices on macOS |
| Nov 20, 2026 | [**v2.3.0 · Your Conversations**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.3.0-infinity) | Import your ChatGPT, Claude and Gemini conversations, a command palette |
| Nov 14, 2026 | [**v2.2.1 · Stronger Backups**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.2.1-infinity) | Automatic encrypted backups, the Mac app signed and notarized |
| Nov 9, 2026 | [**v2.2.0 · The Sentinel**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.2.0-infinity) | A lock screen with your avatar, Settings › Harness |
| Nov 5, 2026 | [**v2.1.0 · The Local Model**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.1.0-infinity) | LFM3 as the default local model, a Notion connector |
| Oct 31, 2026 | [**v2.0.0 · The Avatar**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.0.0-infinity) | The Avatar Studio, a new onboarding, wake word |

<details>
<summary>Earlier releases</summary>

| Date | Release | Highlights |
|---|---|---|
| Oct 17, 2026 | [v1.9.0 · The Orb](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.9.0-infinity) | The orb drives your apps, coding agents drive Mnemosyne OS over MCP |
| Oct 8, 2026 | [v1.8.0 · The Library](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.8.0-infinity) | Knowledge apps in MnemoHub, hand gestures out of beta |
| Oct 2, 2026 | [v1.7.0 · The Hands](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.7.0-infinity) | Drive the board with your hands, coding agents as cards |
| Sep 23, 2026 | [v1.6.0 · The Assistant](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.6.0-infinity) | Hermes Agent in one click, answers on Telegram |
| Sep 19, 2026 | [v1.5.1 · The Key Found Again](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.5.1-infinity) | Mac fix for the wallet key after a network change |
| Sep 18, 2026 | [v1.5.0 · The Synapse](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.5.0-infinity) | Synaptic P2P (beta), voice and typed commands |
| Sep 8, 2026 | [v1.4.5 · The Locked Door](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.5-infinity) | Security fix for developer-mode cartridges, a much faster chat |
| Sep 3, 2026 | [v1.4.4 · The Whole Document](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.4-infinity) | Long documents enter memory whole, your own model server |
| Aug 31, 2026 | [v1.4.3 · What Your Agent Knows](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.3-infinity) | Agent dot-directories can be watched, desktops on the canvas |
| Aug 29, 2026 | [v1.4.2 · The Clean Cut](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.2-infinity) | Local background removal, image memory on NVIDIA GPUs |
| Aug 26, 2026 | [v1.4.1 · The Closed Pipe](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.1-infinity) | Linux logging fix, OCR reads whole scanned books |
| Aug 25, 2026 | [v1.4.0 · The Infinite Vision](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.0-infinity) | Theia image memory, the infinite canvas |
| Aug 18, 2026 | [v1.3.8 · The Second Channel](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.8-infinity) | Exact-word search fused with semantic search |
| Aug 10, 2026 | [v1.3.7 · The Kept Promise](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.7-infinity) | The whole loop runs locally, with no key and no account |
| Aug 3, 2026 | [v1.3.6 · The Persona](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.6-infinity) | Four new interface languages, voice-orb skins |
| Jul 29, 2026 | [v1.3.5 · The Sealed Vault](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.5-infinity) | Opt-in AES-256 encryption at rest |
| Jul 22, 2026 | [v1.3.4](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.4-infinity) | The first code-signed Windows build |
| Jul 20, 2026 | [v1.3.3 · The Sovereign Ledger](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.3-infinity) | Credits, licences and a creator cockpit |
| Jul 19, 2026 | [v1.3.0 · The Memory Covenant](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.0-infinity) | App-sandbox vaults, memory-purge governance |
| Jul 7, 2026 | [v1.2.0 · The Reading Engine](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.2.0-infinity) | A PDF library that reads to you, local OCR |

</details>

**[All releases](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)** ·
[the blog](https://mnemosyne-os.io/blog), with the stories behind the releases
and the benchmark campaigns.

## Roadmap

- [ ] **Context compression on by default.** The Octave engine already prepares
  each memory at several resolutions. It will serve them on the answer path once
  the benchmark campaign clears it.
- [ ] **Mobile companion app.** Take notes on the go and chat with the memory
  on your desktop.
- [ ] **Team memory**, shared across a whole team.
- [ ] **Self-hosted sync server.**
- [ ] **Permanent archives** on Arweave, through [Psyche](https://psyche.mnemosyne-os.io).

## About

Mnemosyne OS is published by **XPACEGEMS LLC**, an independent AI software lab
in Miami. Tony Trochet is its founder and lead architect.

[ORCID](https://orcid.org/0009-0009-1087-3917) ·
[LinkedIn](https://www.linkedin.com/in/tony-t-19544650/) ·
[@yaka0007](https://github.com/yaka0007)

| | |
|---|---|
| Product | [mnemosyne-os.io](https://mnemosyne-os.io) |
| Company, press and research | [mnemosyne-os.com](https://mnemosyne-os.com) · [Labs](https://mnemosyne-os.com/labs) |
| Documentation | [docs.mnemosyne-os.io](https://docs.mnemosyne-os.io) |
| npm packages | [`@mnemosyne_os`](https://mnemosyne-os.io/packages) |
| Community | [Discord](https://mnemosyne-os.io/discord) · [X](https://x.com/MNEMOSYNE_OS) · [YouTube](https://www.youtube.com/@MNEMOSYNE-OS) |

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) ·
Security: [SECURITY.md](SECURITY.md) ·
AI agents: [AGENTS.md](AGENTS.md).

<div align="center">
<br/>

⭐ **If Mnemosyne OS is useful to you, a star helps other people find it.**

</div>
