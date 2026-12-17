// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * series/seriesModel.ts — the pure half of the Planches window (doc 211 §5):
 * which version a slide shows, where its file is, how the keys move.
 * @module widgets/series/seriesModel
 */
import type { SeriesForPanel, Slide, SlideVersion } from '../../../../../shared/types/series/seriesStore';

/** The version the PDF prints: the kept one, else the latest. Mirrors `keptVersion` in main. */
export function keptOf(slide: Slide): SlideVersion | null {
  if (slide.versions.length === 0) return null;
  if (slide.current !== null) {
    const kept = slide.versions.find((v) => v.n === slide.current);
    if (kept) return kept;
  }
  return slide.versions[slide.versions.length - 1] ?? null;
}

/** Absolute path of a version file (immutable: no cache-busting needed). */
export function versionFile(series: SeriesForPanel, slideId: string, v: SlideVersion): string {
  const sep = series.dir.includes('\\') ? '\\' : '/';
  return [series.dir, 'slides', slideId, v.file].join(sep);
}

/** The version shown for comparison by default: the one just before, else the one just after. */
export function neighbourOf(slide: Slide, n: number): number | null {
  const i = slide.versions.findIndex((v) => v.n === n);
  if (i < 0) return null;
  return slide.versions[i - 1]?.n ?? slide.versions[i + 1]?.n ?? null;
}

/** One step through a list, clamped at both ends. */
export function step<T>(list: readonly T[], current: T, by: 1 | -1): T {
  const i = list.indexOf(current);
  if (i < 0) return list[0] as T;
  return list[Math.max(0, Math.min(list.length - 1, i + by))] as T;
}
