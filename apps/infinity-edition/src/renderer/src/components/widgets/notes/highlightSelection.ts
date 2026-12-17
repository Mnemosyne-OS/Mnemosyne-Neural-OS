// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * highlightSelection — applying and removing a highlight on the live selection.
 *
 * Kept out of the toolbar because two surfaces need the same behaviour (the
 * palette, and the remark action that highlights first), and because "what a
 * highlight does to a selection" is the kind of rule that grows a second,
 * slightly different copy the moment it lives inside a button handler.
 *
 * @module components/widgets/notes/highlightSelection
 */
import { HIGHLIGHT_COLORS, colorOfMark, highlightClass, type HighlightColor } from './noteHighlights';

/** The `<mark>` the selection sits inside, if any. */
export function markAtSelection(selection: Selection | null): HTMLElement | null {
  if (!selection || selection.rangeCount === 0) return null;
  let node: Node | null = selection.getRangeAt(0).commonAncestorContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
  const el = node as HTMLElement | null;
  return el?.closest?.('mark') ?? null;
}

/**
 * Highlights the current selection, or recolours the highlight it sits in.
 *
 * @param color - Palette colour to apply
 * @returns The `<mark>` now carrying the selection, or null when there was
 *          nothing to highlight (an empty selection outside any highlight)
 */
export function applyHighlight(color: HighlightColor): HTMLElement | null {
  const selection = window.getSelection();
  const existing = markAtSelection(selection);
  if (existing) {
    // Recolour in place: the remark, and the text, stay exactly where they are.
    for (const c of HIGHLIGHT_COLORS) existing.classList.remove(highlightClass(c));
    existing.classList.add(highlightClass(color));
    return existing;
  }
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const mark = document.createElement('mark');
  mark.className = highlightClass(color);
  mark.appendChild(range.extractContents());
  range.insertNode(mark);
  return mark;
}

/**
 * Removes one highlight, keeping its text and everything inside it.
 *
 * The remark goes with it — a remark is a note ABOUT a highlighted passage, so
 * leaving one behind with nothing highlighted would be a note about nothing.
 *
 * @param mark - The highlight to unwrap
 * @returns True when it was removed
 */
export function removeHighlight(mark: HTMLElement): boolean {
  if (!colorOfMark(mark)) return false;
  const parent = mark.parentNode;
  if (!parent) return false;
  // Moved child by child rather than replaced by its text: a highlight can hold
  // bold, links, inline math — rebuilding it from innerText loses all of them.
  while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
  parent.removeChild(mark);
  return true;
}

/**
 * Removes the highlight around the selection, keeping its text.
 *
 * @returns True when a highlight was removed
 */
export function clearHighlight(): boolean {
  const mark = markAtSelection(window.getSelection());
  return mark ? removeHighlight(mark) : false;
}

/**
 * The highlight a remark can be attached to, creating one only if needed.
 *
 * A remark needs something to be about, but "something" must not mean "yellow":
 * asking for a remark on a passage already marked green used to repaint it
 * yellow, so the colour had to be chosen twice for every annotated passage.
 *
 * @param defaultColor - Colour used only when nothing is highlighted yet
 * @returns The highlight to annotate, or null when there is nothing to mark
 */
export function ensureHighlight(defaultColor: HighlightColor): HTMLElement | null {
  const existing = markAtSelection(window.getSelection());
  if (existing && colorOfMark(existing)) return existing;
  return applyHighlight(defaultColor);
}

/**
 * Re-selects a highlight's text, so the bubble stays on the passage.
 *
 * Wrapping a selection consumes it: after painting, the words were no longer
 * selected and the bubble vanished — one colour per selection, and a second
 * gesture (find the mark, click it) for anything else.
 *
 * @param mark - The highlight to keep selected
 */
export function selectContentsOf(mark: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(mark);
  selection.removeAllRanges();
  selection.addRange(range);
}
