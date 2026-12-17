// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The two cartridge actions behind "keep this conversation" (doc 132 lot 1).
 *
 *   - `agent.keepDestinations` lists the vaults a session can be kept in: the
 *     ones with a watched folder that accepts `.md`. It reuses the capture
 *     picker's list (`capture:destinations`) instead of a channel of its own.
 *   - `agent.keepConversations` renders, scans and writes the sessions, in
 *     main. The floor lives there: a Claude Code `.jsonl` only, a vault that
 *     watches Markdown only.
 *
 * Neither throws across the bridge: a refusal is a plain result.
 */

export interface KeepDestination { workspaceId: string; name: string }

export type KeepDestinationsResponse =
  | { success: true; vaults: KeepDestination[] }
  | { success: false; error: string };

/** The most sessions one call accepts on this side, matching main's MAX_SESSIONS. */
const MAX_ITEMS = 50;

/**
 * Deadlines (rule 9). A keep reads and renders up to 50 transcripts, and a
 * rule pass up to 25 per rule, so those two get room; the reads get the
 * default. A late answer is dropped by the caller, never painted.
 *
 * ⚠️ `agent.keepRuleSet` has NO deadline on purpose: it waits for the human in
 * the app's native dialog, and a timer would cancel someone who is reading it.
 */
const READ_MS = 15_000;
const KEEP_MS = 180_000;
const RUN_MS = 300_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** Vaults whose watched folders take Markdown. An empty list is a real answer. */
export async function agentKeepDestinations(): Promise<KeepDestinationsResponse> {
  try {
    const res = await withTimeout(window.mnemo.capture.destinations(), READ_MS);
    if (!res?.success || !res.data) return { success: false, error: res?.error ?? 'DESTINATIONS_UNAVAILABLE' };
    const vaults = res.data.vaults
      .filter((v) => v.extensions.some((x) => x.toLowerCase() === '.md'))
      .map((v) => ({ workspaceId: v.workspaceId, name: v.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { success: true, vaults };
  } catch (err) {
    console.error('[agent-keep] destinations failed:', err);
    return { success: false, error: String(err) };
  }
}

/** Keeps the named sessions in the named vault. One result per session, in order. */
export async function agentKeepConversations(payload: unknown): Promise<
  { success: true; dir: string; results: unknown[] } | { success: false; error: string }
> {
  const p = (payload ?? {}) as { workspaceId?: unknown; items?: unknown };
  const workspaceId = typeof p.workspaceId === 'string' ? p.workspaceId : '';
  if (!workspaceId) return { success: false, error: 'agent.keepConversations: "workspaceId" is required' };
  const raw = Array.isArray(p.items) ? p.items : [];
  const items = raw
    .map((it) => it as { transcript?: unknown; title?: unknown })
    .filter((it) => typeof it?.transcript === 'string' && it.transcript.trim())
    .map((it) => ({ transcript: (it.transcript as string).trim(), ...(typeof it.title === 'string' ? { title: it.title } : {}) }));
  if (items.length === 0) return { success: false, error: 'agent.keepConversations: "items" is empty' };
  if (items.length > MAX_ITEMS) return { success: false, error: 'TOO_MANY_SESSIONS' };
  try {
    const res = await withTimeout(window.mnemo.cockpit.keepConversations({ workspaceId, items }), KEEP_MS);
    if (res?.success && res.data) return { success: true, dir: res.data.dir, results: res.data.results };
    return { success: false, error: res?.error ?? 'KEEP_REFUSED' };
  } catch (err) {
    console.error('[agent-keep] keep failed:', err);
    return { success: false, error: String(err) };
  }
}

/** The standing rules with their last receipts. */
export async function agentKeepRules(): Promise<{ success: true; rules: unknown[] } | { success: false; error: string }> {
  try {
    const res = await withTimeout(window.mnemo.cockpit.keepRules(), READ_MS);
    if (res?.success && res.data) return { success: true, rules: res.data.rules };
    return { success: false, error: res?.error ?? 'RULES_UNAVAILABLE' };
  } catch (err) {
    console.error('[agent-keep] rules failed:', err);
    return { success: false, error: String(err) };
  }
}

/** Asks for a rule. Main asks the human in its own dialog; DECLINED is a plain answer. */
export async function agentKeepRuleSet(payload: unknown): Promise<{ success: true; rule: unknown } | { success: false; error: string }> {
  const p = (payload ?? {}) as { projectDir?: unknown; workspaceId?: unknown; vaultName?: unknown };
  const projectDir = typeof p.projectDir === 'string' ? p.projectDir.trim() : '';
  const workspaceId = typeof p.workspaceId === 'string' ? p.workspaceId : '';
  if (!projectDir || !workspaceId) return { success: false, error: 'agent.keepRuleSet: "projectDir" and "workspaceId" are required' };
  try {
    const res = await window.mnemo.cockpit.keepRuleSet({
      projectDir, workspaceId, ...(typeof p.vaultName === 'string' ? { vaultName: p.vaultName } : {}),
    });
    if (res?.success && res.data) return { success: true, rule: res.data.rule };
    return { success: false, error: res?.error ?? 'RULE_REFUSED' };
  } catch (err) {
    console.error('[agent-keep] rule set failed:', err);
    return { success: false, error: String(err) };
  }
}

/** Removes a rule. What it kept stays in the vault. */
export async function agentKeepRuleRevoke(payload: unknown): Promise<{ success: boolean; error?: string }> {
  const id = typeof (payload as { id?: unknown })?.id === 'string' ? (payload as { id: string }).id : '';
  if (!id) return { success: false, error: 'agent.keepRuleRevoke: "id" is required' };
  try {
    const res = await withTimeout(window.mnemo.cockpit.keepRuleRevoke({ id }), READ_MS);
    return res?.success ? { success: true } : { success: false, error: res?.error ?? 'REVOKE_REFUSED' };
  } catch (err) {
    console.error('[agent-keep] revoke failed:', err);
    return { success: false, error: String(err) };
  }
}

/** Runs every rule now; answers when the pass is done, or TIMEOUT. */
export async function agentKeepRuleRun(): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await withTimeout(window.mnemo.cockpit.keepRuleRun(), RUN_MS);
    return res?.success ? { success: true } : { success: false, error: res?.error ?? 'RUN_REFUSED' };
  } catch (err) {
    console.error('[agent-keep] run failed:', err);
    return { success: false, error: String(err) };
  }
}
