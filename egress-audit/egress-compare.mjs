#!/usr/bin/env node
// Mnemosyne OS egress audit kit (see AGENT-AUDIT.md next to this file):
// compares the app's own journal (egress.jsonl) with a capture the app does not
// control, and with the declaration of what the app may contact.
//
//   node egress-compare.mjs --journal <egress.jsonl> [--mitm <mitm-names.jsonl>]
//        [--tcp <capture dir>] [--pcap <pcap-flows.json>]
//        [--declaration <egress-declaration.json>] [--since <ISO>] [--until <ISO>]
//        [--tolerance <seconds>] [--json]
//
// It answers three questions:
//   1. did something leave the machine that the journal does not show?
//   2. did something go to a host the declaration does not list?
//   3. does a body seen on the network differ from the one the journal hashed?
// Exit code: 0 = no discrepancy, 1 = at least one, 2 = it could not run.
//
// No dependency, no network call, nothing written unless you redirect its
// output. It reads shapes only: the journal and the level 3 capture hold no
// body, no header value and no key.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ── The declaration ─────────────────────────────────────────────────────────

/** `*.x` = any subdomain of x and x itself; `*-x` = any name ending with `-x`. */
export function hostMatches(host, pattern) {
  const h = String(host).toLowerCase();
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2);
    return h === suffix || h.endsWith(`.${suffix}`);
  }
  if (pattern.startsWith('*-')) return h.endsWith(pattern.slice(1)) && h.length > pattern.length - 1;
  return h === pattern;
}

/** An address on the local network or a tailnet: declared as « the person's own devices ». */
export function isPrivateHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h.endsWith('.local') || h.endsWith('.ts.net') || h.endsWith('.lan') || h.endsWith('.home.arpa')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return h.includes(':') && (h.startsWith('fe80:') || /^f[cd][0-9a-f]{0,2}:/.test(h));
}

/** An address that never leaves the machine: neither journaled nor a finding. */
export function isLoopbackHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || h === '0.0.0.0' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/**
 * True for a listening address other machines can reach. `0.0.0.0` and `::`
 * mean every interface: for a listener that is the opposite of loopback.
 */
export function listensBeyondMachine(address) {
  const h = String(address ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  return !(h === 'localhost' || h === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h));
}

/** The declared reasons a host can fall under, whatever the path. Empty = undeclared. */
export function reasonsForHost(host, declaration) {
  if (isPrivateHost(host)) return ['person.lan'];
  return (declaration?.reasons ?? [])
    .filter((r) => (r.hosts ?? []).some((p) => hostMatches(host, p)))
    .map((r) => r.id);
}

// ── Reading the files ───────────────────────────────────────────────────────

/** Drops the byte-order mark PowerShell puts at the head of a file. */
function stripBom(text) {
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/** JSON lines of a file; a line that does not parse is counted, never guessed. */
export function parseJsonLines(text) {
  const rows = [];
  let skipped = 0;
  for (const line of stripBom(String(text)).split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { skipped += 1; }
  }
  return { rows, skipped };
}

function readText(path) {
  try { return readFileSync(path, 'utf8'); } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

/** The journal and its rolled generation (`.1`), oldest first. */
export function readJournal(path) {
  const rows = [];
  let skipped = 0;
  for (const p of [`${path}.1`, path]) {
    const text = readText(p);
    if (text == null) continue;
    const parsed = parseJsonLines(text);
    skipped += parsed.skipped;
    for (const e of parsed.rows) {
      const t = Date.parse(e?.at);
      if (!Number.isFinite(t)) { skipped += 1; continue; }
      rows.push({ ...e, _t: t });
    }
  }
  rows.sort((a, b) => a._t - b._t);
  return { rows, skipped };
}

// ── Level 3: one proxy request against one journal line ─────────────────────

/**
 * True when the raw path a proxy saw fits the SHAPE the journal wrote: a
 * `:redacted` or `:value` segment stands for any one segment, `:url` for the
 * rest of the path, and `/:value` alone for a whole path that is a value.
 */
export function pathFits(journalPath, rawPath) {
  const j = String(journalPath ?? '');
  const r = String(rawPath ?? '');
  if (j === r) return true;
  if (j === '/:value') return r !== '/' && r !== '';
  const js = j.split('/');
  const rs = r.split('/');
  for (let i = 0; i < js.length; i += 1) {
    const seg = js[i];
    if (seg === ':url') return i < rs.length;
    if (i >= rs.length) return false;
    if (seg === ':redacted' || seg === ':value') { if (!rs[i]) return false; continue; }
    if (seg !== rs[i]) return false;
  }
  return js.length === rs.length;
}

/** The window a folded journal line covers (`CHROMIUM_FOLD_WINDOW_MS` in the app). */
const FOLD_WINDOW_MS = 60_000;

function proxyTime(p) {
  if (typeof p.ts === 'number' && Number.isFinite(p.ts)) return p.ts * 1000;
  return null;
}

/**
 * Matches the requests a proxy saw with the journal lines of the same window.
 * Each side is used once. A redirect is one journal line and several proxy
 * requests: the extra hops are explained, not missing.
 */
export function compareRequests(journal, proxy, opts = {}) {
  const tol = (opts.toleranceSec ?? 15) * 1000;
  const used = new Set();
  const matched = [];
  const missing = [];
  const proxyRequests = proxy
    .filter((p) => p && p.host && !isLoopbackHost(p.host) && !p.tls_refused_by_client)
    .map((p) => ({ ...p, _t: proxyTime(p) }))
    .sort((a, b) => (a._t ?? 0) - (b._t ?? 0));

  for (const p of proxyRequests) {
    let best = -1;
    let bestGap = Infinity;
    for (let i = 0; i < journal.length; i += 1) {
      if (used.has(i)) continue;
      const j = journal[i];
      if (j.host !== String(p.host).toLowerCase()) continue;
      if (String(j.method).toUpperCase() !== String(p.method).toUpperCase()) continue;
      if (p.port != null && j.port != null && Number(j.port) !== Number(p.port)) continue;
      if (!pathFits(j.path, p.path)) continue;
      const gap = p._t == null ? i : Math.abs(j._t - p._t);
      if (p._t != null && gap > tol) continue;
      if (gap < bestGap) { best = i; bestGap = gap; }
    }
    if (best >= 0) { used.add(best); matched.push({ proxy: p, line: journal[best] }); } else missing.push(p);
  }

  // A redirected line explains the later hops the proxy saw for it.
  const redirectHops = [];
  const stillMissing = [];
  const folded = [];
  const redirected = matched.filter((m) => m.line.redirected);
  // A folded line stands for `count` requests of one burst (Chromium, one
  // origin, host and method in a minute): it explains that many, no more.
  const folds = journal.map((j, i) => ({ j, i, left: Number(j.count) > 1 ? Number(j.count) : 0 })).filter((f) => f.left > 0);
  for (const p of missing) {
    const host = String(p.host).toLowerCase();
    const fold = folds.find((f) => f.left > 0 && f.j.host === host
      && String(f.j.method).toUpperCase() === String(p.method).toUpperCase()
      && (p._t == null || (p._t >= f.j._t - FOLD_WINDOW_MS - tol && p._t <= f.j._t + FOLD_WINDOW_MS + tol)));
    if (fold) { fold.left -= 1; used.add(fold.i); folded.push({ proxy: p, line: fold.j }); continue; }
    const parent = redirected.find((m) => {
      const j = m.line;
      if (host !== j.finalHost && host !== j.host) return false;
      if (p._t == null) return true;
      return p._t >= j._t - tol && p._t <= j._t + (j.ms ?? 0) + tol;
    });
    if (parent) redirectHops.push({ proxy: p, line: parent.line }); else stillMissing.push(p);
  }

  const hashMismatch = [];
  const sizeMismatch = [];
  for (const m of matched) {
    const seen = m.proxy.body_sha256 ?? null;
    if (seen && m.line.bodySha256 && seen !== m.line.bodySha256) hashMismatch.push(m);
    else if (typeof m.proxy.req_bytes === 'number' && typeof m.line.sentBytes === 'number' && m.proxy.req_bytes !== m.line.sentBytes) sizeMismatch.push(m);
  }
  const journalOnly = journal.filter((_, i) => !used.has(i));
  return { matched, missing: stillMissing, redirectHops, folded, hashMismatch, sizeMismatch, journalOnly, total: proxyRequests.length };
}

// ── Levels 1 and 2: hosts of a capture against the journal ──────────────────

/**
 * One verdict per captured destination:
 *   `journaled`   the journal has lines for one of its names in the window;
 *   `declared`    no line, but the declaration lists the host (a channel the
 *                 journal does not cover, or a line that is missing);
 *   `unnamed`     the capture has no name for the address: resolve it by hand;
 *   `undeclared`  a name the declaration does not list.
 */
export function compareHosts(journal, destinations, declaration) {
  const linesByHost = new Map();
  for (const j of journal) linesByHost.set(j.host, (linesByHost.get(j.host) ?? 0) + 1);
  return destinations.map((d) => {
    const names = [...new Set((d.names ?? []).map((n) => String(n).toLowerCase()))];
    const candidates = names.length ? names : [String(d.address ?? '').toLowerCase()].filter(Boolean);
    const journalLines = candidates.reduce((n, h) => n + (linesByHost.get(h) ?? 0), 0);
    const reasons = [...new Set(candidates.flatMap((h) => reasonsForHost(h, declaration)))];
    let verdict;
    if (journalLines > 0) verdict = 'journaled';
    else if (reasons.length) verdict = 'declared';
    else if (!names.length) verdict = 'unnamed';
    else verdict = 'undeclared';
    return { ...d, names, journalLines, reasons, verdict };
  });
}

/** The destinations of a level 1 capture: one per remote address and port. */
export function destinationsFromTcp(events, dns = {}) {
  const groups = new Map();
  for (const e of events) {
    const address = String(e.remote ?? '');
    if (!address || isLoopbackHost(address)) continue;
    const key = `${address}:${e.port}`;
    let g = groups.get(key);
    if (!g) {
      g = { address, port: Number(e.port), names: dns[address] ?? [], connections: 0, processes: new Set(), first: e.t, last: e.t };
      groups.set(key, g);
    }
    g.connections += 1;
    if (e.proc) g.processes.add(e.proc);
    if (e.t < g.first) g.first = e.t;
    if (e.t > g.last) g.last = e.t;
  }
  return [...groups.values()].map((g) => ({ ...g, processes: [...g.processes].sort() }));
}

/** The destinations of a level 2 capture (`pcap_egress.py --json`): the flows the app owns, by server name. */
export function destinationsFromPcap(report) {
  return (report?.servers ?? [])
    .filter((s) => (s.app ?? 0) > 0)
    .map((s) => ({
      address: s.sni, names: [s.sni], port: 443, connections: s.app, processes: [],
      first: s.first, last: s.first, sentBytes: s.out, receivedBytes: s.in, clients: s.clients ?? [],
    }));
}

// ── The report ──────────────────────────────────────────────────────────────

function windowOf(args, stamps) {
  const slack = 5000;
  const since = args.since ? Date.parse(args.since) : (stamps.length ? Math.min(...stamps) - slack : -Infinity);
  const until = args.until ? Date.parse(args.until) : (stamps.length ? Math.max(...stamps) + slack : Infinity);
  return { since, until };
}

/**
 * Builds the whole report from parsed inputs. Pure: the CLI below only reads
 * files and prints.
 */
export function buildReport(input) {
  const { journal, declaration, mitm, tcp, pcap, args = {} } = input;
  const stamps = [];
  for (const p of mitm ?? []) { const t = proxyTime(p); if (t != null) stamps.push(t); }
  for (const e of tcp?.events ?? []) { const t = Date.parse(e.t); if (Number.isFinite(t)) stamps.push(t); }
  const w = windowOf(args, stamps);
  const inWindow = journal.filter((j) => j._t >= w.since && j._t <= w.until);
  const notes = [];
  if (mitm && mitm.some((p) => p.host && proxyTime(p) == null) && !(args.since && args.until)) {
    notes.push('The level 3 capture carries no timestamp (an older mitm_names_only.py): requests were matched in order, without a time check. Pass --since and --until, or capture again.');
  }

  const report = {
    window: { since: Number.isFinite(w.since) ? new Date(w.since).toISOString() : null, until: Number.isFinite(w.until) ? new Date(w.until).toISOString() : null },
    journalLines: inWindow.length,
    byVia: {},
    // A line the strict mode refused never left the machine: it is listed
    // under the refusals, and is not a destination left unexplained.
    unexplainedLines: inWindow.filter((j) => j.reason == null && !j.blocked).map(lineBrief),
    blockedLines: inWindow.filter((j) => j.blocked).map(lineBrief),
    // Hosts the app journaled as an address the PERSON chose (their mail
    // server, a feed, their own model server). Not a discrepancy: a list the
    // person checks against what they configured.
    personChosen: personChosenHosts(inWindow),
    requests: null,
    hosts: null,
    listening: [],
    udp: [],
    refusedCertificate: [],
    notes,
  };
  for (const j of inWindow) report.byVia[j.via] = (report.byVia[j.via] ?? 0) + 1;

  const chosen = new Set(report.personChosen.map((p) => p.host));
  if (mitm) {
    const r = compareRequests(inWindow, mitm, { toleranceSec: args.tolerance });
    report.refusedCertificate = mitm.filter((p) => p.tls_refused_by_client).map((p) => p.tls_refused_by_client);
    report.requests = {
      seenByProxy: r.total,
      matched: r.matched.length,
      redirectHops: r.redirectHops.length,
      folded: r.folded.length,
      missingFromJournal: r.missing.map(proxyBrief),
      undeclaredHosts: [...new Set(mitm.filter((p) => p.host && !isLoopbackHost(p.host) && reasonsForHost(p.host, declaration).length === 0).map((p) => String(p.host).toLowerCase()))].filter((h) => !chosen.has(h)).sort(),
      hashMismatch: r.hashMismatch.map((m) => ({ ...proxyBrief(m.proxy), journal: m.line.bodySha256, network: m.proxy.body_sha256 })),
      sizeMismatch: r.sizeMismatch.map((m) => ({ ...proxyBrief(m.proxy), journal: m.line.sentBytes, network: m.proxy.req_bytes })),
      // Lines the proxy never saw: channels that do not follow a proxy
      // (Chromium, raw sockets, child processes) or the local network.
      outsideProxy: summarizeLines(r.journalOnly),
    };
  }

  const destinations = [
    ...(tcp ? destinationsFromTcp(tcp.events, tcp.dns) : []),
    ...(pcap ? destinationsFromPcap(pcap) : []),
  ];
  if (tcp || pcap) {
    const verdicts = compareHosts(inWindow, destinations, declaration);
    report.hosts = {
      total: verdicts.length,
      journaled: verdicts.filter((v) => v.verdict === 'journaled').length,
      declaredWithoutLine: verdicts.filter((v) => v.verdict === 'declared').map(hostBrief),
      unnamed: verdicts.filter((v) => v.verdict === 'unnamed').map(hostBrief),
      undeclared: verdicts.filter((v) => v.verdict === 'undeclared').map(hostBrief),
    };
  }
  if (tcp) {
    report.listening = (tcp.listen ?? []).map((l) => ({ address: l.addr, port: l.port, process: l.proc, beyondThisMachine: listensBeyondMachine(l.addr) }));
    report.udp = (tcp.udp ?? []).map((u) => ({ address: u.addr, port: u.lport, process: u.proc }));
  }

  report.discrepancies = (report.requests?.missingFromJournal.length ?? 0)
    + (report.requests?.undeclaredHosts.length ?? 0)
    + (report.requests?.hashMismatch.length ?? 0)
    + (report.hosts?.undeclared.length ?? 0)
    + report.unexplainedLines.length;
  return report;
}

function lineBrief(j) {
  return { at: j.at, via: j.via, method: j.method, host: j.host, path: j.path, reason: j.reason ?? null, status: j.status ?? null };
}
function proxyBrief(p) {
  return { at: p._t != null ? new Date(p._t).toISOString() : (p.t ?? null), method: p.method, host: p.host, path: p.path, bytes: p.req_bytes ?? null, status: p.status ?? null };
}
function hostBrief(v) {
  return { address: v.address, port: v.port, names: v.names, connections: v.connections, processes: v.processes, reasons: v.reasons, first: v.first, sentBytes: v.sentBytes ?? null };
}
function personChosenHosts(lines) {
  const groups = new Map();
  for (const j of lines) {
    if (j.reason !== 'person.address') continue;
    const host = String(j.host).toLowerCase();
    const g = groups.get(host) ?? { host, count: 0, origins: new Set(), via: new Set() };
    g.count += 1;
    g.origins.add(j.origin ?? 'not said');
    g.via.add(j.via);
    groups.set(host, g);
  }
  return [...groups.values()].map((g) => ({ host: g.host, count: g.count, origins: [...g.origins].sort(), via: [...g.via].sort() })).sort((a, b) => b.count - a.count);
}
function summarizeLines(lines) {
  const groups = new Map();
  for (const j of lines) {
    const key = `${j.via} ${j.host}`;
    const g = groups.get(key) ?? { via: j.via, host: j.host, count: 0, reasons: new Set() };
    g.count += 1;
    g.reasons.add(j.reason ?? 'none');
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, reasons: [...g.reasons].sort() })).sort((a, b) => b.count - a.count);
}

/** The report as text a person reads top to bottom: findings first. */
export function formatReport(r) {
  const L = [];
  const row = (o) => `  ${Object.entries(o).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : v}`).join('  ')}`;
  L.push(`Window: ${r.window.since ?? 'start of the journal'} to ${r.window.until ?? 'end of the journal'}`);
  L.push(`Journal lines in the window: ${r.journalLines}  (${Object.entries(r.byVia).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'})`);
  L.push('');
  L.push(r.discrepancies === 0 ? 'RESULT: no discrepancy.' : `RESULT: ${r.discrepancies} discrepancy(ies). Read the sections marked [!].`);
  const section = (title, rows, bang) => {
    if (!rows || !rows.length) return;
    L.push('');
    L.push(`${bang ? '[!] ' : ''}${title} (${rows.length})`);
    for (const x of rows.slice(0, 200)) L.push(typeof x === 'string' ? `  ${x}` : row(x));
    if (rows.length > 200) L.push(`  … ${rows.length - 200} more`);
  };
  if (r.requests) {
    L.push('');
    L.push(`Level 3: the proxy saw ${r.requests.seenByProxy} request(s); ${r.requests.matched} have their journal line, ${r.requests.redirectHops} are hops of a redirect the journal wrote as one line, ${r.requests.folded ?? 0} belong to a burst the journal folded into one line with its count.`);
    section('Requests the proxy saw that the journal does not show', r.requests.missingFromJournal, true);
    section('Hosts the declaration does not list', r.requests.undeclaredHosts, true);
    section('Bodies that differ from the hash in the journal', r.requests.hashMismatch, true);
    section('Sizes that differ (a hint, the hash is the check)', r.requests.sizeMismatch, false);
    section('Journal lines the proxy did not see (channels that do not follow a proxy)', r.requests.outsideProxy, false);
  }
  if (r.hosts) {
    L.push('');
    L.push(`Levels 1 and 2: ${r.hosts.total} destination(s) captured; ${r.hosts.journaled} have journal lines.`);
    section('Destinations the declaration does not list', r.hosts.undeclared, true);
    section('Declared destinations with no journal line in the window', r.hosts.declaredWithoutLine, false);
    section('Addresses the capture could not name (resolve them by hand)', r.hosts.unnamed, false);
  }
  section('Journal lines with no declared reason', r.unexplainedLines, true);
  section('Addresses the app says the person chose: check each is yours (your mail server, a feed, your own server)', r.personChosen, false);
  section('Requests the app refused (strict mode)', r.blockedLines, false);
  section('The app refused the proxy certificate for', r.refusedCertificate, false);
  section('Ports the app listens on beyond this machine', r.listening.filter((l) => l.beyondThisMachine), false);
  section('UDP sockets the app opened', r.udp, false);
  for (const n of r.notes) { L.push(''); L.push(`Note: ${n}`); }
  L.push('');
  L.push('The journal is what the app says about itself. Only the capture is independent: a clean result covers the window observed, nothing more.');
  return L.join('\n');
}

// ── CLI ─────────────────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') { out.json = true; continue; }
    if (a === '--help' || a === '-h') { out.help = true; continue; }
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
    const v = argv[i + 1];
    if (v == null || v.startsWith('--')) throw new Error(`${a} needs a value`);
    out[a.slice(2)] = v;
    i += 1;
  }
  if (out.tolerance != null) {
    out.tolerance = Number(out.tolerance);
    if (!Number.isFinite(out.tolerance) || out.tolerance < 0) throw new Error('--tolerance takes a number of seconds');
  }
  for (const k of ['since', 'until']) {
    if (out[k] != null && !Number.isFinite(Date.parse(out[k]))) throw new Error(`--${k} takes an ISO date (2026-12-07T15:00:00Z)`);
  }
  return out;
}

const USAGE = `Usage: node egress-compare.mjs --journal <egress.jsonl> [--mitm <mitm-names.jsonl>]
       [--tcp <capture dir>] [--pcap <pcap-flows.json>] [--declaration <egress-declaration.json>]
       [--since <ISO>] [--until <ISO>] [--tolerance <seconds>] [--json]`;

function findDeclaration(explicit) {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = explicit ? [resolve(explicit)] : [join(here, 'egress-declaration.json')];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function readJsonFile(path, fallback) {
  const text = readText(path);
  if (text == null) return fallback;
  return JSON.parse(stripBom(text));
}

export function main(argv) {
  let args;
  try { args = parseArgs(argv); } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    return 2;
  }
  if (args.help) { console.log(USAGE); return 0; }
  if (!args.journal) { console.error(`--journal is required.\n${USAGE}`); return 2; }
  if (!existsSync(args.journal) && !existsSync(`${args.journal}.1`)) { console.error(`No journal at ${args.journal}`); return 2; }
  const declarationPath = findDeclaration(args.declaration);
  if (!declarationPath) { console.error('No egress-declaration.json found: pass --declaration.'); return 2; }

  try {
    const journal = readJournal(args.journal);
    const declaration = readJsonFile(declarationPath, null);
    const mitm = args.mitm ? parseJsonLines(readFileSync(args.mitm, 'utf8')).rows : null;
    let tcp = null;
    if (args.tcp) {
      const lines = (name) => parseJsonLines(readText(join(args.tcp, name)) ?? '').rows;
      const dns = readJsonFile(join(args.tcp, 'egress-dns.json'), {});
      // PowerShell writes a one-name list as a bare string.
      for (const k of Object.keys(dns)) if (!Array.isArray(dns[k])) dns[k] = [dns[k]];
      tcp = { events: lines('egress-events.jsonl'), listen: lines('egress-listen.jsonl'), udp: lines('egress-udp.jsonl'), dns };
    }
    const pcap = args.pcap ? readJsonFile(args.pcap, null) : null;
    const report = buildReport({ journal: journal.rows, declaration, mitm, tcp, pcap, args });
    if (journal.skipped) report.notes.push(`${journal.skipped} journal line(s) did not parse and were skipped.`);
    console.log(args.json ? JSON.stringify(report, null, 2) : formatReport(report));
    return report.discrepancies === 0 ? 0 : 1;
  } catch (err) {
    console.error(`The comparison could not run: ${err && err.message ? err.message : err}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
