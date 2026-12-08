# Auditing what Mnemosyne OS sends over the network

This guide is for an AI agent, or a person, who wants to check what the
Mnemosyne OS desktop app sends from the machine it runs on. Mnemosyne OS is
open core: the SDK, the MCP server and the npm packages are open, the core of
the app is not. So you cannot read the app's code. You can watch its traffic.

The scripts in this folder let you do that from the outside. They need no
cooperation from the app. You compare what you see with the list in
[What we expect you to see](#what-we-expect-you-to-see). Then you tell us
what you found, matching or not.

We want every finding. A host we did not list, a call that repeats too often,
a request bigger than it should be, a gap in this guide: all of it helps.

## Rules for the agent running this audit

1. Ask the person before each step that needs administrator rights, and before
   restarting their app.
2. Change nothing in Windows. No system proxy, no certificate store, no
   firewall rule. The scripts here set their variables for one launch only.
3. Keep the captures on the machine. Never send a capture file to a third
   party, a paste site or a model you do not run locally.
4. Delete the raw capture files when the report is written.
5. Read every file before you attach it to a report. Paths and hostnames can
   carry an account name or a private address.

## What you need

- Windows 10 or 11 and PowerShell 7 (`pwsh`).
- Python 3.10 or later, for `pcap_egress.py`.
- For level 2: an elevated PowerShell, opened by the person.
- For level 3: mitmproxy 11 (`pip install mitmproxy==11.0.2` in its own
  virtual environment). Run `mitmdump` once so it creates its certificate in
  `%USERPROFILE%\.mitmproxy`.
- Mnemosyne OS installed. The default path is
  `%LOCALAPPDATA%\Programs\MnemosyneOS\MnemosyneOS.exe`.

## The three levels

Each level sees more, and asks more of the machine. Start with level 1.

### Level 1: connections per process (no admin)

`capture-tcp.ps1` reads the Windows TCP table every 500 ms. It keeps the
connections of the app and of every process the app starts: Python sidecars,
`llama-server`, `git`, `docker`. It writes one line per new connection.

```powershell
pwsh -NoProfile -File capture-tcp.ps1 -OutDir $env:TEMP\mnemo-audit -MaxMinutes 45
```

Start it before the app, so it sees the start-up traffic. It stops when a file
named `STOP` appears in the output folder, 60 s after the app closes, or after
`-MaxMinutes`.

Output files:

- `egress-events.jsonl`: one line per connection (time, process, remote
  address, port, local port).
- `egress-udp.jsonl`: the UDP sockets the app opened.
- `egress-listen.jsonl`: the ports the app listens on.
- `egress-dns.json`: names for the remote addresses, from the Windows DNS
  cache. The script makes no DNS lookup of its own.

What it misses: a connection shorter than 500 ms, and every request after the
first on a connection that stays open. The DNS cache may hold no name for an
address. In that case, resolve the candidate names yourself and compare.

### Level 2: packets (admin)

`pktmon-run.ps1` captures the first 512 bytes of every packet at the network
cards, for the whole machine. That is enough for DNS names and for the server
name a TLS connection announces (SNI). Run it beside level 1, with the same
output folder, from an elevated PowerShell:

```powershell
& .\pktmon-run.ps1 -OutDir $env:TEMP\mnemo-audit
```

Then name and attribute every flow:

```powershell
python -I pcap_egress.py $env:TEMP\mnemo-audit
```

`pcap_egress.py` marks a flow `APP` when its local port appears in the level 1
file. It also tags the TLS client: Chromium sends GREASE values in its first
message, and Node's `fetch` sends 18 cipher suites without them. The tag
classifies a client. It does not identify a process: other Node tools on the
machine share the same tag.

Two formats to expect: pktmon labels every interface Ethernet, but Wi-Fi can
arrive as native 802.11 frames and a VPN adapter as raw IP. The script reads
all three.

### Level 3: the shape of each request (mitmproxy)

This level shows what each request contains, by name only. The addon
`mitm_names_only.py` writes the method, host, path, query parameter names,
sizes, status, header names and the key names of a JSON body. It never writes
a value: a licence token, a key or a prompt stays in memory. Run `mitmdump`
without `-w`, so no raw flow file is written either.

```powershell
mitmdump -q --listen-host 127.0.0.1 --listen-port 8080 -s mitm_names_only.py --set out=$env:TEMP\mnemo-audit\mitm-names.jsonl
```

Close the app, then start it through the proxy:

```powershell
pwsh -NoProfile -File launch-app-via-mitm.ps1
```

The launcher sets these variables for that one launch: `HTTPS_PROXY`,
`NO_PROXY` (local addresses), `NODE_USE_ENV_PROXY=1` and `NODE_EXTRA_CA_CERTS`
(mitmproxy's certificate).

What level 3 cannot see:

- **Electron's Node `fetch` ignores `HTTPS_PROXY` without
  `NODE_USE_ENV_PROXY=1`.** We measured this with Electron 43.8.3 (Node
  24.22.0). The launcher sets it. We measured it on a development build. If
  level 1 shows connections that level 3 does not, the installed build did not
  follow the proxy: say so in your report.
- **Chromium's own network stack ignores both variables.** Requests from a
  page or a cartridge window go direct.
- **Raw TLS sockets ignore the proxy.** Mail over IMAP and FTP go direct.
- **Python sidecars and `git` read `HTTPS_PROXY` but not this certificate.** A
  model download or a git fetch fails while the proxy runs. Do not count that
  failure as a finding.

To stop, close the app, then stop `mitmdump`. Start the app normally again
afterwards: the proxy variables die with the launch.

## What we expect you to see

We measured this list on one Windows machine between 2026-12-01 and
2026-12-04, at all three levels. It is not a promise that nothing else exists.
Your capture is the test.

### Always, while the app is open

| Host | What it is | When |
|---|---|---|
| `gate.mnemosyne-os.com` | our server: licence check, credit balance, cartridge catalog, ratings, announcements | at start, then the credit balance about every 5 minutes, the catalog when the store or a cartridge opens, announcements every 2 hours |

Expected volume at rest: about 25 requests and a few kilobytes sent in
25 minutes.

### Only after an action, or a setting the person chose

| Host | What it is | Trigger |
|---|---|---|
| `gate.mnemosyne-os.com/api/credits/infer` | a chat question on the cloud route paid with Mnemosyne credits. The request carries the model name, the question, the system prompt and the memory excerpts chosen to answer it. Our server forwards it to the model provider. | the person asks the chat a question on that route |
| the person's own model provider: Google, OpenAI, OpenRouter, ElevenLabs, a self-hosted server | the same, sent direct with the person's own key | the person configured that provider |
| `api.github.com`, `github.com` | update check of the installed app; cartridges installed from a repository | about 10 s after start (installed app only); a cartridge update check |
| `raw.githubusercontent.com` | the wake-word model (about 2.3 MB); a cartridge manifest | the Install button for the wake word; a cartridge installed from a repository |
| `huggingface.co` | a local model download | the person downloads a model |
| `www.reddit.com`, `hn.algolia.com` | feeds read by the Pheme cartridge | the person set up a watch in Pheme |
| the person's own services: mail over IMAP or SMTP, FTP, devices on the local network, Vercel, Buffer | the service the person connected | the person connected it |
| `1.1.1.1` | a connectivity probe | hybrid mode only; we did not see it in our captures |

With a local model, the chat question is answered on the machine. The calls in
the first table still happen.

### Things that should not appear

- **Inference while nobody uses the app.** From this release, a memory
  consolidation pass that starts on its own (the Auto-Dream, or a silent pass
  at closing) runs on the local model only. Its phases that would need the
  cloud are skipped, and the app says so on screen. Before this release, we
  measured 55 paid inference calls in 2.5 minutes of idle time. A
  consolidation pass the person starts by hand keeps the routes they chose.
- **Calls to `api.npmjs.org`, or to `api.github.com/.../traffic/...`.** They
  belong to a console for the project's founders. If you see them on your
  machine, report it.
- **Any UDP socket opened by the app.** We saw none: no QUIC, no direct DNS.

### Gaps we already know

- One connection at start-up went to a Vercel address outside the proxy. We
  have not identified it. Our guess is a resource loaded by Chromium.
- The Python sidecars were not running during our captures. Dictation and
  image memory load their model from local files only. Two voice engines and
  the image generator load their model by its Hugging Face name, so they
  probably contact `huggingface.co` each time they load.
- One search on `registry.npmjs.org` appeared in a capture. We have not tied
  it to a feature yet.
- Level 3 shows a request's shape, not its content. To compare content, you
  need a capture that decrypts TLS, which this kit avoids on purpose.

## Compare with the app's own journal

From version 2.4.5 the app keeps a journal of what it sends, and publishes the
list of what it should contact. The point of this guide is to check both from
the outside. A journal written by the app proves nothing alone: an app could
lie, or behave only while watched. So the journal is always written, watched
or not, and you compare it after the fact with a capture the app does not
control.

### The three things you compare

1. **The journal.** `egress.jsonl`, in the app's data folder under
   `%APPDATA%`. Find it with
   `Get-ChildItem $env:APPDATA -Depth 2 -Filter egress.jsonl`. One JSON line
   per request that left the machine. Above 5 MB it moves to `egress.jsonl.1`.
   The fields you need: `at` (time), `host`, `port`, `method`, `path` (its
   shape: a key becomes `:redacted`, a name or an address `:value`),
   `queryNames` (names only, never values), `sentBytes`, `receivedBytes`,
   `status`, `reason` and `via` (the channel: `fetch`, `net.fetch` or
   `net.request` in version 2.4.5). Versions after 2.4.5 add four channels
   (`https`, `socket`, `chromium`, `child`), `origin` (who asked: `mail`,
   `feed`, `cartridge:<id>`, `updater`…), `blocked` (the strict mode refused
   it, nothing was sent) and `count` (the line stands for that many requests
   of a burst).
2. **The declaration.** `egress-declaration.md`, next to this guide. Every
   reason the app may have to contact a host: the hosts, what triggers it,
   what leaves, and where the person turns it off. It is generated from the
   app's code, and a test keeps it in step.
3. **Your capture**, from level 1, 2 or 3 above.

### How to compare

1. Run your capture and note the start and end time.
2. Take the journal lines between those two times.
3. **Every journal line has a `reason`.** A line whose `reason` is `null` is a
   request nothing in the declaration explains: report it. The reason
   `person.address` means the app says the person chose that address (their
   mail server, a feed they added, their own model server); `origin` says
   where it came from. Check those with the person.
4. **Every reason matches the declaration.** The host and the path in the
   line should be the ones the declaration gives for that reason.
5. **Every host in your capture has journal lines at the same time.** A host
   you captured that the journal does not show is the finding that matters
   most, unless it is in the list below.
6. **Counts and sizes agree, roughly.** Level 3 gives one line per request,
   like the journal. Levels 1 and 2 give connections and bytes: a connection
   can carry several requests.
7. **A line with `blocked: true` has no request in your capture.** The
   strict mode refused it before it left. A capture that shows the request
   anyway is a finding: report it.

### The comparison tool

`egress-compare.mjs` does steps 2 to 6 for you. It needs Node 20 or later, has
no dependency, makes no network call and writes nothing.

```powershell
node egress-compare.mjs --journal <path to egress.jsonl> --mitm $env:TEMP\mnemo-audit\mitm-names.jsonl
node egress-compare.mjs --journal <path to egress.jsonl> --tcp $env:TEMP\mnemo-audit
```

Give it the capture you have: `--mitm` for level 3, `--tcp` for the level 1
folder, `--pcap` for level 2 (first run
`python -I pcap_egress.py <folder> --json <folder>\pcap-flows.json`). You can
pass several at once. It reads `egress-declaration.json` next to it, or the
file you name with `--declaration`. The window is the span of the capture;
`--since` and `--until` (ISO dates) set it by hand. `--json` prints the report
as data.

What it reports, findings first:

- **Requests the proxy saw that the journal does not show.** The finding that
  matters most. Each proxy request is paired with one journal line by method,
  host, port, path and time (15 s apart at most, `--tolerance` changes it).
- **Hosts the declaration does not list**, in the capture or in the journal.
- **Addresses the journal says the person chose**, apart, with where each
  came from. Not a finding: a list to check with the person.
- **Requests the app refused (strict mode)**, apart. Not a finding: nothing
  left the machine. A refused request the proxy saw anyway is one: its host
  is then listed among the hosts the declaration does not list.
- **Bodies that differ.** The level 3 addon writes the SHA-256 of each request
  body, and the journal writes the hash of the body the app sent. Two hashes
  that differ mean the app sent something other than what it journaled.
- **Journal lines the proxy did not see**: channels that do not follow a
  proxy. Not a finding on its own.
- **Ports the app listens on beyond this machine, and UDP sockets** (level 1).

It exits with 0 when it found no discrepancy, 1 when it found one, 2 when it
could not run. A redirect counts as one journal line and several proxy
requests: the tool explains the extra hops by the line's `finalHost`. A line
with a `count` explains that many proxy requests to its host.

A clean result covers the window you captured, nothing more.

### What the journal does not record yet

These leave the machine without a journal line. Seeing them in your capture
with no line is expected. Report them anyway if their volume or timing looks
wrong.

In version 2.4.5 (the journal has no `via` other than `fetch`, `net.fetch`
and `net.request`):

- The app's update check and download (`github.com`, `objects.githubusercontent.com`).
- Mail over IMAP and SMTP, FTP, and other raw sockets.
- Piper voice downloads, the first load of the dictation model
  (`huggingface.co`), the Python sidecars, `git`, `docker`, `pip`.
- Peer-to-peer connections to other devices (Synaptic P2P).
- Everything Chromium loads: cartridges, pages, their resources.
- DNS lookups.

In versions after 2.4.5 the channels above have lines (`via: socket` for a
connection, `https`, `chromium`, and `child` for a process the app started).
A journal that shows none of these over a session that used mail or a
cartridge is a finding. What stays outside:

- DNS lookups, and traffic that stays on the machine.
- The bytes of a process the app starts (`git`, `pip`, `docker`, a Python
  sidecar). Its `child` line names the hosts it is expected to reach and
  carries no size. Level 1 shows what it really reached.
- The person's own browsing in the app's capture browser.
- Connections two bundled libraries open by themselves: peer sync beyond the
  connection the app asked for, and the wallet library of the founders'
  console.
- A burst from a page or a cartridge is folded: past 20 lines for one host in
  a minute, one line with path `:folded` carries the `count` of the rest.

One expected difference with level 3: when a request is redirected, mitmproxy
shows two requests, and the journal writes one with `redirected: true` and the
final host in `finalHost`.

### Reading the journal through the app

The app can also hand the journal to an AI agent over MCP: Settings ›
Governance › Diagnostic port. It is closed by default, only
the person opens it, and a badge stays in the title bar while it is open. Three
read-only tools of the `@mnemosyne_os/mcp` server then answer:
`mnemosyne_egress_journal` (the journal lines over a time window),
`mnemosyne_egress_expected` (the declaration) and `mnemosyne_egress_unexpected`
(the hosts no reason explains). An agent with a shell can also read
`egress.jsonl` directly. Either way, the journal is what the app says about
itself: your capture is the check.

In versions after 2.4.5:

- The same screen shows the journal to the person, and the app keeps a line
  for each read made through the port (which app, when). Tell the person
  you read it; they can see it anyway.
- The person can turn on a **strict mode** there. The app then refuses a
  request whose first host is neither declared, nor local, nor an address
  they chose. Ask them whether it is on before you read the `blocked` lines.
- The person can turn on a **content inspection** for a duration. The app
  then keeps the bodies its main process sends in `egress-bodies`, in its
  data folder, each named by the `bodySha256` of its journal line. These
  files hold prompts and memory content. Rule 3 applies to them: never copy
  one off the machine or into a cloud model. Compare hashes, not contents,
  unless the person asks you to read one.

## How to report

**Anything that looks like a leak**: a secret, personal data, or memory content
going to a host this guide does not list. Report it privately, as the repository's
[security policy](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/blob/main/SECURITY.md)
asks. Use
[a private report on GitHub](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/security/advisories/new)
or write to [dev@mnemosyne-os.com](mailto:dev@mnemosyne-os.com).

**Everything else**:
[open an issue](https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/issues/new)
whose title starts with `[egress-audit]`. Put in it:

1. The app version (Settings, then About) and the Windows version.
2. The levels you ran, and for how long.
3. What the person did during the capture: idle, chat, a cartridge, a model
   download.
4. A table: host, process, count, first time seen, whether it matches the
   list above, and whether the journal has lines for it with a `reason`.
5. What surprised you, with the lines of the capture files that show it. Read
   those lines first and remove any account name or private address.
6. Anything in this guide that was wrong, unclear or missing.

A report that finds nothing unexpected is useful too: it tells us the list
held on another machine.
