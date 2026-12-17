// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useRef } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { TYPE_TINT } from './vaultTileUtils';

interface WeightSliderProps {
  vaultId:   string;
  vaultType: string;
  weight:    number;   // 0–100
  memBytes?: number;   // estimated bytes in RAM (from core engine)
  /** Track width in px (default 80 — compact row usage) */
  trackWidth?: number;
  onChange:  (id: string, value: number) => void;
}

export default function WeightSlider({
  vaultId,
  vaultType,
  weight,
  memBytes,
  trackWidth = 80,
  onChange,
}: WeightSliderProps) {
  // 🚨 This component shipped a hardcoded FRENCH tooltip ("Double-clic :
  // activer / désactiver") and an English "off", so every install read one of
  // the two in a language it had not chosen (rules 1 and 2).
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const muted    = weight === 0;
  const accent   = muted ? 'rgba(142,142,147,0.3)' : (TYPE_TINT[vaultType] ?? TYPE_TINT.CUSTOM);

  const getValueFromPointer = (e: PointerEvent | React.PointerEvent): number => {
    if (!trackRef.current) return weight;
    const rect = trackRef.current.getBoundingClientRect();
    const raw  = (e.clientX - rect.left) / rect.width;
    const snapped = Math.round(Math.max(0, Math.min(1, raw)) * 20) * 5; // step 5
    return snapped;
  };

  const onTrackPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    onChange(vaultId, getValueFromPointer(e));
  };
  const onTrackPointerMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    e.stopPropagation();
    onChange(vaultId, getValueFromPointer(e));
  };
  const onTrackPointerUp = (e: React.PointerEvent) => {
    dragging.current = false;
    e.stopPropagation();
  };

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}
    >
      {/* Track container — hitbox 18px, thumb 14px */}
      <div
        ref={trackRef}
        onPointerDown={onTrackPointerDown}
        onPointerMove={onTrackPointerMove}
        onPointerUp={onTrackPointerUp}
        style={{
          position: 'relative', width: `${trackWidth}px`, height: '18px',
          display: 'flex', alignItems: 'center', cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        {/* Track bg */}
        <div style={{
          position: 'absolute', left: 0, right: 0,
          height: '2px', borderRadius: '1px',
          background: 'var(--border-subtle)',
        }}>
          {/* Fill */}
          <div style={{
            height: '100%', width: `${weight}%`,
            background: accent,
            borderRadius: '1px',
            transition: dragging.current ? 'none' : 'width 120ms ease, background 300ms ease',
          }} />
        </div>

        {/* Thumb — 14px, white, iOS shadow */}
        <div style={{
          position: 'absolute',
          left: `calc(${weight}% - 7px)`,
          width: '14px', height: '14px', borderRadius: '50%',
          background: 'var(--bg-panel, #fff)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.28), 0 0 0 0.5px rgba(0,0,0,0.08)',
          transition: dragging.current ? 'none' : 'left 120ms ease',
          flexShrink: 0,
          pointerEvents: 'none',
        }} />
      </div>

      {/* Value label + optional MB */}
      <span
        onDoubleClick={e => { e.stopPropagation(); onChange(vaultId, muted ? 100 : 0); }}
        title={t('widget.weightToggle')}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
          fontSize: '10px',
          fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif',
          fontVariantNumeric: 'tabular-nums',
          color: muted ? 'var(--text-muted)' : 'var(--text-secondary)',
          width: '32px', textAlign: 'right', flexShrink: 0,
          cursor: 'default', transition: 'color 200ms',
          gap: '1px',
        }}
      >
        <span>{muted ? t('widget.weightOff') : `${weight}%`}</span>
        {!muted && memBytes !== undefined && (
          <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1 }}>
            {memBytes === 0
              ? '—'
              : memBytes >= 1024 * 1024 * 1024
                ? `${(memBytes / 1024 ** 3).toFixed(1)}G`
                : memBytes >= 1024 * 1024
                  ? `${Math.round(memBytes / 1024 / 1024)}M`
                  : `${Math.round(memBytes / 1024)}K`}
          </span>
        )}
      </span>
    </div>
  );
}
