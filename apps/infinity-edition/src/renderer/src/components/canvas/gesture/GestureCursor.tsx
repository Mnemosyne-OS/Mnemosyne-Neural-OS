// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureCursor — the dot that answers "where is the system reading my
 * hand", drawn continuously so a dock-select never feels like guessing.
 *
 * 🚨 Read-only, on purpose: `pointerEvents: 'none'` at every level, so this
 * dot can never itself be the thing a real mouse click lands on. It reports
 * where the CAMERA thinks a hand is; it is not an input device standing in
 * for one.
 *
 * @module components/canvas/gesture/GestureCursor
 */
import { useEffect, useState } from 'react';
import { getGestureCursor, GESTURE_CURSOR_EVENT, type GestureCursor as CursorState } from './gestureCursorStatus';
import { getWindowGrip, WINDOW_GRIP_EVENT, GRIP_RADIUS, type WindowGripStatus } from './windowGrip';

/**
 * The round pointer that follows the tracked hand, with the hold ring of a dock
 * select. Read-only: it draws what the engine published and never clicks.
 */
export default function GestureCursor() {
  const [cursor, setCursor] = useState<CursorState>(getGestureCursor);

  useEffect(() => {
    const onCursor = (e: Event) => setCursor((e as CustomEvent<CursorState>).detail);
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    return () => window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
  }, []);

  // The ring on a window's corner: offered (outline), held (filled).
  const [grip, setGrip] = useState<WindowGripStatus>(getWindowGrip);
  useEffect(() => {
    const onGrip = (e: Event) => setGrip((e as CustomEvent<WindowGripStatus>).detail);
    window.addEventListener(WINDOW_GRIP_EVENT, onGrip);
    return () => window.removeEventListener(WINDOW_GRIP_EVENT, onGrip);
  }, []);
  const gripRing = grip.id !== null && (
    <div
      data-testid="gesture-window-grip"
      data-locked={grip.locked ? '' : undefined}
      style={{
        position: 'fixed', left: grip.x, top: grip.y, transform: 'translate(-50%, -50%)',
        width: GRIP_RADIUS * 2 - 20, height: GRIP_RADIUS * 2 - 20, borderRadius: '50%',
        zIndex: 10998, pointerEvents: 'none', boxSizing: 'border-box',
        border: '3px solid var(--accent-violet, #7c4dff)',
        background: grip.locked
          ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)'
          : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)',
        transition: 'background 120ms ease-out',
      }}
    />
  );

  if (!cursor.visible) return gripRing || null;

  const hovering = cursor.hoverTargetId !== null;
  const size = hovering ? 28 : 14;

  return (
    <>
      {gripRing}
      <div
        style={{
          position: 'fixed',
          left: cursor.screenX,
          top: cursor.screenY,
          transform: 'translate(-50%, -50%)',
          width: size,
          height: size,
          zIndex: 10998, // under GestureHud (10999), over the canvas
          pointerEvents: 'none',
          borderRadius: '50%',
          border: `2px solid ${hovering ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)'}`,
          background: hovering
            ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)'
            : 'color-mix(in srgb, var(--text-muted) 25%, transparent)',
          transition: 'width 120ms ease-out, height 120ms ease-out',
          boxSizing: 'border-box',
        }}
      >
        {/* The hold-confirm ring — a clock-wipe, not a bar: it surrounds the
            exact point being held, which a separate progress bar elsewhere on
            screen could not do without asking the human to look away from
            their own hand mid-gesture. */}
        {cursor.holdProgress > 0 && (
          <svg
            width={size} height={size}
            viewBox="0 0 36 36"
            style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}
          >
            <circle
              cx="18" cy="18" r="15.5"
              fill="none"
              stroke="var(--accent-violet, #7c4dff)"
              strokeWidth="3"
              strokeDasharray={`${2 * Math.PI * 15.5}`}
              strokeDashoffset={`${2 * Math.PI * 15.5 * (1 - Math.min(1, cursor.holdProgress))}`}
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
    </>
  );
}
