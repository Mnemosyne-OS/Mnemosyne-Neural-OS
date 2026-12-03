# Security policy

This page says how to report a vulnerability in Mnemosyne OS, what happens
after you do, and what protections are in place on this repository. Each
claim below names the place where you can check it: the Security tab, a file
in this repository, or a command you can run.

## Reporting a vulnerability

Report privately. A public issue tells everyone how to exploit the problem
before anyone can fix it.

- **Preferred:** [open a private report on GitHub](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/security/advisories/new).
  It goes only to the maintainers, and the thread stays private until a fix
  is out.
- **Email:** [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com).
- **Machine-readable contact:** [mnemosyne-os.io/.well-known/security.txt](https://mnemosyne-os.io/.well-known/security.txt)
  (RFC 9116).

What helps us act fast:

- The part affected: desktop app, an `@mnemosyne_os/*` package, the
  MnemoForge CLI, the MCP server, a website.
- The version you tested. Settings › About in the app, `npm view` for a
  package.
- Steps to reproduce, and what an attacker gains.
- A fix, if you have one.

### What happens next

| Step | When |
|---|---|
| We acknowledge your report | within 48 hours |
| We tell you whether we can reproduce it | within 7 days |
| Fix for a critical issue | target 7 days |
| Fix for a high issue | target 14 days |
| Fix for a medium issue | target 30 days |
| Fix for a low issue | next release |

You are credited in the release notes unless you ask not to be.

### Safe harbour

If you research and report in good faith, XPACEGEMS LLC will not take legal
action against you and will not report you to law enforcement. Good faith
means:

- You report the finding privately and give us the time above to fix it
  before saying anything in public.
- You stop at proof. You do not read, copy or change other people's data,
  you do not degrade the service for others, and you delete anything you
  had to touch once the report is filed.
- You use only accounts, machines and vaults that are yours.
- You do not ask for money to disclose the finding.

If a third party takes action against you for research done under these
terms, we will say so in writing.

## Scope

In scope:

- The Mnemosyne OS desktop app (Windows, macOS, Linux) and its updater.
- The packages published under `@mnemosyne_os` on npm, including the MCP
  server and the SDK.
- The MnemoForge CLI in this repository.
- mnemosyne-os.io, mnemosyne-os.com and docs.mnemosyne-os.io.
- The license and credit gate the app talks to.

Out of scope: a vulnerability in a third-party model provider you reach
through the app (Google, OpenAI, Anthropic and others). Also out of scope: a
finding that needs a machine already compromised by something else.

## Supported versions

The desktop app updates itself. Only the latest release listed on the
[releases page](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases)
receives fixes; a report against an older version is first checked on the
current one. For the npm packages, the latest published version of each is
supported.

## What is in place

All of this is visible on the
[Security tab](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/security)
of this repository.

- **CodeQL** scans every push to `main`, and weekly. Open alerts are listed
  under Code scanning, with the date of the last scan.
- **Dependabot** watches the dependency manifests and opens a pull request
  when a dependency has a known vulnerability.
- **Secret scanning** runs on every push, and push protection blocks a push
  that contains a recognised secret.
- **Private vulnerability reporting** is enabled, which is what makes the
  first link on this page work for anyone.

Two facts about the product itself, for people evaluating it:

- Vault contents live on your machine, in files and SQLite databases under
  your own user directory. Mnemosyne OS runs no server that holds them.
- Cloud API keys you enter are encrypted at rest with Electron's
  `safeStorage`, in a file only your user can read. That means DPAPI on
  Windows, Keychain on macOS, the desktop keyring on Linux. A Linux desktop
  with no keyring gets a fixed key instead, and the app reports that state.

## How a release reaches you

A person signs off every step that ships code to you. A schedule or a bot
can open a pull request. It cannot publish.

### npm packages

- A maintainer publishes each `@mnemosyne_os/*` package by hand, from their
  own machine, logged in to npm.
- npm asks for the account's second factor on every publish. The maintainer
  confirms it in a browser, with a hardware security key unlocked by their
  fingerprint. A script cannot pass that step.
- No workflow holds an npm token. You can check `.github/workflows/`: no
  step runs `npm publish` or `pnpm publish`.
- One consequence: our packages carry no npm provenance statement. npm only
  issues one for a package published from CI. We chose the human step.

### Desktop installers

- The installers arrive on this repository as a draft release.
- A maintainer reviews the notes and the files, then clicks Publish.
- That click starts `.github/workflows/attest-release.yml`. It records a
  build provenance attestation for each installer. To check a file you
  downloaded, run:

  ```bash
  gh attestation verify <file> -R Mnemosyne-OS/Mnemosyne-Neural-OS
  ```

- The Windows installer is signed on the release machine. The private key
  of the certificate stays in Certum's cloud HSM. Each signing session
  opens with a one-time code from the maintainer's phone.

### Dependencies

- `pnpm-lock.yaml` pins every dependency of the workspace. CI installs with
  `--frozen-lockfile`, so a build uses exactly the versions in the lockfile.
- Dependabot opens pull requests once a month, and when a dependency has a
  known vulnerability. Its settings are in `.github/dependabot.yml`. A
  maintainer takes major versions by hand.
- A maintainer reviews and merges each Dependabot pull request. Auto-merge
  is disabled on this repository.
- Every action in `.github/workflows/` is pinned to a commit SHA.
  Dependabot proposes the new pins.

## What is not in place yet

No third-party penetration test has been done on the app. No dynamic
scanning runs against the websites. When either happens, this page will say
so and link the result.

We do run internal security reviews of the app and of the licence gate. We
run them to prepare for an independent audit: we find and fix what we can
first, so the outside testers spend their time on what we missed. The scope
of that audit is already written. [SECURITY-TESTING.md](SECURITY-TESTING.md)
lists what the reviews cover, how we run them and what we publish afterwards.

## Bugs that are not security issues

A crash, a wrong answer, a window that will not open: those are ordinary
bugs, and they go in the open.

- **From inside the app:** every window has a bug button in its title bar.
  It fills in the version, the OS and the machine details, shows you exactly
  what will be sent, and sends nothing until you confirm.
- **On GitHub:** [open a bug report](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/issues/new/choose).
  The form asks for the part affected, the version and the steps.
- **Not sure it is a bug?** Ask in
  [Discussions](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/discussions).

If you are not certain whether something is a security issue, report it
privately. Moving a private report to a public issue costs nothing; the
other direction cannot be undone.

---

XPACEGEMS LLC, Miami, FL 33122, USA. This policy covers the Mnemosyne OS
desktop app, the `@mnemosyne_os` packages and the MnemoForge CLI.
Last updated: December 3, 2026.
