// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePad — the launch pad opened by holding three fingers up (doc 106 §29.4;
 * the V opened it until 2026-10-01, see threeFingerGesture.ts).
 *
 * Large tiles of the dock's apps, in the middle of the screen, where a hand
 * read through gesturePadStatus's comfort zone can reach every one of them.
 * Resting on a tile for `padHoldMs` (gesture settings) opens it (the engine decides, through
 * `data-gesture-pad-item`); the ring on the tile is the engine's own hold
 * progress, so it fills exactly as fast as the hold that will confirm.
 *
 * A mouse works too: a click on a tile launches it, Escape or a click on the
 * backdrop closes. The pad is for the hand, not against the mouse.
 *
 * Shows the dock's apps minus the ones ticked off in Settings › Gestures ›
 * App pad (`padHidden`), read from the same settings and push as the engine.
 *
 * Mounted lazily by App and renders nothing until the pad opens.
 *
 * @module components/canvas/gesture/GesturePad
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { loadDockConfig, DOCK_CHANGED_EVENT, type DockConfig } from '../../../lib/dockConfig';
import { renderItemIcon, useIconPack } from '../../../theme/iconPacks';
import { requestCanvasLaunch } from '../canvasPan';
import { getGestureCursor, GESTURE_CURSOR_EVENT, type GestureCursor } from './gestureCursorStatus';
import {
  GESTURE_PAD_EVENT, PAD_CLOSE_ID, PAD_GAP, isGesturePadOpen, setGesturePadOpen, padItems, padGrid,
} from './gesturePadStatus';

/** Above the canvas and every window, under the full-screen walkthrough. */
const PAD_Z = 14000;

/**
 * The pad, while open: its tiles, a dot where the hand points, and a ring on
 * the tile being held.
 */
export default function GesturePad() {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const [open, setOpen] = useState<boolean>(isGesturePadOpen);
  const [config, setConfig] = useState<DockConfig>(loadDockConfig);
  const [cursor, setCursor] = useState<GestureCursor>(getGestureCursor);
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  /** Dock ids the human took off the pad. Empty until read = every app. */
  const [hidden, setHidden] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    window.mnemo.gesture.get()
      .then(res => { if (alive && res?.success && res.data) setHidden(res.data.padHidden ?? []); })
      .catch(err => console.error('[GESTURE PAD] could not read which apps to show:', err));
    const unsubscribe = window.mnemo.gesture.onSettingsChanged(next => { if (alive) setHidden(next.padHidden ?? []); });
    return () => { alive = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    const onPad = (e: Event) => setOpen((e as CustomEvent<boolean>).detail);
    window.addEventListener(GESTURE_PAD_EVENT, onPad);
    return () => window.removeEventListener(GESTURE_PAD_EVENT, onPad);
  }, []);

  // Read-only: useDockConfig would WRITE the dock back on mount.
  useEffect(() => {
    const onDock = () => setConfig(loadDockConfig());
    window.addEventListener(DOCK_CHANGED_EVENT, onDock);
    return () => window.removeEventListener(DOCK_CHANGED_EVENT, onDock);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onCursor = (e: Event) => setCursor((e as CustomEvent<GestureCursor>).detail);
    // Captured and stopped: Escape closes the pad and nothing else (not a
    // fullscreen window behind it, not a dialog that happens to listen too).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      setGesturePadOpen(false);
    };
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener(GESTURE_CURSOR_EVENT, onCursor);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener(GESTURE_CURSOR_EVENT, onCursor);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  // The close tile is drawn apart from these (below), so no `padHidden`
  // entry, hand-edited or not, can take away the pad's own way out.
  const items = useMemo(() => padItems(config).filter(it => !hidden.includes(it.id)), [config, hidden]);
  if (!open) return null;

  // Every tile on screen: one cut by the window edge cannot be reached by
  // the hand (+1 for the close tile).
  const { cols, tile: TILE } = padGrid(items.length + 1, viewport.w, viewport.h);
  const RING_R = TILE / 2 - 8;
  const circumference = 2 * Math.PI * RING_R;
  const iconSize = Math.round(TILE * 0.23);
  const launch = (id: string) => {
    setGesturePadOpen(false);
    if (id !== PAD_CLOSE_ID) requestCanvasLaunch(id);
  };

  const tile = (id: string, icon: React.ReactNode, label: string) => {
    const held = cursor.visible && cursor.hoverTargetId === id;
    const progress = held ? Math.min(1, Math.max(0, cursor.holdProgress)) : 0;
    return (
      <button
        key={id}
        type="button"
        data-gesture-pad-item={id}
        onClick={e => { e.stopPropagation(); launch(id); }}
        style={{
          position: 'relative', width: TILE, height: TILE, borderRadius: 18,
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10,
          background: held ? 'var(--bg-hover, var(--bg-menu))' : 'var(--bg-menu)',
          border: `1px solid ${held ? 'var(--border-subtle)' : 'var(--border-subtle)'}`,
          color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'inherit',
          transition: 'background 120ms ease, border-color 120ms ease',
        }}
      >
        <svg
          aria-hidden="true" width={TILE} height={TILE}
          style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', pointerEvents: 'none' }}
        >
          <circle
            cx={TILE / 2} cy={TILE / 2} r={RING_R} fill="none"
            stroke="var(--text-primary)" strokeWidth={3}
            strokeDasharray={`${circumference}`} strokeDashoffset={`${circumference * (1 - progress)}`}
            strokeLinecap="round"
          />
        </svg>
        <span style={{ fontSize: iconSize, lineHeight: 1, display: 'flex' }}>{icon}</span>
        <span style={{ fontSize: 12, maxWidth: TILE - 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </span>
      </button>
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('gestures.pad.title')}
      data-testid="gesture-pad"
      onClick={() => setGesturePadOpen(false)}
      style={{
        position: 'fixed', inset: 0, zIndex: PAD_Z,
        background: 'var(--overlay-scrim, rgba(0,0,0,0.55))',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 18,
        fontFamily: 'var(--font-family)',
      }}
    >
      <div style={{ textAlign: 'center', color: 'var(--text-primary)' }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{t('gestures.pad.title')}</div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>{t('gestures.pad.hint')}</div>
      </div>
      <div
        data-testid="gesture-pad-grid"
        style={{
          display: 'grid', gridTemplateColumns: `repeat(${cols}, ${TILE}px)`, gap: PAD_GAP,
          maxHeight: 'calc(100vh - 120px)', overflowY: 'auto',
        }}
      >
        {items.map(item => tile(item.id, renderItemIcon(item, pack, iconSize), item.label))}
        {tile(PAD_CLOSE_ID, <X size={iconSize} />, t('gestures.pad.close'))}
      </div>
      {/* Where the hand points, through the comfort zone: the engine's own
          cursor sits under this layer, so the pad draws its own. */}
      {cursor.visible && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed', left: cursor.screenX - 9, top: cursor.screenY - 9, width: 18, height: 18,
            borderRadius: '50%', pointerEvents: 'none',
            background: 'var(--text-primary)', opacity: 0.85,
            boxShadow: '0 0 0 3px var(--bg-menu)',
          }}
        />
      )}
    </div>,
    document.body,
  );
}
