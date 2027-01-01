<div align="center">

<img src="assets/banner-mnemosyne-os.png" width="100%" alt="Mnemosyne OS Infinity Edition. Your memory. Your machine. Your rules. A local-first memory OS, the relationship layer between you and every AI." />

### AI memory under human control

**[100 % local, when you want it](#-what-stays-on-your-machine-and-what-can-leave) · [One-click installs](#-start-here) · [Works with the agents you already use](#-your-ide-drives-the-whole-os)**

Mnemosyne OS is a desktop app that keeps a long-term memory of your documents,
notes and AI conversations on your own computer, and lets the AIs you use read
it, only where you allow. It is called an OS because it manages that memory,
your models and your machine's resources for your AI agents, the way an
operating system does for programs ([why an OS](#why-call-it-an-os)).

<sub>**License:** open core. The desktop interface is **AGPL-3.0** (in this repo); the SDK, CLI and examples are **MIT**.
The memory engine inside the desktop app is closed. [Details](#open-core--licensing).</sub>

[![Mnemosyne OS trust badge](https://img.shields.io/endpoint?url=https%3A%2F%2Fhol.org%2Fapi%2Fregistry%2Fbadges%2Fplugin%3Fslug%3Dmnemosyne-os%252Fmnemosyne-neural-os%26metric%3Dtrust%26style%3Dflat)](https://hol.org/registry/plugins/mnemosyne-os%2Fmnemosyne-neural-os)
[![Mnemosyne OS publisher badge](https://img.shields.io/endpoint?url=https%3A%2F%2Fhol.org%2Fapi%2Fregistry%2Fbadges%2Fplugin%3Fslug%3Dmnemosyne-os%252Fmnemosyne-neural-os%26metric%3Dpublisher%26style%3Dflat)](https://hol.org/registry/plugins/mnemosyne-os%2Fmnemosyne-neural-os)

*Everyone is building the intelligence. Mnemosyne OS builds the **relationship**: the memory that makes an AI truly know you, across sessions and across time. On your machine. Yours to see.*

[**→ Why the relationship layer**](doc/WHY.md)

<br/>

⭐ **Useful to you? A star on this repo helps other people find it.**

<br/>

<!-- RELEASE REMINDER: these badges are static, nothing updates them. At every release, bump by hand: version, Electron, React, the "New in" box, the What's new table, and the "Runtime:" line of the Stack section. -->

[![CI](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions/workflows/ci.yml/badge.svg)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions)
[![HOL Guard scan](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions/workflows/plugin-scan.yml/badge.svg)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/actions/workflows/plugin-scan.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript)
![Electron](https://img.shields.io/badge/Electron-43.8.3-47848f?logo=electron)
![React](https://img.shields.io/badge/React-18-61dafb?logo=react)
![Tests](https://img.shields.io/badge/tests-passing-22c55e)
[![Mnemosyne OS Benchmark](https://img.shields.io/badge/LongMemEval--M-77.1%25_on_holdout_questions_·_verifiable-33ffd6?style=flat-square)](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/tree/main/longmemeval-rerun-2026-10)
![License](https://img.shields.io/badge/license-open--core-8b5cf6)
[![version](https://img.shields.io/badge/version-v3.0.0--infinity-f59e0b)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)

<br/><br/>

<!-- Download + MnemoForge badges: auto-updated by `.github/workflows/sync-readme-release-badges.yml` on Release (tags `v…` = OS setup, `cli-…` = CLI). Keep the Download badge on one line: the workflow finds it with a regex. -->
[![Download Mnemosyne OS](https://img.shields.io/static/v1?label=Download&message=Mnemosyne+OS+%28v3.0.0-infinity%29+%C2%B7+NEW&color=111827&logo=github&style=for-the-badge)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v3.0.0-infinity)
[![MnemoForge CLI](https://img.shields.io/badge/%F0%9F%93%A6_MnemoForge_CLI_%28MIT%29-8b5cf6?style=for-the-badge&logo=npm)](https://www.npmjs.com/package/@mnemosyne_os/forge)

<br/>

[![Audit our benchmark yourself](https://img.shields.io/badge/🔍_Don't_trust_it%3F_Audit_the_77.1%25-live_results-33ffd6?style=for-the-badge&labelColor=0b1120)](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/)
[![Documentation](https://img.shields.io/badge/📖_Documentation-docs.mnemosyne--os.io-8b5cf6?style=for-the-badge&labelColor=0b1120)](https://docs.mnemosyne-os.io)

<br/>

🌐 **[mnemosyne-os.io](https://mnemosyne-os.io)**, the product, for builders&ensp;·&ensp;**[mnemosyne-os.com](https://mnemosyne-os.com)**, the company, press & labs&ensp;·&ensp;📖 **[docs.mnemosyne-os.io](https://docs.mnemosyne-os.io)**, the user guide

<br/>

<img src="assets/strip-specs.png" width="100%" alt="100% local, the cloud stays optional · 8 GB RAM to start, 32 GB to run all local · 7 languages, EN FR ES DE PT RU ZH · Windows, macOS, Linux, code-signed builds, auto-update" />

</div>

---

> [!IMPORTANT]
> **✨ New in v3.0.0 · Remote GPU Server, Skills & High-Capacity Models.** Offload text, image and video inference to a dedicated GPU machine on your local network or over Tailscale (**Settings › Intelligence › GPU Server**), compatible with VS Code, Cline and any OpenAI-compatible agent.
>
> **Also aboard:** 28 reusable skills across all 7 languages, tuned memory allocation for high-RAM machines and 30B-class local models, free local cartridge editing in MnemoHub, and local 3D, vector and voice creation.
>
> **[▶ Try the browser UI preview on Hugging Face](https://huggingface.co/spaces/Mnemosyne-OS/mnemosyne-os-preview)** *(UI demo only, no local engine or models)* · **[→ v3.0.0 release notes](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v3.0.0-infinity)** · [Connect your coding agent](https://mnemosyne-os.io/mcp)

> [!TIP]
> **New: Mnemosyne OS Browser Extension (MIT).** Ask your local vaults from a
> browser side panel and capture web pages, Google Gemini conversations, PDFs
> and social posts into memory. Works on Chrome, Brave, Edge, Vivaldi, Opera
> and Firefox with Mnemosyne OS v3.0.0 or later.
>
> **[→ Get the Browser Extension on GitHub](https://github.com/Mnemosyne-OS/mnemosyne-browser-extension)** · **[v0.5.0 release](https://github.com/Mnemosyne-OS/mnemosyne-browser-extension/releases/tag/v0.5.0)**
>
> <a href="https://github.com/Mnemosyne-OS/mnemosyne-browser-extension"><img src="assets/browser-extension-popup.png" alt="Mnemosyne OS Browser Extension popup" width="300" /></a>&nbsp;&nbsp;<a href="https://github.com/Mnemosyne-OS/mnemosyne-browser-extension"><img src="assets/browser-extension-sidepanel.png" alt="Mnemosyne OS Browser Extension side panel" width="320" /></a>

## 🚀 Start here

1. **Install.** Download the [latest release](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest)
   for Windows, macOS or Linux. The installers are signed ([check yours](#-verify-what-you-download)) and update themselves.
2. **Connect your agent.** In Settings › Agents, one click connects Claude Code,
   Cursor or Antigravity. Codex has its [plugin](.codex-plugin/plugin.json),
   Claude Desktop a `.mcpb` file in the release. [Step by step](https://docs.mnemosyne-os.io/connect-claude-mcp).
3. **Find an old memory.** Give a vault a folder you already have, then ask the
   chat or your agent *"what did we decide about…?"*. The answer comes with its
   sources, and you can check what stays on your machine
   [feature by feature](#-what-stays-on-your-machine-and-what-can-leave).

## ✨ What runs on Mnemosyne OS today

New here? Two short videos: what it is, then your first minutes in the app.

<table>
<tr>
<td width="50%" align="center" valign="top">
<a href="https://youtu.be/gOi-PVPP_XE"><img src="https://i.ytimg.com/vi/gOi-PVPP_XE/hqdefault.jpg" width="100%" alt="Introduction to Mnemosyne OS: your personal memory system" /></a>
<br/>
<a href="https://youtu.be/gOi-PVPP_XE">▶ <b>Introduction to Mnemosyne OS: your personal memory system</b></a>
</td>
<td width="50%" align="center" valign="top">
<a href="https://youtu.be/J3V-9yEKeX8"><img src="https://i.ytimg.com/vi/J3V-9yEKeX8/hqdefault.jpg" width="100%" alt="A guide to onboarding with Mnemosyne OS" /></a>
<br/>
<a href="https://youtu.be/J3V-9yEKeX8">▶ <b>A guide to onboarding with Mnemosyne OS</b></a>
</td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### 🏢 For companies, headless

The same memory engine runs without a screen, on a server in your company's
network, and answers with your own model.
[How it works](#-for-companies-mnemosyne-os-headless).

</td>
<td width="50%" valign="top">

### ⚡ Install in one click

- **Apps**: one click in MnemoHub, or paste a GitHub, GitLab or Bitbucket link.
- **Hermes Agent**: one click through the MnemoHermes cartridge.
- **Claude Desktop**: open one `.mcpb` file from the
  [latest release](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest).
- **The app itself**: signed installers for Windows, macOS and Linux, with
  automatic updates.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🔒 100 % local, when you want it

Language models, embeddings, search, dictation, voices and image memory all
run on your machine. Local models run on llama.cpp v1.1.0. The default model,
LFM3, weighs 1.1 GB and needs no graphics card. Whisper writes what you say.
Piper and Qwen3-TTS speak. The cloud stays optional, model by model:
[what stays, what can leave](#-what-stays-on-your-machine-and-what-can-leave).

</td>
<td width="50%" valign="top">

### 🧩 More than 40 apps in MnemoHub

Apps for students, science, legal questions and your home, Memory Packs that
put public knowledge in your memory, and apps brought in from GitHub.
[The apps](#-apps-on-mnemosyne-os).

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🎭 An assistant with a face

The Avatar Studio gives your assistant a face, a voice and a personality. The
orb opens and drives your apps when you ask, reads your morning briefing, and
watches your desk with Sentinel while you are away.

</td>
<td width="50%" valign="top">

### 💬 All your AI conversations, in one memory

Import your ChatGPT, Claude and Gemini conversations from their export files,
or capture pages, Gemini threads and social posts directly from Chrome, Brave,
Edge or Firefox with the new
[Mnemosyne OS Browser Extension](https://github.com/Mnemosyne-OS/mnemosyne-browser-extension)
(MIT). You preview each capture before it enters memory, and you can ask your
local vaults from the browser side panel. Backups are automatic and encrypted,
keys included.

</td>
</tr>
</table>

## 🧑‍💻 Your IDE drives the whole OS

Claude Code, Cursor, Codex or Antigravity connect to Mnemosyne OS over MCP.
For Claude Code, Cursor and Antigravity it takes one click in Settings ›
Agents. Codex and Antigravity also get a plugin that brings the skills and
rules with it: the [Codex plugin](.codex-plugin/plugin.json) lives in this
repo, the [Antigravity plugin](https://github.com/Mnemosyne-OS/antigravity-plugin)
in its own. A command line, `mnemo`, is coming too: it runs the same actions
from a terminal or a script, and it is being validated. From there, your agent drives the OS like you do: it opens apps, arranges the
board, reads and writes memory, fills your agenda. Every call is written to a
journal on your machine. Your dev docs, decisions and past agent sessions sit
in one memory that every agent reads.

```mermaid
flowchart LR
    IDE["Your IDE agent<br/>Claude Code · Cursor · Codex · Antigravity"]
    IDE -- "plugin · MCP" --> OS(("Mnemosyne OS"))
    OS --> MEM["One memory<br/>docs · decisions · commits · agent sessions"]
    OS --> APPS["Board and apps<br/>open · arrange · drive"]
    OS --> LOCAL["Local model<br/>secondary tasks, no cloud cost"]
    OS --> REV["Review<br/>on your board or on Telegram"]
    OS --> CAL["Agenda · to-do · voice"]

    style OS fill:#1a1a2e,stroke:#7c3aed,color:#fff
    style IDE fill:#0f172a,stroke:#38bdf8,color:#fff
```

**A day with your agent.** What you type in your IDE, and what happens.

| | You type | Mnemosyne OS |
|---|---|---|
| 🌅 **09:00** | *"What did we decide about the sync protocol last week?"* | Answers from your design docs, your commits and your past agent sessions, with the sources. |
| 🧠 **10:30** | *"Sort the issues opened overnight, with the local model."* | Hands the job to a model running on your machine. Your cloud budget goes to the hard part. |
| 🎬 **14:00** | *"Render the teaser and ask me before it goes out."* | Opens a review on your board and on Telegram. You approve, or send changes back to the agent. |
| 🎯 **16:00** | *"Find ten companies that need what we sell."* | [ProspectionCRM](https://docs.mnemosyne-os.io/cartridges/prospection-crm) searches the official company registry, scores each company against your offer and drafts a first message. [Pheme](https://docs.mnemosyne-os.io/cartridges/pheme) finds the Reddit and Hacker News threads where you can help. You send. |
| 📅 **18:00** | *"Put the demo on Friday at 10 and open my agenda."* | Adds the event, opens the agenda on your board, and logs both calls. |

[Connect your IDE](https://docs.mnemosyne-os.io/connect-claude-mcp) ·
[Tasks from your agent](https://docs.mnemosyne-os.io/developers/tasks-from-your-agent) ·
[Two doors between your IDE and your memory](#two-doors-between-your-ide-and-your-memory)

## 🧩 Apps on Mnemosyne OS

MnemoHub holds two kinds of cartridges. **Apps** open in their own window or sit
on your board as a widget. **Memory Packs** fill a vault with public knowledge
(see below).

Why cartridges: they bring the data onto your machine. Your agents read it
from your disk instead of fetching it again on every question, so they spend
fewer tokens, and the knowledge stays on your disk, ready to consult for as
long as you keep it.

These apps are examples. Fork one and adapt it to your trade or your needs:
a teacher's quiz becomes a training course, a law pack becomes your
industry's regulations, a CRM fits your clients.

### The apps, by audience

<table>
<tr>
<th width="33%">🎓 Students and teachers</th>
<th width="33%">🔬 Science and medicine</th>
<th width="33%">⚖️ Legal questions</th>
</tr>
<tr>
<td valign="top">

**[Melete](https://github.com/Mnemosyne-OS/Melete)**<br/>
<sub>Turns a course into a mind map, a revision sheet, flashcards and a quiz. Reads a PDF, a Word file or a photo of the board.</sub>

**[MnemoLingua](https://github.com/Mnemosyne-OS/MnemoLingua)**<br/>
<sub>English A1 to B1, Japanese kana and N5 kanji, HSK 1 Chinese. Spaced repetition and characters written by hand.</sub>

**[MnemoReader](https://github.com/Mnemosyne-OS/MnemoReader---MnemosyneOS)**<br/>
<sub>Reads your EPUB, PDF and Word files out loud, one word lit at a time.</sub>

**[MnemoClio](https://github.com/Mnemosyne-OS/MnemoClio)**<br/>
<sub>The history of 197 countries on one timeline you can drag, zoom and play.</sub>

**[Translator](https://github.com/Mnemosyne-OS/mnemosyne_OS-translator)**<br/>
<sub>Translates text, documents and web pages with the model you pick, and turns them into vocabulary to review.</sub>

</td>
<td valign="top">

**[Atlas](https://github.com/Mnemosyne-OS/MnemoAtlas)**<br/>
<sub>A 3D atlas of the human body, offline. Explode it, isolate a structure, quiz yourself.</sub>

**[Molecule](https://github.com/Mnemosyne-OS/MnemoMolecule)**<br/>
<sub>222 molecular structures in 3D, with the experiment behind each one.</sub>

**[Cosmos](https://github.com/Mnemosyne-OS/MnemoCosmos)**<br/>
<sub>An offline sky atlas: the stars, 3,137 deep-sky objects and the planets, for any time and place.</sub>

**[Mineral](https://github.com/Mnemosyne-OS/MnemoMineral)**<br/>
<sub>3,667 crystal structures, each drawn from its unit cell.</sub>

</td>
<td valign="top">

**[MnemoLaw](https://github.com/Mnemosyne-OS/MnemoLaw)**<br/>
<sub>The laws of a country, from their official sources, in a vault of your own. The chat quotes the texts and gives no legal advice.</sub>

**[MnemoMarks](https://github.com/Mnemosyne-OS/MnemoMarks)**<br/>
<sub>Public trademark registers on your computer. Check a list of names against them in one go, offline.</sub>

**[MnemoBreach](https://github.com/Mnemosyne-OS/MnemoBreach)**<br/>
<sub>Shows where your email has leaked, tests a password without sending it, and lists the steps to take.</sub>

</td>
</tr>
</table>

### 📚 Memory Packs: knowledge your AI can quote

A Memory Pack downloads public knowledge from its official source into a vault
of its own. Each memory keeps its source, its date and its license. Tick a pack
in the chat's scope, and the chat answers from it and quotes the source. The
packs sit on the **Memory Packs** shelf of MnemoHub, and their source is MIT
too.

| | Memory Pack | What goes into your memory |
|---|---|---|
| 🎓 **Students and teachers** | [MnemoClio](https://github.com/Mnemosyne-OS/MnemoClio) | The history of a country, about 20,700 events from Wikidata |
| 🔬 **Science and medicine** | [MnemoHealth](https://github.com/Mnemosyne-OS/MnemoHealth) | Orphanet rare diseases, NIMH topics, WHO fact sheets, MeSH, PubMed Central |
| | [MnemoScience](https://github.com/Mnemosyne-OS/MnemoScience) | OpenStax textbooks, Wikipedia, PlanetMath, MacTutor, OEIS, arXiv |
| | [MnemoMind](https://github.com/Mnemosyne-OS/MnemoMind) | Cognitive biases, psychology, neuroscience, memory and learning |
| | [MnemoClima](https://github.com/Mnemosyne-OS/MnemoClima) | El Niño, ocean heat and disasters since 1950 |
| ⚖️ **Legal questions** | [MnemoLaw](https://github.com/Mnemosyne-OS/MnemoLaw) | The laws of a country, from their official sources. The chat quotes the texts and gives no legal advice |
| 💻 **Developers** | [MnemoCloud](https://docs.mnemosyne-os.io/cartridges/mnemo-cloud) | The official docs of AWS, Azure, Google Cloud and Kubernetes |
| | [MnemoVulns](https://github.com/Mnemosyne-OS/MnemoVulns) | Known vulnerabilities of your project's dependencies, from OSV.dev |

### 🔀 Bring any GitHub repo in

Your favourite open-source apps, in one place, connected to one memory. Your
IDE agent does the adapting.

| 1 · Fork | 2 · Adapt | 3 · Link |
|---|---|---|
| Fork the repo. Its `main` stays identical to the original, so you can still contribute upstream. | Your IDE agent adds a Mnemosyne branch with the cartridge SDK: the app takes your theme, answers voice commands and reads the vaults you allow. | Your agent proposes the link. Mnemosyne OS shows you the app's name, version and permissions. You click. |

Three apps already went through it. Each fork keeps the original on `main` and
the Mnemosyne OS adaptation on its `mnemosyne-os` branch:

<table>
<tr>
<td width="33%" valign="top">

**🌐 [God's Eye View](https://github.com/Mnemosyne-OS/gods-eye-view)**

A live 3D globe of the planet's public signals: flights, ships, satellites,
weather and public cameras. In Mnemosyne OS the orb drives it: *"enable the
satellites"*, *"fly to Tokyo"*, *"switch to thermal vision"*.

<sub>MIT, by [Bilawal Sidhu](https://github.com/bilawalsidhu/gods-eye-view).
God's Eye View™ is a trademark of Metaversity LLC.</sub>

</td>
<td width="33%" valign="top">

**🪑 [Bygga](https://github.com/Mnemosyne-OS/bygga)**

Step-by-step furniture assembly guides in 3D, read aloud, for 1,171 products.
In Mnemosyne OS it speaks with your local voices and needs no AI key. Say
*"open Bygga and go to the next step"* and the orb turns the page.

<sub>MIT, by [Nutlope](https://github.com/Nutlope/bygga). Our first change
went back upstream: [Nutlope/bygga#4](https://github.com/Nutlope/bygga/pull/4).</sub>

</td>
<td width="33%" valign="top">

**✨ [Pixel FX](https://github.com/Mnemosyne-OS/pixelfx)**

244 pixel art effects, each one a small piece of code. In Mnemosyne OS they
take the colours of your theme, and you export the one you pick as a PNG.

<sub>MIT, by [Patch](https://github.com/patch-gg/pixelfx).</sub>

</td>
</tr>
</table>

> **🧑‍💻 You build apps? We can load yours into Mnemosyne OS.**
> Add the adaptation in your own code with the
> [cartridge SDK](https://www.npmjs.com/package/@mnemosyne_os/cartridge-sdk), on a
> branch of your repo. Or let us do it: we fork your repo, adapt it, and open a
> pull request on your side. Either way your app reaches
> Mnemosyne OS users through MnemoHub, and your `main` stays yours.
> [Open an issue](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/issues/new) to start.

Prefer to start from scratch? Copy the
[cartridge boilerplate](examples/cartridge-boilerplate), or see
[Build on Mnemosyne OS](#build-on-mnemosyne-os).

## 🔌 Works with

[![Claude Code](https://img.shields.io/badge/Claude_Code-MCP-d97757?logo=claude&logoColor=white)](https://docs.mnemosyne-os.io/connect-claude-mcp)
[![Claude Desktop](https://img.shields.io/badge/Claude_Desktop-one--click_.mcpb-d97757?logo=claude&logoColor=white)](https://docs.mnemosyne-os.io/connect-claude-mcp)
[![Cursor](https://img.shields.io/badge/Cursor-MCP-111827?logo=cursor&logoColor=white)](https://docs.mnemosyne-os.io/connect-claude-mcp)
[![Codex](https://img.shields.io/badge/Codex-MCP-111827?logo=openai&logoColor=white)](https://docs.mnemosyne-os.io/connect-claude-mcp)
[![Antigravity](https://img.shields.io/badge/Antigravity-plugin-4285f4?logo=google&logoColor=white)](https://github.com/Mnemosyne-OS/antigravity-plugin)
[![Hermes Agent](https://img.shields.io/badge/Hermes_Agent-one--click-8b5cf6)](https://mnemosyne-os.io/hermes)
[![Browser Extension](https://img.shields.io/badge/Browser_Extension-Chrome_%C2%B7_Firefox-8b5cf6?logo=googlechrome&logoColor=white)](https://github.com/Mnemosyne-OS/mnemosyne-browser-extension)
[![llama.cpp](https://img.shields.io/badge/llama.cpp-v1.1.0-111827)](https://github.com/ggml-org/llama.cpp)
[![Ollama](https://img.shields.io/badge/Ollama-local-111827?logo=ollama&logoColor=white)](https://ollama.com)
[![OpenRouter](https://img.shields.io/badge/OpenRouter-cloud-6467f2)](https://openrouter.ai)
[![Notion](https://img.shields.io/badge/Notion-connector-111827?logo=notion&logoColor=white)](https://docs.mnemosyne-os.io/settings/connectors)
[![Obsidian](https://img.shields.io/badge/Obsidian-connector-7c3aed?logo=obsidian&logoColor=white)](https://docs.mnemosyne-os.io/settings/connectors)
[![AFFiNE](https://img.shields.io/badge/AFFiNE-connector-1e96eb)](https://docs.mnemosyne-os.io/settings/connectors)
[![Logseq](https://img.shields.io/badge/Logseq-connector-002b36?logo=logseq&logoColor=white)](https://docs.mnemosyne-os.io/settings/connectors)
[![graphify](https://img.shields.io/badge/graphify-code_graph-111827)](https://docs.mnemosyne-os.io/settings/connectors)
[![Home Assistant](https://img.shields.io/badge/Home_Assistant-Oikos-18bcf2?logo=homeassistant&logoColor=white)](https://docs.mnemosyne-os.io)
[![KiCad](https://img.shields.io/badge/KiCad-PCB_Workshop-314cb0?logo=kicad&logoColor=white)](https://docs.mnemosyne-os.io)
[![Tailscale](https://img.shields.io/badge/Tailscale-P2P_%26_remote-242424?logo=tailscale&logoColor=white)](https://docs.mnemosyne-os.io/settings/p2p)

Cloud models: Claude, GPT, Gemini and Vertex AI, Mistral, DeepSeek, Groq,
MiniMax, and any OpenAI-compatible endpoint.

<div align="center">
<a href="https://mnemosyne-os.io/hermes"><img src="https://raw.githubusercontent.com/Mnemosyne-OS/MnemoHermes/main/docs/tour.gif" width="80%" alt="The MnemoHermes cockpit opening from the Mnemosyne OS dock, then its Tasks, Agents, Tools, Skills, Memory inbox and Settings tabs" /></a>
</div>

> [!TIP]
> **📖 The user documentation is live at [docs.mnemosyne-os.io](https://docs.mnemosyne-os.io)**, with every engine explained step by step, in
> [English](https://docs.mnemosyne-os.io/) · [Français](https://docs.mnemosyne-os.io/fr/) · [Español](https://docs.mnemosyne-os.io/es/).

## 🔏 Verify what you download

Every installer is **cryptographically attested** to this exact repo, workflow
and commit, via [GitHub Artifact Attestations](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/attestations)
(Sigstore-backed build provenance). Check the file you downloaded against what
our CI actually built:

```bash
gh attestation verify <downloaded-file> -R Mnemosyne-OS/Mnemosyne-Neural-OS
```

## 🔒 What stays on your machine, and what can leave

The cloud is optional, feature by feature. This is what each one does with your data.

| Feature | Stays on your machine | Leaves, only if you choose it |
|---|---|---|
| **Your vaults** (files, notes, imported conversations) | Always. Encryption at rest is available | A backup goes to the folder you pick. Synaptic P2P shares a vault only with a machine you pair |
| **Embeddings** (the vectors) | With a local embedder (ONNX or Ollama) | With a cloud embedder you pick, the text of each memory goes to that provider |
| **Search** | Always, vector and keyword, even with the network down | Never |
| **Chat answers** | With a local model (llama.cpp, LFM3 by default) | With a cloud model, your question and the few passages found for it go to that provider. With Mnemosyne credits instead of your own key, the call goes through our credit gateway, which meters it |
| **Dictation and voices** | Whisper, Piper and Qwen3-TTS run locally | Only if you pick a cloud voice or cloud speech recognition |
| **Image memory** | Images are indexed locally | Never, unless a cloud model describes them for you |
| **Your IDE agent** (MCP) | Mnemosyne reads your memory locally | What the agent reads lands in its own context, so it goes to that agent's model provider. It only sees the vaults you grant |
| **Web search, connectors, Telegram** | Off until you turn them on | The search query, the connector's account, or the review message on Telegram |
| **The app on its own** | No analytics: the app does not report what you do in it. Crash dumps stay on your disk | While it is open, it talks to our server `gate.mnemosyne-os.com`: a licence check at start (licence id and machine fingerprint), the credit balance about every 5 minutes, announcements every 2 hours, the app catalog when you open the store. An update check to GitHub, which sends the version and the platform. A licence check on a public Base node, if you created a wallet. Model downloads from Hugging Face, when you ask for one. [Every host, with its reason](egress-audit/egress-declaration.md) |

The published LongMemEval run uses the hybrid mode: search on the machine, answers
written by a cloud model ([details](#proven-on-longmemeval-m-not-just-a-pitch)).

**Check it yourself.** The app keeps a journal of its web requests, each with
its reason, and publishes the list of hosts it may contact. You compare both
with a capture taken by a tool the app does not control. Your AI agent can
run the audit for you on Windows. [How the diagnostic port works](egress-audit/README.md).

## 🏢 For companies: Mnemosyne OS headless

The same memory engine also runs without a screen, on a server inside a
company's own network. It is a memory service for one organisation: you give it
folders (a network share, an export of your document system), and your agents
and internal tools ask it questions.

- **On your server, in your network.** Linux, delivered as a Docker image. No
  account with us.
- **Your own model.** Answers are written by the model server you already run
  (vLLM, Ollama, an internal gateway). Your documents and the search stay in
  your network. Only the few passages an answer needs go to that model.
- **API and MCP.** Agents and tools connect over HTTP or MCP, each person with
  their own token.
- **Accounts per person, rights per space.** A member sees only the spaces of
  their own team. Administration actions are written to a chained audit log
  you can verify.
- **Encrypted at rest** (AES-256), on by default.
- **The desktop app connects to it.** The server's spaces appear next to the
  vaults of the computer, in the chat and in search, since 2.4.5.

Companies can run it themselves or through a managed-service partner who
installs and looks after it. To try it, [contact us](https://mnemosyne-os.com).

## Why open core, not open source

<table>
<tr>
<td width="40%" valign="top" align="center">
<a href="https://youtu.be/U4bJfQaKSJo"><img src="https://i.ytimg.com/vi/U4bJfQaKSJo/maxresdefault.jpg" width="100%" alt="How Mnemosyne OS Remembers: Resonance Core Engine Masterclass (EP01)" /></a>
<br/>
<a href="https://youtu.be/U4bJfQaKSJo">▶ <b>How Mnemosyne OS Remembers</b>: Resonance Core Engine Masterclass (EP01)</a>
<br/>
<sub>The series goes on: <a href="#why-call-it-an-os">EP02, your hardware for local AI</a> · <a href="#how-memory-works">EP03, vectors and semantic search</a></sub>
</td>
<td width="60%" valign="top">

The tools you build with are open. The SDK, the MnemoForge CLI, the examples
and the handbook are MIT. You can fork them and ship your own apps.

The desktop app is closed, and so is the memory engine inside it. We call that
engine the Resonance Engine.
It took months of intensive work by one independent lab.
Licences for the app pay for that work and for the open tools around it.

Your memory stays on your own machine. Your vaults and your files belong to you.

Details and the full licence table:
[Open-core & Licensing](#open-core--licensing).

</td>
</tr>
</table>

## For developers

| | |
|---|---|
| 🔌 **Give your coding agent a memory** | `npx -y @mnemosyne_os/mcp` connects Claude Code, Cursor or Claude Desktop to your vaults. [Setup guide](https://docs.mnemosyne-os.io/connect-claude-mcp) |
| 🧩 **Build an app on the memory** | Copy the [cartridge boilerplate](examples/cartridge-boilerplate) for an app inside the Mnemosyne window, or run `npm create @mnemosyne_os/app` for a separate program (a Layer 2 app). [Build on Mnemosyne OS](#build-on-mnemosyne-os) |
| 📖 **Adapt a real cartridge** | Their full source is public. They are examples: fork one and adapt it to your trade or your needs. [Pick one](#-apps-on-mnemosyne-os) |
| 🧠 **Index your agent's own notes** | Point a vault at `.claude`, `.cursor` or `.aider`. [Two doors between your IDE and your memory](#two-doors-between-your-ide-and-your-memory) |

## 🌍 Fully multilingual: the OS speaks your language

The **entire interface is localized in seven languages**: onboarding, settings,
chat, the voice assistant, every dialog. Switching language even re-selects the
★ recommended embedding model for it, so **retrieval quality follows your
language**, not just the labels. Open windows pick the change up instantly.

| | Language | | Status |
|---|---|---|---|
| <img src="assets/flags/en.svg" width="24" height="16" alt="English flag" /> | **English** | Your memory. Your machine. Your rules. | Stable |
| <img src="assets/flags/fr.svg" width="24" height="16" alt="Drapeau français" /> | **Français** | Ta mémoire. Ta machine. Tes règles. | Stable |
| <img src="assets/flags/es.svg" width="24" height="16" alt="Bandera de España" /> | **Español** | Tu memoria. Tu máquina. Tus reglas. | Stable |
| <img src="assets/flags/de.svg" width="24" height="16" alt="Deutsche Flagge" /> | **Deutsch** | Dein Gedächtnis. Deine Maschine. Deine Regeln. | Beta |
| <img src="assets/flags/br.svg" width="24" height="16" alt="Bandeira do Brasil" /> | **Português** | Sua memória. Sua máquina. Suas regras. | Beta |
| <img src="assets/flags/ru.svg" width="24" height="16" alt="Флаг России" /> | **Русский** | Твоя память. Твоя машина. Твои правила. | Beta |
| <img src="assets/flags/zh.svg" width="24" height="16" alt="中国国旗" /> | **中文** | 你的记忆。你的机器。你的规则。 | Beta |

*Sovereign, local-first memory, in your language: un système d'exploitation de
mémoire souverain et local · un sistema operativo de memoria soberano y local ·
ein souveränes, lokales Gedächtnis-Betriebssystem · um sistema operacional de
memória soberano e local · суверенная локальная операционная система памяти ·
主权的本地优先记忆操作系统.*

**Videos in your language.** English on the [Mnemosyne OS channel](https://www.youtube.com/@Mnemosyne-OS),
French on [YakaDevLab](https://www.youtube.com/@yakadevlab), and Spanish starting with
[Guía paso a paso para instalar Mnemosyne OS](https://youtu.be/C2K-Wv43zTY).

---

## Not another agent-memory library

Mem0, Zep and Letta give *agents* a memory layer you wire into a cloud stack.

**Mnemosyne OS is the control surface for your memory, your agents and your
models**, and it runs on your machine. You choose which model may read your
memory, and a human governs it. On LongMemEval-M holdout questions, never used
to tune the engine, it scores **77.1%** in hybrid mode: embeddings and search on your machine, answers
from a cloud model, gemini-3.8-flash ([audit it
yourself](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/tree/main/longmemeval-rerun-2026-10)).

The AI that remembers *you*, not infrastructure you plug into someone else's.

### Where the project lives

Published by **XPACEGEMS LLC**. These are its official addresses:

| | |
|---|---|
| **Product** | [mnemosyne-os.io](https://mnemosyne-os.io) |
| **Organizations** | [mnemosyne-os.com](https://mnemosyne-os.com) |
| **Documentation** | [docs.mnemosyne-os.io](https://docs.mnemosyne-os.io) |
| **Source** | this repository |
| **Packages** | the npm scope `@mnemosyne_os`: [the list](https://mnemosyne-os.io/packages) |

---

## Why call it an "OS"?

<table>
<tr>
<td width="40%" valign="top" align="center">
<a href="https://youtu.be/fRLEyUZy5aE"><img src="https://i.ytimg.com/vi/fRLEyUZy5aE/hqdefault.jpg" width="100%" alt="Mnemosyne OS orchestrates your hardware for local AI: Masterclass (EP02)" /></a>
<br/>
<a href="https://youtu.be/fRLEyUZy5aE">▶ <b>Mnemosyne OS orchestrates your hardware for local AI: Masterclass (EP02)</b></a>
</td>
<td width="60%" valign="top">

Not because it has a kernel or drivers. Because it does what an OS does:
**it manages resources on behalf of processes that shouldn't have to manage them
themselves.** Linux does that for programs (CPU, RAM, disk, network). Mnemosyne OS does
the same thing for **AI agents**, and the resources are just different:

</td>
</tr>
</table>

| An agent needs | Mnemosyne OS manages it via |
|---|---|
| **Memory** | Vaults, SQLite + vector stores, partitioned by domain, with AES-256 encryption at rest you arm |
| **Context** | Chronicles + semantic retrieval, the agent never rebuilds its past by hand |
| **Compute** | Routing across model tiers (budget/standard/premium, local/cloud) by task complexity |
| **Hardware** | Real GPU/CPU dispatch for local speech (CUDA detection, isolated sidecars) so a heavy model never blocks the app |
| **I/O** | A signed intent protocol (query / ingest / forget / focus) instead of raw reads and writes |
| **Security** | FGAC, scoped JWTs, Zero-Trust IPC validation |
| **Persistence** | Cross-session continuity, no cold start on every invocation |

This isn't a marketing stretch invented for this repo. **MemGPT** (Packer et al., UC
Berkeley, 2023, [arXiv:2310.08560](https://arxiv.org/abs/2310.08560)) proposed the same
"OS for LLMs" analogy in a peer-reviewed paper, virtual context management modeled on
OS memory hierarchies. Mnemosyne OS takes that same premise further: not a single-session
context-paging technique, but a system that runs continuously, isolates multiple agents,
and persists on the machine as a daemon, not a library you import and lose on exit.

---

## The flagship app: Mnemosyne OS Infinity Edition

The reference application of the ecosystem: a **local-first AI Operating System** that
puts a sovereign memory core under strict user control. It runs LLMs locally or in the
cloud, keeps every encrypted vault on your machine, and, for agent-to-agent sync, can
speak over a **libp2p** transport (`@mnemosyne-workspace/mnemosync-p2p`).

Unlike fragmented AI wrappers, Mnemosyne OS never exposes your knowledge vault
indiscriminately. Every agentic connection is governed by **FGAC (Fine-Grained Access
Control)** and 851 Zod-validated IPC channels, ensuring total sovereignty over what
executes, what's stored, and what syncs.

### Core Modules

| Module | Description |
|--------|-------------|
| 🧭 **Neural Map** | Your memory rendered as a living mathematical topology, nodes are memories, edges are semantic similarity between them, tuned live |
| 🧩 **MnemoHub** | A store of cartridges (mini-apps) whose catalog is signed by a sovereign wallet and verified client-side before anything renders |
| 💤 **Dream State** | A consolidation engine that replays and links memories during idle phases |
| 🗄️ **Vaults** | Memory partitioned by life domain, each with its own protection level and consent boundary |
| 🎙️ **Voice Assistant** | Local or cloud speech, streaming STT/TTS, gapless local playback |
| 💬 **Multimodal Chat** | Text, voice, and file-grounded conversation with live retrieval from your own vaults |
| 🧠 **Adaptive RAG** | Retrieval depth and ranking scale to the model you're running, laptop LLM to frontier cloud model |
| 🔑 **Sovereign Wallet & Engramm License** | A local Web3 wallet drives licensing (verified on Base), pseudonym claims, and cloud credits, no account, no password, no gas fees |
| 🎨 **Spatial Canvas** | Widgets live on a 2D canvas, not stacked tabs, position carries meaning |
| 🛩️ **Agent control room** | Your coding agents appear as cards on the canvas, through herdr. A risky command waits for your approval on a card |
| 🖐️ **Voice and gestures** | Talk to the orb, or move windows with your hands through your webcam (beta). Speech and hand tracking run locally |
| 📚 **Memory Packs** | Public knowledge fetched from its official source into your memory ([the packs](#-memory-packs-knowledge-your-ai-can-quote)) |
| 🕸️ **Synaptic P2P** | Pair your machines on your local network or across networks via Tailscale, share a vault read-only or keep one together (beta) |
| 🎭 **Avatar Studio and the orb** | A face, a voice and a personality for your assistant. The orb opens and drives your apps when you ask |
| 💬 **Conversation import** | Your ChatGPT, Claude and Gemini conversations, read one by one before they enter memory |
| 🛡️ **Sentinel** | Your avatar watches the locked screen. Unlock by code, Windows Hello or Touch ID |
| 💾 **Encrypted backups** | Automatic backups to the folder of your choice, keys included |

### Under the hood: the engines

<img src="assets/strip-engines.png" width="100%" alt="Spine engine, memory, semantically classified · Adaptive RAG, retrieval that shifts gears · Dream State, consolidation while you sleep · Voice engines, local STT and TTS, GPU or CPU · Embeddings, cloud, local ONNX or Ollama" />

Not one big "AI" black box. Several independent, purpose-built engines:

- **Embedding engine**: a priority-ordered chain of embedding providers (cloud, local
  ONNX, Ollama). Tries each in order and **fails loud rather than returning a null
  vector**, a failed embedding must never silently become an invisible memory.
- **Retrieval engine**: an in-RAM, decrypted vector cache (int8-quantized to scale),
  ANN search unioned with exact term matching before the final re-rank pass.
- **Spine engine**: classifies every memory by semantic nature (its "spine" + tags),
  from a taxonomy that lives as **data**, not hardcoded logic, so new categories don't
  require a code change.
- **Dream State**: two-speed consolidation. A fast, low-latency tier extracts facts
  during active use; a heavier tier runs at idle/night to resolve contradictions and
  link memories across sessions. Output is appended alongside raw retrieval, never
  silently replacing it. See the [benchmark results](#proven-on-longmemeval-m-not-just-a-pitch) below.
- **Adaptive RAG (the "gearbox")**: rather than injecting every retrieved candidate,
  context selection (top-k / MMR / low-discrepancy sampling) scales to both the model
  tier you're running and the thinking mode you pick.
- **Theia, the vision engine**: named for the Titaness of sight, who in the myth is
  Mnemosyne's sister. A complete image-memory engine: your images are embedded **100%
  locally** (SigLIP 2, in an isolated sidecar) into their own vector space, recalled in
  chat as thumbnails through three rank-fused channels: semantic, pixel-color palette,
  and emergent categories the engine discovers on its own, and browsed in a living
  gallery. **The human always outranks the model**: rate, pin, describe, teach, rename
  or merge its categories. Honest by construction: a cold or still-indexing engine says
  so, instead of inventing "no matches". Off by default, behind one Settings toggle.
- **Voice engines, STT and TTS, fully independent**: speech-to-text runs small models
  in-process and large models in an **isolated GPU/CPU sidecar** (a big STT model loaded
  in-process can crash the whole app); text-to-speech runs system, cloud, or local
  (offline binary or GPU voice cloning), scheduled sample-accurately for gapless
  playback. No NVIDIA GPU → automatic CPU fallback, never a hard block.
- **851 Zod-validated IPC channels** connect all of the above to the UI, auto-generated
  and checked by a drift test on every build.

> 📄 **Deep dive:** [**The Resonance Engine**, technical whitepaper](doc/RESONANCE_ENGINE_WHITEPAPER.md).
> The full architecture behind these engines: why memory should *resonate* rather than be looked
> up, how consolidation and adaptive selection work, and the LongMemEval results, kept current as the engine ships.
>
> 📚 **Full documentation**: the user guide lives at [docs.mnemosyne-os.io](https://docs.mnemosyne-os.io); concepts, architecture, governance, and design decisions live in [`doc/`](doc/).

### How memory works

<table>
<tr>
<td width="40%" valign="top" align="center">
<a href="https://youtu.be/_7sQHraxFig"><img src="https://i.ytimg.com/vi/_7sQHraxFig/hqdefault.jpg" width="100%" alt="The mechanics of vectorization and semantic search: Masterclass (EP03)" /></a>
<br/>
<a href="https://youtu.be/_7sQHraxFig">▶ <b>The mechanics of vectorization and semantic search: Masterclass (EP03)</b></a>
</td>
<td width="60%" valign="top">

A document, a conversation or a file goes into a **vault**, isolated by domain.
There it becomes a **chronicle**: its content, its semantic type and its embedding
vector. `query()` and `ask()` find it again by semantic retrieval, and the
**Dream State** replays and links chronicles while the machine is idle.

</td>
</tr>
</table>

```mermaid
flowchart LR
    A["Document · conversation · file"] --> B["Vault<br/>domain-isolated, graduated protection"]
    B --> C["Chronicle<br/>content + semantic type + embedding vector"]
    C --> D["Semantic retrieval (RAG)"]
    D --> E["query() / ask()"]
    F["Dream State<br/>cold consolidation"] -. replays & links .-> C

    style B fill:#1a1a2e,stroke:#7c3aed,color:#fff
    style F fill:#1a0e1a,stroke:#ff6b9d,color:#fff
```

### Proven on LongMemEval-M: not just a pitch

| | |
|---|---|
| **[77.1 %](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/)** (37/48) | 48 holdout questions, never used to tune the engine, full-haystack (hard) variant, **official LongMemEval judge**, September 2026 |
| **[85.4 %](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/tree/main/longmemeval-rerun-2026-10)** (41/48) | the 48 questions used to tune the engine, **strict** judge |
| Two passes | a question counts only when both passes get it right |
| Every answer | published with every raw judge reply, and a `verify.js` that recomputes each figure |

<details>
<summary><b>Protocol, the outside audit, the erratum, and how to cite</b></summary>

[LongMemEval](https://github.com/xiaowu0162/LongMemEval) is a public,
independent long-term-memory benchmark. Its **full-haystack** variant surrounds
every question's evidence with ~480 distractor sessions, the closest published
setup to a real, lived-in memory vault, and harder than the `-S` slice most
reported numbers use.

**The protocol was published before the run.** The holdout questions had never
been answered before. The run uses the hybrid mode: embeddings and search run on
the machine, and a cloud model, gemini-3.8-flash, writes the answers. It measures
the SDK and MCP door that agents use.

In September an [outside audit by Julien Gelee](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/pull/47) found a wrong verdict in our
August result. It covered the published files, ledgers and arithmetic, and did
not evaluate the product or the closed engine. The
[erratum](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/blob/main/ERRATUM.md) corrects it to 35/48 (72.9 %) under the strict judge and
37/48 (77.1 %) under the flexible one. We then ran the whole benchmark again.
July's composed 72.9 % stays archived under its DOI. The reader, the engine and
the judges changed between these runs, so the figures sit side by side and never
chain into a progression.

**Don't take any of it on faith. Audit it.** The published grader and
per-question verdicts let you re-derive every score in one command, no engine and
no network. Full methodology, root-cause analysis, and the raw run logs of both
campaigns are public too:

**🔍 [Audit it yourself: every answer and a verify.js →](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks/tree/main/longmemeval-rerun-2026-10)**
&nbsp;·&nbsp; [live results page](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/)
&nbsp;·&nbsp; [raw logs & methodology](https://github.com/Mnemosyne-OS/MnemosyneOS---benchmarks)

**Citing this work.** Both the evidence and the architecture are archived under
permanent identifiers, so they can be cited rather than merely linked:

| | |
|---|---|
| Verification kit, ledgers, grader, raw logs | [10.5281/zenodo.21727140](https://doi.org/10.5281/zenodo.21727140) |
| The Resonance Engine, technical whitepaper | [10.5281/zenodo.21728283](https://doi.org/10.5281/zenodo.21728283) |
| Author | Tony Trochet · [ORCID 0009-0009-1087-3917](https://orcid.org/0009-0009-1087-3917) |

</details>

### Interface Gallery

<div align="center">
<a href="assets/gallery/board.jpg"><img src="assets/gallery/board.jpg" width="100%" alt="The Mnemosyne OS board: settings, recorder, review queue, system map, agenda, translator and MnemoHub around the avatar" /></a>
<br/><sub><b>The board.</b> Your windows, widgets and apps around your assistant, on an endless canvas</sub>
</div>

<table>
<tr>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/neural-map-3d.jpg"><img src="assets/gallery/neural-map-3d.jpg" width="100%" alt="Neural Map in 3D, an Enneper surface of 70,000 memories" /></a>
<br/><sub><b>Neural Map.</b> Every node a memory, every edge a semantic link</sub>
</td>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/avatar-studio.jpg"><img src="assets/gallery/avatar-studio.jpg" width="100%" alt="Avatar Studio workshop: face, life, backdrop, voice, desktops, personality" /></a>
<br/><sub><b>Avatar Studio.</b> A face, a voice and a personality for your assistant</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/voice-studio.jpg"><img src="assets/gallery/voice-studio.jpg" width="100%" alt="Avatar Studio voices: voices made on this machine in English, French and Spanish" /></a>
<br/><sub><b>Voices.</b> Made and kept on your machine, in your languages</sub>
</td>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/musicloop-stems.jpg"><img src="assets/gallery/musicloop-stems.jpg" width="100%" alt="MusicLoop separating a track into vocals, drums, bass and melody" /></a>
<br/><sub><b>MusicLoop.</b> Split a track into stems and isolate a sound, locally</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/video-review.jpg"><img src="assets/gallery/video-review.jpg" width="100%" alt="Review window: a video checked frame by frame, with notes for the agent" /></a>
<br/><sub><b>Review.</b> Your agent's video, checked frame by frame. Approve or send notes back</sub>
</td>
<td width="50%" valign="top" align="center">
<a href="assets/gallery/publish-prepare.jpg"><img src="assets/gallery/publish-prepare.jpg" width="100%" alt="Prepare step: titles, description and thumbnails before publishing" /></a>
<br/><sub><b>Prepare.</b> Titles, description and thumbnail, before anything goes out</sub>
</td>
</tr>
</table>

**Memory for your images.** One Settings toggle gives your vaults an eye: drop in a folder of photos
and Mnemosyne OS remembers every image you add, indexed 100 % locally, in a gallery you can rate,
pin and teach. Then ask the chat for *"the pieces that look like a blue cup"* and your own photos answer.

---

## Two doors between your IDE and your memory

You already run an agent next to your editor. It opens every session without the history
of the project it is working in, so it reasons its way back to conclusions you reached
weeks ago, and it will do that again tomorrow. Part of that history survives: the
agent wrote it down itself. It sits in a dot-directory beside the code, usually
gitignored, read by nothing.

Mnemosyne OS opens two doors onto it, and they run in opposite directions.

**Door one, memory reads the agent.** DocWatch watches a folder you deliberately point
at, whatever its name, so `.claude/…/memory` is treated like any other source and what
your agent noted becomes retrievable next to your documents and your code. Shipped in
**v1.4.3**: before that a blanket ignore rule dropped every dot-directory, in silence.

→ **[Connect your coding agent's memory](https://docs.mnemosyne-os.io/developers/agent-memory)**

**Door two, the agent reads memory.** [`@mnemosyne_os/mcp`](https://www.npmjs.com/package/@mnemosyne_os/mcp)
is a Model Context Protocol server: one entry in your client config, and the agent can
search a vault, ask it a question in prose, and write back what it worked out.

```bash
npx -y @mnemosyne_os/mcp
```

→ **[Connect Claude to Mnemosyne OS (MCP)](https://docs.mnemosyne-os.io/connect-claude-mcp)**

Three of those tools need neither the app, nor a vault, nor a single token: they read the
transcripts your harness already writes to disk. That is what makes *"is another session
live on this branch before I commit?"* cheap enough to actually ask.

> **The mechanism is the whole claim.** We publish no measurement of what this saves in
> tokens or in minutes, so we assert none. Retrieval is not reasoning: a decision a model
> can look up is a decision it does not derive a second time, and the context it would
> have spent reconstructing where it is goes to the task instead. Watch it in your own
> sessions rather than taking a number for it.

---

## Build on Mnemosyne OS

You've seen what it is and that it works. Now build on it. Your apps, agents, and
skins talk to the private AI memory runtime through a **public Gateway contract**: a
stable, documented surface you build against, while the Cognitive Core stays sealed
and never exposed.

Two ways in:

- 🛠️ **Build on it**: copy the [cartridge boilerplate](examples/cartridge-boilerplate) for an app inside the Mnemosyne window, or scaffold a separate program and you're talking to the memory vault in minutes.
- 💾 **Run it**: install the flagship desktop app, [Infinity Edition](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest).

```bash
npm create @mnemosyne_os/app   # a Layer 2 app: a separate process, not a cartridge
```

| Package | What it does |
|---|---|
| [`@mnemosyne_os/cartridge-sdk`](https://www.npmjs.com/package/@mnemosyne_os/cartridge-sdk) | Build a cartridge: an app inside the Mnemosyne window, in a sandboxed iframe |
| [`@mnemosyne_os/sdk`](https://www.npmjs.com/package/@mnemosyne_os/sdk) | Connect a separate program (a Layer 2 app) to the local AI memory runtime (WebSocket / Electron IPC) |
| [`@mnemosyne_os/public-contracts`](https://www.npmjs.com/package/@mnemosyne_os/public-contracts) | Shared types & Zod schemas, the integration contract |
| [`@mnemosyne_os/design-sdk`](https://www.npmjs.com/package/@mnemosyne_os/design-sdk) | Build custom UI skins in pure JSON, zero TypeScript |
| [`@mnemosyne_os/create-app`](packages/create-app) | Scaffold a Layer 2 app in one command. Not a cartridge: MnemoHub refuses to link it |

Start from the [cartridge boilerplate](examples/cartridge-boilerplate) and you're
ingesting and querying the vault, under FGAC, scoped, and consent-gated, in minutes.

> **🛡️ Zero-Trust by design.** Every SDK connection authenticates with a short-lived
> JWT, listens on `127.0.0.1` only, and is bounded by the scopes your app manifest
> declares. The OS sees your requests; you never see the core.

Every app in [Apps on Mnemosyne OS](#-apps-on-mnemosyne-os) publishes its full
source under MIT: clone one to see how a real app reads and writes a vault.

> **🧩 Make your own.** Scaffold a cartridge from the [boilerplate](examples/cartridge-boilerplate),
> build it against the SDK, and publish it to MnemoHub, exactly how these were made. From `npm create`
> to a signed, installable cartridge, the whole path is yours.

---

## The open ecosystem

The open surface of Mnemosyne OS is **MIT-licensed** and free to build on:

- **Layer-2 SDK** (`/packages`) is the integration surface above: connect apps, build
  skins, scaffold projects, evaluate against the Gateway.
- **MnemoForge CLI** (`/cli`) is a separate developer tool with its own docs: see
  [`cli/README.md`](cli/README.md). To give a coding agent memory, use the
  [MCP server](packages/mcp) instead.
- **Browser Extension** ([`Mnemosyne-OS/mnemosyne-browser-extension`](https://github.com/Mnemosyne-OS/mnemosyne-browser-extension))
  is a Manifest V3 extension for Chromium browsers and Firefox. It captures web
  pages, Gemini threads and social posts into your vaults, and opens your local
  memory in the browser side panel.

---

## Why it's safe to build on

The open SDK and the sealed core are separated by a single boundary: the **Gateway**.
Apps speak a public contract; the core's internals are never shipped to, or reachable
from, third-party code.

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (React)"]
        UI["React 18 · TypeScript strict · Vite<br/>i18next, 7 languages · 30+ lazy-loaded routes"]
    end

    subgraph Bridge["contextIsolation: true · nodeIntegration: false"]
        CB["Context Bridge<br/>851 Zod-validated IPC channels"]
    end

    subgraph Main["Main Process (Electron)"]
        SVC["Services: AI · Vault · Drive · Workspace<br/>Shadow · Window · Network · FGAC · Scheduler"]
    end

    subgraph Net["Sovereign network (127.0.0.1 only)"]
        SDKWS["SDK WebSocket"]
        MCP["MCP server"]
    end

    subgraph Chain["Base L2, on-chain"]
        ENGRAMM["Engramm License"]
    end

    UI <--> CB
    CB <--> Main
    Main --> SDKWS
    Main --> MCP
    Main -. verify via Gateway .-> ENGRAMM

    style Main fill:#1a1a2e,stroke:#7c3aed,color:#fff
    style Renderer fill:#0f172a,stroke:#38bdf8,color:#fff
    style Chain fill:#1a1a0e,stroke:#f39c12,color:#fff
```

### The Engramm License

Running Mnemosyne OS is unlocked by an **Engramm**, named after the *engram*, the physical
trace a memory leaves in the brain. Fitting for a memory OS: it's your own verifiable trace of
ownership.

Rather than an account and a monthly subscription, your license lives on-chain (Base), bound to
your wallet, not to a machine, not to an email. You hold it, so you own your copy and carry it to
any device you want, and anyone can verify it. The same Engramm drives your sovereign pseudonym
and cloud credits. Holding it and checking it cost you nothing. See below.

### Auth: cold boot / warm boot

<details>
<summary><b>How the wallet signs you in</b></summary>

A local wallet is the only credential. No account, no password server-side to breach.

> **No gas fees, no crypto to manage.** The chain is plumbing, not a paywall. You never pay a
> network fee, hold a token, or approve a transaction. Ownership is recorded on Base so it stays
> publicly verifiable, but every network cost is covered for you. A wallet you never have to think about.

```mermaid
sequenceDiagram
    participant U as "You"
    participant W as "Sovereign wallet (local)"
    participant G as "Gateway"
    participant C as "Base L2 (chain)"
    participant T as "OS keystore"

    Note over U,T: Cold boot (first launch / new machine)
    U->>W: launch the app
    W->>G: signed challenge
    G->>C: verify Engramm on-chain
    C-->>G: does this wallet hold the license?
    G-->>W: signed verdict

    Note over U,T: Arming encryption at rest, separate, and up to you
    U->>W: turn on encryption at rest
    W-->>U: 24-word recovery phrase, confirm it
    U->>W: confirmed
    W->>T: seal the AES-256 key

    Note over U,T: Every launch after
    W->>T: read the sealed key
    T-->>W: key → vaults open encrypted

    Note over W,T: Once armed, physical theft = encrypted SQLite.<br/>Until armed, vaults are local but in cleartext.
```

**Security-first Electron architecture**
- `contextIsolation: true`, `nodeIntegration: false` on every window
- `sandbox: true` for web content, relaxed only for the local-AI worker threads, mitigated by context isolation + Zod-validated IPC
- Explicitly declared IPC methods via Context Bridge, validated with Zod + audit logging
- Strict Content Security Policy
- Windows builds code-signed (Certum OV, RFC-3161 timestamped); every release binary carries a [Sigstore build-provenance attestation](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/attestations) tying it to the exact CI run and commit that produced it

**Sovereignty enforced in code**
- FGAC governs exactly what an agent, or a third-party app, can read, write, or sync
- 24h TTL on access grants, auto-healing on refresh
- P2P Shadow Sync with alert system and OS notifications
- No analytics: the app does not report what you do in it

**Stack**
- **Runtime:** Electron 43, Node.js 24
- **Frontend:** React 18, TypeScript (strict mode), Vite
- **State:** Zustand with `useShallow` atomic selectors
- **AI Integration:** Claude API, Ollama (local LLMs), OpenAI-compatible endpoints
- **Testing:** Vitest + Testing Library, green CI gate
- **CI/CD:** GitHub Actions, typecheck + lint + i18n validation + tests

---

</details>

## Open-core & Licensing

Mnemosyne OS follows an **open-core model**: an open, MIT-licensed developer
ecosystem built around a proprietary core.

| Component | License | Description |
|-----------|---------|-------------|
| **Developer SDK** (`/packages/*`) | [MIT](./LICENSE) | Open, build apps, agents & skins on Mnemosyne OS |
| **MnemoForge CLI** (`/cli`) | [MIT](./cli/LICENSE) | Free to use, modify, and redistribute |
| **Mnemosyne Neural OS** (platform) | Proprietary | © 2026 XPACEGEMS LLC, All rights reserved |

The **SDK** and **MnemoForge CLI** are MIT licensed. Fork them, build on them, ship
your own apps. The root [`LICENSE`](./LICENSE) file is the plain MIT text and covers
`cli/`, `packages/`, `examples/` and `handbook/`; the desktop application is not covered
by it. The **Mnemosyne Neural OS platform**, the desktop application, Neural
Map, MnemoHub, Dream State, Vaults, and associated services, is **proprietary
software**. No part of the platform may be copied, modified, or distributed without
explicit written permission from XPACEGEMS LLC.

**End-user licensing is separate from the code license above.** *Running* Mnemosyne OS is unlocked
per user by the [Engramm](#the-engramm-license), an on-chain license bound to your wallet, not a
subscription, while the SDK and CLI you *build with* stay MIT.

**Why the core is closed.** Everything you need to *build* is open; what stays sealed is
the part that took months of intensive R&D to get right, the memory engines (Spine,
Retrieval, Dream State) behind the LongMemEval numbers above. Keeping that core
proprietary is what lets an independent lab sustain the project, fund the open ecosystem
around it, and grow a team, instead of handing a hard-won engine to anyone who would
re-skin it. The trade is deliberate: everything above the Gateway is yours to fork; the
engine that makes it worth building on stays ours.

> For licensing inquiries: [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com)

---

## Quality

<details>
<summary><b>Type checks, lint, tests</b></summary>

```
TypeScript errors     : 0   (strict mode, noUncheckedIndexedAccess)
ESLint warnings       : 0
Test suite            : Vitest + Testing Library (green CI)
CI pipeline           : ✅ Green (typecheck → lint → i18n → tests)
Languages             : 7 (EN / FR / ES / DE / PT / RU / ZH)
i18n namespaces       : 47
Electron security     : context isolation · Zod-validated IPC · CSP
```

---

</details>

## Development Philosophy

<details>
<summary><b>Three principles</b></summary>

Mnemosyne OS is built on three principles:

**1. Sovereignty**: Your data stays local. Your models run locally if you choose. No
analytics: the app does not report what you do in it. FGAC controls what the AI can and cannot access.

**2. Multi-model**: No vendor lock-in. Claude, GPT, Gemini, Groq, Mistral, DeepSeek,
and MiniMax in the cloud; Ollama or a local GGUF model fully offline; any
OpenAI-compatible endpoint on top. Switch per task, or let the app route
automatically.

**3. Agentic by design.** This is not a chat interface with file upload. A real orchestration
layer where multiple AI agents coordinate, with policy enforcement and audit trails.

---

</details>

## 🔬 Mnemosyne Labs: research, activated

<img src="assets/labs-activated.png" width="100%" alt="Mnemosyne Labs, open research program. Research, activated. Open methodology, auditable benchmarks, artifacts archived with a DOI, cite the work, audit the claims." />

The numbers above come from **published, citable research
artifacts**. Mnemosyne Labs is the research arm of the project: methodology in
the open, benchmarks anyone can audit, artifacts archived with a DOI.

| Artifact | DOI |
|---|---|
| 📄 **The Resonance Engine**: technical whitepaper v2.1: the architecture behind the engines, consolidation, adaptive selection, the hybrid lexical channel, and the LongMemEval results | [![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21728283-1682D4)](https://doi.org/10.5281/zenodo.21728283) |
| 🔍 **LongMemEval-M audit kit**: the scorer, per-question verdicts and honest methodology, packaged so you can audit the claims yourself. This DOI pins the **July** deposit (the 72.9% campaign); the [live kit](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/) also recomputes the August one | [![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21727140-1682D4)](https://doi.org/10.5281/zenodo.21727140) |

Both records are open access (CC BY 4.0), cite each other on Zenodo, and are
bound to the founder's research identity, ORCID
[0009-0009-1087-3917](https://orcid.org/0009-0009-1087-3917).

**[→ Mnemosyne Labs](https://mnemosyne-os.com/labs)** ·
**[→ How to cite this work](https://mnemosyne-os.com/research)** ·
**[→ Live audit page](https://mnemosyne-os.github.io/MnemosyneOS---benchmarks/verification-kit/)**

---

## Roadmap

### Shipped

<details>
<summary><b>Everything shipped so far</b></summary>

- [x] ✨ **Creation and the egress audit** (v2.4.5): describe an app and a model builds it; the app logs its web requests with their reason, and a [diagnostic port](egress-audit/README.md) lets you check them
- [x] 🌍 **Search across languages** (v2.4.0): ask in one language, find documents written in another
- [x] 💬 **Conversation import** (v2.3.0): ChatGPT, Claude and Gemini exports, each conversation reviewed before it is kept
- [x] 🎭 **Avatar Studio** (v2.0.0) and an orb that drives your apps (v1.9.0)
- [x] 🚀 **Infinity Edition, 36 public releases**, now at [**v3.0.0 · Remote GPU Server, Skills & High-Capacity Models**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v3.0.0-infinity)
- [x] 🖼️ **Theia, image memory and visual recall**: Mnemosyne's sister engine (named for the Titaness of sight) gives every vault an eye: your images are embedded **locally** (SigLIP 2, no cloud, no API), recall answers with thumbnails under the reply, and a living gallery shows them with categories the engine discovers on its own: categories you can rate, correct, rename or teach, because the human's word always outranks the model's guess. Off by default; one Settings toggle installs, downloads pinned weights and indexes.
- [x] 🕸️ **Synaptic P2P** (beta, since v1.5.0): two installs connect directly over libp2p, with no cloud relay. Give someone a vault to read, send mail between installs, keep one vault together, and give each of your machines a role
- [x] 📚 **Memory cartridges**: public knowledge fetched from its official source into your memory, starting with laws, medicine, science, world history, known vulnerabilities and trademarks
- [x] 🖐️ **Voice and gestures** (v1.7.0, gestures out of beta in v1.8.0): drive the canvas with your voice and your hands
- [x] 🧩 **MnemoHub**: signed cartridge marketplace, community submission pipeline, live publishing
- [x] 🪪 **Sovereign identity**: claim a public pseudonym bound to your wallet, no account, no password
- [x] 💤 **Dream State**: a consolidation engine that replays and links your memories while you're away
- [x] 🗜️ **Octave, multi-resolution memory compression**: the engine behind the compression milestone, aboard since v1.3.8: while you're away, consolidation prepares each memory at several resolutions, so the answer path can carry more memory into a small context window. Strictly extractive: every compressed line is a verbatim excerpt of the original, provable by character offsets, never a paraphrase: and compressed derivatives inherit the exact vault protection of their source. Serving them on the answer path stays off by default until the full benchmark campaign clears it.
- [x] ⚡ **MnemoForge CLI v1.4.7** on npm, [`@mnemosyne_os/forge`](https://www.npmjs.com/package/@mnemosyne_os/forge) · Soul Protocol · Canvas Rules · Chronicle System · MCP Server
- [x] 🌱 **Public beta, v1.1.0-beta.1**: where it started (personality-profile builder, semantic memory graph, first-contact onboarding)

</details>

### What's next
- [ ] 🗜️ **Context compression, on by default**: the Octave engine is already aboard (see *Shipped*). While your machine is idle, every memory is prepared at several resolutions, strictly extractive, offset-provable, never a paraphrase. What remains is serving those compressed forms on the answer path for everyone, gated behind the full measurement campaign, so a lifetime of accumulated memory stays cheap to carry into the small **context windows** of on-device models. Memory that keeps growing must stay cheap to carry, this is what keeps Mnemosyne sovereign on modest hardware.
- [ ] 📱 **Mobile companion app**: take notes and reach Mnemosyne OS running on your desktop remotely. Capture on the go, sync back into your local vault, chat with your own memory away from the machine
- [ ] 👥 Team features: memory shared across a whole team, beyond one shared vault
- [ ] 🖥️ Self-hosted sync server
- [ ] 🕸️ **Permaweb archival**: pay-once, permanent memory storage on Arweave, no subscription and no server that can disappear. [Psyche](https://psyche.mnemosyne-os.io) (souls for any AI agent) is the vehicle; bringing it into Mnemosyne OS as a cartridge is the path to making permanent archival a native option for chronicles, and eventually vault backups
- [ ] 💰 Creator economy, paid visibility for cartridges, revenue flowing back to builders

---

## About

**XPACEGEMS LLC**, Independent AI software lab  
**Headquarters:** 2932 NW 72 AVE, Miami, FL 33122, USA  
**Founder & Lead Architect:** Tony Trochet  
**Product:** [mnemosyne-os.io](https://mnemosyne-os.io): downloads, docs, build on it  
**Company:** [mnemosyne-os.com](https://mnemosyne-os.com): press, research, [Labs](https://mnemosyne-os.com/labs)  
**Documentation:** [docs.mnemosyne-os.io](https://docs.mnemosyne-os.io): every engine, step by step  
**LinkedIn:** [Tony Trochet](https://www.linkedin.com/in/tony-t-19544650/)  
**GitHub:** [@yaka0007](https://github.com/yaka0007)

> Built through **Neural Coding**, human-architected, with Claude (Anthropic), Antigravity (Google DeepMind), and Cursor directed as instruments.

---

## 📰 What's new

The latest articles on the product site, also in [French](https://mnemosyne-os.io/fr/blog) and [Spanish](https://mnemosyne-os.io/es/blog):

| Date | Article |
|---|---|
| Nov 19, 2026 | **[LFM3 and NPUs: what we measured on a real laptop](https://mnemosyne-os.io/blog/lfm3-npu-real-laptop/)**: the default local model on the AMD and Intel NPUs, the Arc, the RTX and the CPU of one laptop. |
| Nov 12, 2026 | **[LFM3 against Qwen: why it is our default local model](https://mnemosyne-os.io/blog/lfm3-vs-qwen-local-model/)**: Liquid's numbers, what others say, and our own tests. |
| Sep 13, 2026 | **[AI memory compared: mem0, Zep, Letta, Cognee, Supermemory, us](https://mnemosyne-os.io/blog/agent-memory-tools-compared/)**: where each published memory score comes from: the benchmark, its variant, the questions, the judge. |
| Sep 12, 2026 | **[Your memory re-reads itself while you are away](https://mnemosyne-os.io/blog/your-memory-re-reads-itself/)**: while the machine is idle, your memory writes the totals no single note holds. |
| Aug 18, 2026 | **[A multiplier cannot rescue a zero](https://mnemosyne-os.io/blog/a-multiplier-cannot-rescue-a-zero/)**: dense embeddings can't hear a rare proper noun; a second, local ranking fused by rank can. |
| Aug 10, 2026 | **[Present is not the same as loadable](https://mnemosyne-os.io/blog/a-release-that-could-not-load-a-model/)**: a package can be there, at the right version, and still be unreachable. |
| Aug 4, 2026 | **[We gave personality control of memory. It cost 31 points.](https://mnemosyne-os.io/blog/personality-lens-31-points/)**: the ablation, and why personality shipped as a costume. |
| Jul 21, 2026 | **[The memory my brain kept asking for](https://mnemosyne-os.io/blog/la-memoire-que-mon-cerveau-reclamait/)**: why this OS exists. |
| Jul 16, 2026 | **[72.9%, and the three questions we miss](https://mnemosyne-os.io/blog/full-haystack-72-9/)**: LongMemEval on the full-haystack variant: the number, the protocol, the misses we own. |

**[→ All posts](https://mnemosyne-os.io/blog)** · [RSS](https://mnemosyne-os.io/rss.xml)

<details>
<summary><b>Every release, one line each</b></summary>

A new build ships most weeks. Windows builds are **code-signed** (Certum OV, RFC-3161 timestamped) and auto-update once installed. From 2.2.1, Mac builds are **signed with an Apple Developer ID and notarized**.

| Date | Release | In one line |
|------|---------|-------------|
| **Jan 1, 2027** | [**v3.0.0 · Remote GPU Server, Skills & High-Capacity Models**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v3.0.0-infinity) | **Remote GPU server** over LAN or Tailscale with role-based discovery (text, image, video) and OpenAI-compatible access for VS Code, Cline and external agents. **28 reusable skills** in all 7 languages. **High-RAM and 30B-class local model optimization** (tested up to 30B on an RTX 5060 Ti). **Free local cartridge editing** in MnemoHub, local 3D/vector/voice creation, and packaged worker and background-removal fixes. Windows, macOS and Linux. |
| **Dec 16, 2026** | [**v2.5.0 · The Interface Is Yours**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.5.0-infinity) | **Open interface (AGPL-3.0)**: control the whole dashboard, add your own widgets in `apps/infinity-edition/src/renderer/`, and load your local build inside the installed app (**Settings › Developers › Personal interface**), plus a [browser UI preview](https://huggingface.co/spaces/Mnemosyne-OS/mnemosyne-os-preview). **One-click internet cut & diagnostic port**: disconnect from the internet in the title bar and inspect every outgoing request on screen, with an [audit kit](egress-audit/AGENT-AUDIT.md) for your agent. **Creation (beta)**, **My Day (beta)**, LFM3 Omni 2B & WePocketModel 2B, Neural Map far view, and maximum-protection vault read prompts. Windows, macOS and Linux. |
| **Nov 27, 2026** | [**v2.4.0 · Every Language**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.4.0-infinity) | **Search in all your languages**: ask in English, find a French or Spanish document. A **search engine written in Rust** for large vaults. Whisper models ranked for your graphics card. Local models on **llama.cpp v1.1.0**, and they start on a full card. **Piper voices speak on macOS.** Windows, macOS and Linux. |
| **Nov 20, 2026** | [**v2.3.0 · Your Conversations**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.3.0-infinity) | **Import your ChatGPT, Claude and Gemini conversations** from their export file, each one kept in its own vault. A menu that reacts under the pointer, three new icon packs, a **command palette** in the title bar. Choose the stable or the beta update channel. On macOS, Piper voices do not work yet: a fix is coming. Windows, macOS and Linux. |
| **Nov 14, 2026** | [**v2.2.1 · Stronger Backups**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.2.1-infinity) | **Automatic, encrypted backup** to the folder of your choice, keys included. **Screen captures for your coding assistant** (Ctrl+Shift+Alt+S). Install a voice model from Hugging Face with « Use this model ». **The Mac app is signed and notarized by Apple**: Keychain access is asked once, then no more at updates. Windows, macOS and Linux. |
| **Nov 9, 2026** | [**v2.2.0 · The Sentinel**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.2.0-infinity) | **Sentinel gets a face**: your avatar watches the locked screen on every display, unlock by code, Windows Hello or Touch ID. **Settings › Harness** shows what your AI receives on each turn. Git repos are sorted into docs, code and history vaults before they are read. Compatible with **graphify** (a Code graph window). Hermes Agent 0.23 with the Mnemosyne OS plugin. In test: a local decision model checks the orb's voice commands. |
| **Nov 5, 2026** | [**v2.1.0 · The Local Model**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.1.0-infinity) | **LFM3** from Liquid AI is the new default local model: 1.1 GB, it runs without a graphics card. A **review widget** your coding agent drives over MCP. The **Notion connector** imports a whole workspace into a vault. Translations reviewed in German, Russian, Chinese and Portuguese. Onboarding saves the « 100 % local » and credits choice. |
| **Oct 31, 2026** | [**v2.0.0 · The Avatar**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v2.0.0-infinity) | **The Avatar Studio**: a face, a voice and a personality on every desktop. **New onboarding** (run it again from What's new; your settings are kept). XTTS is replaced by Qwen3-TTS on the GPU, free. Wake word and voice-first mode. Agenda and To-do redone. Lab 3D, MnemoBudget and MnemoSign. Up to 3 desktops without a license. Many features are still experimental. |
| **Oct 17, 2026** | [**v1.9.0 · The Orb**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.9.0-infinity) | The orb becomes your assistant. **She drives your apps**: say "tidy my desktop" and she plans the steps and runs them, on the board, on an empty desktop or pinned above all your applications. She now also understands German, Portuguese, Russian and Chinese. Your day comes to the board: the morning briefing and the evening journal read aloud, Google Calendar and your mail, meetings prepared on a card, and Sentinel, an alarm for your desk while you are away. **Your coding agents drive Mnemosyne OS** from Claude Code, Cursor, Codex or any IDE connected to the MCP server, and every call is written to a journal on your machine. Also new: IDE Timeline, YouTube in an app (beta) and memory on an NVIDIA card (beta). Many features are still experimental. |
| **Oct 8, 2026** | [**v1.8.0 · The Library**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.8.0-infinity) | The knowledge memories open. **Knowledge apps in the MnemoHub** download public knowledge into vaults of their own: laws, history, health, science and languages. You ask the chat, and it answers from them. Hand gestures are out of beta. Every app in the Hub has its own page, with photos, reviews and its version, and a Dev section plugs Claude Code, Codex, Antigravity or Cursor into your memory. Ask the chat about a period, and MnemoClio opens on that year. Also new: apps on a desktop of their own, starter questions in an empty chat, the weather from the orb, and spending split by route in the wallet. |
| **Oct 2, 2026** | [**v1.7.0 · The Hands**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.7.0-infinity) | You can now drive your board with your hands, through your webcam (beta). Pinch a window’s corner to move it, spread your fingers for full screen, or hold a fist to close it. A second pass can check a chat answer against its sources. Your coding agents appear as cards on your board, through herdr. Also new: web search through Hermes, formulas in the chat and layers in the image studio. And an arcade on the neural map, data widgets (beta) and larger local models. |
| **Sep 23, 2026** | [**v1.6.0 · The Assistant**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.6.0-infinity) | Mnemosyne OS can now run an assistant that works for you. **Hermes Agent installs in one click** (beta) through the MnemoHermes cartridge, reads your memory, and answers you on Telegram, by voice if you like. Before a risky command, it asks you on a card on your board, and you answer once, for the session, or always. Voice notes are transcribed on your machine. Say "Hermes, …" to the orb and it hands the request over. Exact-word search now reads seven languages, and a file name in your question finds that file. Also new: OpenRouter as a provider, Tailscale in the P2P screen to reach a peer on another network, and every call listed in the wallet. |
| **Sep 19, 2026** | [**v1.5.1 · The Key Found Again**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.5.1-infinity) | A fix for Mac. Changing network renamed the machine, and the sovereign wallet closed with your credits inside it. The app now finds the key again at startup and reseals it, and the offline licence holds through the same rename. |
| **Sep 18, 2026** | [**v1.5.0 · The Synapse**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.5.0-infinity) | Two installs can now connect. **Synaptic P2P** (beta) gives someone a vault to read, sends courier mail and shares one vault that several people write. You can tell the app what to do, spoken to the orb or typed in the chat: "open my agenda", "full screen", on any window, in your language, plus the phrases you teach it in Settings › Commands. The recorder transcribes with timestamps and recognises your enrolled voice. Also new: a memory health panel, an ask line on a blank desktop, external shortcuts pinned on the board, agent cards in the cockpit, the chat acting on your agenda and backlog, and MCP 2.0 with a one-click install for Claude Desktop. More than 500 commits since 1.4.5, more than 200 of them fixes. |
| **Sep 8, 2026** | [**v1.4.5 · The Locked Door**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.5-infinity) | A repair release that grew a beta. The headline is a lock: **only a cartridge you linked yourself in developer mode can start a script on your machine**: a Hub cartridge could declare a development address and run its script the moment its window opened, so every install on 1.4.4 or earlier should take this one. Behind it, a zone-by-zone pass of 650 commits and 285 fixes: **the chat answers in under a second instead of freezing for a minute**, it searches by exact words again (the lexical channel had only ever served the SDK, not the chat), the Dream State dreams a whole topic instead of its first forty pieces, a watched-folder rule applies to that folder alone, and every number nobody measured reads *unknown* instead of 0. New: **drive the board with your hands** (Settings › Gestures, beta, pinch to grab, two hands to zoom, swipe), a **conversation recorder** that keeps you and the other side on two tracks with no speaker model, a **portable cartridge** that carries a memory to another machine on a drive, **« Ask »** in the capture browser to question your memory about the page you are on, **eight new MCP tools** so an agent can read, change and remove your To-do and Agenda even with the app closed, words-only vaults for code, a neural map with one settings drawer and a brain figure, and an AFFiNE import. |
| **Sep 3, 2026** | [**v1.4.4 · The Whole Document**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.4-infinity) | For anyone who drops real documents into a vault: **a long document now enters memory whole**. It was cut at 18 000 characters, so a 300-page book was remembered as its first six pages. A file refused outright said nothing at all, and two 150-page courses had been turned away in complete silence; a refusal now names the file, its size and the rule it broke. PDF, Word and Excel go from 5 MB to 50 MB. For a company: point Mnemosyne at **your own OpenAI-compatible model server** on your own network, and the route is yours end to end. The chat reads **several vaults at once**, follows the vault you picked in the panel, or lets the model choose per question. **Ask Mnemosyne about Mnemosyne**: a manual ships inside the app in French, English and Spanish, and says plainly when it has no page on your subject. The **capture browser** is rebuilt for the web: every image of a page in one click, or the page as text, as a PDF, as a screenshot, all reviewed before any of it becomes memory. Plus a problem report from any window that shows you what gets sent before you send it, images pasted inside a `.docx` kept and indexed, and a boot that stopped rebuilding the neural map eleven times per launch. |
| **Aug 31, 2026** | [**v1.4.3 · What Your Agent Knows**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.3-infinity) | For anyone who codes with an AI agent open beside them: **your agent's memory can finally enter a vault**. Every agent keeps what it learned under a dot-directory (`.claude`, `.cursor`, `.aider`, `.continue`), and a blanket ignore rule dropped all of them whole, in silence: the source read enabled, the panel showed a green dot, the log said the watch had attached, and not one file was ever ingested. A folder you deliberately point at is now watched, whatever its name. Searching **through the MCP** also gains the exact-word channel the app's own retrieval already had. Plus the work that piled up behind the 1.4.2 cut: **desktops on the canvas** (a desktop is a world, with its own windows, camera and decor), a **to-do rework** with lists of your own, an archive that is not a delete, drag to reorder, and tasks that leave the list to sit on the canvas and ring; notes that **open in a window of their own**; vaults readable from across the board; and a vault's weight that says who answers without ever stopping it from recording. |
| **Aug 29, 2026** | [**v1.4.2 · The Clean Cut**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.2-infinity) | Cut a subject out of any image **on your own machine**: right-click it on the canvas, and put the background back in one click, the original file is never touched. Two permissively-licensed models, the choice yours in Settings. Image memory can now use an **NVIDIA GPU**, and nothing is marked upgraded without proof it booted on one. A new room for making pictures: several plans open at once, your own images as a **brand kit** a generation must honour, and a prompt Mnemosyne writes out of your own memory. **Oikos** reads the devices in your house and keeps a still of them where your memory can find it a year later, one approved device at a time, addresses you declare, polling that stops the moment you withdraw consent. And the canvas travels: opening a window flies to it, with a way back from every trip. |
| **Aug 26, 2026** | [**v1.4.1 · The Closed Pipe**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.1-infinity) | Linux fix: launching the AppImage from a terminal that was later closed broke standard output, and every log line then raised a fatal error dialog, one per line. The log bus now detects the closed pipe and keeps the ring buffer and the daily file, which is the path packaged builds actually use. Also, a scanned book is read whole: OCR reads a document in page windows instead of stopping at 60 pages, and says which page it is on. |
| **Aug 25, 2026** | [**v1.4.0 · The Infinite Vision**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.4.0-infinity) | Mnemosyne learns to **see**: Theia, a fully local image-memory engine (SigLIP 2, on-device), makes your photos recallable in chat, ask for *"the pieces that look like a blue cup"* and the thumbnails answer, with a living gallery (day timeline, stars, pins, and categories the engine discovers and **you** can correct or teach). The workspace unlocks into an **infinite canvas** you pan, zoom and decorate with clocks, weather and stickers; paste or drop an image anywhere and a vault picker turns it into memory; a sandboxed **capture browser** (beta) brings the web in, one human gesture per capture, never automatic. Plus: local models fixed on fresh installs, gapless local read-aloud, and a notes rework with a constellation view and five-colour highlights. |
| **Aug 18, 2026** | [**v1.3.8 · The Second Channel**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.8-infinity) | Retrieval gains a second, fully local channel: your vault is now also ranked by **exact words** (BM25 over a persistent index built inside the vault) and fused with the semantic ranking by rank, a proper noun, an identifier or a number now finds its session. Measured on LongMemEval full-haystack, strict judge: **29 → 37 of 48**, reproduced twice, confirmed on held-out questions with zero regressions. Plus per-app isolation proven on every retrieval channel, and an installer with a proper trilingual EULA that launches the app when it's done. Also aboard: **Octave**, a multi-resolution memory-compression engine, strictly extractive, off by default on the answer path until measured. |
| **Aug 10, 2026** | [**v1.3.7 · The Kept Promise**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.7-infinity) | The whole loop runs on your machine, model, memory and retrieval, with no key and no account. A refreshed local catalogue with **262k-token context windows** (the entry-level model shipped with 4k), your own `.gguf` files welcome, bring-your-own-key providers that hand you *their* real model list, a local journal of what every call costs at **your** prices, and vault protection the routing now honours end to end. |
| **Aug 3, 2026** | [**v1.3.6 · The Persona**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.6-infinity) | The OS takes your shape: four new shell languages (Deutsch, Português, Русский, 中文), abstract voice-orb skins with a full-screen mode, a user-chosen accent that cartridges inherit live, a sixteen-archetype cognitive lens that styles the voice without ever touching retrieval, and web search rebuilt. |
| **Jul 29, 2026** | [**v1.3.5 · The Sealed Vault**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.5-infinity) | Opt-in **AES-256 encryption at rest** with a 24-word recovery phrase, backups decided by an allow-list of what is genuinely yours, and ~10 GB of machine-bound toolchain moved out of the data folder. |
| **Jul 22, 2026** | [v1.3.4](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.4-infinity) | The first **code-signed** Windows build, no more "unknown publisher". |
| **Jul 20, 2026** | [**v1.3.3 · The Sovereign Ledger**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.3-infinity) | The credit economy: in-app credit and license flow, a creator cockpit for cartridge builders, sovereign pseudonyms backed by a real install counter. |
| **Jul 19, 2026** | [**v1.3.0 · The Memory Covenant**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.3.0-infinity) | The sealed core, app-sandbox vaults with human-gated permanence, and memory-purge governance. |
| **Jul 7, 2026** | [**v1.2.0 · The Reading Engine**](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/tag/v1.2.0-infinity) | A PDF library that reads to you, deferred local OCR, voice reading, and the spine memory engine underneath. |

**[→ All releases](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)**

</details>

---

<div align="center">

*Memory decides who an agent stays between sessions, not whatever model happens to be running.*

<br/>

[![last commit (dev)](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FMnemosyne-OS%2FMnemosyne-Neural-OS%2Fbadges%2Flast-commit.json)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)
[![commits (dev)](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FMnemosyne-OS%2FMnemosyne-Neural-OS%2Fbadges%2Fcommit-activity.json)](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)

</div>
