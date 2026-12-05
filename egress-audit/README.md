# Diagnostic port: verifying the network traffic of Mnemosyne OS

Mnemosyne OS is open core. The SDK, the MCP server and the npm packages are
published. The core of the desktop app is not. The diagnostic port lets a
user or an auditor verify what the app sends over the network without access
to that code. Its name refers to the OBD port of a vehicle, which exposes the
state of the engine to an external reader.

The diagnostic port is available from version 2.4.5, released on
5 December 2026.

## Design

A log written by an application cannot serve as proof on its own. The
application controls its content, and could behave differently while it is
being observed. The diagnostic port therefore relies on three components. The
third one is independent of the application.

1. **The declaration.** [`egress-declaration.md`](egress-declaration.md)
   lists every host the application may contact. For each reason, it states
   the hosts, the trigger, the data sent, and the setting that disables it.
   The file is generated from the source code. A test fails when a web request
   in the code has no declared reason. This test covers web requests only. The
   channels listed under
   [Current limits of the journal](#current-limits-of-the-journal) are outside
   its scope.
2. **The journal.** The application records one line per outgoing request in
   `egress.jsonl`, in its data folder. Recording is permanent and cannot be
   switched off, so the application cannot detect when it is being audited.
   Each line contains the time, the host, the shape of the path, the parameter
   names, the sizes, the status and the declared reason. Request bodies,
   headers and keys are not recorded. Names and keys that appear in a path are
   masked.
3. **An independent capture.** A tool chosen by the auditor observes the
   network. Its results are then compared with the journal and the
   declaration. Two cases indicate a discrepancy: a host in the capture with no
   matching journal line, and a journal line with no declared reason.

## Usage

### Audit by an AI agent

Provide this folder to a coding agent with the following instruction:

> Read egress-audit/AGENT-AUDIT.md and audit what Mnemosyne OS sends from
> this machine.

[`AGENT-AUDIT.md`](AGENT-AUDIT.md) is the procedure written for the agent. It
requires the agent to ask before any step that needs administrator rights, to
leave the Windows configuration unchanged, to keep captures on the machine,
and to delete them once the report is written.

### Access to the journal over MCP

The diagnostic port is opened in the application, under Settings ›
Governance › Diagnostic port. It is closed by default and only the user can
open it. A badge remains visible in the title bar while it is open. The agent
then reads the journal through three read-only tools of the
[MCP server](../packages/mcp), version 2.7.0 or later:

| Tool | Returns |
|---|---|
| `mnemosyne_egress_journal` | the journal lines over a time window |
| `mnemosyne_egress_expected` | the declaration |
| `mnemosyne_egress_unexpected` | the hosts that no declared reason explains |

The port is closed by default for a specific reason. An agent running on a
cloud model transmits what it reads to that model's provider, and the journal
would be transmitted with it.

The journal remains a statement made by the application. The independent
capture is what verifies it.

### Manual capture

The capture scripts require Windows 10 or 11 and PowerShell 7. Each level
provides more detail than the previous one, and requires more of the machine.

| Level | Observed data | Script | Administrator rights |
|---|---|---|---|
| 1 | each connection of the app and of the processes it starts | `capture-tcp.ps1` | no |
| 2 | every packet, with DNS names and TLS server names | `pktmon-run.ps1`, then `pcap_egress.py` | yes |
| 3 | the shape of each request: method, host, path, field names | `mitm_names_only.py` with mitmproxy, `launch-app-via-mitm.ps1` | no |

Level 3 records names only, never values. Licence tokens, keys and prompts are
excluded from its output. The commands and the blind spots of each level are
documented in [`AGENT-AUDIT.md`](AGENT-AUDIT.md#the-three-levels).

A further test requires no tool from this kit: block at the firewall every
host absent from the declaration, then use the application. If the features
used keep working, the declaration covers them. This test has not yet been
carried out by the project.

## Measurement

On 4 December 2026, the journal was compared with mitmproxy on one Windows
machine, using a development build, over about six minutes covering start-up
and idle time. mitmproxy recorded 12 requests. The journal contained 12 lines
with the same method, host and path, each with a declared reason.

One connection bypassed the proxy: mail over IMAP, a channel the journal does
not yet record. This measurement covers a single machine and a short session.
It does not replace an audit on the user's own machine.

## Current limits of the journal

The following traffic leaves the machine without a journal line. It appears
in an independent capture.

- The update check and the download of a new version.
- Mail over IMAP and SMTP, FTP, and other raw connections.
- The Python helper processes, `git`, `docker`, `pip`, voice downloads and the
  first download of the dictation model.
- Peer-to-peer connections between the user's devices.
- Content loaded by the built-in browser engine: app windows, pages and their
  resources.
- DNS lookups.

## Scope of the verification

- The verification covers the period observed. A call made rarely, on a
  given date or in a given country, may not appear in a capture.
- It does not cover what the application does with data on the machine.
- It shows the data sent to a provider chosen by the user, such as Google or
  OpenAI. It does not cover what that provider does with the data.
- It does not establish that the installer matches the source code. To
  compare a download with the build produced by the project's CI, see
  [Verify what you download](../README.md#-verify-what-you-download).

## Reporting

A suspected leak must be reported privately. A leak means a secret, personal
data or memory content sent to a host that the declaration does not list.
Use [a private report on GitHub](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/security/advisories/new)
or write to [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com), as set out
in the [security policy](../SECURITY.md).

Other findings go in
[an issue](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/issues/new)
whose title starts with `[egress-audit]`. [`AGENT-AUDIT.md`](AGENT-AUDIT.md#how-to-report)
lists the expected content. A report that finds no discrepancy is also useful:
it confirms the declaration on another machine.
