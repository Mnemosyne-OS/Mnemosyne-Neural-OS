// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * licenseOfferModel.ts — the pure half of the free licence offer.
 *
 * The founder gives 100 licences to grow the number of official users. The
 * offer was first for the people who tested the first versions (it came up
 * after the "what's new" of an update); since 2026-10-23 a NEW PROFILE gets it
 * too, once the far view's introduction that follows onboarding is closed
 * (Tony: « un profil neuf peut avoir la modale aussi »). It comes up ONCE and
 * retires for good whether it is answered or closed (same rule as the feedback
 * nudge, doc 101: a gift with a schedule is a nag). The wallet's "Free License"
 * button stays where it was, so a close loses nothing.
 *
 * ⚠️ "100" IS COPY, NOT A COUNTER. The gate has no quota and every mint stays
 * a human gesture in the Founders Console, so the offer never shows how many
 * are left: that number would be invented. Turn {@link LICENSE_OFFER_ACTIVE}
 * off once the 100 are given.
 *
 * Kept apart from the component (React Fast Refresh refuses a module that
 * exports both values and components).
 *
 * @module components/licenseOffer/licenseOfferModel
 */

/** The campaign switch. False = the offer never comes up, for anyone. */
export const LICENSE_OFFER_ACTIVE = true;

/** How many licences the campaign gives. Copy only (see the module note). */
export const LICENSE_OFFER_COUNT = 100;

/** `eligible` = the offer is owed; `retired` = answered or closed. */
export const LICENSE_OFFER_KEY = 'mnemo:license_offer_early_testers';

/**
 * How the install became eligible, written next to the mark so the request
 * note still says it on a later launch. Absent = `update`: every mark written
 * before 2026-10-23 came from an update.
 */
export const LICENSE_OFFER_ORIGIN_KEY = 'mnemo:license_offer_origin';

export type OfferMark = 'eligible' | 'retired' | null;

/** `update` = an early tester, seen updating; `new-profile` = an install that never updated in front of us. */
export type OfferOrigin = 'update' | 'new-profile';

/**
 * Prefix of the request note, so the founder can tell these requests apart
 * from the wallet button's in the Console queue, and testers from newcomers.
 */
export function offerSource(origin: OfferOrigin): string {
  return origin === 'new-profile' ? 'Source: new-profile' : 'Source: early-tester';
}

/** Reads the persisted mark. Unreadable storage reads as "nothing yet". */
export function readOfferMark(): OfferMark {
  try {
    const v = localStorage.getItem(LICENSE_OFFER_KEY);
    return v === 'eligible' || v === 'retired' ? v : null;
  } catch (err) {
    console.warn('[license-offer] storage unreadable:', err);
    return null;
  }
}

/** Writes the mark. A failed write is logged: the offer would come back next launch. */
export function writeOfferMark(mark: 'eligible' | 'retired'): void {
  try {
    localStorage.setItem(LICENSE_OFFER_KEY, mark);
  } catch (err) {
    console.warn(`[license-offer] could not write "${mark}":`, err);
  }
}

/** Reads the origin. Absent or unreadable → `update` (see {@link LICENSE_OFFER_ORIGIN_KEY}). */
export function readOfferOrigin(): OfferOrigin {
  try {
    return localStorage.getItem(LICENSE_OFFER_ORIGIN_KEY) === 'new-profile' ? 'new-profile' : 'update';
  } catch (err) {
    console.warn('[license-offer] origin unreadable:', err);
    return 'update';
  }
}

/** Writes the origin. A failed write only costs the label of the request note. */
export function writeOfferOrigin(origin: OfferOrigin): void {
  try {
    localStorage.setItem(LICENSE_OFFER_ORIGIN_KEY, origin);
  } catch (err) {
    console.warn(`[license-offer] could not write origin "${origin}":`, err);
  }
}

/**
 * The origin of an install with no mark yet, read from this launch's notes
 * status. The notes come up = an UPDATE (since 2026-10-23 they come up at
 * every update, for everyone). Anything else is a new profile: a fresh install
 * has its version marked seen at the end of onboarding, before this is asked.
 * It decides only the label of the request note, never whether the offer is
 * owed (both are).
 */
export function originOf(status: WhatsNewStatus): OfferOrigin {
  return status.show ? 'update' : 'new-profile';
}

export interface OfferDecisionInput {
  /** The campaign switch (a parameter so the tests can turn it). */
  active: boolean;
  mark: OfferMark;
  verdict: 'active' | 'inactive' | 'unknown';
  /** The "what's new" modal of this launch is closed, or was never going to show. */
  whatsNewGone: boolean;
  /** The far view's introduction is queued or on screen (it follows onboarding). */
  introUp: boolean;
  /**
   * The first launch has had its quiet time ({@link LICENSE_OFFER_FIRST_LAUNCH_DELAY_MS}
   * since the first board). Absent = true: an install from before the clock.
   */
  quietOver?: boolean;
}

/** A new install meets the offer 15 minutes after its first board (Tony, 30/10: « trop de pop au premier lancement »). */
export const LICENSE_OFFER_FIRST_LAUNCH_DELAY_MS = 15 * 60_000;

/**
 * Whether the offer is on screen.
 *
 * An `unknown` licence verdict does NOT hold it back (same rule as the
 * feedback nudge): most machines have never had the wallet open, and waiting
 * for a verdict would mean the offer reaches nobody. A licence holder never
 * sees it. It never stacks on another first-launch modal: it waits for the
 * notes of an update AND for the far view's introduction of a new profile.
 */
export function decideOffer(input: OfferDecisionInput): boolean {
  if (!input.active) return false;
  if (input.mark !== 'eligible') return false;
  if (input.verdict === 'active') return false;
  if (input.introUp) return false;
  if (input.quietOver === false) return false;
  return input.whatsNewGone;
}
