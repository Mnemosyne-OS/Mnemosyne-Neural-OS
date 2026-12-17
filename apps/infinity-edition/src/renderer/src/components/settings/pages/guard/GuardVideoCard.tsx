// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardVideoCard — Sentinel's camera in Settings (doc 152 §21.5): watch with
 * the camera or not, the movement sensitivity, the clip length. The camera
 * itself is allowed in Settings › Gestures, the one consent of doc 106: this
 * card says whether it is, never asks again.
 *
 * @module settings/pages/guard/GuardVideoCard
 */
import { useI18n } from '../../../../i18n/useI18n';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { panelBtn, panelCard } from '../../panelStyles';
import { MOTION_SENSITIVITIES, VIDEO_CLIP_S } from '../../../../../../shared/guard/guardModel';
import GuardSettingsLink from './GuardSettingsLink';

const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 };
const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  padding: '3px 10px',
  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
});
const muted: React.CSSProperties = { color: 'var(--text-muted)' };

/** Settings › Sentinel › Avatar: watching with the camera, the sensitivity, the clip length. */
export default function GuardVideoCard({ settings, onSave, armed, cameraAllowed }: {
  settings: GuardSettings;
  onSave: (next: GuardSettings) => void;
  armed: boolean;
  /** `null` = Sentinel's state is not read (yet): nothing is said about the camera then. */
  cameraAllowed: boolean | null;
}) {
  const { t } = useI18n();
  const s = settings;
  return (
    <div style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="guard-video-card">
      <p style={{ fontSize: 12, margin: 0, ...muted }}>{t('guard.video.cardHint')}</p>

      <div style={row}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('guard.video.video')}</span>
          <span style={muted}>{t('guard.video.videoHint')}</span>
        </span>
        <HairlineToggle on={s.video} disabled={armed} onToggle={() => onSave({ ...s, video: !s.video })} />
      </div>
      {/* 2026-11-14 (renvois-sans-lien): the sentence names Settings › Gestures,
          the button opens its Camera tab. Only on main's « no »: an unread
          state said « not allowed » with a call to act (review of the pass). */}
      {s.video && cameraAllowed === false && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <p role="status" style={{ fontSize: 12, margin: 0, color: 'var(--accent-warning)' }} data-testid="guard-video-refused">{t('guard.video.cameraOff')}</p>
          <GuardSettingsLink to={{ page: 'gestures', tab: 'camera' }} label={t('nav.gestures')} testId="guard-video-open-gestures" />
        </div>
      )}

      {s.video && (
        <>
          <div style={row}>
            <span>{t('guard.video.sensitivity')}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              {MOTION_SENSITIVITIES.map(m => (
                <button key={m} type="button" style={chip(s.motionSensitivity === m)} aria-pressed={s.motionSensitivity === m} disabled={armed}
                  onClick={() => onSave({ ...s, motionSensitivity: m })}>
                  {t(`guard.video.sensOpt.${m}`)}
                </button>
              ))}
            </span>
          </div>
          <div style={row}>
            <span>{t('guard.video.clip')}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              {VIDEO_CLIP_S.map(d => (
                <button key={d} type="button" style={chip(s.videoClipS === d)} aria-pressed={s.videoClipS === d} disabled={armed}
                  onClick={() => onSave({ ...s, videoClipS: d })}>
                  {t('guard.set.seconds', { n: String(d) })}
                </button>
              ))}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
