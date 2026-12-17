// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Masonry layout for the My Day grid: each card spans as many 4 px rows as its own
 * height needs, so a short card no longer leaves a hole under it until the tallest
 * card of its row ends. Order stays the reading order (no `dense` packing), so the
 * drag-to-reorder of the modules keeps meaning what it shows.
 *
 * The rows only become 4 px once this hook runs (`is-masonry` class): without a
 * ResizeObserver (tests, old engines) the grid stays a plain grid.
 */
import { useEffect, useState } from 'react';

/** Height of one implicit row, in px. Must match `.my-day-grid.is-masonry`. */
export const MASONRY_ROW_PX = 4;
/** Vertical space between two cards, in px. Must match the grid's column gap. */
export const MASONRY_GAP_PX = 16;

/** Number of implicit rows a card of `height` px spans, gap included. */
export function masonrySpan(height: number): number {
  return Math.max(1, Math.ceil((height + MASONRY_GAP_PX) / MASONRY_ROW_PX));
}

/**
 * Returns a callback ref to put on the grid element. A callback ref, not a
 * RefObject: the grid is mounted and unmounted as the screen switches between
 * today and a past day, and the observers must follow the element that is there.
 */
export function useMasonryGrid(): (el: HTMLElement | null) => void {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!grid || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return;

    let frame = 0;
    const layout = (): void => {
      frame = 0;
      for (const child of Array.from(grid.children)) {
        if (!(child instanceof HTMLElement)) continue;
        const span = `span ${masonrySpan(child.getBoundingClientRect().height)}`;
        if (child.style.gridRowEnd !== span) child.style.gridRowEnd = span;
      }
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(layout);
    };

    const sizes = new ResizeObserver(schedule);
    const watchChildren = (): void => {
      sizes.disconnect();
      for (const child of Array.from(grid.children)) sizes.observe(child);
      schedule();
    };
    const tree = new MutationObserver(watchChildren);
    tree.observe(grid, { childList: true });

    grid.classList.add('is-masonry');
    watchChildren();

    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      sizes.disconnect();
      tree.disconnect();
      grid.classList.remove('is-masonry');
      for (const child of Array.from(grid.children)) {
        if (child instanceof HTMLElement) child.style.gridRowEnd = '';
      }
    };
  }, [grid]);
  return setGrid;
}
