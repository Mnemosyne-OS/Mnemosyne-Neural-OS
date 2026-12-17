// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneAdjust — light, contrast and colour, as five sliders.
 *
 * A palette module, so it shows what the SELECTED plane is set to and does
 * nothing at all when nothing is selected — a row of sliders that adjust
 * nothing is a control lying about what it is attached to.
 *
 * Same promise as the rotation, and it is written on the panel: these change
 * how the plane LOOKS, not what the file IS.
 */
import { RotateCcw, Stamp } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { ADJUSTMENTS, clampAdjust, isAdjusted, type AdjustKey, type PlaneAdjust as Adjust } from './planeFilters';

export interface PlaneAdjustProps {
  /** Null when nothing is picked on the board. */
  adjust: Adjust | null;
  onChange: (key: AdjustKey, value: number) => void;
  onReset: () => void;
  /**
   * Writes a NEW picture with these adjustments in its pixels.
   *
   * The same act the Details panel offers next to the rotation — sliders and
   * turns are one arrangement, and whichever panel you moved it in is the panel
   * where you look for the way out. Absent without a handler.
   */
  onBake?: () => void;
  baking?: boolean;
}

export default function PlaneAdjust({
  adjust, onChange, onReset, onBake, baking = false,
}: PlaneAdjustProps) {
  const { t } = useI18n();

  if (!adjust) {
    return <div style={emptyStyle}>{t('imageStudio.pickAPlane')}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="plane-adjust">
      {ADJUSTMENTS.map(spec => {
        const value = adjust[spec.key] ?? spec.neutral;
        return (
          <label key={spec.key} style={rowStyle}>
            <span style={labelStyle}>
              {t(spec.labelKey)}
              <span style={{ color: 'var(--text-muted)' }}>
                {value === spec.neutral ? '' : ` ${value}${spec.unit === 'deg' ? '°' : '%'}`}
              </span>
            </span>
            <input
              type="range"
              min={spec.min}
              max={spec.max}
              value={value}
              aria-label={t(spec.labelKey)}
              onChange={e => onChange(spec.key, clampAdjust(spec.key, Number(e.target.value)))}
              // Double-click a slider to put it back where it started: the
              // fastest way out of an experiment that went wrong.
              onDoubleClick={() => onChange(spec.key, spec.neutral)}
              style={{ width: '100%' }}
            />
          </label>
        );
      })}

      {isAdjusted(adjust) && (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <button onClick={onReset} style={resetStyle}>
            <RotateCcw size={12} /> {t('imageStudio.adjReset')}
          </button>
          {onBake && (
            <button
              onClick={onBake}
              disabled={baking}
              title={t('imageStudio.bakeHint')}
              style={{ ...resetStyle, opacity: baking ? 0.5 : 1 }}
            >
              <Stamp size={12} /> {t('imageStudio.bakeToFile')}
            </button>
          )}
        </div>
      )}

      <span style={noteStyle}>{t('imageStudio.transformIsLayout')}</span>
    </div>
  );
}

const rowStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 1,
};

const labelStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-secondary)',
};

const emptyStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-muted)', padding: '4px 0',
};

const resetStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, alignSelf: 'flex-start',
  padding: '4px 8px', borderRadius: 7, fontSize: 10.5, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const noteStyle: React.CSSProperties = {
  fontSize: 9.5, color: 'var(--text-muted)', lineHeight: 1.4,
};
