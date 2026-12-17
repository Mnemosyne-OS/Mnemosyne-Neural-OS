// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVision — « La vision », after « Les documents » (Tony, 30/10). Optional:
 * « Plus tard » skips it, and nothing is picked for the person.
 *
 * Image understanding (Theia): finds the pictures of the watched folders by
 * what they show or their colour. Its engine and its SigLIP 2 weights come in
 * one download, through the onboarding's queue. The reader of scanned pages
 * has its own step (StepDocuments), the hands theirs (StepGestures). The
 * stage on the right (VisionStage) shows what it does.
 *
 * @module components/onboarding/steps/StepVision
 */
import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import { enqueueModel, planDownloads, useModelQueue } from '../modelDownloadQueue';

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Told as the pick changes: the stage ticks it. */
  onVisionChange?: (images: boolean) => void;
}

const IMAGES_ROW = 'images:theia';
/** A status read that never answers would leave the tile unanswered for good. */
const STATUS_TIMEOUT_MS = 15_000;
const withTimeout = <T,>(p: Promise<T>): Promise<T> => Promise.race([
  p,
  new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), STATUS_TIMEOUT_MS)),
]);

export default function StepVision({ onNext, onVisionChange }: Props) {
  const { t } = useI18n();
  const queue = useModelQueue();
  const [onDisk, setOnDisk] = useState(false);
  const [picked, setPicked] = useState(false);

  // Image understanding already installed (a re-run of the onboarding).
  useEffect(() => {
    let alive = true;
    withTimeout(window.mnemo.theia.status())
      .then(res => {
        const d = res?.data;
        if (alive) setOnDisk(!!d?.engineReady && !!d?.modelReady);
      })
      .catch((err: unknown) => console.warn('[StepVision] image engine status unreadable:', err));
    return () => { alive = false; };
  }, []);

  useEffect(() => { onVisionChange?.(picked); }, [picked, onVisionChange]);

  const row = queue.find(r => r.id === IMAGES_ROW);
  const ready = onDisk || row?.status === 'ready';
  // The pick not on the disk, for the recap before awakening.
  const planImages = picked && !onDisk;
  useEffect(() => {
    planDownloads('images', planImages ? [{ id: IMAGES_ROW, label: t('onboarding.vision.imagesName'), kind: 'images', sizeLabel: t('onboarding.vision.imagesSize') }] : []);
  }, [planImages]); // eslint-disable-line react-hooks/exhaustive-deps -- the pick decides; the texts follow it
  const download = () => {
    enqueueModel({ id: IMAGES_ROW, label: t('onboarding.vision.imagesName'), kind: 'images', sizeLabel: t('onboarding.vision.imagesSize') });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <p style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
          {t('onboarding.vision.eyebrow')}
        </p>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px' }}>
          {t('onboarding.vision.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('onboarding.vision.subtitle')}</p>
      </div>

      <div data-testid="vision-images" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <button
          type="button"
          data-testid="vision-images-pick"
          aria-pressed={picked}
          onClick={() => setPicked(v => !v)}
          style={{
            textAlign: 'left', padding: '14px 16px', borderRadius: '10px', cursor: 'pointer',
            background: picked ? 'var(--accent-soft)' : 'var(--bg-surface)',
            border: `1.5px solid ${picked ? 'var(--accent)' : 'var(--border-subtle)'}`,
            display: 'flex', alignItems: 'center', gap: 12,
          }}
        >
          <ImageIcon size={20} style={{ color: picked ? 'var(--accent)' : 'var(--text-muted)', flexShrink: 0 }} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '13px', fontWeight: 650, color: 'var(--text-primary)' }}>
              {t('onboarding.vision.imagesName')}
              {onDisk && <Check size={12} style={{ color: 'var(--accent-success-text)' }} />}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('onboarding.vision.imagesSub')} · {t('onboarding.vision.imagesSize')}</span>
          </span>
        </button>
        {picked && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('onboarding.vision.imagesName')}</span>
            {ready ? (
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-success-text)' }}>✓ {t('onboarding.queue.ready')}</span>
            ) : (
              <button
                type="button"
                data-testid="vision-images-download"
                onClick={download}
                disabled={row?.status === 'queued' || row?.status === 'downloading'}
                style={{ padding: '6px 12px', borderRadius: '8px', fontSize: '11px', background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)', cursor: 'pointer' }}
              >
                {row?.status === 'queued' ? t('onboarding.queue.waiting')
                  : row?.status === 'downloading' ? `${t('voice.downloading')} ${Math.round(row.progress ?? 0)}%`
                  : t('voice.download')}
              </button>
            )}
          </div>
        )}
        {row?.status === 'error' && <div style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>⚠ {row.error ?? t('onboarding.vision.downloadFailed')}</div>}
      </div>

      <button
        type="button"
        data-testid="vision-continue"
        onClick={() => onNext({})}
        style={{ width: '100%', padding: '13px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}
      >
        {t('onboarding.continue')}
      </button>
    </div>
  );
}
