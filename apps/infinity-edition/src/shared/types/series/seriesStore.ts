// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/series/seriesStore.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

export interface SlideVersion {
  n: number;
  /** File name inside the slide folder: `v3.png`. */
  file: string;
  sha1: string;
  bytes: number;
  width: number | null;
  height: number | null;
  at: number;
  /** What the agent said about this render. */
  note?: string;
  /** The path the agent pushed it from (real path). */
  source: string;
}

export interface Slide {
  id: string;
  title?: string;
  /** The version the person kept; null = follow the latest. */
  current: number | null;
  versions: SlideVersion[];
  /** Absent from the last folder push: kept, out of the strip and the PDF. */
  retired?: boolean;
}

export interface Series {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  askedBy: { appId: string; label: string };
  order: string[];
  slides: Record<string, Slide>;
}

/** What the window reads: the series, plus its folder (version files are `<dir>/slides/<slideId>/<file>`). */
export type SeriesForPanel = Series & { dir: string };

export interface SeriesSummary {
  id: string;
  title: string;
  updatedAt: number;
  slides: number;
  versions: number;
  askedBy: string;
}
