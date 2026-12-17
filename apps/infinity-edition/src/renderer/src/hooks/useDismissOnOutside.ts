// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDismissOnOutside — close this when the human clicks somewhere else.
 *
 * One implementation, because the rule it carries is not obvious and was
 * already copied twice:
 *
 * 🪤 **`pointerdown`, never `mousedown`.** The canvas pan calls
 * `preventDefault()` on its pointerdown, and that suppresses the compatibility
 * mouse events — so a click on the plane, which is *the* place people click to
 * dismiss something, produced no `mousedown` at all and the menu stayed open
 * (field 2026-08-29). Capture phase for the same reason: once the pan surface
 * has taken the pointer, nothing bubbles anywhere useful.
 *
 * Escape comes with it: a control you can open with the mouse and only close
 * with the mouse is one gesture short.
 *
 * @module hooks/useDismissOnOutside
 */
import { useEffect, useRef, type RefObject } from 'react';

/**
 * @param open - Whether the thing is showing. Nothing is listened to when it
 *   is not: a global listener per closed menu is a cost nobody is paying for.
 * @param onDismiss - Called on a press outside, or on Escape.
 * @param insideRefs - Everything that counts as "inside", the trigger included
 *   — without it, pressing the button that opens the menu would close it and
 *   the click would then re-open it, so the menu would never appear.
 */
export function useDismissOnOutside(
  open: boolean,
  onDismiss: () => void,
  insideRefs: ReadonlyArray<RefObject<HTMLElement | null>>,
): void {
  // Both are read at EVENT time, never listed as dependencies: an inline array
  // of refs and an inline callback are new objects on every render, and the
  // effect would tear down and re-subscribe the listeners on each one.
  const insideRef = useRef(insideRefs);
  insideRef.current = insideRefs;
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!open) return;
    const isInside = (target: Node) =>
      insideRef.current.some(r => r.current?.contains(target));

    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && isInside(target)) return;
      onDismissRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismissRef.current();
    };

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
}
