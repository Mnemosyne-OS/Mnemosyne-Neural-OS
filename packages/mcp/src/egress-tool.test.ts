/**
 * egress-tool.test.ts — the three diagnostic-port tools render what the app
 * hands back, say where the person opens a closed port, and always say the
 * journal is the app's own statement.
 */
import { test } from 'node:test';
import assert   from 'node:assert/strict';
import {
  handleEgressExpected, handleEgressJournal, handleEgressUnexpected,
  renderEgressExpected, renderEgressJournal, renderEgressUnexpected, type EgressLine,
} from './egress-tool.js';

const line = (over: Partial<EgressLine> = {}): EgressLine => ({
  at: '2026-12-04T11:30:00.000Z', via: 'fetch', thread: 'main', method: 'GET', scheme: 'https', host: 'gate.mnemosyne-os.com', port: 443,
  path: '/api/catalog', queryNames: ['lang'], reason: 'catalog', caller: null, sentBytes: 0, receivedBytes: 2048, status: 200, error: null,
  bodySha256: null, bodyKind: 'none', redirected: false, finalHost: null, ms: 10, partial: false, ...over,
});

test('a closed port says where the person opens it, for each tool', () => {
  for (const text of [
    renderEgressJournal({ ok: false, error: 'PORT_OFF' }),
    renderEgressExpected({ ok: false, error: 'PORT_OFF' }),
    renderEgressUnexpected({ ok: false, error: 'PORT_OFF' }),
  ]) {
    assert.match(text, /closed/);
    assert.match(text, /Settings › Governance › Diagnostic port/);
    assert.match(text, /an agent cannot/);
  }
});

test('any other error is named as it came', () => {
  assert.match(renderEgressJournal({ ok: false, error: 'SCOPE_DENIED' }), /SCOPE_DENIED/);
});

test('renderEgressJournal lists each request with its reason, and flags an undeclared one', () => {
  const text = renderEgressJournal({
    ok: true, since: 's', until: 'u', truncated: false, skipped: 0,
    entries: [line(), line({ host: 'tracker.example', reason: null, status: null, error: 'TypeError', receivedBytes: null })],
  });
  assert.match(text, /2 requests/);
  assert.match(text, /GET gate\.mnemosyne-os\.com\/api\/catalog\?lang → 200/);
  assert.match(text, /reason catalog/);
  assert.match(text, /tracker\.example.*failed \(TypeError\)/);
  assert.match(text, /UNDECLARED/);
  assert.match(text, /written by the app about itself/);
});

test('renderEgressJournal says what an empty window does not cover', () => {
  assert.match(renderEgressJournal({ ok: true, since: 's', until: 'u', entries: [] }), /not covered yet/);
});

test('renderEgressUnexpected leads with the undeclared hosts and warns they may be the person\'s own', () => {
  const text = renderEgressUnexpected({
    ok: true, since: 's', until: 'u', total: 3,
    undeclared: [{ host: 'mail.example', count: 2, firstAt: 'a', lastAt: 'b', methods: ['GET'], sentBytes: 0, receivedBytes: 10, callers: [], paths: ['/'] }],
    founderOnly: [], byReason: { catalog: 1 },
  });
  assert.match(text, /1 host no declared reason explains/);
  assert.match(text, /mail\.example: 2 requests/);
  assert.match(text, /ask them before calling it a leak/);
  assert.match(text, /catalog 1/);
});

test('renderEgressUnexpected says « no undeclared host » plainly', () => {
  assert.match(renderEgressUnexpected({ ok: true, total: 0, undeclared: [], founderOnly: [], byReason: {} }), /No undeclared host/);
});

test('the handlers call their own RPC with the app id and the window', async () => {
  const calls: Array<[string, unknown]> = [];
  const client = { _rpc: async (method: string, params: unknown) => {
    calls.push([method, params]);
    return { ok: true, entries: [], reasons: [], undeclared: [], founderOnly: [], byReason: {} };
  } } as never;
  await handleEgressJournal(client, 'mcp', { minutes: 30, host: ' x.example ', limit: 5, junk: 1 });
  assert.deepEqual(calls.at(-1), ['sdk.egress.journal', { appId: 'mcp', minutes: 30, host: 'x.example', limit: 5 }]);
  await handleEgressExpected(client, 'mcp');
  assert.deepEqual(calls.at(-1), ['sdk.egress.expected', { appId: 'mcp' }]);
  await handleEgressUnexpected(client, 'mcp', { minutes: 'all' });
  assert.deepEqual(calls.at(-1), ['sdk.egress.unexpected', { appId: 'mcp' }]);
});

test('renderEgressExpected gives hosts and how to turn each off', () => {
  const text = renderEgressExpected({ ok: true, reasons: [
    { id: 'person.address', kind: 'person', hosts: [], trigger: 'setting', data: [], turnOff: null, what: 'Mail.' },
  ] });
  assert.match(text, /person\.address \[person, on setting\]/);
  assert.match(text, /an address the person chose/);
  assert.match(text, /cannot be turned off/);
});
