# The diagnostic port: check what Mnemosyne OS sends from your machine

A mechanic plugs a reader into the OBD port of a car. The reader shows the
state of the engine, and nobody opens the engine. Mnemosyne OS has the same
kind of port for its network traffic. The core of the app is closed, so you
cannot read its code. You can still check what it sends over the network.

The port shipped with version 2.4.5, on 5 December 2026.

## Why you need your own capture

In 2015, Volkswagen engines detected the test bench. They behaved well only
during the test. A log written by an app has the same weakness. The app could
lie, or behave well only while someone watches.

So the port has three parts. You trust the third one, because the app does
not control it.

1. **The declaration.** [`egress-declaration.md`](egress-declaration.md)
   lists every host the app may contact. For each reason, it gives the hosts,
   what triggers the call, the data that leaves, and where you turn it off.
   The file is generated from the app's code. A test fails when a web
   request in the code carries no declared reason. The test reads web
   requests only, so the channels listed
   [further down](#what-the-journal-does-not-record-yet) escape it.
2. **The journal.** The app writes one line per request it sends, in
   `egress.jsonl`, in its data folder. It writes this file all the time, so
   the app cannot know when you check. A line holds the time, the host, the
   shape of the path, the names of the parameters, the sizes, the status and
   the reason. It never holds a request body, a header or a key. A name or a
   key inside a path is masked.
3. **Your own capture.** A tool on your side watches the network. Afterwards,
   you compare what it saw with the journal and the declaration. A host in
   your capture with no journal line is a finding. So is a journal line with
   no reason.

## Three ways to use it

### Ask your AI agent

Give your coding agent this folder, then ask it:

> Read egress-audit/AGENT-AUDIT.md and audit what Mnemosyne OS sends from
> this machine.

[`AGENT-AUDIT.md`](AGENT-AUDIT.md) is written for the agent. It sets the
rules first. The agent asks you before any step that needs administrator
rights. It changes nothing in Windows. It keeps the captures on your machine
and deletes them once the report is written.

### Open the port to your agent

In the app, open Settings › Governance › Diagnostic port. The port is closed
by default. Only you can open it, and a badge stays in the title bar while it
is open. Your agent then reads the journal through three read-only tools of
the [MCP server](../packages/mcp) (version 2.7.0 or later):

| Tool | What it returns |
|---|---|
| `mnemosyne_egress_journal` | the journal lines over a time window |
| `mnemosyne_egress_expected` | the declaration |
| `mnemosyne_egress_unexpected` | the hosts that no declared reason explains |

The port stays closed until you open it for a reason. An agent that runs on
a cloud model sends what it reads to that model's provider. The journal would
go there too.

The journal is still the app's own statement. Your capture is the check.

### Run the capture yourself

The capture scripts run on Windows 10 and 11, with PowerShell 7. Each level
sees more than the one before, and asks more of the machine.

| Level | What you see | Script | Admin |
|---|---|---|---|
| 1 | each connection of the app and of the programs it starts | `capture-tcp.ps1` | no |
| 2 | every packet, with DNS names and TLS server names | `pktmon-run.ps1`, then `pcap_egress.py` | yes |
| 3 | the shape of each request: method, host, path, field names | `mitm_names_only.py` with mitmproxy, `launch-app-via-mitm.ps1` | no |

Level 3 writes names only, never values. Your licence token, your keys and
your prompts stay out of its output. The commands and what each level misses
are in [`AGENT-AUDIT.md`](AGENT-AUDIT.md#the-three-levels).

You can also try a test that needs none of our tools. Block at your firewall
every host the declaration does not list, then use the app. If the features
you used still work, the declaration covered them. We have not run this test
ourselves yet.

## What we measured

On 4 December 2026, we ran the journal against mitmproxy on one Windows
machine. It was a development build, for about six minutes: the start-up,
then the app at rest. mitmproxy saw 12 requests. The journal had 12 lines,
with the same method, host and path. Every line had a reason.

One connection went around the proxy: mail over IMAP, a channel the journal
does not record yet. One machine and six minutes prove little. Your capture
is the real test.

## What the journal does not record yet

These requests leave the machine with no journal line. Your capture will
show them.

- The update check and the download of a new version.
- Mail over IMAP and SMTP, FTP, and other raw connections.
- The Python helpers, `git`, `docker`, `pip`, voice downloads and the first
  download of the dictation model.
- Peer-to-peer connections to your other devices.
- What the built-in browser engine loads: app windows, pages and their files.
- DNS lookups.

## What the port cannot prove

- It covers the time you watched. A call made rarely, on a given date or in a
  given country, may never show in your capture.
- It shows nothing of what the app does with your data on the machine.
- It shows what goes to a provider you chose, such as Google or OpenAI. What
  that provider does with it is outside its reach.
- It does not tie the installer to the source code. To check your download
  against what our CI built, see
  [Verify what you download](../README.md#-verify-what-you-download).

## Tell us what you find

If you find a leak, report it privately. A leak is a secret, personal data or
memory content going to a host the declaration does not list. Use
[a private report on GitHub](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/security/advisories/new)
or write to [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com), as the
[security policy](../SECURITY.md) asks.

For everything else,
[open an issue](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/issues/new)
whose title starts with `[egress-audit]`. The guide lists what to put in it.
A report that finds nothing unexpected helps too. It tells us the
declaration held on another machine.
