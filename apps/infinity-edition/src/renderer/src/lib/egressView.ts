// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * egressView — what the network journal's screen derives from one read
 * (doc 284 §12.4). Pure: no React, no IPC.
 *
 * @module lib/egressView
 */

type ScreenRead = NonNullable<Awaited<ReturnType<typeof window.mnemo.egress.read>>['data']>;
export type EgressScreenData = ScreenRead;
export type EgressLine = ScreenRead['overview']['entries'][number];
export type EgressHost = ScreenRead['overview']['undeclared'][number];

/** The lists the screen filters on. `all` shows the lines themselves, the others one row per host. */
export const EGRESS_FILTERS = ['all', 'unexpected', 'chosen', 'blocked', 'founder'] as const;
export type EgressFilter = (typeof EGRESS_FILTERS)[number];

/** The windows the person picks from, in minutes. */
export const EGRESS_WINDOWS = [60, 1440, 10080] as const;
export type EgressWindowMinutes = (typeof EGRESS_WINDOWS)[number];

/** How many hosts each filter holds; `all` counts lines. */
export function filterCounts(data: EgressScreenData): Record<EgressFilter, number> {
  const o = data.overview;
  return {
    all: o.total,
    unexpected: o.undeclared.length,
    chosen: o.personChosen.length,
    blocked: o.blocked.length,
    founder: o.founderOnly.length,
  };
}

/** The hosts of a filter (never called for `all`). */
export function hostsOf(data: EgressScreenData, filter: Exclude<EgressFilter, 'all'>): EgressHost[] {
  const o = data.overview;
  if (filter === 'unexpected') return o.undeclared;
  if (filter === 'chosen') return o.personChosen;
  if (filter === 'blocked') return o.blocked;
  return o.founderOnly;
}

/**
 * What a line's outcome is, for its status cell: refused by the strict mode,
 * an HTTP status, an error name, or nothing to say (a connection or a process
 * run that ended without an error carries no status).
 */
export function lineOutcome(line: EgressLine): { kind: 'blocked' } | { kind: 'status'; status: number } | { kind: 'error'; error: string } | { kind: 'none' } {
  if (line.blocked) return { kind: 'blocked' };
  if (typeof line.status === 'number') return { kind: 'status', status: line.status };
  if (line.error) return { kind: 'error', error: line.error };
  return { kind: 'none' };
}

/** The lines newest first, as the screen lists them. */
export function newestFirst(lines: readonly EgressLine[]): EgressLine[] {
  return [...lines].reverse();
}

/** True when the inspection mode holds this line's body. */
export function bodyKept(line: EgressLine, kept: ReadonlySet<string>): boolean {
  return typeof line.bodySha256 === 'string' && kept.has(line.bodySha256);
}
