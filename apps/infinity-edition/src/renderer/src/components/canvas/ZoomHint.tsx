// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../../i18n/useI18n';
import {
  notePress, isRapidClickSurface, DISMISS_GRACE_MS, HINT_TTL_MS, ZOOM_HINT_OFF_KEY, isCutOff, type Press,
} from './zoomHintModel';

function readOff(): boolean {
  try {
    return localStorage.getItem(ZOOM_HINT_OFF_KEY) === '1';
  } catch (err) {
    console.warn('[zoom-hint] could not read the opt-out', err);
    return false;
  }
}

function writeOff(): void {
  try {
    localStorage.setItem(ZOOM_HINT_OFF_KEY, '1');
  } catch (err) {
    console.warn('[zoom-hint] could not save the opt-out', err);
  }
}

/**
 * Shows how to zoom out (Ctrl + a turning mouse wheel) when someone looks
 * stuck: a burst of clicks in one spot (outside the arcade game), or a click
 * in a window that spills past the edge of the canvas (once per window per
 * session, or it would nag on every click). A click hides it; the button, or
 * actually using Ctrl + wheel, hides it for good.
 *
 * `canvasRef`: the visible canvas, the box a window is measured against.
 */
export default function ZoomHint({ canvasRef }: { canvasRef: RefObject<HTMLElement> }) {
  const { t } = useI18n();
  const [shownAt, setShownAt] = useState<number | null>(null);
  const historyRef = useRef<Press[]>([]);
  const shownAtRef = useRef<number | null>(null);
  const toldFor = useRef(new Set<string>());
  shownAtRef.current = shownAt;

  useEffect(() => {
    const press = (x: number, y: number, target: EventTarget | null) => {
      const now = performance.now();
      const since = shownAtRef.current;
      if (since !== null) {
        // The burst that raised the hint is still landing: let it.
        if (now - since >= DISMISS_GRACE_MS) setShownAt(null);
        return;
      }
      if (isRapidClickSurface(target) || readOff()) {
        historyRef.current = [];
        return;
      }
      // A window partly out of sight: zooming out is how to see it whole.
      const shell = target instanceof Element ? target.closest<HTMLElement>('[data-widget-id]') : null;
      const id = shell?.dataset.widgetId;
      const view = canvasRef.current?.getBoundingClientRect();
      if (shell && id && view && !toldFor.current.has(id) && isCutOff(shell.getBoundingClientRect(), view)) {
        toldFor.current.add(id);
        historyRef.current = [];
        setShownAt(now);
        return;
      }
      const { history, burst } = notePress(historyRef.current, { t: now, x, y });
      historyRef.current = history;
      if (burst) setShownAt(now);
    };
    const onPress = (e: PointerEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey) return;
      press(e.clientX, e.clientY, e.target);
    };
    // A press inside a cartridge iframe never reaches this document: main
    // relays every press, and only those that landed on an iframe count here
    // (the others were already heard by onPress).
    const offFrame = window.mnemo?.canvas?.onFramePress?.(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      if (hit?.tagName === 'IFRAME') press(x, y, hit);
    });
    const learned = () => {
      if (shownAtRef.current === null) return;
      // They read it and did it: never needed again.
      writeOff();
      setShownAt(null);
    };
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) learned(); };
    // Ctrl + wheel over a cartridge arrives as the window-level zoom gesture.
    const offZoom = window.mnemo?.canvas?.onZoomGesture?.(learned);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('wheel', onWheel, { capture: true });
      offFrame?.();
      offZoom?.();
    };
  }, [canvasRef]);

  useEffect(() => {
    if (shownAt === null) return;
    const timer = window.setTimeout(() => setShownAt(null), HINT_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [shownAt]);

  if (shownAt === null) return null;

  return (
    <div
      role="status"
      data-testid="zoom-hint"
      onPointerDown={e => e.stopPropagation()}
      onClick={() => setShownAt(null)}
      style={{
        position: 'fixed',
        left: '50%',
        top: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 9600,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '14px 18px',
        borderRadius: 16,
        background: 'var(--glass-bg, var(--bg-panel))',
        backdropFilter: 'blur(14px)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-lg, 0 10px 30px rgba(0,0,0,0.35))',
        color: 'var(--text-primary)',
        cursor: 'pointer',
        maxWidth: 'calc(100vw - 32px)',
      }}
    >
      <style>{`
        @keyframes mnemo-zoom-hint-wheel { 0% { transform: translateY(-3px); opacity: 0 } 25% { opacity: 1 } 75% { opacity: 1 } 100% { transform: translateY(5px); opacity: 0 } }
        [data-zoom-hint-wheel] { animation: mnemo-zoom-hint-wheel 0.7s linear infinite; transform-box: fill-box; }
        @media (prefers-reduced-motion: reduce) { [data-zoom-hint-wheel] { animation: none } }
      `}</style>
      <kbd style={{
        padding: '6px 10px',
        borderRadius: 8,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-elevated, var(--bg-panel))',
        fontFamily: 'inherit',
        fontSize: 15,
        fontWeight: 600,
      }}>Ctrl</kbd>
      <span style={{ fontSize: 18, color: 'var(--text-muted)' }}>+</span>
      <svg width="30" height="44" viewBox="0 0 30 44" aria-hidden="true">
        <rect x="2" y="2" width="26" height="40" rx="13" fill="none" stroke="currentColor" strokeWidth="2" />
        <line x1="15" y1="2" x2="15" y2="16" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
        <g data-zoom-hint-wheel="">
          <rect x="12.5" y="8" width="5" height="8" rx="2.5" fill="var(--accent, currentColor)" />
        </g>
      </svg>
      <span style={{ fontSize: 14, lineHeight: 1.3 }}>{t('zoomHint.text')}</span>
      <button
        type="button"
        onClick={e => { e.stopPropagation(); writeOff(); setShownAt(null); }}
        style={{
          marginLeft: 6,
          padding: '4px 10px',
          borderRadius: 8,
          border: '1px solid var(--border-subtle)',
          background: 'transparent',
          color: 'var(--text-muted)',
          fontSize: 12,
          cursor: 'pointer',
        }}
      >
        {t('zoomHint.never')}
      </button>
    </div>
  );
}
