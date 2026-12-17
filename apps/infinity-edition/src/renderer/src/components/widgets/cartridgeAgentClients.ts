// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeAgentClients — the cartridge windows of THIS renderer that take
 * agent calls (doc 149), and the one listener that hands main's calls to them.
 *
 * Each window registers the actions its cartridge serves; the registry tells
 * main the union per cartridge (`cartridgeAgent.serve`), so main sends a call
 * to the right window and answers `NOT_OPEN` at once when none serves it.
 * A call that arrives for an action no window serves any more (closed in the
 * meantime) is answered, never left to main's deadline.
 *
 * @module components/widgets/cartridgeAgentClients
 */

export interface AgentCallResult { ok: boolean; result?: unknown; error?: string }

export interface AgentClient {
  cartridgeId: string;
  actions: ReadonlySet<string>;
  call: (action: string, args: Record<string, unknown>) => Promise<AgentCallResult>;
}

const clients = new Map<number, AgentClient>();
let seq = 0;
let stopListening: (() => void) | null = null;

/** Tells main which actions of this cartridge this window serves now (empty = none). */
function announce(cartridgeId: string): void {
  const actions = new Set<string>();
  for (const c of clients.values()) if (c.cartridgeId === cartridgeId) c.actions.forEach((a) => actions.add(a));
  try {
    window.mnemo.cartridgeAgent.serve({ cartridgeId, actions: [...actions] });
  } catch (err) {
    console.warn('[CARTRIDGE-AGENT] main could not be told what this window serves:', err);
  }
}

function ensureListening(): void {
  if (stopListening) return;
  stopListening = window.mnemo.cartridgeAgent.onCall((req) => {
    const { callId, cartridgeId, action, args } = req;
    const done = (r: AgentCallResult) => window.mnemo.cartridgeAgent.callDone({ callId, ...r });
    const client = [...clients.values()].find((c) => c.cartridgeId === cartridgeId && c.actions.has(action));
    if (!client) { done({ ok: false, error: 'NOT_OPEN: the window that served this action has closed' }); return; }
    client.call(action, args && typeof args === 'object' ? args : {}).then(done, (err: unknown) => {
      done({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
  });
}

/** Registers a window's actions; the returned function withdraws them. */
export function registerAgentClient(client: AgentClient): () => void {
  const key = ++seq;
  clients.set(key, client);
  ensureListening();
  announce(client.cartridgeId);
  return () => {
    if (!clients.delete(key)) return;
    announce(client.cartridgeId);
  };
}

/**
 * Calls an action served by a window of THIS renderer, without going through
 * main: the person's own routines (doc 154 lot 5) run the board's actions
 * (`switchDesktop`, `openWindow`, `closeWindow`, `windows`) exactly as an
 * agent would, so each step answers done or a named refusal. Not served here
 * (a secondary window, a canvas not mounted) = `NOT_SERVED`, never a silence.
 */
export async function callLocalAgentClient(
  cartridgeId: string, action: string, args: Record<string, unknown> = {}, timeoutMs: number = LOCAL_CALL_TIMEOUT_MS,
): Promise<AgentCallResult> {
  const client = [...clients.values()].find((c) => c.cartridgeId === cartridgeId && c.actions.has(action));
  if (!client) return { ok: false, error: `NOT_SERVED: no window of this app serves ${cartridgeId}.${action}` };
  // Rule 9: its own ceiling, the timer cleared whichever side wins.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      client.call(action, args),
      new Promise<AgentCallResult>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, error: `TIMEOUT: ${cartridgeId}.${action} did not answer in ${Math.round(timeoutMs / 1000)} s` }), timeoutMs);
      }),
    ]);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/** A local call answers in milliseconds; past this the window is not answering. */
export const LOCAL_CALL_TIMEOUT_MS = 15_000;

/** Tests only. */
export function __resetAgentClients(): void {
  clients.clear();
  stopListening?.();
  stopListening = null;
}
