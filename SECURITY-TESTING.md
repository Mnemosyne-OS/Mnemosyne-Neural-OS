# How we test Mnemosyne OS for security

This page lists the parts of Mnemosyne OS we attack ourselves, how we
attack them, and what we publish afterwards. To report a vulnerability,
read [SECURITY.md](SECURITY.md).

Every test asks the same two questions. Can someone other than the user
read, change or delete the user's memory? Can someone make the app send
that memory to a place the user did not choose?

## What we test

### The desktop app on your machine

| Part | The attacker in our tests | What we try |
|---|---|---|
| Local bridges, ports 7437, 7438 and 7439 | a web page in your browser; another program or user account on the machine | read or write a vault from a page; DNS rebinding; use the key of the model you configured |
| Cartridge bridge, port 7799, and the cartridge sandbox | a cartridge installed from the store; a web page | reach the network, the host or another cartridge's data; use a permission the cartridge never declared |
| Remote-agent door (MCP and OAuth 2.1) | a stranger on the internet, once you publish the door | imitate the consent window; replay a code or a token; widen a scope; read another agent's vaults |
| Peer-to-peer sync, port 7441 | an unknown device on the network; a paired peer turned hostile | read a vault it was never given; write outside the shared folder; flood a contact; empty a shared file |
| Phone photo capture | another device on the same Wi-Fi | upload with a guessed or expired token; write outside the working folder |
| Updates and downloads | a hostile network; a compromised mirror | install a tampered or older update; replace an engine or a model file |
| Secrets and vaults on disk | a thief with a copy of the disk | open API keys, wallets or the vault key without the user |

### The service we run

The licence and credit gate handles licence checks, credits, Stripe
payments, the cartridge catalogue and administration. We review its code
with tests that call each endpoint against a simulated store. We never test
the production gate, because it holds real customers' credit balances.

## How we test

1. We name the attacker first: a web page, a cartridge, a peer, a thief.
2. We read the code as that attacker would.
3. We prove each finding on an instance the test starts itself, on its own
   ports, with a throwaway profile. Every reported finding comes with that
   proof.
4. Each fix comes with a test that fails without it. We check this by
   putting the old code back and watching the test fail.
5. For the larger fixes, a fresh review pass rereads the finished work
   against its design document.
6. When a fix would change what users see or pay, the maintainer decides
   before anyone changes the code.

Automated scans also run on every push to this repository: CodeQL,
Dependabot and secret scanning. [SECURITY.md](SECURITY.md) describes them.

These reviews are internal. The maintainer runs them with AI coding agents,
on the maintainer's own machine.

## Reviews so far

| Date | What we reviewed | Results |
|---|---|---|
| 1 and 2 December 2026 | The desktop app, all seven parts above. The code of the licence and credit gate. | 53 findings, 47 fixed. [The December 2026 review](#the-december-2026-review) |

## The December 2026 review

The fixes ship in Mnemosyne OS 2.4.5. The licence and credit gate runs
its fixes since 3 December 2026.

### Findings by severity

| Severity | Found | Fixed |
|---|---|---|
| Critical | 0 | 0 |
| High | 7 | 7 |
| Medium | 20 | 19 |
| Low | 24 | 20 |
| Informational | 2 | 1 |
| **Total** | **53** | **47** |

The 6 findings still open stay private, as this page says below. Two
more turned up while we fixed the others. They are open too.

### What changed for users

**Cartridges**
- Each cartridge runs on its own origin, with its own storage.
- A cartridge reaches the network only through the routes it declares.
  The app checks each one, redirects included.
- A cartridge from the store cannot load a remote page as its window.

**Remote agents**
- To approve an agent, you type in the page the code that Mnemosyne OS
  shows you.
- The approval window shows the agent's name cleaned of hidden
  characters. Registrations are capped.
- A refresh token used twice ends every token of its family.

**Peer-to-peer and phone capture**
- A paired machine sees your agents. Driving them is a separate switch,
  off by default.
- Replacing or emptying a shared file at the other members needs their
  yes.
- A shared vault that becomes private or a sandbox stops syncing, both
  ways. A peer's writes stay inside the shared folder.
- One contact cannot flood your messages or the shared vault's journal.
- Your phone checks the fingerprint of your PC's certificate before it
  trusts it.

**Local bridges**
- A web page or a cartridge cannot write into a vault through the local
  ports.
- Oversized messages are refused before they are read.

**Updates and downloads**
- On Windows, an update whose signature could not be checked is refused.
- Piper voice archives and the models of the catalogue are checked
  against a recorded SHA-256 before use.
- A pasted Hugging Face path cannot write outside the models folder.

**Secrets on disk**
- The backup key, the wallets and the phone-capture keys are sealed by
  your system's keystore (DPAPI, Keychain or libsecret), not by an
  identifier stored on the same disk.
- Once vault encryption is on, the conversation history is encrypted too.

**Licence and credit gate**
- Calls through your credits carry only the fields the app needs.
- Rate limits apply before any signature check.
- Spending and credit grants are atomic: two requests at once cannot
  spend or grant twice.
- A signed challenge works at one door only.

## What we publish, and when

- **After a release ships the fixes:** a summary of the review on this page.
  It gives the number of findings by severity and what changed for users.
- **For a high or critical finding:** a GitHub security advisory, once the
  fixed release is out.
- **While a finding is still open:** it stays private. It follows the same
  deadlines as a report from outside, listed in [SECURITY.md](SECURITY.md).

XPACEGEMS LLC is registered on ENISA's Single Reporting Platform under the
EU Cyber Resilience Act.

## Still to do

Everything on this page prepares an independent audit. An outside firm has
yet to test Mnemosyne OS. We find and fix what we can first, so the outside
testers spend their time on what we missed.

We wrote the scope for that audit on 25 November 2026. It covers every row
of the tables above. When the audit is done, this page will link its public
summary.

---

XPACEGEMS LLC. Last updated: December 5, 2026.
