// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TourHost — where an interactive tour runs (doc 247 §4).
 *
 * Mounted once by the canvas, it draws nothing until `TOUR_START_EVENT` names a
 * shipped tour, then loads the overlay on demand. A second start replaces the
 * running tour (the end card's « next tour » button is exactly that).
 *
 * 🚨 Fail open (doc 247 §3): a crashed overlay leaves no veil behind, only a
 * small card that closes, and the rail's hold is released on the way out.
 *
 * @module components/tours/TourHost
 */
import { Suspense, useEffect, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { glassBtn } from '../ui/planDialogStyles';
import { TOUR_START_EVENT, sendRailCommand, type TourStartDetail } from '../../lib/tours/tourEvents';
import { TOURS } from '../../lib/tours/menuTours';

const TourOverlay = lazyWithRetry(() => import('./TourOverlay'), { name: 'TourOverlay' });

/**
 * Mounted once by the canvas, it runs the tour a start event names and loads the overlay on demand.
 * A crashed overlay leaves a small card that closes, never a veil.
 */
export default function TourHost() {
  const { t } = useI18n();
  const [tourId, setTourId] = useState<string | null>(null);
  /** Re-keys the run so a restart of the same tour begins at step 1, and clears a crash. */
  const [runKey, setRunKey] = useState(0);

  useEffect(() => {
    const onStart = (e: Event) => {
      const id = (e as CustomEvent<TourStartDetail>).detail?.tourId;
      if (typeof id !== 'string' || !TOURS[id]) {
        console.warn('[tour] unknown tour asked for:', id);
        return;
      }
      setTourId(id);
      setRunKey(k => k + 1);
    };
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, []);

  const tour = tourId ? TOURS[tourId] : undefined;
  if (!tour) return null;

  const close = () => {
    setTourId(null);
    // The overlay releases the rail itself; this covers an overlay that crashed
    // before its own effect ran.
    sendRailCommand({ type: 'close-menu' });
    sendRailCommand({ type: 'hold', on: false });
  };

  const stop = (e: SyntheticEvent) => { e.stopPropagation(); };
  return (
    // Keyed by the run, not only the overlay: after a crash, a new start from
    // the palette must replace the crash card with a fresh tour.
    <ErrorBoundary
      key={runKey}
      fallbackLabel={t(tour.titleKey)}
      surface="canvas:tour"
      // In <body> and isolated like the overlay itself (doc 247 §3): under the
      // canvas a fixed card could land under the rail, and its Close press
      // would reach the canvas's own handlers.
      wrapFallback={(fallback) => createPortal(
        <div
          data-testid="tour-crashed"
          data-tour-ui=""
          onPointerDown={stop}
          onMouseDown={stop}
          onClick={stop}
          onContextMenu={stop}
          onWheel={stop}
          style={{
            position: 'fixed', right: 16, bottom: 16, width: 'min(360px, calc(100vw - 32px))',
            zIndex: 2147483002, display: 'flex', flexDirection: 'column', gap: 8,
          }}
        >
          {fallback}
          <button type="button" data-testid="tour-crashed-close" onClick={close} style={{ ...glassBtn, alignSelf: 'flex-end' }}>{t('tour.close')}</button>
        </div>,
        document.body,
      )}
    >
      <Suspense fallback={null}>
        <TourOverlay
          tour={tour}
          onExit={close}
          onStartTour={(id) => { setTourId(id); setRunKey(k => k + 1); }}
        />
      </Suspense>
    </ErrorBoundary>
  );
}
