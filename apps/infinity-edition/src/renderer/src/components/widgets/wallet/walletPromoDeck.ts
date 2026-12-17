// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * walletPromoDeck — what the compact wallet's banner says, as data.
 *
 * The compact wallet had an empty band between the credits card and the
 * « Expand » button. Tony, 2026-11-12: without a licence it explains what the
 * licence brings, with the purchase one press away; with a licence it rotates
 * small banners (free credit, a feature in focus, the team offer).
 *
 * Kept apart from the component so the deck can be tested without rendering,
 * and so the component file exports components only (Fast Refresh).
 *
 * Two rules the deck holds:
 *
 * 1. A licence benefit is an ENFORCED gate, never a declared one. P2P, data
 *    widgets and agent actions are journaled but free during the beta, and
 *    the local voice is free since 2026-10-29: selling them would sell what
 *    the person already has. `LICENSE_BENEFITS` names its gate, and the
 *    deck's test checks it against `license/capabilities.ts` both ways.
 * 2. An unknown verdict shows NOTHING. `checking` is « nobody has looked yet »,
 *    and a licence pitch to a licence holder whose check is late is the
 *    fabricated value pointed at the person (walletShared.readLicenseVerdict).
 *
 * @module components/widgets/wallet/walletPromoDeck
 */
import type { LicenseUiState } from './walletShared';

/** The colour role a slide takes from the app's theme (style-cartouche §1). */
export type PromoTone = 'licence' | 'accent' | 'info';

/** What a slide's own button does. The licence deck shares one Buy button instead. */
export type PromoAction = 'askCredit' | 'avatarStudio' | 'hub' | 'team' | 'community';

/** Icon names, mapped to lucide glyphs by the component. */
export type PromoIcon =
  | 'cartridges' | 'face' | 'scan' | 'code' | 'clapper' | 'support' | 'lifetime'
  | 'gift' | 'store' | 'team' | 'community';

export interface PromoSlide {
  /** Locale keys live under `wallet.promo.<deck>.<id>`. */
  id: string;
  icon: PromoIcon;
  tone: PromoTone;
  /** Absent on the licence deck, whose one button is the purchase. */
  action?: PromoAction;
}

export interface PromoDeck {
  /** `licence` sells the licence; `perks` is for a holder; `none` draws nothing. */
  kind: 'licence' | 'perks' | 'none';
  slides: PromoSlide[];
}

/**
 * One slide per licence gate that is applied today, plus the two promises
 * that are not gates: priority support (Tony, 2026-11-12: a holder's question
 * or bug is handled first; their reports carry the wallet address, see
 * main/ipc/feedbackHandlers) and a single payment, valid offline between two
 * connections.
 *
 * `capability` ties the slide to `GATED_CAPABILITIES`: the deck's test fails
 * if a listed gate stops being enforced, or if a gate becomes enforced with
 * no slide naming it. `hub.install` rides with `hub.launch`: one slide sells
 * the premium apps, installing and opening them.
 */
export const LICENSE_BENEFITS: ReadonlyArray<PromoSlide & { capability: string | null }> = [
  { id: 'cartridges', icon: 'cartridges', tone: 'licence', capability: 'hub.launch' },
  { id: 'face', icon: 'face', tone: 'licence', capability: 'feature.customFaces' },
  { id: 'devLinks', icon: 'code', tone: 'licence', capability: 'dev.linkExtra' },
  { id: 'videoNote', icon: 'clapper', tone: 'licence', capability: 'feature.videoNoteScript' },
  { id: 'support', icon: 'support', tone: 'licence', capability: null },
  { id: 'lifetime', icon: 'lifetime', tone: 'licence', capability: null },
];

/**
 * The licence's bonus cloud credit, added at payment (Tony, 2026-11-12). First
 * in the deck, and only when the gate's offer announces an amount: the app
 * never promises a credit that the deployed gate does not grant.
 */
const BONUS_SLIDE: PromoSlide = { id: 'bonus', icon: 'gift', tone: 'licence' };

/** Gates sold by another slide's sentence, so they need no slide of their own. */
export const BENEFIT_COVERED_BY = { 'hub.install': 'hub.launch' } as const;

/**
 * The holder's rotation. `credit` is the only way to earn credit that exists
 * today (the free ask, granted by hand in the Founders Console, doc 60 §4):
 * no faucet, no referral, so the deck promises neither.
 */
const PERKS: ReadonlyArray<PromoSlide> = [
  { id: 'credit', icon: 'gift', tone: 'licence', action: 'askCredit' },
  { id: 'face', icon: 'face', tone: 'accent', action: 'avatarStudio' },
  { id: 'hub', icon: 'store', tone: 'accent', action: 'hub' },
  { id: 'team', icon: 'team', tone: 'info', action: 'team' },
  { id: 'community', icon: 'community', tone: 'info', action: 'community' },
];

/**
 * The deck for a licence verdict.
 *
 * @param license - The wallet's verdict (the dev « simulate unlicensed » flag
 *   already folded in, so the founder can see both decks).
 * @param creditOptOut - The person asked not to be offered free credit
 *   (Settings): the credit slide goes, as the wallet's own ask button does.
 *   The licence's bonus is part of a purchase, not a solicitation, so it stays.
 * @param bonusCreditUsdMicro - The bonus the gate announces with the licence's
 *   price; 0 (or nothing on sale) leaves its slide out.
 */
export function promoDeck(license: LicenseUiState, creditOptOut: boolean, bonusCreditUsdMicro = 0): PromoDeck {
  if (license === 'inactive') {
    const benefits = LICENSE_BENEFITS.map(({ capability: _c, ...s }) => s);
    return { kind: 'licence', slides: bonusCreditUsdMicro > 0 ? [BONUS_SLIDE, ...benefits] : benefits };
  }
  if (license === 'active') {
    return { kind: 'perks', slides: PERKS.filter(s => !(creditOptOut && s.action === 'askCredit')) };
  }
  return { kind: 'none', slides: [] };
}

/** How long a slide stays, in ms. The progress bar's CSS duration reads it. */
export const PROMO_SLIDE_MS = 6500;

/** How long the leaving slide is kept for its exit animation. */
export const PROMO_EXIT_MS = 420;
