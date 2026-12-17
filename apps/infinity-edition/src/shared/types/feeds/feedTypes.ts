// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/feeds/feedTypes.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

import type { FeedFormat, FeedItem } from './feedParse';

export interface FeedSource {
  id: string;
  url: string;
  format: FeedFormat;
  /** What the person calls it. */
  label: string;
  enabled: boolean;
  addedAt: string;
}

export interface StoredItem extends FeedItem {
  /** ISO: when this app first saw the article. */
  seenAt: string;
  /** Seen on the source's first read: shown with its date, never « new ». */
  initial?: boolean;
}

export interface SourceStatus {
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  /** Articles the last read left out at the per-body cap, or a body cut at the 4 MB fetch cap. */
  lastLeftOut?: number;
  lastCut?: boolean;
}

export interface FeedState {
  sources: FeedSource[];
  items: Record<string, StoredItem[]>;
  status: Record<string, SourceStatus>;
  /** Host → epoch ms until which it is not asked again. */
  hostBackoff: Record<string, number>;
  intervalMin: number;
}

/** One article of a feed's preview (doc 282 §19): read once, kept nowhere. */
export interface FeedPreviewItem {
  id: string;
  title: string;
  link?: string;
  published?: string;
  image?: string;
  /** At most PREVIEW_SUMMARY_MAX characters. */
  summary?: string;
}
