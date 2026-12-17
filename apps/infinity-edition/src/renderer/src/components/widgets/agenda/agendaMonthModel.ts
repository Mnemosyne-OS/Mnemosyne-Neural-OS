// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaMonthModel — the pure arithmetic behind the month grid: which 42 day
 * cells to draw for a given year/month, padded with the trailing days of the
 * month before and the leading days of the month after so every week is a
 * full row.
 *
 * Split from the component (Fast Refresh rule: a module that exports both a
 * component and plain functions loses fast refresh — doc 59's own trap,
 * repeated across this codebase).
 *
 * @module widgets/agenda/agendaMonthModel
 */
import { dayKey } from './agendaShared';

export interface MonthDayCell {
  dateKey: string;
  day: number;
  /** false for the padding days borrowed from the previous/next month. */
  inMonth: boolean;
  isToday: boolean;
}

/**
 * Always 42 cells (6 full weeks) regardless of the month's own length, so
 * the grid's height never jumps between a 4-week and a 6-week month.
 *
 * @param month0 - 0-indexed (0 = January), matching `Date#getMonth()`.
 * @param weekStartsMonday - true for a Mon..Sun row (the EU convention this
 *   UI otherwise follows); false for Sun..Sat.
 */
export function monthGrid(
  year: number,
  month0: number,
  todayKey: string,
  weekStartsMonday: boolean = true,
): MonthDayCell[] {
  const first = new Date(year, month0, 1);
  const firstWeekday = first.getDay(); // 0=Sun..6=Sat
  const offset = weekStartsMonday ? (firstWeekday + 6) % 7 : firstWeekday;
  const start = new Date(year, month0, 1 - offset);

  const cells: MonthDayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(d.getTime());
    cells.push({ dateKey: key, day: d.getDate(), inMonth: d.getMonth() === month0, isToday: key === todayKey });
  }
  return cells;
}

/**
 * Whether the week starts on Monday for this language — asked of the LOCALE,
 * never assumed. This used to be `true` for every language, en-US included
 * (sweep G1). `Intl.Locale` week info when the runtime has it (the
 * `getWeekInfo()` method, or the older `weekInfo` accessor Chromium shipped
 * first); else the one rule the decision named: English starts on Sunday,
 * everything else on Monday.
 *
 * The grid only knows two shapes, so a Saturday-start locale is drawn from
 * Sunday — the nearer of the two.
 *
 * @param lang - the app language ('en', 'fr', …).
 * @param regionHint - a BCP-47 tag from the platform (navigator.language),
 *   honoured only when it refines the SAME language: 'en' + 'en-GB' → Monday,
 *   'fr' + 'en-GB' → ignored.
 */
export function weekStartsMondayFor(lang: string, regionHint?: string): boolean {
  const base = lang.slice(0, 2).toLowerCase();
  const tag = regionHint && regionHint.toLowerCase().startsWith(base) ? regionHint : lang;
  try {
    const loc = new Intl.Locale(tag) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    if (info && Number.isFinite(info.firstDay)) return info.firstDay === 1;
  } catch (err) {
    console.warn('[agenda] unreadable locale tag, falling back to the language rule:', tag, err);
  }
  return base !== 'en';
}

/** Weekday initials for the header row, in the app's own language and week
 *  order — `Intl` rather than a translated key set, so this never drifts out
 *  of sync with the 7 locale files. */
export function weekdayLabels(lang: string, weekStartsMonday: boolean = true): string[] {
  const fmt = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
  // A fixed week (2024-01-01 was a Monday) walked day by day — the actual
  // dates are irrelevant, only their weekday order matters.
  const base = new Date(2024, 0, weekStartsMonday ? 1 : 7);
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, base.getDate() + i)));
}

export function addMonthsToView(year: number, month0: number, delta: number): { year: number; month0: number } {
  const d = new Date(year, month0 + delta, 1);
  return { year: d.getFullYear(), month0: d.getMonth() };
}

// ── Expanded-mode sizing (pure; out of the .tsx so Fast Refresh keeps working) ──

/** Chips per cell before the first measure (jsdom, the frame before
 *  ResizeObserver fires). Once the grid is measured the count is DERIVED
 *  from the row height — see `visibleEntries`. */
export const MAX_VISIBLE_ENTRIES = 3;

/**
 * Expanded-mode typography, from the width of one cell.
 *
 * Field 2026-09-26, maximized on a wide screen: « la vue fullscreen est
 * impossible à lire ». Every size in the expanded grid was a constant chosen
 * for a 360 px window — 8 px monospace chips, 9 px day numbers — so a cell
 * 280 px wide carried the same eight-pixel text as one 48 px wide, with the
 * rest of the cell empty. The cell's width is what the eye has; the type
 * follows it, clamped so a narrow window never falls below what the compact
 * grid already draws.
 */
export function expandedType(cellW: number) {
  const num = Math.max(11, Math.min(16, Math.round(cellW * 0.11)));
  const chip = Math.max(10, Math.min(13, Math.round(cellW * 0.085)));
  const head = Math.max(9, Math.min(11, Math.round(cellW * 0.075)));
  /** One chip row: its text plus 2 × 3 px of padding plus the 2 px gap. */
  const chipRow = Math.round(chip * 1.35) + 6 + 2;
  return { num, chip, head, chipRow };
}

/**
 * How many chips a row of `rowH` pixels can show under a number `num` tall
 * — derived, never a constant, once the grid is measured. `null` rowH = not
 * measured yet → the constant.
 */
export function visibleEntries(rowH: number | null, num: number, chipRow: number): number {
  if (rowH === null || rowH <= 0) return MAX_VISIBLE_ENTRIES;
  // The "+n" line takes one chip row of its own when it is needed; the cap
  // leaves it room rather than promising a chip that the overflow line hides.
  const room = rowH - (num + 10) - 6;
  return Math.max(1, Math.floor(room / chipRow));
}

