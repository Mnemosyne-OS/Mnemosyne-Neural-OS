// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSelectionHighlight — the colours appear where you selected the words.
 *
 * The palette existed, behind the toolbar's highlighter, and that is exactly
 * where nobody looked: you select a passage in the note and expect the colours
 * to be THERE. This watches the selection inside the editor and reports where a
 * bubble should sit — the gesture every reader already knows.
 *
 * Nothing is applied here: the hook only says WHERE and WHETHER, so the same
 * palette component serves both placements.
 *
 * @module components/widgets/notes/useSelectionHighlight
 */
import { useCallback, useEffect, useState, type RefObject } from 'react';
import { placeOverlay } from './placeOverlay';

/** Viewport position of the bubble, already fitted inside the window. */
export interface BubbleAnchor {
  left: number;
  top: number;
}

/**
 * The bubble's size, near enough to place it before it exists.
 *
 * Measuring would mean rendering it somewhere first, and a palette that
 * appears in the wrong place for one frame while a selection is being made is
 * exactly the flicker this is meant to avoid. Its content is fixed — five
 * swatches and two buttons — so an estimate is honest here.
 */
const BUBBLE_SIZE = { width: 210, height: 34 };

/**
 * Tracks the editor's text selection.
 *
 * @param editorRef - The contenteditable the note is edited in
 * @returns Where the bubble goes (null = no selection to act on), and a way to dismiss it
 */
export function useSelectionHighlight(editorRef: RefObject<HTMLElement>): {
  anchor: BubbleAnchor | null;
  dismiss: () => void;
} {
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null);

  const dismiss = useCallback(() => setAnchor(null), []);

  useEffect(() => {
    const read = () => {
      const editor = editorRef.current;
      const selection = window.getSelection();
      if (!editor || !selection || selection.isCollapsed || selection.rangeCount === 0) {
        setAnchor(null);
        return;
      }
      const range = selection.getRangeAt(0);
      // Only a selection INSIDE the note: selecting text in the sidebar or in a
      // dialog must not raise a highlighter over it.
      if (!editor.contains(range.commonAncestorContainer)) {
        setAnchor(null);
        return;
      }
      // The range's own box when the engine gives one, the containing element's
      // otherwise — a selection that starts and ends inside one text node can
      // report an empty rect on some engines.
      const rangeBox = range.getBoundingClientRect?.();
      const holder = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
        ? range.commonAncestorContainer.parentElement
        : (range.commonAncestorContainer as HTMLElement);
      const box = rangeBox && (rangeBox.width > 0 || rangeBox.height > 0)
        ? rangeBox
        : holder?.getBoundingClientRect();
      // No measurable box: pinning the bubble to the top-left corner of the
      // screen would be worse than not showing it.
      if (!box || (box.width === 0 && box.height === 0)) {
        setAnchor(null);
        return;
      }
      // Above the words by preference — it must not cover what is being marked
      // — but below them rather than off the top of the window, and never past
      // an edge: a selection at the left margin used to push half the palette
      // out of view.
      const placed = placeOverlay({
        anchor: { top: box.top, bottom: box.bottom, left: box.left + box.width / 2 },
        panel: BUBBLE_SIZE,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        prefer: 'above',
        gap: 10,
        align: 'center',
      });
      // Placed by its left edge now, so the bubble must not re-centre itself.
      setAnchor({ left: placed.left, top: placed.top });
    };

    // selectionchange is the only event that fires for every way a selection is
    // made — mouse, keyboard, double-click, select-all.
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, [editorRef]);

  return { anchor, dismiss };
}
