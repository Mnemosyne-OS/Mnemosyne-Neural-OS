// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DownloadRecap — before awakening, what was picked on the way and not
 * downloaded yet (Tony, 30/10: « les downloads se lancent pas, faudrait une
 * modale qui récap avant de tout lancer »). The steps record their picks as
 * plans (modelDownloadQueue); this lists the pending ones with their size, and
 * the ones already on their way. « Tout télécharger » sends the pending ones
 * into the line, then the onboarding ends; « Plus tard » ends it without them.
 * The line keeps running on the board after the onboarding, one at a time.
 *
 * @module components/onboarding/DownloadRecap
 */
import { Download } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useModelQueue, type PlannedDownload, type QueueRow } from './modelDownloadQueue';

const KIND_KEY: Record<QueueRow['kind'], string> = {
  embedding: 'onboarding.queue.kindMemory',
  llm: 'onboarding.queue.kindIntelligence',
  voice: 'onboarding.queue.kindVoice',
  stt: 'onboarding.queue.kindListen',
  ocr: 'onboarding.queue.kindOcr',
  images: 'onboarding.queue.kindImages',
};

interface Props {
  pending: PlannedDownload[];
  onLaunch: () => void;
  onLater: () => void;
}

export default function DownloadRecap({ pending, onLaunch, onLater }: Props) {
  const { t } = useI18n();
  const queue = useModelQueue();
  const onTheirWay = queue.filter(r => r.status === 'queued' || r.status === 'downloading');
  const tk = (k: string) => t(k as Parameters<typeof t>[0]);

  const line = (key: string, label: string, kind: QueueRow['kind'], right: string) => (
    <li key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)' }}>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{label}</span>
        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{tk(KIND_KEY[kind])}</span>
      </span>
      <span style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{right}</span>
    </li>
  );

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="download-recap-title" data-testid="download-recap"
      style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--bg-void) 70%, transparent)' }}>
      <div style={{ width: 460, maxWidth: '92vw', maxHeight: '86vh', overflowY: 'auto', padding: '20px 22px', borderRadius: 14, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', boxShadow: '0 18px 48px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Download size={18} style={{ color: 'var(--accent)' }} />
          <h2 id="download-recap-title" style={{ margin: 0, fontSize: 17, fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.recap.title')}</h2>
        </div>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{t('onboarding.recap.intro')}</p>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {pending.map(p => line(p.id, p.label, p.kind, p.sizeLabel ?? ''))}
        </ul>
        {onTheirWay.length > 0 && (
          <>
            <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('onboarding.recap.running')}</span>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {onTheirWay.map(r => line(r.id, r.label, r.kind, r.status === 'queued' ? t('onboarding.queue.waiting') : `${Math.round(r.progress ?? 0)} %`))}
            </ul>
          </>
        )}
        <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)' }}>{t('onboarding.recap.where')}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" data-testid="download-recap-later" onClick={onLater}
            style={{ padding: '10px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
            {t('onboarding.recap.later')}
          </button>
          <button type="button" data-testid="download-recap-launch" onClick={onLaunch}
            style={{ padding: '10px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, background: 'var(--accent)', border: 'none', color: 'var(--bg-void)' }}>
            {t('onboarding.recap.launch')}
          </button>
        </div>
      </div>
    </div>
  );
}
