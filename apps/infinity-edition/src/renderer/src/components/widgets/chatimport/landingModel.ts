// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * landingModel — what the landing view draws, as plain data (doc 118 §23).
 *
 * @module widgets/chatimport/landingModel
 */

/** How long the beam takes to cross the field, and the counters to roll. */
export const SWEEP_MS = 1800;

/** Past this, one cell stands for several conversations: the field stays readable. */
export const MAX_CELLS = 600;

const ms = (at: string | null): number | null => {
  if (!at) return null;
  const v = Date.parse(at);
  return Number.isFinite(v) ? v : null;
};

export interface LandingCell { id: string; weight: 1 | 2 | 3; delayMs: number }

/**
 * The cells, oldest first, laid out in columns so the beam crosses time from
 * left to right: a cell lights when the beam reaches its column.
 *
 * `weight` is the conversation's size against the others (thirds by message
 * count), so a long conversation glows brighter than a two-line one.
 */
export function landingCells<T extends { id: string; turns: number; startedAt: string | null }>(
  list: readonly T[],
): { cells: LandingCell[]; rows: number } {
  const sorted = [...list].sort((a, b) => (ms(a.startedAt) ?? Infinity) - (ms(b.startedAt) ?? Infinity));
  const per = Math.max(1, Math.ceil(sorted.length / MAX_CELLS));
  const groups: { id: string; turns: number }[] = [];
  for (let i = 0; i < sorted.length; i += per) {
    const g = sorted.slice(i, i + per);
    const first = g[0];
    // `i < sorted.length` makes the slice non-empty; the test is for the type, not for a case.
    if (!first) continue;
    groups.push({ id: first.id, turns: g.reduce((n, c) => n + c.turns, 0) });
  }
  const n = groups.length;
  // A wide field: about two and a half columns for each row.
  const rows = Math.max(1, Math.round(Math.sqrt(n / 2.5)));
  const cols = Math.max(1, Math.ceil(n / rows));
  const byTurns = groups.map(g => g.turns).sort((a, b) => a - b);
  const third = (k: number) => byTurns[Math.floor((byTurns.length - 1) * k)] ?? 0;
  const lo = third(1 / 3);
  const hi = third(2 / 3);
  const cells = groups.map((g, i) => {
    const col = Math.floor(i / rows);
    return {
      id: g.id,
      weight: (g.turns > hi ? 3 : g.turns > lo ? 2 : 1) as 1 | 2 | 3,
      delayMs: Math.round((cols <= 1 ? 0 : col / (cols - 1)) * SWEEP_MS),
    };
  });
  return { cells, rows };
}

/** The months the import covers, in the person's language, or null when undated. */
export function landingSpan<T extends { startedAt: string | null; endedAt: string | null }>(
  list: readonly T[], lang: string,
): { from: string; to: string } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of list) {
    const a = ms(c.startedAt);
    const b = ms(c.endedAt) ?? a;
    if (a !== null) lo = Math.min(lo, a);
    if (b !== null) hi = Math.max(hi, b);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  let month: (v: number) => string;
  try {
    const f = new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' });
    month = (v: number) => f.format(new Date(v));
  } catch (err) {
    console.warn('[chat-import] no date format for', lang, err);
    month = (v: number) => new Date(v).toISOString().slice(0, 7);
  }
  return { from: month(lo), to: month(hi) };
}
