// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What a remote agent may do, read from its groups (doc 167 §3, §11, §13), for
 * the picto summary of Settings › Agents. Plus the two facts that tell two
 * agents of the same name apart, and the vault search of the picker.
 *
 * Pure, no React: the section and its test share it.
 */
import { driveLevelOf, type DriveLevel } from './remoteDriveLevel';

/** The memory groups, in the order the page shows them. */
export const MEMORY_GROUPS = ['read', 'write', 'crossVault', 'developer'] as const;
/** Files and making media (doc 167 §11.2, §13): apart from driving, each its own box. */
export const EXTRA_GROUPS = ['create', 'review', 'deposit'] as const;
/** The groups whose reach goes beyond the chosen vaults. */
export const WIDE_GROUPS: ReadonlySet<string> = new Set(['crossVault', 'developer']);

export interface AgentRights {
  read: boolean;
  write: boolean;
  crossVault: boolean;
  developer: boolean;
  drive: DriveLevel;
  create: boolean;
  review: boolean;
  deposit: boolean;
}

/** The rights the groups say; driving is the highest cumulative level (remoteDriveLevel). */
export function rightsOf(groups: readonly string[]): AgentRights {
  const has = (g: string): boolean => groups.includes(g);
  return {
    read: has('read'),
    write: has('write'),
    crossVault: has('crossVault'),
    developer: has('developer'),
    drive: driveLevelOf(groups),
    create: has('create'),
    review: has('review'),
    deposit: has('deposit'),
  };
}

/** Every group « Full control » turns on is on (doc 167 §11.2). */
export function isFullControl(groups: readonly string[]): boolean {
  return driveLevelOf(groups) === 'drive' && ['read', 'write', 'create', 'review', 'deposit'].every((g) => groups.includes(g));
}

/**
 * The last four characters of a client id: what tells two « Cursor » apart
 * when the door knows nothing else of them.
 */
export function shortClientId(clientId: string): string {
  return clientId.slice(-4);
}

/** The most recent call of one agent in the journal (newest first), or null. */
export function lastCallOf<T extends { clientId: string | null; at: string }>(journal: readonly T[], clientId: string): T | null {
  return journal.find((c) => c.clientId === clientId) ?? null;
}

/** Whether a name occurs more than once in the list: only then is the short id shown. */
export function sharedNames(clients: ReadonlyArray<{ clientId: string; clientName: string | null }>): Set<string> {
  const seen = new Map<string, number>();
  for (const c of clients) {
    const name = c.clientName ?? c.clientId;
    seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
}

/** Lower case, accents removed: « Rêves » is found by « reves ». */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * The vaults a search proposes: those not already chosen nor excluded, whose
 * name or token holds the query, at most `limit`. An empty query proposes the
 * first ones, so the field is also a short list to pick from.
 */
export function matchVaults<V extends { token: string; name: string }>(
  offer: readonly V[],
  query: string,
  skip: ReadonlySet<string>,
  limit: number,
): V[] {
  const q = fold(query.trim());
  const out: V[] = [];
  for (const v of offer) {
    if (skip.has(v.token)) continue;
    if (q && !fold(v.name).includes(q) && !fold(v.token).includes(q)) continue;
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}
