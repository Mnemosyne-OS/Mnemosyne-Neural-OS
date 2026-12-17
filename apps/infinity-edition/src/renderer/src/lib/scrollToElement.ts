// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scrollToElement — bringing an element into view, in the box that actually scrolls.
 *
 * `scrollIntoView` walks up to EVERY scrollable ancestor and decides for itself
 * how far each should move; in a shell made of nested flex panes that is either
 * the whole canvas travelling, or nothing moving at all. Both were observed
 * here — the vault Pad had the first, the notes annotations panel the second.
 *
 * So: find the one box that scrolls, and scroll THAT, by an offset computed
 * against its own geometry (planReveal).
 *
 * @module lib/scrollToElement
 */
import { planReveal } from '../components/widgets/vault/padReveal';

/** Nearest ancestor that can actually scroll, or null when none can. */
export function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let cur = el.parentElement;
  while (cur && cur !== document.body) {
    const overflowY = getComputedStyle(cur).overflowY;
    if (/(auto|scroll|overlay)/.test(overflowY) && cur.scrollHeight > cur.clientHeight) return cur;
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Scrolls an element to the middle of the box that scrolls around it.
 *
 * @param el - The element to bring into view
 * @returns True when something scrolled; false when nothing could move (the
 *          element is already in view, or no ancestor scrolls) — the caller
 *          then knows the user got no visual cue and can flash instead.
 */
export function centerInScrollParent(el: HTMLElement): boolean {
  const scroller = scrollParentOf(el);
  if (!scroller) return false;
  const plan = planReveal({
    tile:         el.getBoundingClientRect(),
    body:         scroller.getBoundingClientRect(),
    scrollTop:    scroller.scrollTop,
    clientHeight: scroller.clientHeight,
    scrollHeight: scroller.scrollHeight,
  });
  if (plan.kind !== 'scroll') return false;
  scroller.scrollTo({ top: plan.top, behavior: 'smooth' });
  return true;
}
