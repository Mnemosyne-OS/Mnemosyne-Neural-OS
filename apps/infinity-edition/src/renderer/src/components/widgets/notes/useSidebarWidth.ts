// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSidebarWidth — how wide the human dragged the file tree, and the drag that
 * changes it.
 *
 * Lifted out of `NotesAppSidebar` because the width is no longer only the
 * sidebar's business: `notesLayout` needs it to decide whether the tree still
 * fits as a column at the current window width, and that decision is taken one
 * level up, where the window is measured.
 *
 * 🚨 What it holds is the PREFERENCE, never the drawn width. The layout may cap
 * it, float the tree over the editor, or hide it entirely; none of that is
 * written back here. A transient width must not look, next session, like the
 * human having changed their mind.
 *
 * @module widgets/notes/useSidebarWidth
 */
import { useRef, useState } from 'react';
import { SIDEBAR_MIN } from './notesLayout';

const SIDEBAR_WIDTH_KEY = 'mnemo:notes_sidebar_width';
/** Wide enough for a deep path to read in full; past it the tree is scenery. */
const SIDEBAR_MAX_W = 560;
const SIDEBAR_DEFAULT_W = 240;

export interface SidebarWidthApi {
  /** The width the human asked for, in px. */
  width: number;
  onResizeDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeUp: () => void;
}

export function useSidebarWidth(): SidebarWidthApi {
  const [width, setWidth] = useState<number>(() => {
    try {
      const stored = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
      if (Number.isFinite(stored) && stored >= SIDEBAR_MIN && stored <= SIDEBAR_MAX_W) return stored;
    } catch (err) {
      console.warn('[NotesApp] Could not load the sidebar width:', err);
    }
    return SIDEBAR_DEFAULT_W;
  });
  const drag = useRef<{ startX: number; startW: number } | null>(null);

  return {
    width,
    onResizeDown: (e) => {
      drag.current = { startX: e.clientX, startW: width };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    },
    onResizeMove: (e) => {
      const r = drag.current;
      if (!r) return;
      setWidth(Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN, r.startW + e.clientX - r.startX)));
    },
    onResizeUp: () => {
      if (!drag.current) return;
      drag.current = null;
      setWidth(w => {
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w));
        } catch (err) {
          console.warn('[NotesApp] Could not persist the sidebar width:', err);
        }
        return w;
      });
    },
  };
}
