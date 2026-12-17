// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * walletShared — the vocabulary both wallet views speak: the action-row styles,
 * the community links, the license display state and the money formatter.
 *
 * It exists so the compact dashboard and the full wallet can live in separate
 * files without one importing the other (which would be a cycle) and without
 * either re-declaring a style the other already has.
 */
import type { CSSProperties } from 'react';

/**
 * Every action in the wallet is one full-width row of the same height.
 *
 * The stack used to mix two-column grids, a boxed community sub-section and
 * three different paddings — which reads as clutter, not hierarchy. Emphasis is
 * carried by colour (the license CTA) and by placement (the discreet links at
 * the bottom), never by a button being a different size from its neighbour.
 */
/**
 * A row of same-category actions. Two per line when the widget is wide, one when
 * it is not — the wallet is resizable, so a hardcoded column count is wrong at
 * one width or the other: stretched to 1100px, or cramped at 380px.
 *
 * 130px, not 170: at the wallet's own minW of 340 (padding included) a 170 floor
 * could not fit two tracks and everything collapsed to one column in the default
 * size. The labels shrank when they became "Free Credit" / "Free License", so the
 * floor could follow them down.
 */
export const ACTION_GROUP: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
  gap: '6px', width: '100%',
};

export const ACTION_ROW: CSSProperties = {
  width: '100%', padding: '8px 10px', borderRadius: '8px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-primary)', fontSize: '9.5px', fontWeight: 600,
  cursor: 'pointer', display: 'flex', alignItems: 'center',
  justifyContent: 'center', gap: '5px', boxSizing: 'border-box',
  transition: 'background 0.2s',
};

/** Shared hover for an ACTION_ROW — one behaviour, not one per button. */
export const rowHover = {
  onMouseEnter: (e: { currentTarget: HTMLElement }) => { e.currentTarget.style.background = 'var(--nav-btn-hover)'; },
  onMouseLeave: (e: { currentTarget: HTMLElement }) => { e.currentTarget.style.background = 'var(--bg-surface)'; },
};

/**
 * Where the community lives. An empty string HIDES its button rather than
 * shipping one that leads nowhere — a control whose only outcome is a dead page
 * is worse than an absent one.
 *
 * `reddit` was `https://www.reddit.com/r/MnemosyneOS/` until 2026-09-19: the
 * link no longer leads to the community. Emptied rather than deleted, so
 * restoring it is one string.
 */
export const COMMUNITY_LINKS = {
  discord: 'https://mnemosyne-os.io/discord',
  reddit: '',
  twitter: 'https://x.com/MNEMOSYNE_OS',
};

/**
 * Where a team or a company asks about Mnemosyne for itself: the company
 * site, the same page the onboarding's enterprise stage opens
 * (onboarding/EnterpriseStage `CONTACT_URL`).
 */
export const TEAM_CONTACT_URL = 'https://mnemosyne-os.com/';

// UI-only license display state. 'checking' shows the pulsing ∞ mark; the last
// definitive verdict is persisted so a licensed user never sees a "NO LICENCE"
// flash while the re-check is in flight (entitlements stay gated main-side).
export type LicenseUiState = 'checking' | 'active' | 'inactive';
export const LICENSE_STATUS_KEY = 'mnemo:wallet_license_status';

/**
 * The last DEFINITIVE licence verdict, for anywhere outside the wallet.
 *
 * Three states, and the third is the point. The key is written only once the
 * wallet has resolved a verdict — after the token, the on-chain read and the
 * offline grace have all been tried — so its ABSENCE means "nobody has checked
 * yet", not "no licence". A reader that folds those two together accuses
 * someone of being unlicensed because their wallet has never been opened, which
 * is the fabricated value this codebase hunts, pointed at the user.
 *
 * Callers that show something on 'inactive' must therefore show nothing on
 * 'unknown'. Silence is the honest state when you have not looked.
 */
export function readLicenseVerdict(): 'active' | 'inactive' | 'unknown' {
  try {
    const v = localStorage.getItem(LICENSE_STATUS_KEY);
    return v === 'active' || v === 'inactive' ? v : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Founder-granted Mnemosyne Cloud credit (mirrors `credits:status` data). */
export interface CreditsInfo {
  status: 'active' | 'suspended';
  grantedUsdMicro: number;
  usedUsdMicro: number;
}

export function usd(micro: number): string {
  return `$${(micro / 1_000_000).toFixed(2)}`;
}
