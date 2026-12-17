// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * walletFarFigures — the three numbers the wallet is worth reading from afar,
 * and the rule that decides when a number may not be shown at all.
 *
 * The whole file is one idea: **an unknown cost is not a small cost.** The call
 * journal already carries it (`costUsd` is `number | null`, never 0, and
 * `sponsoredSpendToday` counts separately how many of today's calls it could
 * not price). At this size that discipline matters more, not less: a big "$0.00"
 * read from across the board is the most confident-looking lie the screen can
 * tell, and nobody zooms in to check a number that looks fine.
 *
 * Pure, so the three decisions are testable without a widget, a poll or a gate.
 *
 * @module widgets/wallet/walletFarFigures
 */

/** A figure the far view can paint, or the reason it cannot. */
export type Figure =
  | { kind: 'value'; usdMicro: number; /** A floor, not a total — render "≥". */ partial?: boolean }
  | { kind: 'unknown' }
  | { kind: 'absent' };

/** The subset of a journal entry these figures read. */
export interface CallCost {
  route: 'byok' | 'sponsored' | 'local' | 'selfhosted';
  /** The gate's debit, micro-USD. The only true cost on the sponsored route. */
  billedUsdMicro?: number;
  /** The local estimate, USD. Null on the sponsored route by design. */
  costUsd: number | null;
}

/**
 * What the last call cost.
 *
 * Two sources, and which one is authoritative depends on the route: the gate's
 * debit is the truth for a sponsored call (the local estimator returns null
 * there on purpose, because only the gate prices it), and the local estimate is
 * all there is for a personal key. A local call costs nothing and says so —
 * that zero is measured, not missing. A SELF-HOSTED call is the one that looks
 * like it should be zero and must not be: it ran on hardware we know nothing
 * about, so it falls through to `unknown`.
 *
 * @param last - The most recent journal entry, or undefined when the journal is empty
 */
export function lastCallFigure(last: CallCost | undefined): Figure {
  if (!last) return { kind: 'absent' };
  if (last.route === 'local') return { kind: 'value', usdMicro: 0 };
  if (typeof last.billedUsdMicro === 'number' && Number.isFinite(last.billedUsdMicro)) {
    return { kind: 'value', usdMicro: last.billedUsdMicro };
  }
  if (typeof last.costUsd === 'number' && Number.isFinite(last.costUsd)) {
    return { kind: 'value', usdMicro: Math.round(last.costUsd * 1_000_000) };
  }
  return { kind: 'unknown' };
}

/** What `sponsoredSpendToday` reports. */
export interface TodaySpend {
  spentUsdMicro: number;
  pricedCalls: number;
  sponsoredCalls: number;
}

/**
 * What today cost so far.
 *
 * `absent` when nothing went through the sponsored route today: a "$0.00" would
 * be indistinguishable from a day of free calls, and the honest reading of "no
 * calls" is an empty row, not a zero.
 *
 * `partial` when some of today's calls carried no debit. The sum is then a
 * FLOOR — everything it could price — and the view shows it as one. A total
 * that quietly omits what it could not price lies about its own coverage.
 */
export function todayFigure(today: TodaySpend | undefined): Figure {
  if (!today || today.sponsoredCalls === 0) return { kind: 'absent' };
  if (today.pricedCalls === 0) return { kind: 'unknown' };
  return {
    kind: 'value',
    usdMicro: today.spentUsdMicro,
    partial: today.pricedCalls < today.sponsoredCalls,
  };
}

/**
 * What is left of the grant.
 *
 * `absent` without a grant, and that is the point: this wallet holds credits
 * only for accounts the founder enrolled, and painting "$0.00" for everyone
 * else would read as "you have run out" rather than "this does not apply to
 * you" — the same sentence, two opposite meanings.
 */
export function remainingFigure(
  credits: { grantedUsdMicro: number; usedUsdMicro: number } | null | undefined,
): Figure {
  if (!credits || !Number.isFinite(credits.grantedUsdMicro) || credits.grantedUsdMicro <= 0) {
    return { kind: 'absent' };
  }
  const used = Number.isFinite(credits.usedUsdMicro) ? credits.usedUsdMicro : 0;
  return { kind: 'value', usdMicro: Math.max(0, credits.grantedUsdMicro - used) };
}

/**
 * A figure as text. Cents are not enough here: a single chat turn on the credit
 * tier costs a fraction of one, and "$0.00" for a call that really did cost
 * something is the same lie by another route.
 */
export function figureText(f: Figure): string {
  if (f.kind === 'absent' || f.kind === 'unknown') return '—';
  const usd = f.usdMicro / 1_000_000;
  const digits = usd !== 0 && Math.abs(usd) < 0.01 ? 4 : 2;
  return `${f.partial ? '≥ ' : ''}$${usd.toFixed(digits)}`;
}
