// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * nocturnalRunNowText — the sentences of "Run now with the chat's model".
 *
 * Kept out of the panel's .tsx: a module exporting a component AND functions is
 * the pair React Fast Refresh refuses, and every save would reload the page.
 */

type T = (key: string, params?: Record<string, string | number>) => string;

/** Who the chat answers through, as the end of a sentence (« … vers {route} »). */
export function chatRouteText(t: T, route: NocturnalChatRoute | null | undefined): string {
  if (!route) return t('spineStudio.nocturnal.routeUnknown');
  switch (route.kind) {
    case 'local': return t('spineStudio.nocturnal.routeLocal');
    case 'sponsored': return t('spineStudio.nocturnal.routeSponsored');
    case 'byok': return t('spineStudio.nocturnal.routeByok', { provider: route.provider || '—', model: route.model || '—' });
    case 'selfhosted': return t('spineStudio.nocturnal.routeSelfhosted');
    default: return t('spineStudio.nocturnal.routeUnknown');
  }
}

/** True when the road may resolve to the local model at call time. */
export function isHybridRoute(route: NocturnalChatRoute | null | undefined): boolean {
  return !!route && route.kind !== 'local' && route.hybrid;
}

/**
 * A run's cost, in the journal's own format (four decimals: a cheap call is a
 * fraction of a cent, and $0.00 would read as free).
 *
 * 🎭 `usd: null` is « nobody could price it » and draws `—`, never 0. A floor
 * (some calls unpriced) carries `≥`.
 */
export function namingCostText(cost: { usd: number | null; floor: boolean }): string {
  if (cost.usd == null || !Number.isFinite(cost.usd)) return '—';
  return `${cost.floor ? '≥ ' : ''}$${cost.usd.toFixed(4)}`;
}
