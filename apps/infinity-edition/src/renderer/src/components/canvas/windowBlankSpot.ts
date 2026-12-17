// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowBlankSpot — which window a double-click on its EMPTY space asks to frame.
 *
 * The escape hatch for a window zoomed in past the screen edges: with no
 * plane left in view, Ctrl+wheel is the only way out, and a human who forgot
 * it is stuck. A double-click on the blank area of the window's body brings
 * the whole window back into frame (SpatialCanvas' focusWidget). Field request
 * 2026-11-16, on the Settings window: the reflex was a double-click "where
 * there is no content".
 *
 * "Blank" is decided from the DOM, conservatively, because a double-click on
 * content already means something everywhere else: it selects a word, opens a
 * file, resets a slider, edits a layer name. So the spot must be:
 *   - inside a window's body (`data-widget-body`), never its title bar, which
 *     rolls the window up on a double-click;
 *   - on an element that carries no text of its own (a double-click on text
 *     selects a word);
 *   - outside anything interactive or drawn (controls, links, editable areas,
 *     media, canvases, SVG icons), which own their double-click.
 */

/** Anything under one of these owns its double-click. */
const OWNED_SELECTOR = [
  'button', 'a', 'input', 'textarea', 'select', 'option', 'label', 'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]',
  '[role="option"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]',
  '[role="slider"]', '[role="textbox"]', '[role="treeitem"]', '[role="gridcell"]',
  'canvas', 'svg', 'img', 'video', 'audio', 'iframe',
  '[draggable="true"]',
].join(',');

/** True when the element has a non-blank text node as a DIRECT child. */
function hasOwnText(el: Element): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3 && (node.textContent ?? '').trim() !== '') return true;
  }
  return false;
}

/**
 * @param target - The double-click's target.
 * @returns The id of the window whose blank body was double-clicked, or null
 *   when the spot is content, a control, the title bar, or not in a window.
 */
export function blankWindowSpotId(target: EventTarget | null): string | null {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  const el = target as Element;
  const body = el.closest('[data-widget-body]');
  if (!body) return null;
  const widget = body.closest('[data-widget-id]');
  const id = widget?.getAttribute('data-widget-id');
  if (!id) return null;
  if (el.closest(OWNED_SELECTOR)) return null;
  if (hasOwnText(el)) return null;
  return id;
}
