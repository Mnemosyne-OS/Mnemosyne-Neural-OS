// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLongPress — a short press does the remembered thing, a held press shows
 * the others.
 *
 * The image studio's tool rail found the rule first (ToolRail, doc 92): the
 * variant you picked last is the button's face, and holding the button is how
 * you reach the rest. The orb's ring tools (doc 31 §14) need the same gesture,
 * so the timing lives here once, for both, instead of a second copy drifting
 * from the first.
 *
 * - The release that follows a long press does NOT also fire the short press
 *   (`consumed`), or holding to choose would run the old choice first.
 * - Leaving the button cancels a press in flight: a drag that started on it
 *   and wandered off is not a choice.
 * - A press held while the button unmounts leaves no timer behind.
 * - A click with no pointer (Enter or Space on a focused button, `detail` 0)
 *   is a short press: a control reachable only with a mouse is one gesture
 *   short. The menu key is the long press.
 *
 * @module hooks/useLongPress
 */
import { useCallback, useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

/** How long a press has to last to mean "show me the others". */
export const LONG_PRESS_MS = 380;

export interface LongPressOptions {
  onShort: () => void;
  onLong: () => void;
  /** Nothing starts while true. */
  disabled?: boolean;
  ms?: number;
}

/** The handlers to spread on the button. */
export interface LongPressHandlers {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
  onClick: (e: MouseEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/** Short press, long press, and the keyboard's two equivalents. */
export function useLongPress({ onShort, onLong, disabled = false, ms = LONG_PRESS_MS }: LongPressOptions): LongPressHandlers {
  const timer = useRef<number | null>(null);
  /** Set by the long press, so the release that follows does not also fire. */
  const consumed = useRef(false);
  /** A press started here and has not ended or left. */
  const pressing = useRef(false);
  // Read at event time: an inline callback is a new object on every render.
  const shortRef = useRef(onShort);
  const longRef = useRef(onLong);
  shortRef.current = onShort;
  longRef.current = onLong;

  const clear = useCallback(() => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
  }, []);
  useEffect(() => clear, [clear]);

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    if (disabled || e.button !== 0) return;
    consumed.current = false;
    pressing.current = true;
    clear();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      consumed.current = true;
      longRef.current();
    }, ms);
  }, [disabled, ms, clear]);

  const onPointerUp = useCallback((e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const wasPressing = pressing.current;
    pressing.current = false;
    clear();
    if (!wasPressing || consumed.current || disabled) return;
    shortRef.current();
  }, [disabled, clear]);

  const cancel = useCallback(() => { pressing.current = false; clear(); }, [clear]);

  const onClick = useCallback((e: MouseEvent<HTMLElement>) => {
    // A pointer click was already answered by pointerup; only the keyboard's lands here.
    if (e.detail !== 0 || disabled) return;
    shortRef.current();
  }, [disabled]);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (disabled || e.key !== 'ContextMenu') return;
    e.preventDefault();
    longRef.current();
  }, [disabled]);

  return { onPointerDown, onPointerUp, onPointerLeave: cancel, onPointerCancel: cancel, onClick, onKeyDown };
}
