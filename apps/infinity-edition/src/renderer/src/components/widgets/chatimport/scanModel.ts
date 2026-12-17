// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatimport/scanModel — what the scan screen draws, computed without a screen.
 *
 * The scan shows three things about an export before anything is kept: who the
 * memory will hold (messages per speaker), what was set aside and WHY, and when
 * the conversations happened. Every number here comes from main's counts; the
 * screen invents none of them.
 *
 * Pure and outside the component (Fast Refresh, see importModel.ts).
 *
 * @module widgets/chatimport/scanModel
 */

/**
 * A reader's skip code → its words. A code without words is shown RAW by the
 * screen: a new reason must never appear as a sentence that claims something.
 */
export const REASON_KEYS: Record<string, string> = {
  hidden: 'chatImport.scan.reason.hidden',
  'tool-call': 'chatImport.scan.reason.toolCall',
  thoughts: 'chatImport.scan.reason.thoughts',
  regenerated: 'chatImport.scan.reason.regenerated',
  'non-text-part': 'chatImport.scan.reason.nonText',
  empty: 'chatImport.scan.reason.empty',
  'unknown-role': 'chatImport.scan.reason.unknownRole',
  'no-live-path': 'chatImport.scan.reason.noLivePath',
  'no-turns': 'chatImport.scan.reason.noTurns',
  malformed: 'chatImport.scan.reason.malformed',
  'no-prefix': 'chatImport.scan.reason.noPrefix',
  'empty-prompt': 'chatImport.scan.reason.emptyPrompt',
};

export interface SetAsideRow { reason: string; count: number; key: string | null }

/**
 * Everything set aside, largest first, the regenerated branches included.
 *
 * Regenerated replies are not a "skip" in the reader's accounting (they are
 * off the kept path, doc 118 §3.1), but to the person they are the same kind of
 * thing: words in the export that will not be in memory. So they join the list
 * under their own reason, and nothing is counted twice.
 */
export function setAside(totals: { abandoned: number; skippedBy?: { reason: string; count: number }[] }): SetAsideRow[] {
  const rows = (totals.skippedBy ?? []).filter(s => s.count > 0).map(s => ({ ...s }));
  if (totals.abandoned > 0) rows.push({ reason: 'regenerated', count: totals.abandoned });
  return rows
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
    .map(r => ({ ...r, key: REASON_KEYS[r.reason] ?? null }));
}

export interface MonthBar { month: string; count: number }

/**
 * Conversations per month of their start, every month between the first and
 * the last present (an empty month is a bar of 0, so a gap is SEEN).
 *
 * Capped at `maxMonths` from the most recent: a ten-year export would draw a
 * hundred and twenty bars nobody can read.
 */
export function monthHistogram(
  conversations: readonly { startedAt: string | null }[],
  maxMonths = 36,
): { bars: MonthBar[]; undated: number; olderLeftOut: number } {
  const by = new Map<string, number>();
  let undated = 0;
  for (const c of conversations) {
    const m = c.startedAt && /^\d{4}-\d{2}/.test(c.startedAt) ? c.startedAt.slice(0, 7) : null;
    if (!m) { undated++; continue; }
    by.set(m, (by.get(m) ?? 0) + 1);
  }
  if (by.size === 0) return { bars: [], undated, olderLeftOut: 0 };
  const months = [...by.keys()].sort();
  const all: MonthBar[] = [];
  const first = months[0];
  const last = months[months.length - 1];
  // `by.size > 0` above makes both defined; the test is for the type, not for a case.
  if (first === undefined || last === undefined) return { bars: [], undated, olderLeftOut: 0 };
  let [y, mo] = first.split('-').map(Number) as [number, number];
  for (;;) {
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    all.push({ month: key, count: by.get(key) ?? 0 });
    if (key >= last) break;
    mo++; if (mo > 12) { mo = 1; y++; }
  }
  const bars = all.slice(-maxMonths);
  const olderLeftOut = all.slice(0, Math.max(0, all.length - maxMonths)).reduce((n, b) => n + b.count, 0);
  return { bars, undated, olderLeftOut };
}

/**
 * The scan field: one cell per conversation, sized by its share of messages.
 *
 * Past `maxCells`, each cell stands for several conversations and says so
 * (`per`): the field must stay a picture of the whole file, never of its
 * first few hundred rows.
 */
export function scanCells(
  conversations: readonly { turns: number }[],
  maxCells = 240,
): { cells: { weight: number }[]; per: number } {
  const per = Math.max(1, Math.ceil(conversations.length / maxCells));
  const cells: { weight: number }[] = [];
  for (let i = 0; i < conversations.length; i += per) {
    const turns = conversations.slice(i, i + per).reduce((n, c) => n + c.turns, 0);
    cells.push({ weight: turns });
  }
  const max = Math.max(1, ...cells.map(c => c.weight));
  return { cells: cells.map(c => ({ weight: c.weight / max })), per };
}

/**
 * The silences offered to close one exchange, in minutes. 30 is main's own
 * default (doc 118 §11.2): CHOSEN, not measured, which is why the person may
 * change it. Four tiles, not a free field: an exchange is "a sitting", and
 * these are the four lengths of sitting people talk about.
 */
export const GAP_CHOICES = [10, 30, 60, 180] as const;
export const DEFAULT_GAP = 30;

/** `10` → `10 min`, `180` → `3 h`: the unit is a symbol, the same in every language. */
export const gapLabel = (minutes: number): string =>
  (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`);

/** A share as a whole percent, never a NaN when the total is zero. */
export const percent = (n: number, total: number): number =>
  (total > 0 ? Math.round((n / total) * 100) : 0);

/** The report as text, the way it is copied: indented JSON, one stable form. */
export const reportText = (report: unknown): string => JSON.stringify(report, null, 2);
