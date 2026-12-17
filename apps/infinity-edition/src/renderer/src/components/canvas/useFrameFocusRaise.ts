// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A click inside a cartridge raises its window.
 *
 * Every window raises itself from a `pointerdown` caught on its shell
 * (WidgetShell). A press inside an `<iframe>` (a cartridge, a mail body) never
 * reaches this document, so a cartridge behind another window stayed behind
 * when clicked anywhere but its title bar (field 2026-11-30, a cartridge under
 * Settings).
 *
 * What the board can see instead, measured in Chromium on 2026-11-30:
 *   1. board → frame: `window` gets `blur`, then `document.activeElement` is
 *      the frame.
 *   2. frame A → frame B: NO event at all; only `activeElement` changes. Hence
 *      the poll, which runs only while a frame holds the focus.
 *   3. frame A → a board element whose `pointerdown` is prevented (the shells
 *      and the plane do that) → frame A again: focus never left frame A, so
 *      the second press makes no event and no change. Hence the blur on every
 *      board press: focus returns to the board, and the next press into a frame
 *      is case 1 again.
 *
 * Raised on a TRANSITION only (a frame that was not the last one raised), and
 * only after a real gesture (`navigator.userActivation`, which a press inside a
 * frame propagates to this document): a cartridge that focuses itself when it
 * loads must not reorder a board restored at boot.
 */
import { useEffect, useRef } from 'react';

/** How often the focused frame is read while one holds the focus. */
export const FRAME_FOCUS_POLL_MS = 200;

/** The window that holds `el`, when `el` is a frame inside one; null otherwise. */
export function frameWidgetId(el: Element | null): string | null {
  if (!el || el.tagName !== 'IFRAME') return null;
  return el.closest('[data-widget-id]')?.getAttribute('data-widget-id') ?? null;
}

/**
 * The window to raise when the focus is now on `active`, or null.
 *
 * `last` is the frame raised last: the same frame again is no transition (a
 * frame keeps the focus for as long as someone types in it). No gesture, no
 * raise: the caller keeps `last` as it was, so the press that does come later
 * is still a transition.
 */
export function frameToRaise(
  active: Element | null,
  last: Element | null,
  gesture: boolean,
): string | null {
  if (!gesture || !active || active === last) return null;
  return frameWidgetId(active);
}

/** True when the page saw a user gesture recently. Missing API: assume one. */
function hasGesture(): boolean {
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return ua ? ua.isActive : true;
}

/** Raises the window of the frame that takes the focus. Mounted once, by the board. */
export function useFrameFocusRaise(raise: (id: string) => void): void {
  const raiseRef = useRef(raise);
  raiseRef.current = raise;

  useEffect(() => {
    let last: Element | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let tick: ReturnType<typeof setTimeout> | null = null;

    const stopPoll = () => {
      if (poll !== null) { clearInterval(poll); poll = null; }
    };

    const check = () => {
      const active = document.activeElement;
      if (!active || active.tagName !== 'IFRAME') {
        last = null;
        stopPoll();
        return;
      }
      const id = frameToRaise(active, last, hasGesture());
      if (id) {
        last = active;
        raiseRef.current(id);
      }
      if (poll === null) poll = setInterval(check, FRAME_FOCUS_POLL_MS);
    };

    // activeElement is the frame only once the blur has finished: read it on
    // the next task, not inside the handler.
    const onBlur = () => {
      if (tick !== null) clearTimeout(tick);
      tick = setTimeout(() => { tick = null; check(); }, 0);
    };

    const onFocus = () => {
      last = null;
      stopPoll();
    };

    // Case 3 of the header: a press on the board takes the focus back from a
    // frame, so the next press into that frame is seen again.
    const onBoardPress = () => {
      const active = document.activeElement;
      if (active && active.tagName === 'IFRAME') {
        (active as HTMLIFrameElement).blur();
        last = null;
        stopPoll();
      }
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('pointerdown', onBoardPress, true);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('pointerdown', onBoardPress, true);
      if (tick !== null) clearTimeout(tick);
      stopPoll();
    };
  }, []);
}
