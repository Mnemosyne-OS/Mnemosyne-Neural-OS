// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * giftWatchModel — deciding that something ARRIVED, without ever inventing it.
 *
 * The founder grants credits from the Console and airdrops licences on-chain.
 * Neither pushes anything to the recipient: their app finds out by looking, and
 * today it only looks while the wallet widget is open. So a gift lands, a
 * balance changes, and nobody is told.
 *
 * Everything that decides "this is new" lives here, pure, because the whole
 * family of mistakes available in this file is the one this codebase pays for
 * most: celebrating something nobody measured.
 *
 * 🚨 **A FIRST READING IS NOT A GAIN.** On a machine that has never recorded a
 * balance, reading "$5 granted" says nothing about whether $5 just arrived: it
 * is a reinstall, a wiped localStorage, or simply the first look. The first
 * reading is RECORDED and celebrated with nothing. Same for the licence:
 * `unknown → active` is someone whose wallet had never resolved a verdict, not
 * someone who was just given an Engramm.
 *
 * 🚨 **THE APP NEVER CLAIMS A GIFT.** It cannot tell a purchase from a present:
 * the gate deletes the paid request row when the founder mints, and nothing
 * on-chain carries "paid". The only local signal is a stamp written when the
 * buyer opens the checkout, which is an INFERENCE (opening a checkout is not
 * paying) and can be lost to a reinstall. So the two outcomes are deliberately
 * asymmetric: with the stamp the panel thanks a buyer, without it the panel
 * says the plain fact and nothing more. Telling a paying customer they received
 * a present is the failure worth avoiding; telling a gift recipient a neutral
 * truth costs nothing.
 *
 * @module components/gifts/giftWatchModel
 */

/** What the watcher last saw, so a change can be told from a first look. */
export const LAST_LICENSE_KEY = 'mnemo:gift_last_license';
export const LAST_CREDITS_KEY = 'mnemo:gift_last_credits_micro';
/** Stamped when a checkout is OPENED. An inference, never a receipt. */
export const PURCHASE_LICENSE_KEY = 'mnemo:purchase_opened_license';
export const PURCHASE_CREDITS_KEY = 'mnemo:purchase_opened_credits';

/**
 * How long an opened checkout still explains an arrival.
 *
 * Wide, because the founder mints by hand and may take days, and because the
 * cost of being wrong here is only which sentence is shown. Past it, the stamp
 * is stale and the neutral wording takes over, which is the safe direction.
 */
export const PURCHASE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export type LicenseVerdict = 'active' | 'inactive' | 'unknown';

/** One thing that arrived, as the celebration renders it. */
export type GiftEvent =
  | { kind: 'license'; purchased: boolean }
  /** `amountMicro` is the MEASURED delta, never the new total. */
  | { kind: 'credits'; amountMicro: number; purchased: boolean };

export interface LicenseReading {
  /** What the wallet resolved just now. */
  verdict: LicenseVerdict;
  /** What was recorded the last time this ran, or null on a first look. */
  previous: LicenseVerdict | null;
  /** A checkout was opened at this time (ms), or null. */
  purchaseOpenedAt: number | null;
  nowMs: number;
}

export interface CreditsReading {
  /** Total granted, micro-USD, as the gate reports it now. */
  grantedMicro: number | null;
  /** What was recorded last time, or null on a first look. */
  previousMicro: number | null;
  purchaseOpenedAt: number | null;
  nowMs: number;
}

/** Whether an opened checkout is recent enough to explain what just arrived. */
export function isPurchaseRecent(openedAt: number | null, nowMs: number): boolean {
  if (openedAt === null || !Number.isFinite(openedAt)) return false;
  const age = nowMs - openedAt;
  // A stamp from the future is a clock that moved, not a purchase.
  if (age < 0) return false;
  return age < PURCHASE_WINDOW_MS;
}

/**
 * Did a licence just arrive?
 *
 * Only `inactive → active` counts. Every other transition is either not an
 * arrival or not knowable as one.
 */
export function licenseArrived(reading: LicenseReading): GiftEvent | null {
  if (reading.verdict !== 'active') return null;
  // 🚨 `unknown` is "nobody had checked", which is the state of every fresh
  // install and every wiped browser store. Reading it as "they had no licence
  // a moment ago" turns a reinstall into a celebration.
  if (reading.previous !== 'inactive') return null;
  return {
    kind: 'license',
    purchased: isPurchaseRecent(reading.purchaseOpenedAt, reading.nowMs),
  };
}

/**
 * Did credits just arrive?
 *
 * A RISE in the granted total. Spending does not move it (that is
 * `usedUsdMicro`), so a rise is a grant or a purchased pack, never usage.
 */
export function creditsArrived(reading: CreditsReading): GiftEvent | null {
  const { grantedMicro, previousMicro } = reading;
  if (grantedMicro === null || !Number.isFinite(grantedMicro)) return null;
  // 🎭 First look: record it, celebrate nothing. A balance nobody had written
  // down before says nothing about what just happened to it.
  if (previousMicro === null || !Number.isFinite(previousMicro)) return null;
  const delta = grantedMicro - previousMicro;
  if (delta <= 0) return null;
  return {
    kind: 'credits',
    amountMicro: delta,
    purchased: isPurchaseRecent(reading.purchaseOpenedAt, reading.nowMs),
  };
}

// ── The remembered side, read and written defensively ────────────────────────
// Storage throws outright in some contexts, and every value here is a
// convenience: none of them may take the app down, and none of them may
// fabricate a reading when they fail.

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function store(explicit?: Store | null): Store | null {
  if (explicit !== undefined) return explicit;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

export function readLastLicense(s?: Store | null): LicenseVerdict | null {
  try {
    const v = store(s)?.getItem(LAST_LICENSE_KEY);
    return v === 'active' || v === 'inactive' || v === 'unknown' ? v : null;
  } catch (err) {
    console.error('[GiftWatch] last licence unreadable:', err);
    // Unreadable reads as "first look", which celebrates nothing. The quiet
    // direction, always.
    return null;
  }
}

export function writeLastLicense(verdict: LicenseVerdict, s?: Store | null): void {
  try {
    store(s)?.setItem(LAST_LICENSE_KEY, verdict);
  } catch (err) {
    console.error('[GiftWatch] could not record the licence verdict:', err);
  }
}

export function readLastCredits(s?: Store | null): number | null {
  try {
    const raw = store(s)?.getItem(LAST_CREDITS_KEY);
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch (err) {
    console.error('[GiftWatch] last balance unreadable:', err);
    return null;
  }
}

export function writeLastCredits(micro: number, s?: Store | null): void {
  try {
    store(s)?.setItem(LAST_CREDITS_KEY, String(micro));
  } catch (err) {
    console.error('[GiftWatch] could not record the balance:', err);
  }
}

export function readPurchaseStamp(key: string, s?: Store | null): number | null {
  try {
    const raw = store(s)?.getItem(key);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch (err) {
    console.error('[GiftWatch] purchase stamp unreadable:', err);
    return null;
  }
}

/**
 * Record that a checkout was opened.
 *
 * Called from the two buy buttons, at the moment the browser is handed the URL.
 * It is the only local trace a purchase leaves, and it says "this person went
 * to pay", never "this person paid".
 */
export function stampPurchase(key: string, nowMs: number, s?: Store | null): void {
  try {
    store(s)?.setItem(key, String(nowMs));
  } catch (err) {
    console.error('[GiftWatch] could not record the checkout:', err);
  }
}
