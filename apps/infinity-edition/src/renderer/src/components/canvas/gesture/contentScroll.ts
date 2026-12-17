// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * contentScroll — the « two fingers moving » gesture, turned into a scroll of
 * whatever the person is reading (doc 106 §29.3).
 *
 * 🚨 The FRONT window scrolls, never what is under the hand's cursor: the
 * cursor follows the wrist across a stretched frame, which is exactly the aim
 * that never managed to click a dock icon. The front window is the one with
 * the highest z-index (the one used last — SpatialCanvas calls it the active
 * widget), read from the DOM because SpatialCanvas does not export it.
 *
 * Inside it, the scroll container is the LARGEST visible element that can
 * scroll vertically: a note's editor, a list, a reader. When nothing in it
 * scrolls but it holds an iframe (a cartridge, another origin this page
 * cannot reach), main scrolls that frame (`gesture:scrollFrame`, field report
 * 2026-10-01: « pas dans certaines apps comme la Founders Console »).
 *
 * When the app window is not the focused one, the person is in another
 * window: main is asked to scroll the capture browser if that is the focused
 * one (`gesture:scrollFocused`). Anything else answers `null`.
 *
 * @module components/canvas/gesture/contentScroll
 */

import { withDeadline } from '../../../../../shared/lib/withDeadline';

/** Where a scroll went, or null when nothing could scroll. */
export type ScrollTarget = 'window' | 'browser' | null;

/** The largest visible iframe inside `container`, with a src, or null. */
export function cartridgeFrameIn(container: HTMLElement): HTMLIFrameElement | null {
  let best: HTMLIFrameElement | null = null;
  let bestArea = -1;
  for (const f of container.querySelectorAll('iframe')) {
    if (!f.src) continue;
    const area = f.clientWidth * f.clientHeight;
    if (area > bestArea) { best = f; bestArea = area; }
  }
  return best;
}

/** Same discipline as the browser: one call to main at a time, the deltas
 *  that arrive meanwhile are added to the next. */
let frameInFlight = false;
let framePending = 0;
let frameLastAnswer: ScrollTarget = null;

async function scrollCartridge(src: string, dy: number): Promise<ScrollTarget> {
  if (frameInFlight) {
    framePending += dy;
    return frameLastAnswer;
  }
  frameInFlight = true;
  let total = dy + framePending;
  framePending = 0;
  try {
    for (;;) {
      const res = await withDeadline('gesture frame scroll', BROWSER_SCROLL_MS, window.mnemo.gesture.scrollFrame(src, total));
      frameLastAnswer = res?.success && res.data?.scrolled ? 'window' : null;
      if (framePending === 0) return frameLastAnswer;
      total = framePending;
      framePending = 0;
    }
  } catch (err) {
    console.error('[GESTURE] scrolling the cartridge failed:', err);
    frameLastAnswer = null;
    framePending = 0;
    return null;
  } finally {
    frameInFlight = false;
  }
}

/** A frame-rate gesture must never wait long on main: past this, the scroll
 *  is reported as not done and the next frame tries again. */
const BROWSER_SCROLL_MS = 1000;

/**
 * 🚨 One call to main at a time. The engine scrolls every frame; awaiting
 * each one without a limit stacked calls behind a slow main. Deltas that
 * arrive while one is in flight are ADDED and sent with the next call, so no
 * distance is lost, and the caller hears the last answer main gave.
 */
let browserInFlight = false;
let browserPending = 0;
let browserLastAnswer: ScrollTarget = null;

async function scrollBrowser(dy: number): Promise<ScrollTarget> {
  if (browserInFlight) {
    browserPending += dy;
    return browserLastAnswer;
  }
  browserInFlight = true;
  let total = dy + browserPending;
  browserPending = 0;
  try {
    for (;;) {
      const res = await withDeadline('gesture scroll', BROWSER_SCROLL_MS, window.mnemo.gesture.scrollFocused(total));
      browserLastAnswer = res?.success && res.data?.scrolled ? 'browser' : null;
      if (browserPending === 0) return browserLastAnswer;
      total = browserPending;
      browserPending = 0;
    }
  } catch (err) {
    console.error('[GESTURE] scrolling the focused window failed:', err);
    browserLastAnswer = null;
    browserPending = 0;
    return null;
  } finally {
    browserInFlight = false;
  }
}

/** The visible widget with the highest z-index, or null. */
export function frontWidget(root: ParentNode = document): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestZ = -Infinity;
  for (const el of root.querySelectorAll<HTMLElement>('[data-widget-id]')) {
    if (el.style.display === 'none' || el.style.visibility === 'hidden') continue;
    const z = Number(el.style.zIndex);
    const zValue = Number.isFinite(z) ? z : 0;
    if (zValue > bestZ) { best = el; bestZ = zValue; }
  }
  return best;
}

function canScrollY(el: HTMLElement): boolean {
  if (el.scrollHeight <= el.clientHeight + 1) return false;
  const overflowY = getComputedStyle(el).overflowY;
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
}

/** The largest vertically scrollable element inside `container`, itself
 *  included, or null when nothing in it can scroll. */
export function scrollContainerIn(container: HTMLElement): HTMLElement | null {
  let best: HTMLElement | null = canScrollY(container) ? container : null;
  let bestArea = best ? best.clientWidth * best.clientHeight : -1;
  for (const el of container.querySelectorAll<HTMLElement>('*')) {
    if (!canScrollY(el)) continue;
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea) { best = el; bestArea = area; }
  }
  return best;
}

/**
 * Scroll the front content by `dy` CSS pixels (positive = further down).
 *
 * @returns where it went, or null when nothing could scroll — the caller says
 *   so rather than claiming a scroll happened.
 */
export async function scrollFrontContent(dy: number): Promise<ScrollTarget> {
  if (!Number.isFinite(dy) || dy === 0) return null;
  if (!document.hasFocus()) return scrollBrowser(dy);
  const front = frontWidget();
  const target = front ? scrollContainerIn(front) : null;
  if (!target) {
    const frame = front ? cartridgeFrameIn(front) : null;
    return frame ? scrollCartridge(frame.src, dy) : null;
  }
  const before = target.scrollTop;
  // Instant, never smooth: the hand drives every frame, a smooth scroll would
  // trail behind it. Where scrollBy is missing (jsdom), the property does it.
  if (typeof target.scrollBy === 'function') target.scrollBy({ top: dy, behavior: 'instant' });
  if (target.scrollTop === before) target.scrollTop = before + dy;
  return target.scrollTop !== before ? 'window' : null;
}
