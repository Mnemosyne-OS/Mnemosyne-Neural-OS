// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureQuickButton — the big on/off button on the canvas.
 *
 * Asked by Tony on 2026-10-01: turning gestures on meant a trip to Settings ›
 * Gestures every time. The button is shown only when the human ticked
 * "Quick button on the canvas" there (`quickButton`, off by default).
 *
 * 🚨 It grants nothing of its own. A press writes `enabled` through the same
 * `gesture:set` as the Settings selector, so the camera permission keeps ONE
 * source, and what the button draws afterwards is what main answered (the
 * state in force), never what was pressed.
 *
 * It can be dragged anywhere on screen (asked the same day: on the right edge
 * it could sit on the rail). A press that travels less than a few pixels is
 * still a click; a drag never toggles. The spot is kept per viewer.
 *
 * Mounted next to GestureHud (App.tsx, primary window only), and visible
 * whether the engine runs or not — it is the way back IN, so it cannot depend
 * on the engine being up.
 *
 * @module components/canvas/gesture/GestureQuickButton
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadline } from '../../../../../shared/lib/withDeadline';
import {
  getGestureEngineStatus,
  GESTURE_ENGINE_STATUS_EVENT,
  type GestureEngineStatus,
} from './gestureEngineStatus';
import {
  QUICK_BUTTON_SIZE,
  clampQuickButtonPos,
  defaultQuickButtonPos,
  isDrag,
  loadQuickButtonPos,
  saveQuickButtonPos,
  type QuickButtonPos,
} from './gestureQuickButtonPosition';
import { useNavSide } from '../../../theme/useNavSide';
import { railInset } from './gestureOverlayPlacement';
import PhysicsPlayButton from '../physics/PhysicsPlayButton';

/** A press in progress on the button. */
interface Press {
  pointerId: number;
  startX: number;
  startY: number;
  origin: QuickButtonPos;
  moved: boolean;
}

/** Rule 9: a save that never answers must not hold the button forever. */
const SAVE_MS = 15_000;
/** How long the "not saved" line stays under the button. */
const ERROR_MS = 4_000;

/**
 * Renders the button while `quickButton` is on; nothing before the settings
 * are read, nothing when the option is off.
 */
export default function GestureQuickButton() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<GestureSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<GestureEngineStatus>(getGestureEngineStatus);
  const aliveRef = useRef(true);
  const errTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { side: navSide } = useNavSide();
  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  /** Where the human last dropped it, or null = the default spot. */
  const [stored, setStored] = useState<QuickButtonPos | null>(loadQuickButtonPos);
  /** Where it is while being dragged. */
  const [dragPos, setDragPos] = useState<QuickButtonPos | null>(null);
  const pressRef = useRef<Press | null>(null);
  /** The click that ends a drag must not toggle the camera. */
  const swallowClickRef = useRef(false);

  // Rule 10: the resize listener goes with the component.
  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    window.mnemo.gesture.get()
      .then(res => { if (aliveRef.current && res?.success && res.data) setSettings(res.data); })
      .catch(err => console.error('[GESTURE QUICK] could not read settings:', err));
    const unsubscribe = window.mnemo.gesture.onSettingsChanged(next => {
      if (aliveRef.current) setSettings(next);
    });
    const onStatus = (e: Event) => setStatus((e as CustomEvent<GestureEngineStatus>).detail);
    window.addEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
    return () => {
      aliveRef.current = false;
      unsubscribe();
      window.removeEventListener(GESTURE_ENGINE_STATUS_EVENT, onStatus);
      if (errTimer.current) clearTimeout(errTimer.current);
    };
  }, []);

  const showFailure = useCallback(() => {
    setFailed(true);
    if (errTimer.current) clearTimeout(errTimer.current);
    errTimer.current = setTimeout(() => setFailed(false), ERROR_MS);
  }, []);

  const toggle = useCallback(async () => {
    if (!settings || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await withDeadline('gesture quick toggle', SAVE_MS,
        window.mnemo.gesture.set({ ...settings, enabled: !settings.enabled }));
      if (!aliveRef.current) return;
      // 🎭 main answers with the state in force even on a refusal.
      if (res?.data) setSettings(res.data);
      if (!res?.success) {
        console.error('[GESTURE QUICK] gesture:set refused:', res?.error);
        showFailure();
      }
    } catch (err) {
      console.error('[GESTURE QUICK] could not toggle gestures:', err);
      if (aliveRef.current) showFailure();
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [settings, busy, showFailure]);

  const pos = clampQuickButtonPos(dragPos ?? stored ?? defaultQuickButtonPos(view.w, view.h, railInset(navSide, 'right')), view.w, view.h);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || busy) return;
    // The plane underneath must not start a pan from this press.
    e.stopPropagation();
    // A drag whose ending click never came (the button went busy, the
    // pointer was cancelled) must not swallow the click of this new press.
    swallowClickRef.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pressRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, origin: pos, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    const dx = e.clientX - press.startX;
    const dy = e.clientY - press.startY;
    if (!press.moved && !isDrag(dx, dy)) return;
    press.moved = true;
    setDragPos(clampQuickButtonPos({ x: press.origin.x + dx, y: press.origin.y + dy }, view.w, view.h));
  };

  const endPress = (e: React.PointerEvent<HTMLButtonElement>, commit: boolean) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    pressRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!press.moved) return;
    swallowClickRef.current = commit;
    if (commit && dragPos) {
      setStored(dragPos);
      saveQuickButtonPos(dragPos);
    }
    setDragPos(null);
  };

  const onClick = () => {
    if (swallowClickRef.current) {
      swallowClickRef.current = false;
      return;
    }
    void toggle();
  };

  if (!settings?.quickButton) return null;

  const on = settings.enabled;
  const broken = on && (status.kind === 'camera-error' || status.kind === 'load-error');
  const label = t(on ? 'gestures.quick.turnOff' : 'gestures.quick.turnOn');
  const onRightHalf = pos.x + QUICK_BUTTON_SIZE / 2 > view.w / 2;

  return (
    <div
      data-testid="gesture-quick-anchor"
      style={{
        position: 'fixed', top: pos.y,
        // Anchored on the side nearer the middle of the screen, so the line
        // under the button grows inward and never off the window.
        ...(onRightHalf
          ? { right: view.w - pos.x - QUICK_BUTTON_SIZE, alignItems: 'flex-end' as const }
          : { left: pos.x, alignItems: 'flex-start' as const }),
        zIndex: 10999, display: 'flex', flexDirection: 'column', gap: 6,
      }}
    >
      {/* The physics play button sits beside the hand, on the side facing the
          middle of the screen (EXPERIMENTAL, shown only with the physics layer). */}
      <div style={{ display: 'flex', flexDirection: onRightHalf ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 8 }}>
      <button
        type="button"
        data-testid="gesture-quick-button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={e => endPress(e, true)}
        onPointerCancel={e => endPress(e, false)}
        style={{
          width: QUICK_BUTTON_SIZE, height: QUICK_BUTTON_SIZE, borderRadius: '50%',
          touchAction: 'none', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: busy ? 'wait' : dragPos ? 'grabbing' : 'grab',
          background: on
            ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, var(--bg-menu))'
            : 'var(--bg-menu)',
          border: `1px solid ${broken
            ? 'var(--accent-danger-border, var(--accent-danger))'
            : on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)' : 'var(--border-subtle)'}`,
          boxShadow: on
            ? 'var(--shadow-widget), 0 0 18px color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)'
            : 'var(--shadow-widget)',
          color: on ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
          transition: 'background 150ms, box-shadow 150ms, color 150ms',
          userSelect: 'none',
        }}
      >
        {busy ? <Loader2 size={28} style={{ animation: 'mnemo-spin 0.9s linear infinite' }} /> : <Hand size={30} />}
      </button>
      <PhysicsPlayButton size={Math.round(QUICK_BUTTON_SIZE * 0.8)} />
      </div>
      {failed && (
        <span
          data-testid="gesture-quick-failed"
          style={{
            fontSize: 11, padding: '4px 8px', borderRadius: 8, maxWidth: 200, textAlign: onRightHalf ? 'right' : 'left',
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            color: 'var(--accent-danger-text, var(--accent-danger))',
          }}
        >
          {t('gestures.quick.failed')}
        </span>
      )}
    </div>
  );
}
