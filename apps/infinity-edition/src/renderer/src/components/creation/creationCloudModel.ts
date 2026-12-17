// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationCloudModel.ts — the person's choice of roles sent to their cloud model on
 * the creation screen (main: creation/creationCloudChoice), kept for the next time.
 * Pure but for the storage, which is a comfort: an unreadable one means all local.
 */

export type CloudRole = 'plan' | 'section' | 'escalate';
export const CLOUD_ROLES: readonly CloudRole[] = ['plan', 'section', 'escalate'];

/**
 * The roles that go to the cloud, and the cloud model ('' = the provider's own). `provider` is the
 * one the model was typed for: a model id means nothing on another provider (see {@link pickOn}).
 */
export interface CloudPick { roles: CloudRole[]; model: string; provider?: string; capUsd?: number }

export const NO_CLOUD: CloudPick = { roles: [], model: '' };

/** Providers that choose the model server-side: no model is typed or sent (Mnemosyne Cloud). */
export const SERVER_PICKS_MODEL: readonly string[] = ['mnemo'];

const KEY = 'mnemo.creation.cloudPick';

/**
 * The pick as it applies on the active provider: its model only when it was typed for that one
 * provider, and never on a provider that picks its own. Without this, a model kept from OpenRouter
 * would leave on Mnemosyne Cloud, which swaps any unknown name for its default model in silence.
 */
export function pickOn(pick: CloudPick, provider: string | null): CloudPick {
  const keep = !!provider && pick.provider === provider && !SERVER_PICKS_MODEL.includes(provider);
  return keep || !pick.model ? pick : { ...pick, model: '' };
}

/** The pick as last kept; all local when none or unreadable. */
export function readCloudPick(): CloudPick {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return NO_CLOUD;
    const v = JSON.parse(raw) as { roles?: unknown; model?: unknown; provider?: unknown; capUsd?: unknown };
    const roles = Array.isArray(v.roles) ? CLOUD_ROLES.filter((r) => (v.roles as unknown[]).includes(r)) : [];
    return {
      roles, model: typeof v.model === 'string' ? v.model.slice(0, 200) : '',
      ...(typeof v.provider === 'string' ? { provider: v.provider } : {}),
      ...(typeof v.capUsd === 'number' && Number.isFinite(v.capUsd) ? { capUsd: v.capUsd } : {}),
    };
  } catch (err) {
    console.warn('[CREATION] cloud choice unreadable, every role stays local:', err);
    return NO_CLOUD;
  }
}

/** Keeps the pick for the next time. */
export function writeCloudPick(pick: CloudPick): void {
  try {
    if (pick.roles.length === 0 && !pick.model) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(pick));
  } catch (err) {
    console.warn('[CREATION] cloud choice not kept:', err);
  }
}

/** The pick with `role` sent to the cloud or brought back local, roles kept in their order. */
export function toggleRole(pick: CloudPick, role: CloudRole): CloudPick {
  const on = new Set(pick.roles);
  if (on.has(role)) on.delete(role);
  else on.add(role);
  return { ...pick, roles: CLOUD_ROLES.filter((r) => on.has(r)) };
}

/**
 * « Cloud » clicked: every role to the cloud, or every role back local when all three were there.
 * The usual case is all or nothing: once one role is in the cloud the request leaves the machine
 * anyway (a section call carries the request and the whole plan).
 */
export function toggleAll(pick: CloudPick): CloudPick {
  return { ...pick, roles: pick.roles.length === CLOUD_ROLES.length ? [] : [...CLOUD_ROLES] };
}

/** One advice line of `creation:advice`: the local model a role would use. */
export interface AdviceLine { role: CloudRole; id: string | null; label: string }

/**
 * The models line under the prompt: each model with the roles it takes, in the roles' order. A role
 * ticked for the cloud shows the cloud model (or the provider's name when none is typed), never the
 * local model it will not use. No provider → the pick is not sent, so every role shows local.
 */
export function modelsLine(lines: readonly AdviceLine[], pick: CloudPick, provider: string | null): { label: string; roles: CloudRole[] }[] {
  const cloudLabel = pickOn(pick, provider).model.trim() || provider || '';
  const byLabel = new Map<string, CloudRole[]>();
  for (const role of CLOUD_ROLES) {
    const cloud = !!provider && pick.roles.includes(role);
    const line = lines.find((l) => l.role === role);
    const label = cloud ? cloudLabel : line?.id ? line.label : '';
    if (!label) continue;
    byLabel.set(label, [...(byLabel.get(label) ?? []), role]);
  }
  return [...byLabel].map(([label, roles]) => ({ label, roles }));
}

/**
 * The provider a creation's cloud routes bill on ('' when its routes predate the provider), or null
 * when every role is local: its Resume and its Change say « paid » from it (main: creationStore.cloudOfRecord).
 */
export function cloudOfRoutes(routes: Readonly<Record<string, { route: string; provider?: string }>> | null | undefined): string | null {
  if (!routes) return null;
  for (const r of Object.values(routes)) if (r?.route === 'cloud') return r.provider ?? '';
  return null;
}

/** The attempt fields the cost reads (creationEngine's AttemptRecord and PlanAttemptRecord). */
interface CostedTry { route: 'local' | 'cloud'; costUsd: number | null }
/** What the house counted (creationSpend.CloudSpend). */
export interface Spend { usd: number; calls: number; unknown: number }
interface CostedRecord {
  planAttempts: readonly CostedTry[];
  sections: Record<string, { attempts: readonly CostedTry[]; history: readonly CostedTry[] }>;
  cloudSpend?: Spend;
}

/**
 * What a creation's cloud calls cost. The house's count when the record has it: every call billed,
 * a stopped one included (creationSpend). A record from before 2026-12-03 sums its tries instead
 * (plan, phases, sections, retries, earlier contracts). `jobSpend` is a job no record keeps (a plan
 * refused, failed or stopped). Null when no call left the machine. `unknown` counts the calls that
 * said no price: they are never counted as 0.
 */
export function cloudCostOf(record: CostedRecord | null, jobSpend: Spend | null = null): Spend | null {
  if (!record) return jobSpend?.calls ? jobSpend : null;
  if (record.cloudSpend) return record.cloudSpend.calls ? record.cloudSpend : null;
  const tries: CostedTry[] = [...record.planAttempts];
  for (const s of Object.values(record.sections)) tries.push(...s.attempts, ...s.history);
  let usd = 0, calls = 0, unknown = 0;
  for (const a of tries) {
    if (a.route !== 'cloud') continue;
    calls++;
    if (typeof a.costUsd === 'number' && Number.isFinite(a.costUsd)) usd += a.costUsd;
    else unknown++;
  }
  return calls ? { usd, calls, unknown } : null;
}

/** What creation:start takes; undefined when every role stays local (or no provider is set). */
export function cloudArg(pick: CloudPick, provider: string | null): { roles: CloudRole[]; model?: string; capUsd?: number } | undefined {
  if (!provider || pick.roles.length === 0) return undefined;
  const model = pickOn(pick, provider).model.trim();
  const cap = capOf(pick);
  return { roles: pick.roles, ...(model ? { model } : {}), ...(cap !== null ? { capUsd: cap } : {}) };
}

/** The cap of each job, as main takes it (creationSpend: above 0, up to 100 $); the default otherwise. */
export const DEFAULT_CAP_USD = 1;
export const MAX_CAP_USD = 100;

/** The pick's cap when it is one main takes, else null (main then uses its default, the same 1 $). */
export function capOf(pick: CloudPick): number | null {
  const c = pick.capUsd;
  return typeof c === 'number' && Number.isFinite(c) && c > 0 && c <= MAX_CAP_USD ? c : null;
}
