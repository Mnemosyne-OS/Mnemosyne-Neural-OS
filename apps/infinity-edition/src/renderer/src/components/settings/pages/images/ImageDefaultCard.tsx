// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageDefaultCard — Settings › Images › Create: how a picture asked for in
 * the chat or to the orb is drawn by default. The same picker as the chat's
 * card, so the two always offer the same doors; a change in one shows in the
 * other (IMAGE_DEFAULT_EVENT).
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { SettingsCard } from '../../SettingsCard';
import { panelBtn } from '../../panelStyles';
import { errorTextOf } from '../../../widgets/studio/studioErrors';
import { IPC_TIMEOUT_MS, withDeadlineCode } from '../../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import { ImageChoicePicker, type PickerRow } from '../../../shell/assistant/ImageChoicePicker';
import {
  IMAGE_DEFAULT_EVENT, pickImageChoice, readImageDefault, writeImageDefault, type ImageDefault,
} from '../../../../lib/imageDefault';

/** The default door and model for a picture asked in words, chosen here or in the chat's card. */
export default function ImageDefaultCard({ reloadKey = 0 }: {
  /**
   * Changed by the page when the local generation panel installs or removes
   * something: the doors are read again (images-generation-key-pointer,
   * 2026-11-14). A re-read keeps what is on screen until its answer lands.
   */
  reloadKey?: number;
} = {}) {
  const { t } = useI18n();
  const [state, setState] = useState<{ at: 'loading' } | { at: 'error'; error: string } | { at: 'ready'; rows: PickerRow[] }>({ at: 'loading' });
  const [value, setValue] = useState<ImageDefault | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void withDeadlineCode(window.mnemo.theia.imageRoutes(), 'TIMEOUT', IPC_TIMEOUT_MS).then(r => {
      if (!alive) return;
      if (!r.success || !r.data) { setState({ at: 'error', error: r.error ?? 'unknown' }); return; }
      setState({ at: 'ready', rows: r.data.routes });
      setValue(pickImageChoice(r.data.routes, readImageDefault()));
    }).catch((err: unknown) => {
      console.error('[settings] image doors unreadable:', err);
      if (alive) setState({ at: 'error', error: err instanceof Error ? err.message : String(err) });
    });
    return () => { alive = false; };
  }, [reloadKey]);

  // A choice made in the chat's card shows here at once.
  useEffect(() => {
    const onChange = () => {
      if (state.at === 'ready') setValue(pickImageChoice(state.rows, readImageDefault()));
    };
    window.addEventListener(IMAGE_DEFAULT_EVENT, onChange);
    return () => window.removeEventListener(IMAGE_DEFAULT_EVENT, onChange);
  }, [state]);

  const muted: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };
  return (
    <SettingsCard title={t('assistant.image.settingsTitle')}>
      {state.at === 'loading' && <div style={muted}>{t('assistant.image.loading')}</div>}
      {state.at === 'error' && <div style={{ ...muted, color: 'var(--accent-danger-text)' }}>{t('assistant.image.failed', { error: errorTextOf(state.error, t) })}</div>}
      {state.at === 'ready' && (value
        ? <ImageChoicePicker rows={state.rows} value={value} t={t} onChange={v => { setValue(v); setSaveFailed(!writeImageDefault(v)); }} />
        : (
          // 2026-11-14 (images-generation-key-pointer): the chat's sentence
          // (assistant.image.noDoor) sent people to « Settings › Images », the
          // page this card is on, which holds no key field. The keys live in
          // Intelligence › Keys: a button goes there; the local model is the
          // card right below this one.
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="image-default-no-door">
            <div style={{ ...muted, fontSize: 12 }}>{t('theia.noImageDoor')}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" style={panelBtn} onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })} data-testid="image-default-add-key">
                {t('theia.addKey')}
              </button>
              <span style={{ ...muted, fontSize: 12 }}>{t('theia.orLocalBelow', { card: t('imageStudio.localSection') })}</span>
            </div>
          </div>
        ))}
      {saveFailed && <div style={{ ...muted, color: 'var(--accent-warning-text)' }}>{t('assistant.saveFailed')}</div>}
    </SettingsCard>
  );
}
