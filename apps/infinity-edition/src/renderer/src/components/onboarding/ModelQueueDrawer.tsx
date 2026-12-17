// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ModelQueueDrawer — from « La mémoire » on, a drawer on the right edge of the
 * onboarding (Tony, 30/10): the models and voices being fetched, the ones waiting their
 * turn, the ones on the disk and the ones that failed, from the shared queue
 * (modelDownloadQueue). It folds to a tab that keeps the count in view.
 *
 * Nothing is drawn while no model was asked for: an empty drawer says nothing.
 *
 * @module components/onboarding/ModelQueueDrawer
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { cancelModel, enqueueModel, useModelQueue, type QueueRow } from './modelDownloadQueue';

const WIDTH = 280;

export default function ModelQueueDrawer() {
  const { t } = useI18n();
  const queue = useModelQueue();
  const [open, setOpen] = useState(true);
  if (queue.length === 0) return null;

  const active = queue.filter(r => r.status === 'downloading' || r.status === 'queued').length;
  const statusText = (r: QueueRow) =>
    r.status === 'queued' ? t('onboarding.queue.waiting')
      : r.status === 'downloading' ? (r.progress != null ? `${Math.round(r.progress)} %${r.speed ? ` · ${r.speed}` : ''}${r.eta ? ` · ${r.eta}` : ''}` : t('onboarding.queue.starting'))
      : r.status === 'ready' ? t('onboarding.queue.ready')
      : r.status === 'error' ? t('onboarding.queue.failed')
      : '';
  const color = (r: QueueRow) =>
    r.status === 'ready' ? 'var(--accent-success-text)' : r.status === 'error' ? 'var(--accent-danger-text)' : 'var(--text-secondary)';

  return (
    <aside
      data-testid="onboarding-model-queue"
      aria-label={t('onboarding.queue.title')}
      style={{
        position: 'fixed', top: 80, right: 0, zIndex: 40, display: 'flex', alignItems: 'flex-start',
        transform: open ? 'none' : `translateX(${WIDTH}px)`, transition: 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* The tab: folds and unfolds the drawer, the count always in view. */}
      <button
        type="button"
        data-testid="onboarding-model-queue-tab"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        title={t('onboarding.queue.title')}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '10px 6px',
          borderRadius: '10px 0 0 10px', cursor: 'pointer', color: 'var(--text-primary)',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRight: 'none',
        }}
      >
        {open ? <ChevronRight size={14} aria-hidden /> : <ChevronLeft size={14} aria-hidden />}
        <Download size={14} aria-hidden style={{ color: active > 0 ? 'var(--accent)' : 'var(--accent-success-text)' }} />
        <span style={{ fontSize: 11, fontWeight: 700 }}>{active > 0 ? active : '✓'}</span>
      </button>
      <div style={{ width: WIDTH, maxHeight: '70vh', overflowY: 'auto', padding: '12px 14px', background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRight: 'none', borderRadius: '0 0 0 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
          {t('onboarding.queue.title')}
        </div>
        {queue.map(r => (
          <div key={r.id} data-testid={`queue-row-${r.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.label}>{r.label}</span>
              <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 6, color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                {t(r.kind === 'embedding' ? 'onboarding.queue.kindMemory' : r.kind === 'voice' ? 'onboarding.queue.kindVoice' : r.kind === 'stt' ? 'onboarding.queue.kindListen' : r.kind === 'ocr' ? 'onboarding.queue.kindOcr' : r.kind === 'images' ? 'onboarding.queue.kindImages' : 'onboarding.queue.kindIntelligence')}
              </span>
              {(r.status === 'queued' || r.status === 'downloading') && (
                <button type="button" aria-label={t('api.cancel')} title={t('api.cancel')} onClick={() => cancelModel(r.id)} style={{ padding: 2, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                  <X size={13} />
                </button>
              )}
            </div>
            {r.status === 'downloading' && (
              <div aria-hidden style={{ height: 3, borderRadius: 2, background: 'var(--border-subtle)', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: r.progress != null ? `${r.progress}%` : '30%', background: 'var(--accent)', transition: 'width 300ms ease' }} />
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 10.5, color: color(r) }}>
              <span>{statusText(r)}{r.sizeLabel ? ` · ${r.sizeLabel}` : ''}</span>
              {r.status === 'error' && (
                <button type="button" onClick={() => enqueueModel(r)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: 10.5, color: 'var(--accent)', textDecoration: 'underline' }}>
                  {t('onboarding.embeddingSkip.retry')}
                </button>
              )}
            </div>
            {r.status === 'error' && r.error && <span style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>{r.error}</span>}
          </div>
        ))}
      </div>
    </aside>
  );
}
