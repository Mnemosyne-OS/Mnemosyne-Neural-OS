// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FloatingPanel — a panel taken out of the palette to work in, over the board.
 *
 * Moved by its title bar, sized by its corner, both with pointer capture on the
 * element that was pressed, so a fast drag never loses the panel and nothing
 * listens on the window after the gesture (rule 10). The box is clamped to the
 * room on every move, so a panel can never be left with its title bar out of
 * reach (`floatBox`).
 *
 * @module studio/FloatingPanel
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PanelRightClose, GripHorizontal } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { clampBox, type FloatBox } from './floatBox';

export interface FloatingPanelProps {
  title: string;
  box: FloatBox;
  /** The room the panel lives in: it is clamped to this element's size. */
  room: () => { w: number; h: number };
  /** The box after a move or a resize ends: the caller keeps it. */
  onBox: (box: FloatBox) => void;
  /** Back into the palette. */
  onDock: () => void;
  children: ReactNode;
}

type Gesture = { kind: 'move' | 'size'; x0: number; y0: number; start: FloatBox } | null;

export default function FloatingPanel({ title, box, room, onBox, onDock, children }: FloatingPanelProps) {
  const { t } = useI18n();
  /** The box while a gesture runs; the caller's box otherwise. */
  const [live, setLive] = useState<FloatBox | null>(null);
  const gesture = useRef<Gesture>(null);
  const shown = live ?? box;

  /**
   * 🚨 Clamped at rest too, not only during a gesture. A box saved at the
   * bottom-right of a large studio comes back OUTSIDE a smaller one after a
   * reload, title bar out of reach (verification of doc 92 §17.1). So the box
   * is brought back on mount, whenever it changes, and when the window resizes.
   */
  const roomRef = useRef(room);
  roomRef.current = room;
  const onBoxRef = useRef(onBox);
  onBoxRef.current = onBox;
  useEffect(() => {
    const fit = (): void => {
      const r = roomRef.current();
      const clamped = clampBox(box, r.w, r.h);
      if (clamped.x !== box.x || clamped.y !== box.y || clamped.w !== box.w || clamped.h !== box.h) {
        onBoxRef.current(clamped);
      }
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [box]);

  const down = (kind: 'move' | 'size') => (e: React.PointerEvent<HTMLElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Optional: an environment without pointer capture still gets the gesture,
    // it just loses it past the element's edge.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    gesture.current = { kind, x0: e.clientX, y0: e.clientY, start: shown };
  };

  const move = (e: React.PointerEvent<HTMLElement>): void => {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    const next = g.kind === 'move'
      ? { ...g.start, x: g.start.x + dx, y: g.start.y + dy }
      : { ...g.start, w: g.start.w + dx, h: g.start.h + dy };
    const r = room();
    setLive(clampBox(next, r.w, r.h));
  };

  const up = (e: React.PointerEvent<HTMLElement>): void => {
    if (!gesture.current) return;
    gesture.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (live) onBox(live);
    setLive(null);
  };

  return (
    <div
      data-testid="floating-panel"
      role="dialog"
      aria-label={title}
      style={{
        position: 'absolute', left: shown.x, top: shown.y, width: shown.w, height: shown.h, zIndex: 45,
        display: 'flex', flexDirection: 'column', boxSizing: 'border-box',
        background: 'var(--bg-panel)', border: '1px solid var(--accent-violet, #7c4dff)', borderRadius: 10,
        boxShadow: '0 10px 30px rgba(0,0,0,0.35)', overflow: 'hidden',
      }}
    >
      <div
        data-testid="floating-panel-bar"
        onPointerDown={down('move')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', cursor: 'grab', flexShrink: 0,
          borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
          touchAction: 'none', userSelect: 'none',
        }}
      >
        <GripHorizontal size={13} style={{ color: 'var(--text-muted)' }} />
        <span style={{
          flex: 1, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-secondary)',
        }}>
          {title}
        </span>
        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onClick={onDock}
          title={t('imageStudio.layersDock')}
          aria-label={t('imageStudio.layersDock')}
          style={{
            display: 'flex', padding: 2, borderRadius: 5, cursor: 'pointer',
            background: 'transparent', border: 'none', color: 'var(--text-secondary)',
          }}
        >
          <PanelRightClose size={14} />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 8 }}>{children}</div>
      <div
        data-testid="floating-panel-corner"
        onPointerDown={down('size')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-hidden="true"
        style={{
          position: 'absolute', right: 0, bottom: 0, width: 14, height: 14, cursor: 'nwse-resize',
          touchAction: 'none',
          background: 'linear-gradient(135deg, transparent 50%, var(--accent-violet, #7c4dff) 50%)',
          borderBottomRightRadius: 10,
        }}
      />
    </div>
  );
}
