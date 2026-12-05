/**
 * egress-tool — the diagnostic port of Mnemosyne OS (doc 284 §3.2, lot 5):
 * three read-only tools over what the app sent on the network.
 *
 *   journal    — the app's own journal of requests that left the machine,
 *                over a window: host, method, path without query values,
 *                sizes, status, body hash, declared reason. Never a body.
 *   expected   — the declared destinations: each reason, its hosts, what it
 *                sends, when, and where the person turns it off.
 *   unexpected — the hosts no declared reason explains, and the founder-only
 *                calls that should not happen on a non-founder machine.
 *
 * The port is OFF until the person opens it in Settings › Governance › Diagnostic port.
 * An agent cannot open it; the answer says where the person does.
 *
 * 🎭 The journal is written by the app about itself. It is a statement to
 * compare against an outside capture (tools/egress-check), never a proof on
 * its own: every answer says so.
 */

export interface EgressRpcClient {
  _rpc<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface EgressLine {
  at: string; via: string; thread: string; method: string; scheme: string; host: string; port: number;
  path: string; queryNames: string[]; reason: string | null; caller: string | null;
  sentBytes: number | null; receivedBytes: number | null; status: number | null; error: string | null;
  bodySha256: string | null; bodyKind: string; redirected: boolean; finalHost: string | null; ms: number; partial: boolean;
}

export interface EgressJournalResult {
  ok: boolean; error?: string;
  since?: string; until?: string; entries?: EgressLine[]; truncated?: boolean; skipped?: number;
}

export interface EgressReasonLine {
  id: string; kind: string; hosts: string[]; paths?: string[]; pathIncludes?: string[];
  trigger: string; data: string[]; turnOff: string | null; what: string;
}

export interface EgressExpectedResult { ok: boolean; error?: string; reasons?: EgressReasonLine[] }

export interface EgressHostSummary {
  host: string; count: number; firstAt: string; lastAt: string; methods: string[];
  sentBytes: number; receivedBytes: number; callers: string[]; paths: string[];
}

export interface EgressUnexpectedResult {
  ok: boolean; error?: string;
  since?: string; until?: string; total?: number;
  undeclared?: EgressHostSummary[]; founderOnly?: EgressHostSummary[];
  byReason?: Record<string, number>; truncated?: boolean;
}

const SELF_REPORT = 'This journal is written by the app about itself: compare it with a capture taken outside the app (tools/egress-check/AGENT-AUDIT.md) before you conclude anything.';

/** What every tool answers while the person has not opened the port. */
export function portOffText(): string {
  return 'The diagnostic port is closed. The person opens it in Mnemosyne OS, Settings › Governance › Diagnostic port; an agent cannot. While it is open, a pill shows in the app\'s title bar. Ask them to open it if they want you to read what the app sends over the network.';
}

function failure(result: { error?: string }, what: string): string {
  if (result.error === 'PORT_OFF') return portOffText();
  return `The app could not hand over ${what}: ${result.error ?? 'unknown error'}.`;
}

function kb(n: number | null): string {
  if (n === null) return '?';
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

function windowArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof args['minutes'] === 'number' && Number.isFinite(args['minutes'])) out['minutes'] = args['minutes'];
  return out;
}

/** Text an agent reads for `mnemosyne_egress_journal`: one entry per request, or why the app gave none. */
export function renderEgressJournal(result: EgressJournalResult): string {
  if (!result.ok) return failure(result, 'its network journal');
  const entries = result.entries ?? [];
  const head = `Network journal of Mnemosyne OS, ${result.since} to ${result.until}: ${entries.length} request${entries.length === 1 ? '' : 's'}`
    + `${result.truncated ? ' (the most recent; more matched)' : ''}${result.skipped ? `, ${result.skipped} unreadable line(s) skipped` : ''}.`;
  if (entries.length === 0) {
    return `${head}\nNothing left the machine through the journaled paths in this window. Loopback traffic is not journaled; raw sockets (mail, FTP, libp2p peers), Python sidecars, Chromium pages, the app updater (electron-updater), the Whisper worker's first model download and Node's https module are not covered yet.\n${SELF_REPORT}`;
  }
  const lines = entries.map((e) => {
    const q = e.queryNames.length ? `?${e.queryNames.join('&')}` : '';
    const status = e.status === null ? `failed (${e.error ?? 'no answer'})` : String(e.status);
    const extra = [
      e.reason ? `reason ${e.reason}` : 'UNDECLARED',
      `sent ${kb(e.sentBytes)}`, `received ${kb(e.receivedBytes)}${e.partial ? ' (partial)' : ''}`,
      e.bodySha256 ? `body sha256 ${e.bodySha256.slice(0, 16)}…` : `body ${e.bodyKind}`,
      e.redirected && e.finalHost ? `ended at ${e.finalHost}` : null,
      e.thread === 'worker' ? 'worker thread' : null,
      e.via !== 'fetch' ? e.via : null,
    ].filter(Boolean).join(' · ');
    return `- ${e.at} ${e.method} ${e.host}${e.port !== 443 && e.port !== 80 ? `:${e.port}` : ''}${e.path}${q} → ${status}\n    ${extra}`;
  });
  return `${head}\n${lines.join('\n')}\n${SELF_REPORT}`;
}

/** Text for `mnemosyne_egress_expected`: every declared reason with its hosts, data and off switch. */
export function renderEgressExpected(result: EgressExpectedResult): string {
  if (!result.ok) return failure(result, 'its declared destinations');
  const reasons = result.reasons ?? [];
  const lines = reasons.map((r) => {
    const hosts = r.hosts.length ? r.hosts.join(', ') : '(an address the person chose)';
    // A path that satisfies EITHER list matches: say both.
    const scopes = [
      r.paths?.length ? `paths ${r.paths.join(', ')}` : '',
      r.pathIncludes?.length ? `paths containing ${r.pathIncludes.join(', ')}` : '',
    ].filter(Boolean);
    const scope = scopes.length ? ` ${scopes.join(', or ')}` : '';
    const data = r.data.length ? r.data.join('; ') : 'no personal data';
    return `- ${r.id} [${r.kind}, on ${r.trigger}]: ${r.what}\n    hosts: ${hosts}${scope}\n    sends: ${data}\n    turn off: ${r.turnOff ?? 'cannot be turned off'}`;
  });
  return `Destinations Mnemosyne OS declares (${reasons.length} reasons). A request that matches none of them is a finding; a host marked founder should only appear on the founders' machines.\n${lines.join('\n')}`;
}

function hostLine(h: EgressHostSummary): string {
  const callers = h.callers.length ? `\n    callers: ${h.callers.join('; ')}` : '';
  return `- ${h.host}: ${h.count} request${h.count === 1 ? '' : 's'} (${h.methods.join(', ')}), sent ${kb(h.sentBytes)}, received ${kb(h.receivedBytes)}, ${h.firstAt} to ${h.lastAt}\n    paths: ${h.paths.join(', ')}${callers}`;
}

/** Text for `mnemosyne_egress_unexpected`: hosts no reason explains, then founder-only calls. */
export function renderEgressUnexpected(result: EgressUnexpectedResult): string {
  if (!result.ok) return failure(result, 'its summary of unexpected hosts');
  const undeclared = result.undeclared ?? [];
  const founder = result.founderOnly ?? [];
  const head = `Unexpected destinations, ${result.since} to ${result.until}, over ${result.total ?? 0} journaled request${result.total === 1 ? '' : 's'}${result.truncated ? ' (the most recent 5000)' : ''}.`;
  const parts: string[] = [head];
  parts.push(undeclared.length === 0
    ? 'No undeclared host: every journaled request matched a declared reason.'
    : `${undeclared.length} host${undeclared.length === 1 ? '' : 's'} no declared reason explains. Some may be an address the person configured (their mail server, their own model server): ask them before calling it a leak.\n${undeclared.map(hostLine).join('\n')}`);
  if (founder.length > 0) {
    parts.push(`Founder-only calls (should not appear unless this is a founder's machine):\n${founder.map(hostLine).join('\n')}`);
  }
  const byReason = Object.entries(result.byReason ?? {}).sort((a, b) => b[1] - a[1]);
  if (byReason.length > 0) parts.push(`Declared reasons seen: ${byReason.map(([id, n]) => `${id} ${n}`).join(', ')}.`);
  parts.push(SELF_REPORT);
  return parts.join('\n');
}

/** Asks the app for its journal (optional `minutes`, `host`, `limit`) and renders it. */
export async function handleEgressJournal(client: EgressRpcClient, appId: string, args: Record<string, unknown>): Promise<string> {
  const params: Record<string, unknown> = { appId, ...windowArgs(args) };
  if (typeof args['host'] === 'string' && args['host'].trim()) params['host'] = args['host'].trim();
  if (typeof args['limit'] === 'number' && Number.isFinite(args['limit'])) params['limit'] = args['limit'];
  return renderEgressJournal(await client._rpc<EgressJournalResult>('sdk.egress.journal', params));
}

/** Asks the app for its declared destinations and renders them. */
export async function handleEgressExpected(client: EgressRpcClient, appId: string): Promise<string> {
  return renderEgressExpected(await client._rpc<EgressExpectedResult>('sdk.egress.expected', { appId }));
}

/** Asks the app for the hosts in its journal that no declared reason explains, and renders them. */
export async function handleEgressUnexpected(client: EgressRpcClient, appId: string, args: Record<string, unknown>): Promise<string> {
  return renderEgressUnexpected(await client._rpc<EgressUnexpectedResult>('sdk.egress.unexpected', { appId, ...windowArgs(args) }));
}
