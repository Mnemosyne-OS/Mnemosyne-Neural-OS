// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePadCard — what the three-finger app pad shows, and how long a hand
 * rests on a tile before it opens.
 *
 * Field report 2026-10-01: choose which apps the pad offers, and slow the
 * tile down, it opened far too fast.
 *
 * ⚖️ The list stores the apps taken OFF the pad (`padHidden`), never the ones
 * kept: an app added to the dock later shows up on the pad without a trip
 * here. The apps come from the dock, read-only, in the pad's own order — a
 * row here is a tile there.
 *
 * The slider drags freely and saves once when it is released, same as the
 * sensitivity slider on this page (one write per gesture, not per pixel).
 *
 * @module settings/pages/gestures/GesturePadCard
 */
import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelCard, panelBtn } from '../../panelStyles';
import { loadDockConfig, DOCK_CHANGED_EVENT, type DockConfig } from '../../../../lib/dockConfig';
import { renderItemIcon, useIconPack } from '../../../../theme/iconPacks';
import { padItems } from '../../../canvas/gesture/gesturePadStatus';
import { PAD_HOLD_MIN_MS, PAD_HOLD_MAX_MS } from '../../../../../../shared/gesture/gestureSettingsModel';

export interface GesturePadCardProps {
  padHoldMs: number;
  padHidden: string[];
  onHoldChange: (ms: number) => void;
  onHiddenChange: (ids: string[]) => void;
}

const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };

/** Seconds with one decimal, the unit the slider is read in. */
const seconds = (ms: number) => (ms / 1000).toFixed(1);

/**
 * The pad's hold-time slider and the list of dock apps, each with a box that
 * keeps it on the pad or takes it off.
 */
export default function GesturePadCard({ padHoldMs, padHidden, onHoldChange, onHiddenChange }: GesturePadCardProps) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  // Read-only, like the pad itself: useDockConfig would WRITE the dock back.
  const [config, setConfig] = useState<DockConfig>(loadDockConfig);
  const [draftMs, setDraftMs] = useState<number | null>(null);

  useEffect(() => {
    const onDock = () => setConfig(loadDockConfig());
    window.addEventListener(DOCK_CHANGED_EVENT, onDock);
    return () => window.removeEventListener(DOCK_CHANGED_EVENT, onDock);
  }, []);

  const items = useMemo(() => padItems(config), [config]);
  const hiddenSet = useMemo(() => new Set(padHidden), [padHidden]);
  const shownCount = items.filter(it => !hiddenSet.has(it.id)).length;

  const shownMs = draftMs ?? padHoldMs;
  const commitHold = () => {
    if (draftMs === null) return;
    const value = draftMs;
    setDraftMs(null);
    if (value !== padHoldMs) onHoldChange(value);
  };

  const toggle = (id: string) => {
    onHiddenChange(hiddenSet.has(id) ? padHidden.filter(h => h !== id) : [...padHidden, id]);
  };

  return (
    <div style={panelCard} data-testid="gesture-pad-card">
      <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <LayoutGrid size={13} />{t('gestures.padCard.title')}
      </h3>
      <p style={{ ...hint, marginBottom: '12px' }}>{t('gestures.padCard.hint')}</p>

      {/* ── How long a hand rests on a tile ─────────────────────────────── */}
      <p style={{ margin: '0 0 6px', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {t('gestures.padCard.holdTitle')}
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={hint}>{t('gestures.padCard.faster')}</span>
        <input
          type="range"
          data-testid="gesture-pad-hold"
          min={PAD_HOLD_MIN_MS}
          max={PAD_HOLD_MAX_MS}
          step={100}
          value={shownMs}
          aria-label={t('gestures.padCard.holdTitle')}
          onChange={e => setDraftMs(Number(e.target.value))}
          onPointerUp={commitHold}
          onKeyUp={commitHold}
          onBlur={commitHold}
          style={{ flex: 1, maxWidth: '260px', cursor: 'pointer' }}
        />
        <span style={hint}>{t('gestures.padCard.slower')}</span>
        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', minWidth: '36px' }}>
          {t('gestures.padCard.seconds', { n: seconds(shownMs) })}
        </span>
      </div>

      {/* ── Which apps are on the pad ───────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', margin: '14px 0 6px' }}>
        <p style={{ margin: 0, fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('gestures.padCard.appsTitle', { n: shownCount, total: items.length })}
        </p>
        {padHidden.length > 0 && (
          <button type="button" data-testid="gesture-pad-show-all" onClick={() => onHiddenChange([])} style={panelBtn}>
            {t('gestures.padCard.showAll')}
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p style={hint}>{t('gestures.padCard.noApps')}</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '4px 12px' }}>
          {items.map(item => {
            const shown = !hiddenSet.has(item.id);
            return (
              <label
                key={item.id}
                data-testid={`gesture-pad-app-${item.id}`}
                style={{
                  display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 2px',
                  fontSize: '12px', cursor: 'pointer',
                  color: shown ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <input type="checkbox" checked={shown} onChange={() => toggle(item.id)} />
                <span style={{ display: 'inline-flex', width: 16, justifyContent: 'center', opacity: shown ? 1 : 0.5 }}>
                  {renderItemIcon(item, pack, 14)}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
