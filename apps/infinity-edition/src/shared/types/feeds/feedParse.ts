// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/feeds/feedParse.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** The closed set of shapes a source can have. */
export type FeedFormat = 'rss' | 'hf-author' | 'openrouter' | 'hn-algolia';

export interface FeedItem {
  /** Stable within its source: the guid, the entry id, the model id. */
  id: string;
  title: string;
  /** https only; absent when the source gave none that is safe to open. */
  link?: string;
  /** ISO date the SOURCE gave. Absent when it gave none. */
  published?: string;
  /** Plain text, tags removed, at most SUMMARY_MAX characters. */
  summary?: string;
  /**
   * The article's picture, https only (doc 282 §19). Its bytes are fetched by
   * main when a row is drawn (`myDay:feedImages`), never by the window.
   */
  image?: string;
  /** Format-specific facts shown on the line (Hugging Face: task, variants; OpenRouter: price, context). */
  meta?: Record<string, string | number>;
}
