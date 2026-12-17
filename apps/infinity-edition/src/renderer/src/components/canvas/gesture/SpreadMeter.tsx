// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpreadMeter — how far apart the fingers are, live, on the tutorial's
 * « Full screen » step (field report 2026-10-01: « le plein écran marche
 * pas »). One bar: the three fingertip gaps added up, or « fingers not out »
 * when the spread cannot be read at all. The gesture fires when the bar
 * jumps from short to long, fast.
 *
 * @module components/canvas/gesture/SpreadMeter
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { GESTURE_DEBUG_FRAME_EVENT, type GestureDebugFrame } from './gestureDebugStatus';
import { fingerGaps, SPREAD_TOGETHER_HINT, SPREAD_MIN_WIDE, SPREAD_RATIO, SPREAD_WINDOW_MS, SPREAD_UNREAD_GRACE_MS } from './spreadGesture';

/** The bar's right end, in palms. */
const SCALE_MAX = 2;

/** The live finger-spread bar. */
export default function SpreadMeter() {
  const { t } = useI18n();
  const [gaps, setGaps] = useState<number | null>(null);
  /** The smallest gap of the last moment, the one a spread is measured from. */
  const [low, setLow] = useState<number | null>(null);

  useEffect(() => {
    let recent: Array<{ t: number; g: number }> = [];
    const onFrame = (e: Event) => {
      const frame = (e as CustomEvent<GestureDebugFrame>).detail;
      let best: (typeof frame.hands)[number] | null = null;
      for (const h of frame.hands) if (!best || h.confidence > best.confidence) best = h;
      const g = fingerGaps(best?.shape);
      setGaps(g);
      if (g !== null) {
        const last = recent[recent.length - 1];
        if (last && frame.t - last.t > SPREAD_UNREAD_GRACE_MS) recent = [];
        recent = [...recent.filter(r => frame.t - r.t <= SPREAD_WINDOW_MS), { t: frame.t, g }];
      }
      setLow(recent.length > 0 ? Math.min(...recent.map(r => r.g)) : null);
    };
    window.addEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
    return () => window.removeEventListener(GESTURE_DEBUG_FRAME_EVENT, onFrame);
  }, []);

  const state = gaps === null ? 'notOut' : gaps <= SPREAD_TOGETHER_HINT ? 'together' : gaps >= SPREAD_MIN_WIDE ? 'apart' : 'between';
  const colour = state === 'together' ? 'hsl(45, 90%, 62%)' : state === 'apart' ? 'hsl(140, 70%, 60%)' : 'rgba(255,255,255,0.5)';

  return (
    <div data-testid="gesture-spread-meter" style={{ marginTop: 22, width: 'min(420px, 90%)', pointerEvents: 'none' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'rgba(255,255,255,0.65)', marginBottom: 6 }}>
        <span>{t('gestures.tutorial.spreadMeter.label')}</span>
        <span data-testid="gesture-spread-meter-state" style={{ color: colour, fontWeight: 600 }}>
          {t(`gestures.tutorial.spreadMeter.${state}`)}
        </span>
      </div>
      {/* The numbers the gesture reads: now, and the smallest of the last
          moment. It fires when « now » reaches « needed ». */}
      <div data-testid="gesture-spread-meter-value" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'rgba(255,255,255,0.45)', marginBottom: 6, fontVariantNumeric: 'tabular-nums' }}>
        <span>{gaps === null ? '—' : gaps.toFixed(2)}</span>
        <span>{low === null ? '—' : `${t('gestures.tutorial.spreadMeter.together')} ${low.toFixed(2)} · ${t('gestures.tutorial.spreadMeter.needed')} ${Math.max(SPREAD_MIN_WIDE, low * SPREAD_RATIO).toFixed(2)}`}</span>
      </div>
      <div style={{ position: 'relative', height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.08)' }}>
        {gaps !== null && (
          <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, (gaps / SCALE_MAX) * 100)}%`, borderRadius: 5, background: colour }} />
        )}
      </div>
    </div>
  );
}
