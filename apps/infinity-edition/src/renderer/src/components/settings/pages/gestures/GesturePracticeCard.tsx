// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePracticeCard — the doors into the gesture studio.
 *
 * Field report 2026-10-01: the calibration, the test screen and the guided
 * tutorial read as one mess, three cards in three places. They became one
 * card with three tiles, and then (Tony, the same day: « je veux comme le
 * screen 1 ») one full-screen studio with your hands drawn large
 * (GestureStudio). This card only opens it, on the tab the tile names.
 *
 * @module settings/pages/gestures/GesturePracticeCard
 */
import { GraduationCap, Sparkles } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelCard, panelBtn } from '../../panelStyles';
import type { StudioMode } from '../../../canvas/gesture/GestureStudio';

export interface GesturePracticeCardProps {
  /** The camera permission: every tool reads the camera, so all wait for it. */
  enabled: boolean;
  calibration: GesturePinchCalibration | null;
  /**
   * Back to the default pinch. The capture left the tutorial (2026-10-01:
   * it broke the gestures after use), so a measured pinch that went wrong
   * needs a way out here.
   */
  onResetCalibration: () => void;
  /** Opens the studio on this tab. */
  onOpen: (mode: StudioMode) => void;
}

const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };

/** Two tiles, each opening the full-screen studio on its tab. Disabled
 *  while the camera is blocked. */
export default function GesturePracticeCard({ enabled, calibration, onResetCalibration, onOpen }: GesturePracticeCardProps) {
  const { t } = useI18n();

  const tiles: Array<{ id: StudioMode; icon: JSX.Element; title: string; desc: string }> = [
    {
      id: 'tutorial', icon: <GraduationCap size={16} />, title: t('gestures.practice.tutorial'),
      // The one fact worth knowing before opening it: whose pinch is in use.
      desc: `${t('gestures.practice.tutorialHint')} ${t(calibration ? 'gestures.practice.calibrateMine' : 'gestures.practice.calibrateDefault')}`,
    },
    { id: 'learn', icon: <Sparkles size={16} />, title: t('gestures.practice.learn'), desc: t('gestures.practice.learnHint') },
  ];

  return (
    <div style={panelCard} data-testid="gesture-practice">
      <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px' }}>
        {t('gestures.practice.title')}
      </h3>
      <p style={{ ...hint, marginBottom: '10px' }}>
        {enabled ? t('gestures.practice.hint') : t('gestures.practice.offHint')}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px' }}>
        {tiles.map(tile => (
          <button
            key={tile.id}
            type="button"
            data-testid={`gesture-practice-${tile.id}`}
            disabled={!enabled}
            onClick={() => onOpen(tile.id)}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '4px',
              textAlign: 'left', padding: '10px 12px', borderRadius: '10px',
              cursor: enabled ? 'pointer' : 'not-allowed', opacity: enabled ? 1 : 0.5,
              background: 'var(--bg-void, transparent)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600 }}>
              <span style={{ color: 'var(--text-muted)', display: 'inline-flex' }}>{tile.icon}</span>
              {tile.title}
            </span>
            <span style={{ ...hint, fontSize: '10.5px' }}>{tile.desc}</span>
          </button>
        ))}
      </div>
      {calibration && (
        <button
          type="button"
          data-testid="gesture-practice-reset-pinch"
          onClick={onResetCalibration}
          style={{ ...panelBtn, marginTop: '10px', fontSize: '11px' }}
        >
          {t('gestures.practice.resetPinch')}
        </button>
      )}
    </div>
  );
}
