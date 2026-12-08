// Run: node --test egress-audit/egress-compare.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildReport, compareHosts, compareRequests, destinationsFromPcap, destinationsFromTcp, formatReport,
  hostMatches, isLoopbackHost, isPrivateHost, main, parseArgs, parseJsonLines, pathFits, readJournal, reasonsForHost,
} from './egress-compare.mjs';

const DECLARATION = {
  reasons: [
    { id: 'credits.balance', hosts: ['gate.mnemosyne-os.com'] },
    { id: 'model.download', hosts: ['huggingface.co', '*.hf.co'] },
    { id: 'inference.provider', hosts: ['*-aiplatform.googleapis.com'] },
    { id: 'person.address', hosts: [] },
  ],
};

const T0 = Date.parse('2026-12-07T10:00:00.000Z');
/** A journal line `sec` seconds after T0. */
function line(sec, over = {}) {
  const at = new Date(T0 + sec * 1000).toISOString();
  return {
    at, _t: Date.parse(at), via: 'fetch', thread: 'main', method: 'GET', scheme: 'https', host: 'gate.mnemosyne-os.com', port: 443,
    path: '/api/credits/balance', queryNames: [], reason: 'credits.balance', caller: null, sentBytes: 0, receivedBytes: 10,
    status: 200, error: null, bodySha256: null, bodyKind: 'none', redirected: false, finalHost: null, ms: 120, partial: false, ...over,
  };
}
/** A request the proxy saw `sec` seconds after T0. */
function seen(sec, over = {}) {
  return { ts: (T0 + sec * 1000) / 1000, method: 'GET', host: 'gate.mnemosyne-os.com', port: 443, path: '/api/credits/balance', req_bytes: 0, status: 200, ...over };
}

test('a declared host pattern: exact, any subdomain, a region prefix', () => {
  assert.equal(hostMatches('huggingface.co', 'huggingface.co'), true);
  assert.equal(hostMatches('cdn.hf.co', '*.hf.co'), true);
  assert.equal(hostMatches('hf.co', '*.hf.co'), true);
  assert.equal(hostMatches('evilhf.co', '*.hf.co'), false);
  assert.equal(hostMatches('us-central1-aiplatform.googleapis.com', '*-aiplatform.googleapis.com'), true);
  assert.equal(hostMatches('-aiplatform.googleapis.com', '*-aiplatform.googleapis.com'), false);
});

test('local network and loopback are told from public names that look like them', () => {
  assert.equal(isPrivateHost('192.168.1.20'), true);
  assert.equal(isPrivateHost('100.100.1.1'), true);
  assert.equal(isPrivateHost('fcm.googleapis.com'), false);
  assert.equal(isPrivateHost('fd12::1'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('127.evil.com'), false);
  assert.equal(isLoopbackHost('x.localhost'), false);
});

test('a host with an empty host list is never declared by it', () => {
  assert.deepEqual(reasonsForHost('imap.example.org', DECLARATION), []);
  assert.deepEqual(reasonsForHost('10.0.0.5', DECLARATION), ['person.lan']);
  assert.deepEqual(reasonsForHost('gate.mnemosyne-os.com', DECLARATION), ['credits.balance']);
});

test('a raw path fits the shape the journal wrote', () => {
  assert.equal(pathFits('/api/catalog', '/api/catalog'), true);
  assert.equal(pathFits('/user/:value/.rss', '/user/someone/.rss'), true);
  assert.equal(pathFits('/user/:value/.rss', '/user/someone/other'), false);
  assert.equal(pathFits('/bot/:redacted/send', '/bot/bot123:AAxx/send'), true);
  assert.equal(pathFits('/:value', '/https://example.org/a/b'), true);
  assert.equal(pathFits('/:value', '/'), false);
  assert.equal(pathFits('/read/:url', '/read/https://example.org/a/b'), true);
  assert.equal(pathFits('/api/a', '/api/a/b'), false);
  assert.equal(pathFits('/api/a/b', '/api/a'), false);
  assert.equal(pathFits('/api/:value', '/api/'), false);
});

test('every proxy request finds its line, each line is used once', () => {
  const r = compareRequests([line(0), line(60)], [seen(0.2), seen(60.1), seen(61)]);
  assert.equal(r.matched.length, 2);
  assert.equal(r.missing.length, 1);
  assert.equal(r.journalOnly.length, 0);
});

test('a request outside the time tolerance is missing, not matched to an old line', () => {
  const r = compareRequests([line(0)], [seen(120)], { toleranceSec: 15 });
  assert.equal(r.matched.length, 0);
  assert.equal(r.missing.length, 1);
  assert.equal(r.journalOnly.length, 1);
});

test('method, host, port and path must all agree', () => {
  assert.equal(compareRequests([line(0)], [seen(0, { method: 'POST' })]).missing.length, 1);
  assert.equal(compareRequests([line(0)], [seen(0, { host: 'other.example' })]).missing.length, 1);
  assert.equal(compareRequests([line(0)], [seen(0, { port: 8443 })]).missing.length, 1);
  assert.equal(compareRequests([line(0)], [seen(0, { path: '/api/credits/infer' })]).missing.length, 1);
});

test('a redirect is one line and several proxy requests: the hops are explained', () => {
  const j = line(0, { host: 'github.com', path: '/o/r/releases/download/v1/a.zip', redirected: true, finalHost: 'objects.githubusercontent.com', ms: 900, reason: 'update.check' });
  const first = seen(0.1, { host: 'github.com', path: '/o/r/releases/download/v1/a.zip' });
  const hop = seen(0.5, { host: 'objects.githubusercontent.com', path: '/github-production-release-asset/1/2' });
  const stranger = seen(0.6, { host: 'tracker.example', path: '/' });
  const r = compareRequests([j], [first, hop, stranger]);
  assert.equal(r.matched.length, 1);
  assert.equal(r.redirectHops.length, 1);
  assert.deepEqual(r.missing.map((p) => p.host), ['tracker.example']);
});

test('a hop long after the redirected line ended is not explained by it', () => {
  const j = line(0, { host: 'github.com', path: '/a', redirected: true, finalHost: 'objects.githubusercontent.com', ms: 500 });
  const r = compareRequests([j], [seen(0, { host: 'github.com', path: '/a' }), seen(300, { host: 'objects.githubusercontent.com', path: '/x' })]);
  assert.equal(r.redirectHops.length, 0);
  assert.equal(r.missing.length, 1);
});

test('a body whose hash differs from the journal is a mismatch; equal hashes are not', () => {
  const j = line(0, { method: 'POST', bodySha256: 'aa', sentBytes: 10, bodyKind: 'text' });
  assert.equal(compareRequests([j], [seen(0, { method: 'POST', body_sha256: 'bb', req_bytes: 10 })]).hashMismatch.length, 1);
  assert.equal(compareRequests([j], [seen(0, { method: 'POST', body_sha256: 'aa', req_bytes: 10 })]).hashMismatch.length, 0);
  const sized = compareRequests([j], [seen(0, { method: 'POST', req_bytes: 12 })]);
  assert.equal(sized.hashMismatch.length, 0);
  assert.equal(sized.sizeMismatch.length, 1);
});

test('loopback and refused-certificate lines of the proxy are not requests', () => {
  const r = compareRequests([], [seen(0, { host: '127.0.0.1' }), { t: '10:00:00', tls_refused_by_client: 'x.example' }]);
  assert.equal(r.total, 0);
  assert.equal(r.missing.length, 0);
});

test('level 1 groups connections by address and port, loopback left out', () => {
  const events = [
    { t: '2026-12-07T10:00:01Z', proc: 'MnemosyneOS.exe', remote: '1.2.3.4', port: 443, lport: 50001 },
    { t: '2026-12-07T10:00:05Z', proc: 'python.exe', remote: '1.2.3.4', port: 443, lport: 50002 },
    { t: '2026-12-07T10:00:06Z', proc: 'MnemosyneOS.exe', remote: '127.0.0.1', port: 7439, lport: 50003 },
  ];
  const d = destinationsFromTcp(events, { '1.2.3.4': ['gate.mnemosyne-os.com'] });
  assert.equal(d.length, 1);
  assert.equal(d[0].connections, 2);
  assert.deepEqual(d[0].processes, ['MnemosyneOS.exe', 'python.exe']);
  assert.deepEqual(d[0].names, ['gate.mnemosyne-os.com']);
});

test('level 2 keeps only the server names the app owns', () => {
  const d = destinationsFromPcap({ servers: [{ sni: 'huggingface.co', app: 2, n: 3, out: 100, in: 900, first: 1 }, { sni: 'other.example', app: 0, n: 5 }] });
  assert.deepEqual(d.map((x) => x.address), ['huggingface.co']);
  assert.equal(d[0].connections, 2);
});

test('a captured destination is journaled, declared without a line, unnamed or undeclared', () => {
  const journal = [line(0)];
  const v = compareHosts(journal, [
    { address: '1.1.1.2', port: 443, names: ['gate.mnemosyne-os.com'], connections: 1, processes: [] },
    { address: '2.2.2.2', port: 443, names: ['huggingface.co'], connections: 1, processes: [] },
    { address: '3.3.3.3', port: 993, names: [], connections: 1, processes: [] },
    { address: '4.4.4.4', port: 443, names: ['tracker.example'], connections: 1, processes: [] },
    { address: '192.168.1.9', port: 8123, names: [], connections: 1, processes: [] },
  ], DECLARATION);
  assert.deepEqual(v.map((x) => x.verdict), ['journaled', 'declared', 'unnamed', 'undeclared', 'declared']);
});

test('the report counts as discrepancies what an auditor must read, and nothing else', () => {
  const journal = [line(0), line(10, { host: 'mystery.example', path: '/', reason: null }), line(20, { via: 'chromium', host: 'cdn.hf.co', path: '/a', reason: 'model.download' })];
  const mitm = [seen(0), seen(10, { host: 'mystery.example', path: '/' }), seen(30, { host: 'gate.mnemosyne-os.com', path: '/api/hidden' })];
  const r = buildReport({ journal, declaration: DECLARATION, mitm, args: {} });
  assert.equal(r.requests.matched, 2);
  assert.deepEqual(r.requests.missingFromJournal.map((p) => p.path), ['/api/hidden']);
  assert.deepEqual(r.requests.undeclaredHosts, ['mystery.example']);
  assert.equal(r.unexplainedLines.length, 1);
  assert.deepEqual(r.requests.outsideProxy.map((g) => `${g.via} ${g.host}`), ['chromium cdn.hf.co']);
  assert.equal(r.discrepancies, 3);
  const text = formatReport(r);
  assert.match(text, /RESULT: 3 discrepancy/);
  assert.match(text, /\[!\] Requests the proxy saw that the journal does not show \(1\)/);
});

test('a clean window reports no discrepancy; lines outside the capture window are left out', () => {
  const journal = [line(-3600, { host: 'old.example', reason: null }), line(0)];
  const r = buildReport({ journal, declaration: DECLARATION, mitm: [seen(0.3)], args: {} });
  assert.equal(r.journalLines, 1);
  assert.equal(r.discrepancies, 0);
  assert.match(formatReport(r), /RESULT: no discrepancy\./);
});

test('a capture without timestamps says so instead of pretending to check the time', () => {
  const r = buildReport({ journal: [line(0)], declaration: DECLARATION, mitm: [{ t: '10:00:00', method: 'GET', host: 'gate.mnemosyne-os.com', port: 443, path: '/api/credits/balance' }], args: {} });
  assert.equal(r.requests.matched, 1);
  assert.equal(r.notes.length, 1);
});

test('an address the app says the person chose is listed apart, never as a discrepancy; an unnamed one still is', () => {
  const journal = [
    line(0, { host: 'feeds.example.org', path: '/rss.xml', reason: 'person.address', origin: 'feed' }),
    line(1, { host: 'feeds.example.org', path: '/a.png', reason: 'person.address', origin: 'remote-image' }),
    line(2, { host: 'imap.example.org', port: 993, via: 'socket', method: 'CONNECT', path: '/', reason: 'person.address', origin: 'mail' }),
  ];
  const mitm = [seen(0.1, { host: 'feeds.example.org', path: '/rss.xml' }), seen(1.1, { host: 'feeds.example.org', path: '/a.png' })];
  const r = buildReport({ journal, declaration: DECLARATION, mitm, args: {} });
  assert.deepEqual(r.personChosen, [
    { host: 'feeds.example.org', count: 2, origins: ['feed', 'remote-image'], via: ['fetch'] },
    { host: 'imap.example.org', count: 1, origins: ['mail'], via: ['socket'] },
  ]);
  assert.deepEqual(r.requests.undeclaredHosts, []);
  assert.equal(r.discrepancies, 0);
  assert.match(formatReport(r), /Addresses the app says the person chose/);
  // The same host seen by the proxy with NO journal line naming it stays a finding.
  const bare = buildReport({ journal: [], declaration: DECLARATION, mitm: [seen(0.1, { host: 'feeds.example.org', path: '/rss.xml' })], args: {} });
  assert.deepEqual(bare.requests.undeclaredHosts, ['feeds.example.org']);
  assert.ok(bare.discrepancies > 0);
});

test('a request the strict mode refused is listed as refused, not as a discrepancy; one the proxy still saw is', () => {
  const refused = line(5, { host: 'tracker.example', path: '/collect', reason: null, blocked: true, status: null, error: 'EGRESS_BLOCKED' });
  const quiet = buildReport({ journal: [line(0), refused], declaration: DECLARATION, mitm: [seen(0)], args: {} });
  assert.equal(quiet.blockedLines.length, 1);
  assert.equal(quiet.unexplainedLines.length, 0);
  assert.equal(quiet.discrepancies, 0);
  assert.match(formatReport(quiet), /Requests the app refused \(strict mode\)/);
  // The journal says refused and the proxy saw the request leave: that is a finding.
  const leaked = buildReport({ journal: [line(0), refused], declaration: DECLARATION, mitm: [seen(0), seen(5, { host: 'tracker.example', path: '/collect' })], args: {} });
  assert.deepEqual(leaked.requests.undeclaredHosts, ['tracker.example']);
  assert.ok(leaked.discrepancies > 0);
});

test('a folded line explains as many requests of its burst as its count, and no more', () => {
  const burst = { host: 'rr4.video.example', path: '/videoplayback', reason: 'embedded.page', via: 'chromium', origin: 'embed:player.example' };
  const journal = [
    line(0, burst),
    line(1, { ...burst, path: ':folded', count: 2 }),
  ];
  const proxy = [0.1, 5, 20, 40].map((s) => seen(s, { host: 'rr4.video.example', path: '/videoplayback' }));
  const r = compareRequests(journal, proxy);
  assert.equal(r.matched.length, 1);
  assert.equal(r.folded.length, 2);
  assert.equal(r.missing.length, 1);
  assert.equal(r.journalOnly.length, 0);
  // Another host, or a request long after the burst, is not explained by it.
  const late = compareRequests(journal, [seen(0.1, { host: 'rr4.video.example', path: '/videoplayback' }), seen(400, { host: 'rr4.video.example', path: '/videoplayback' })]);
  assert.equal(late.folded.length, 0);
  assert.equal(late.missing.length, 1);
});

test('listening ports beyond the machine and UDP sockets are listed', () => {
  const tcp = { events: [], dns: {}, listen: [{ addr: '0.0.0.0', port: 8443, proc: 'a.exe' }, { addr: '127.0.0.1', port: 7439, proc: 'a.exe' }, { addr: '192.168.1.4', port: 9000, proc: 'a.exe' }], udp: [{ addr: '0.0.0.0', lport: 5353, proc: 'a.exe' }] };
  const r = buildReport({ journal: [], declaration: DECLARATION, tcp, args: {} });
  assert.deepEqual(r.listening.filter((l) => l.beyondThisMachine).map((l) => l.port), [8443, 9000]);
  assert.equal(r.udp.length, 1);
});

test('arguments: a flag without a value, a bad date and a stray word are refused', () => {
  assert.throws(() => parseArgs(['--journal']), /needs a value/);
  assert.throws(() => parseArgs(['--since', 'yesterday']), /ISO date/);
  assert.throws(() => parseArgs(['stray']), /unexpected argument/);
  assert.throws(() => parseArgs(['--tolerance', 'x']), /number of seconds/);
  assert.deepEqual(parseArgs(['--journal', 'a', '--json']), { journal: 'a', json: true });
});

test('unparsable lines are counted, a byte-order mark is not one of them', () => {
  const bom = String.fromCharCode(0xFEFF);
  const p = parseJsonLines(`${bom}{"a":1}\r\nnot json\n\n{"b":2}\n`);
  assert.equal(p.rows.length, 2);
  assert.equal(p.skipped, 1);
});

test('end to end on files: exit 0 when clean, 1 on a finding, 2 when it cannot run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-compare-'));
  try {
    const strip = ({ _t, ...rest }) => rest;
    const journal = join(dir, 'egress.jsonl');
    writeFileSync(`${journal}.1`, `${JSON.stringify(strip(line(0)))}\n`);
    writeFileSync(journal, `${JSON.stringify(strip(line(60)))}\nbroken\n`);
    assert.equal(readJournal(journal).rows.length, 2);
    assert.equal(readJournal(journal).skipped, 1);
    const declaration = join(dir, 'egress-declaration.json');
    writeFileSync(declaration, JSON.stringify(DECLARATION));
    const mitm = join(dir, 'mitm-names.jsonl');
    writeFileSync(mitm, `${JSON.stringify(seen(0.1))}\n${JSON.stringify(seen(60.2))}\n`);
    const quiet = (fn) => { const log = console.log; const err = console.error; console.log = () => {}; console.error = () => {}; try { return fn(); } finally { console.log = log; console.error = err; } };
    assert.equal(quiet(() => main(['--journal', journal, '--declaration', declaration, '--mitm', mitm])), 0);
    writeFileSync(mitm, `${JSON.stringify(seen(0.1))}\n${JSON.stringify(seen(5, { path: '/api/unknown' }))}\n`);
    assert.equal(quiet(() => main(['--journal', journal, '--declaration', declaration, '--mitm', mitm, '--json'])), 1);
    assert.equal(quiet(() => main(['--journal', join(dir, 'absent.jsonl'), '--declaration', declaration])), 2);
    assert.equal(quiet(() => main(['--declaration', declaration])), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
