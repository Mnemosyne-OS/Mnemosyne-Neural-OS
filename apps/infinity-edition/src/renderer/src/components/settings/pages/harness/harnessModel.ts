// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessModel — the pure half of Settings › Harness (doc 207 lot 3).
 *
 * Values only, no component: a component file that also exports values is a
 * Fast Refresh boundary ([[fast-refresh-mixed-exports]]).
 *
 * @module components/settings/pages/harness/harnessModel
 */
import { SHIPPED_GUIDE_IDS } from '../../../../../../shared/manual/shippedGuides';
import { blockKind, type BlockKind } from '../../../../../../shared/harness/blockKinds';

/** A path that ships with the app, as opposed to one of the person's own (doc 207 lot 4). */
export function isShippedGuide(guide: string): boolean {
  return SHIPPED_GUIDE_IDS.has(guide);
}

/** What the page can say about a block: the shared table (shared/harness/blockKinds), so the page and the report agree. */
export type BlockView = BlockKind;

/** How the page names and marks one block. */
export function blockView(label: string): BlockView {
  return blockKind(label);
}

/** The surfaces in the order the page shows them: the chat, the orb, then the rest by name. */
export function orderedSurfaces(receipts: Record<string, HarnessTurnReceipt>): string[] {
  const rank = (s: string): number => (s === 'chat' ? 0 : s === 'orb' ? 1 : 2);
  return Object.keys(receipts).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** A block's share of the turn, 0..100, for the bar behind its row. A turn of zero is 0, never NaN. */
export function shareOf(chars: number, total: number): number {
  if (!(total > 0) || !(chars > 0)) return 0;
  return Math.min(100, Math.round((chars / total) * 100));
}

/** The tabs of the page. */
export const HARNESS_TABS = ['turn', 'controls', 'paths'] as const;
export type HarnessTab = (typeof HARNESS_TABS)[number];
export const HARNESS_TAB_KEY = 'mnemo:harness_settings_tab';
