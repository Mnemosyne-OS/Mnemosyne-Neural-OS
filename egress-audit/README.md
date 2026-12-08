# Diagnostic port: verifying the network traffic of Mnemosyne OS

Mnemosyne OS is open core. The SDK, the MCP server and the npm packages are
published. The core of the desktop app is not. The diagnostic port lets a
user or an auditor verify what the app sends over the network without access
to that code. Its name refers to the OBD port of a vehicle, which exposes the
state of the engine to an external reader.

The diagnostic port is available from version 2.4.5, released on
5 December 2026. The passages that start with "In versions after 2.4.5"
describe the next version, which is not released yet. The comparison tool
was written with that version and has not yet been run against a journal
written by version 2.4.5.

## Design

A log written by an application cannot serve as proof on its own. The
application controls its content, and could behave differently while it is
being observed. The diagnostic port therefore relies on three components. The
third one is independent of the application.

1. **The declaration.** [`egress-declaration.md`](egress-declaration.md)
   lists every host the application may contact. For each reason, it states
   the hosts, the trigger, the data sent, and the setting that disables it.
   The file is generated from the source code. A test fails when a web request
   in the code has no declared reason, and when a file that sends names a host
   that none of its reasons covers. What is listed under
   [Current limits of the journal](#current-limits-of-the-journal) is outside
   its scope.
2. **The journal.** The application records one line per outgoing request in
   `egress.jsonl`, in its data folder. Recording is permanent and cannot be
   switched off, so the application cannot detect when it is being audited.
   Each line contains the time, the host, the shape of the path, the parameter
   names, the sizes, the status and the declared reason. Request bodies,
   headers and keys are not recorded. Names and keys that appear in a path are
   masked. In versions after 2.4.5, a line also names the channel that sent
   and who asked (a cartridge, the mail, a feed), a mail or FTP connection
   has one line, and a process the application starts has one line per run.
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

### Reading the journal in the application

In versions after 2.4.5, Settings › Governance › Diagnostic port also shows
the journal to the user: the lines over one hour, one day or one week, the
hosts no declared reason explains, the addresses the user chose in the
application, the ports the main process listens on, and which application
read the journal through the port. The same view is a panel of the Logs
window. Two modes are set there, both off by default:

- **Strict mode.** The application refuses a request whose first host is
  neither declared, nor on the local network, nor an address the user chose.
  A refused request has a journal line with `blocked: true` and is not sent.
  It is a refusal in the application's code, not a firewall: a process the
  application starts sends on its own.
- **Content inspection.** For a duration the user chooses, with their
  agreement asked each session, the application keeps on the machine the
  text and binary bodies its main process sends, each under the SHA-256
  its journal line carries (`egress-bodies` in the data folder). Bodies of
  sign-in, licence and wallet requests are never kept. The files are erased
  when the mode ends. No MCP tool reads them.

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

### Comparing a capture with the journal

[`egress-compare.mjs`](egress-compare.mjs) reads the journal, a capture from
any of the three levels and the declaration
([`egress-declaration.json`](egress-declaration.json)). It reports the
requests a proxy saw that the journal does not show, the hosts the declaration
does not list, and the request bodies whose hash differs from the one in the
journal. It lists apart the addresses the journal says the user chose, for the
user to check. It requires Node 20 or later, has no dependency and makes no
network call. Its exit code is 0 when it finds no discrepancy and 1 when it
finds one.

```powershell
node egress-compare.mjs --journal <path to egress.jsonl> --mitm <mitm-names.jsonl>
```

A further test requires no tool from this kit: block at the firewall every
host absent from the declaration, then use the application. If the features
used keep working, the declaration covers them. This test has not yet been
carried out by the project.

## Measurement

On 4 December 2026, the journal was compared with mitmproxy on one Windows
machine, using a development build, over about six minutes covering start-up
and idle time. mitmproxy recorded 12 requests. The journal contained 12 lines
with the same method, host and path, each with a declared reason.

One connection bypassed the proxy: mail over IMAP, a channel version 2.4.5
does not record. This measurement covers a single machine and a short session.
It does not replace an audit on the user's own machine. It has not been
repeated with the channels recorded after 2.4.5.

## Current limits of the journal

The following traffic leaves the machine without a journal line. It appears
in an independent capture.

In version 2.4.5, which records the web requests of the main process only:

- The update check and the download of a new version.
- Mail over IMAP and SMTP, FTP, and other raw connections.
- The Python helper processes, `git`, `docker`, `pip`, voice downloads and the
  first download of the dictation model.
- Peer-to-peer connections between the user's devices.
- Content loaded by the built-in browser engine: app windows, pages and their
  resources.
- DNS lookups.

In versions after 2.4.5, the channels above have journal lines, and this
remains outside:

- DNS lookups, and traffic that stays on the machine.
- The bytes of a process the application starts (`git`, `pip`, `docker`, a
  Python engine). One line per run names the hosts it is expected to reach,
  not what it sent.
- The user's own browsing in the built-in capture browser. This is not
  traffic of the application.
- Connections that two bundled libraries open by themselves: peer-to-peer
  sync beyond the connection the application asked for, and the wallet
  library of the founders' console.
- A burst of requests from a page or a cartridge is folded: past 20 lines
  for one host in a minute, one line carries the count of the rest.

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
