// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePracticeTarget — the icon the walkthrough's « select » step aims at.
 *
 * 🚨 The full-screen walkthrough blacks the app out, dock included, so the old
 * step waited for a hold on a dock icon nobody could see and nothing could be
 * found under the finger: `elementFromPoint` returned the walkthrough, never
 * the dock. The step could not tick (verifier pass, doc 106 §27.3). This
 * target sits INSIDE the walkthrough and carries `data-gesture-practice`, so
 * dockHitTest answers with its practice id: the engine runs the REAL select
 * hold to the end, and announces a practice instead of launching anything.
 *
 * Centred on purpose: the camera may be mirrored or not, and the middle of
 * the screen is the one place where that cannot matter.
 *
 * The ring reads the engine's own hold progress (gestureCursorStatus), so it
 * fills exactly as fast as the hold that will confirm.
 *
 * @module components/canvas/gesture/GesturePracticeTarget
 */
import { useEffect, useState } from 'react';
import { MousePointerClick } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { getGestureCursor, GESTURE_CURSOR_EVENT, type GestureCursor } from './gestureCursorStatus';
import { PRACTICE_TARGET_ID } from './dockHitTest';

const SIZE = 168;
const RING_R = 76;

/**
 * The practice icon with its hold ring. Pointer events stay ON: an element
 * with `pointer-events: none` is invisible to `elementFromPoint`, which is the
 * very call the engine aims with.
 */
export default function GesturePracticeTarget({ done }: { done: boolean }) {
  const { t } = useI18n();
  const [cursor, setCursor] = useState<GestureCursor>(getGestureCursor);

  useEffect(() => {
    const onCursor = (e: Event) => setCursor((e as CustomEvent<GestureCursor>).detail);
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    return () => window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
  }, []);

  const aimed = cursor.visible && cursor.hoverTargetId === PRACTICE_TARGET_ID;
  const progress = done ? 1 : aimed ? Math.min(1, Math.max(0, cursor.holdProgress)) : 0;
  const circumference = 2 * Math.PI * RING_R;

  return (
    <div
      data-gesture-practice=""
      data-testid="gesture-practice-target"
      data-aimed={aimed ? 'true' : 'false'}
      aria-label={t('gestures.tutorial.practiceTarget')}
      role="img"
      style={{
        position: 'absolute', left: '50%', top: '58%',
        width: SIZE, height: SIZE, marginLeft: -SIZE / 2, marginTop: -SIZE / 2,
        borderRadius: '50%', zIndex: 2,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
        background: aimed || done ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)',
        border: `1px solid ${aimed || done ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.18)'}`,
        transition: 'background 120ms ease, border-color 120ms ease',
        color: done ? 'hsl(140,60%,66%)' : '#fff',
      }}
    >
      <svg
        aria-hidden="true"
        width={SIZE} height={SIZE}
        style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', pointerEvents: 'none' }}
      >
        <circle
          cx={SIZE / 2} cy={SIZE / 2} r={RING_R}
          fill="none" stroke={done ? 'hsl(140,60%,62%)' : 'rgba(255,255,255,0.9)'} strokeWidth={4}
          strokeDasharray={`${circumference}`}
          strokeDashoffset={`${circumference * (1 - progress)}`}
          strokeLinecap="round"
        />
      </svg>
      <MousePointerClick size={34} aria-hidden="true" />
      <span style={{ fontSize: 12, letterSpacing: '0.04em' }}>{t('gestures.tutorial.practiceTarget')}</span>
    </div>
  );
}
