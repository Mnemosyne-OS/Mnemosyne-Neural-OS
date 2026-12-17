// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Formatting for the credit price list (Settings › AI & Models › Credits and
 * the buy screen). Kept apart from the components so Fast Refresh keeps
 * working (a .tsx exporting helpers next to a component reloads the page).
 */

/** The price list as the preload contract types it (global.d.ts, `credits.prices`). */
export type CreditPriceList = NonNullable<Awaited<ReturnType<Window['mnemo']['credits']['prices']>>['data']>;
export type CreditPriceProvider = CreditPriceList['providers'][number];

/**
 * USD exactly as billed, to the micro-dollar (the ledger's unit): $0.405, not
 * $0.41. Rounding a price shown before purchase would show less, or more, than
 * the balance pays.
 */
export function formatPriceUsd(usd: number): string {
  if (!Number.isFinite(usd)) return '—';
  // Trailing zeros past the cents say nothing: $1.620000 → $1.62, $0.405000 → $0.405.
  const fixed = usd.toFixed(6);
  const trimmed = fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
  const [int, dec = ''] = trimmed.split('.');
  return `$${int}.${dec.padEnd(2, '0')}`;
}

/** The i18n key for a country the gate names in English, or null to show it as given. */
export function countryKey(country: string): string | null {
  const slug = country.trim().toLowerCase().replace(/[^a-z]+(.)/g, (_m, c: string) => c.toUpperCase());
  return slug ? `api.creditsTab.countries.${slug}` : null;
}

/** Providers whose consent is the person's to give: every one but Google, the historical door. */
export function choosableDoors(providers: CreditPriceProvider[]): CreditPriceProvider[] {
  return providers.filter((p) => p.door !== 'google');
}

/**
 * The doors currently accepted, as a set: the saved choice, or, when the
 * person never chose, the ones the gate uses by default.
 */
export function effectiveDoors(providers: CreditPriceProvider[], accepted: string[] | null): Set<string> {
  if (accepted !== null) return new Set(accepted);
  return new Set(providers.filter((p) => p.usedByDefault).map((p) => p.door));
}

/** True when this choice leaves no open provider for a text message. */
export function leavesNoOpenDoor(providers: CreditPriceProvider[], chosen: Set<string>): boolean {
  return !providers.some((p) => p.open && (p.door === 'google' || chosen.has(p.door)));
}
