// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasViewControls — the zoom/recenter bar in the bottom-right corner.
 *
 * It exists as its own component for a performance reason, not a tidiness one.
 *
 * 🚨 The zoom percentage is the ONLY thing on screen that has to change on every
 * wheel tick. While it was read from `SpatialCanvas` state, `commitView` wrote
 * `setZoomPct` + `setIsPanned` on each one, so a single scroll re-rendered the
 * canvas controller, and through it `CanvasWidgets` and **every open window** —
 * the Neural Map's three.js scene, the studio board, the gallery. Pan and zoom
 * themselves were already free (motion values write CSS variables and never
 * touch React); this readout was paying for all of them.
 *
 * So the subscription moves down here, where a change re-renders four buttons
 * and nothing else. The pattern is the one the canvas already uses for
 * `--mnemo-pan-x` / `--mnemo-zoom`: read the motion value, keep the React tree
 * out of the loop.
 *
 * 🪤 The state is real React state fed by `.on('change')`, NOT a motion value
 * rendered into the markup — jsdom does not render motion values, so a test on
 * the displayed percentage would compare '' to ''.
 *
 * @module components/canvas/CanvasViewControls
 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { MotionValue } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';

export interface CanvasViewControlsProps {
  /** Live zoom factor — 1 = 100%. */
  zoom: MotionValue<number>;
  /** Live pan, in screen pixels. Non-zero on either axis reveals "recenter". */
  panX: MotionValue<number>;
  panY: MotionValue<number>;
  /** Whether the view history has somewhere to go back to. */
  canGoBack: boolean;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onZoomIn: () => void;
  onFitAll: () => void;
  onRecenter: () => void;
  onViewBack: () => void;
}

/** The view has left the origin when it is panned OR zoomed away from 1. */
function offOrigin(x: number, y: number, z: number): boolean {
  return x !== 0 || y !== 0 || z !== 1;
}

export default function CanvasViewControls({
  zoom, panX, panY, canGoBack,
  onZoomOut, onZoomReset, onZoomIn, onFitAll, onRecenter, onViewBack,
}: CanvasViewControlsProps) {
  const { t } = useI18n();

  // Seeded from the live values rather than from constants: the bar can mount
  // after a restored layout has already moved the view (a canvas reopened at
  // 140% must not render "100%" until the next wheel tick).
  const [zoomPct, setZoomPct] = useState(() => Math.round(zoom.get() * 100));
  const [isPanned, setIsPanned] = useState(() => offOrigin(panX.get(), panY.get(), zoom.get()));

  useEffect(() => {
    const sync = () => {
      const z = zoom.get();
      setZoomPct(Math.round(z * 100));
      setIsPanned(offOrigin(panX.get(), panY.get(), z));
    };
    sync();
    const unsubs = [zoom.on('change', sync), panX.on('change', sync), panY.on('change', sync)];
    return () => { for (const off of unsubs) off(); };
  }, [zoom, panX, panY]);

  const buttons: Array<{ key: string; label: string; glyph: string; run: () => void }> = [
    { key: '-', label: t('appearance.canvasZoomOut'), glyph: '−', run: onZoomOut },
    { key: '%', label: t('appearance.canvasZoomReset'), glyph: `${zoomPct}%`, run: onZoomReset },
    { key: '+', label: t('appearance.canvasZoomIn'), glyph: '+', run: onZoomIn },
    // The overview button is where the double-click gesture is announced: it is
    // the same destination, reached the other way. A gesture nobody is told
    // about only half exists.
    {
      key: 'f',
      label: `${t('appearance.canvasFitAll')} — ${t('appearance.canvasDoubleClick')}`,
      glyph: '⊡',
      run: onFitAll,
    },
    ...(isPanned ? [{ key: 'o', label: t('appearance.canvasRecenter'), glyph: '⌖', run: onRecenter }] : []),
    // Only once there is somewhere to go back TO: a permanently disabled
    // control is furniture.
    ...(canGoBack ? [{ key: 'b', label: t('appearance.canvasViewBack'), glyph: '↩', run: onViewBack }] : []),
  ];

  const wrap: CSSProperties = {
    position: 'absolute', right: 16, bottom: 16, zIndex: 9500,
    display: 'flex', alignItems: 'center', gap: 6,
  };

  return (
    <div style={wrap} data-testid="canvas-view-controls">
      {buttons.map(b => (
        <button
          key={b.key}
          onClick={b.run}
          title={b.label}
          aria-label={b.label}
          style={{
            minWidth: 34, height: 34, borderRadius: 10, padding: '0 8px',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', cursor: 'pointer',
            fontSize: b.key === '%' ? 11 : 16,
            fontVariantNumeric: 'tabular-nums',
            boxShadow: 'var(--shadow-widget)',
          }}
        >
          {b.glyph}
        </button>
      ))}
    </div>
  );
}
