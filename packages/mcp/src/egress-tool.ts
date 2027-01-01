/**
 * egress-tool — the diagnostic port of Mnemosyne OS (doc 284 §3.2, lot 5):
 * three read-only tools over what the app sent on the network.
 *
 *   journal    — the app's own journal of what left the machine, over a
 *                window: host, method, path without query values, sizes,
 *                status, body hash, declared reason, the channel (`via`)
 *                and who asked (`origin`). One line per request; per
 *                connection for mail and FTP; per run for a process the
 *                app started. Never a body.
 *   expected   — the declared destinations: each reason, its hosts, what it
 *                sends, when, and where the person turns it off.
 *   unexpected — the hosts no declared reason explains, the founder-only
 *                calls that should not happen on a non-founder machine,
 *                and apart: the addresses the person chose, and what the
 *                strict mode refused.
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
  /** Who asked, when the app sent for someone else (`mail`, `feed`, `cartridge:<id>`). Absent on app 2.4.5 and before. */
  origin?: string | null;
  /** True when the strict mode refused the request: nothing was sent. */
  blocked?: boolean;
  /** How many requests the line stands for, when a burst was folded into it. */
  count?: number;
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
  /** The channels that reached the host, and who asked. Absent on an older app. */
  via?: string[]; origins?: string[];
}

export interface EgressUnexpectedResult {
  ok: boolean; error?: string;
  since?: string; until?: string; total?: number;
  undeclared?: EgressHostSummary[]; founderOnly?: EgressHostSummary[];
  /** Addresses the app says the person chose, and requests the strict mode refused. Absent on an older app. */
  personChosen?: EgressHostSummary[]; blocked?: EgressHostSummary[];
  byReason?: Record<string, number>; truncated?: boolean;
}

/** What no line of the journal holds. Said with an empty window, so an empty answer is not read as « nothing left ». */
export const NOT_IN_THE_JOURNAL = 'Not in the journal: loopback traffic, DNS lookups, the bytes of the processes the app starts (git, pip, docker, a Python engine: one line per run names the hosts, not the sizes), the person\'s own browsing in the app\'s capture browser, and the sockets two bundled libraries open by themselves (peer sync beyond the dial the app asked for, the founders\' wallet library).';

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

/**
 * How a line ended. A refusal first: the strict mode stopped it before it left.
 * A connection (mail, FTP) or a process run carries no HTTP status: one that
 * ended without an error did not fail.
 */
function outcome(e: EgressLine): string {
  if (e.blocked) return 'REFUSED by the strict mode (nothing was sent)';
  if (e.status !== null) return String(e.status);
  if (e.error) return `failed (${e.error})`;
  if (e.via === 'socket' || e.via === 'child') return 'done (no HTTP status on this channel)';
  return 'failed (no answer)';
}

/** Text an agent reads for `mnemosyne_egress_journal`: one entry per request, or why the app gave none. */
export function renderEgressJournal(result: EgressJournalResult): string {
  if (!result.ok) return failure(result, 'its network journal');
  const entries = result.entries ?? [];
  const head = `Network journal of Mnemosyne OS, ${result.since} to ${result.until}: ${entries.length} request${entries.length === 1 ? '' : 's'}`
    + `${result.truncated ? ' (the most recent; more matched)' : ''}${result.skipped ? `, ${result.skipped} unreadable line(s) skipped` : ''}.`;
  if (entries.length === 0) {
    return `${head}\nNo line in this window. ${NOT_IN_THE_JOURNAL}\n${SELF_REPORT}`;
  }
  const lines = entries.map((e) => {
    const q = e.queryNames.length ? `?${e.queryNames.join('&')}` : '';
    const status = outcome(e);
    const extra = [
      e.reason ? (e.reason === 'person.address' ? 'an address the person chose' : `reason ${e.reason}`) : 'UNDECLARED',
      e.origin ? `asked by ${e.origin}` : null,
      e.count && e.count > 1 ? `stands for ${e.count} requests` : null,
      // A process the app started sends by itself: the app does not see its bytes.
      e.via === 'child' ? 'sizes not seen (a process the app started)' : `sent ${kb(e.sentBytes)}`,
      e.via === 'child' ? null : `received ${kb(e.receivedBytes)}${e.partial ? ' (partial)' : ''}`,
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
  const via = h.via?.length ? `, via ${h.via.join(', ')}` : '';
  const origins = h.origins?.length ? `\n    asked by: ${h.origins.join('; ')}` : '';
  return `- ${h.host}: ${h.count} request${h.count === 1 ? '' : 's'} (${h.methods.join(', ')})${via}, sent ${kb(h.sentBytes)}, received ${kb(h.receivedBytes)}, ${h.firstAt} to ${h.lastAt}\n    paths: ${h.paths.join(', ')}${origins}${callers}`;
}

/** Text for `mnemosyne_egress_unexpected`: hosts no reason explains, founder-only calls, then what is not a finding (refusals, the person's own addresses). */
export function renderEgressUnexpected(result: EgressUnexpectedResult): string {
  if (!result.ok) return failure(result, 'its summary of unexpected hosts');
  const undeclared = result.undeclared ?? [];
  const founder = result.founderOnly ?? [];
  const head = `Unexpected destinations, ${result.since} to ${result.until}, over ${result.total ?? 0} journaled request${result.total === 1 ? '' : 's'}${result.truncated ? ' (the most recent 5000)' : ''}.`;
  const parts: string[] = [head];
  parts.push(undeclared.length === 0
    ? 'No undeclared host: every journaled request matched a declared reason.'
    : `${undeclared.length} host${undeclared.length === 1 ? '' : 's'} no declared reason explains. ${result.personChosen === undefined
      ? 'Some may be an address the person configured (their mail server, their own model server): ask them before calling it a leak.'
      : 'The addresses the app knows the person chose are listed apart, below. Ask the person about these ones before calling one a leak.'}\n${undeclared.map(hostLine).join('\n')}`);
  if (founder.length > 0) {
    parts.push(`Founder-only calls (should not appear unless this is a founder's machine):\n${founder.map(hostLine).join('\n')}`);
  }
  const blocked = result.blocked ?? [];
  if (blocked.length > 0) {
    parts.push(`Refused by the strict mode (the person turned it on): these requests were not sent.\n${blocked.map(hostLine).join('\n')}`);
  }
  const chosen = result.personChosen ?? [];
  if (chosen.length > 0) {
    parts.push(`Addresses the person chose in the app (their mail server, a feed, their own model server, a host a cartridge declares). Not findings: a list to check against what the person configured.\n${chosen.map(hostLine).join('\n')}`);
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
