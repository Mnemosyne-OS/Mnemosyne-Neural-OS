// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * callHistoryModel — every call the journal holds, as the wallet's cost sheet
 * draws it: one bar per call, one row per call, and one total that says how
 * much of itself it could actually price.
 *
 * The per-call cost is `lastCallFigure` applied to each entry, never a second
 * copy of that rule. Two "what did this call cost" functions would drift, and
 * the far view would then print a last-call figure that the sheet under it
 * contradicts.
 *
 * 🎭 An unknown cost is not a short bar. The chart marks it as its own thing,
 * and the total that skips it is a floor ("≥"), because a sum that silently
 * drops what it could not price misrepresents its own coverage.
 *
 * Pure, so every decision here is testable without a widget or a journal.
 *
 * @module widgets/wallet/callHistoryModel
 */
import { lastCallFigure, type CallCost, type Figure } from './walletFarFigures';

/** The journal entry fields this sheet reads. */
export interface JournalEntry extends CallCost {
  ts: number;
  model: string;
  tokensIn?: number;
  tokensOut?: number;
  ok: boolean;
  error?: string;
  /** [DOC-129] 'verify' = a verified answer's second pass, drawn as its own line. */
  purpose?: 'verify';
}

/** One call, ready to draw. */
export interface CallPoint {
  ts: number;
  model: string;
  route: CallCost['route'];
  tokensIn?: number;
  tokensOut?: number;
  ok: boolean;
  error?: string;
  purpose?: 'verify';
  cost: Figure;
}

/** How many calls the chart draws. The list below it shows them all. */
export const CHART_MAX_BARS = 60;

/**
 * The journal, newest first, as points. A row with an unreadable timestamp is
 * dropped: it cannot be placed on a time axis, and placing it at 1970 would
 * draw a call nobody made.
 */
export function toCallPoints(entries: readonly JournalEntry[] | undefined): CallPoint[] {
  if (!entries) return [];
  const out: CallPoint[] = [];
  for (const e of entries) {
    if (!e || typeof e.ts !== 'number' || !Number.isFinite(e.ts)) continue;
    out.push({
      ts: e.ts,
      model: typeof e.model === 'string' ? e.model : '',
      route: e.route,
      tokensIn: e.tokensIn,
      tokensOut: e.tokensOut,
      ok: e.ok !== false,
      error: e.error,
      ...(e.purpose === 'verify' ? { purpose: 'verify' as const } : {}),
      cost: lastCallFigure(e),
    });
  }
  return out;
}

/** The total of a set of calls, and how honest that total is. */
export interface CallTotal {
  /** Sum of every priced call, micro-USD. */
  usdMicro: number;
  pricedCalls: number;
  /** Calls whose cost could not be said. Non-zero makes the sum a floor. */
  unknownCalls: number;
}

export function totalOf(points: readonly CallPoint[]): CallTotal {
  let usdMicro = 0;
  let pricedCalls = 0;
  let unknownCalls = 0;
  for (const p of points) {
    if (p.cost.kind === 'value') { usdMicro += p.cost.usdMicro; pricedCalls += 1; }
    else unknownCalls += 1;
  }
  return { usdMicro, pricedCalls, unknownCalls };
}

/** The total as a Figure, so it renders through `figureText` like every other. */
export function totalFigure(total: CallTotal): Figure {
  if (total.pricedCalls === 0) return total.unknownCalls > 0 ? { kind: 'unknown' } : { kind: 'absent' };
  return { kind: 'value', usdMicro: total.usdMicro, partial: total.unknownCalls > 0 };
}

/** One bar of the chart, in draw order (oldest on the left). */
export interface Bar {
  point: CallPoint;
  /** 0..1 of the tallest priced call; null = cost unknown, drawn as a marker. */
  height: number | null;
}

/**
 * The chart's bars: the most recent `max` calls, oldest first so time reads
 * left to right. Heights are relative to the most expensive call SHOWN. With no
 * priced call above zero every priced bar is 0 — a flat line is the truth for
 * a run of free local calls, and scaling to an invented maximum would not be.
 */
export function chartBars(points: readonly CallPoint[], max = CHART_MAX_BARS): Bar[] {
  const recent = points.slice(0, Math.max(0, max)).reverse();
  let peak = 0;
  for (const p of recent) {
    if (p.cost.kind === 'value' && p.cost.usdMicro > peak) peak = p.cost.usdMicro;
  }
  return recent.map(point => ({
    point,
    height: point.cost.kind === 'value'
      ? (peak > 0 ? Math.max(0, point.cost.usdMicro) / peak : 0)
      : null,
  }));
}

/** One local calendar day of calls, as the sheet's list folds them. */
export interface CallDay {
  /** Local date key `YYYY-MM-DD`, stable across renders. */
  key: string;
  /** Timestamp of the day's newest call, for the date label. */
  ts: number;
  /** The day's calls, newest first (the journal's order). */
  points: CallPoint[];
  total: CallTotal;
}

/**
 * The calls folded into local days, newest day first. Days follow the order
 * the journal gives (newest first), so a day is never split in two even if a
 * clock jump put an older call between newer ones: its key decides.
 */
export function groupByDay(points: readonly CallPoint[]): CallDay[] {
  const days: CallDay[] = [];
  const byKey = new Map<string, CallDay>();
  for (const p of points) {
    const d = new Date(p.ts);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let day = byKey.get(key);
    if (!day) {
      day = { key, ts: p.ts, points: [], total: { usdMicro: 0, pricedCalls: 0, unknownCalls: 0 } };
      byKey.set(key, day);
      days.push(day);
    }
    day.points.push(p);
  }
  for (const day of days) day.total = totalOf(day.points);
  return days;
}

/** The routes in the order the sheet names them. */
export const ROUTE_ORDER: readonly CallPoint['route'][] = ['sponsored', 'byok', 'local', 'selfhosted'];

/**
 * One total per route present in `points`, in `ROUTE_ORDER`. A route with no
 * call is left out: an empty route is not a "$0.00" route.
 */
export function routeTotals(points: readonly CallPoint[]): { route: CallPoint['route']; total: CallTotal }[] {
  return ROUTE_ORDER
    .map(route => ({ route, pts: points.filter(p => p.route === route) }))
    .filter(r => r.pts.length > 0)
    .map(r => ({ route: r.route, total: totalOf(r.pts) }));
}
