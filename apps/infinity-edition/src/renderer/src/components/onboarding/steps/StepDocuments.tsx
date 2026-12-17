// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepDocuments — « Les documents », after the voice (Tony, 30/10: the reader
 * leaves « La vision » so the difference between the engines can be told).
 * Optional: « Plus tard » skips it, and nothing is picked for the person.
 *
 * The choice is the OCR engine, the reader for pages that have no text (scans,
 * photos of pages). One is active at a time: RapidOCR on any processor, MinerU
 * on an NVIDIA card. Both are free since 2026-12-03. The stage on the right (DocumentsStage) compares them with the reading the
 * app does without any of them.
 *
 * The download goes through the onboarding's queue, beside the others.
 *
 * @module components/onboarding/steps/StepDocuments
 */
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import { enqueueModel, planDownloads, useModelQueue } from '../modelDownloadQueue';

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Told as the pick changes: the stage lights that engine. */
  onDocumentsChange?: (picked: string | null) => void;
}

interface OcrEngine { id: string; label: string; gpu: boolean; available?: boolean }

/** The engines the onboarding offers: the ones DocumentsStage compares. */
const ONBOARDING_ENGINES = ['rapidocr', 'mineru'] as const;

/** A status read that never answers would leave the tiles on « … » for good. */
const STATUS_TIMEOUT_MS = 15_000;
const withTimeout = <T,>(p: Promise<T>): Promise<T> => Promise.race([
  p,
  new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), STATUS_TIMEOUT_MS)),
]);

export default function StepDocuments({ onNext, onDocumentsChange }: Props) {
  const { t } = useI18n();
  const queue = useModelQueue();

  const [engines, setEngines] = useState<OcrEngine[]>([]);
  const [enginesState, setEnginesState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [onDisk, setOnDisk] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<string | null>(null);

  // The readers this build has, and which are already on the disk.
  useEffect(() => {
    let alive = true;
    withTimeout(window.mnemo.ocr.engines())
      .then(async res => {
        if (!res?.success || !res.data) throw new Error(res?.error ?? 'ocr:engines returned no data');
        // The two readers DocumentsStage draws a column for. GLM-OCR (2026-11-12)
        // has no column, size line or comparison there yet: it is offered in
        // Settings › OCR until the onboarding's comparison is redrawn with it.
        const list = res.data.engines.filter(e => (ONBOARDING_ENGINES as readonly string[]).includes(e.id) && e.available !== false);
        const disk: Record<string, boolean> = {};
        await Promise.all(list.map(async e => {
          try {
            const s = await withTimeout(window.mnemo.ocr.status(e.id));
            disk[e.id] = !!s?.data?.ready;
          } catch (err) {
            console.warn(`[StepDocuments] ${e.id} status unreadable:`, err);
            disk[e.id] = false;
          }
        }));
        if (!alive) return;
        setEngines(list);
        setOnDisk(disk);
        setEnginesState('ready');
      })
      .catch((err: unknown) => {
        console.warn('[StepDocuments] OCR engines unreadable:', err);
        if (alive) setEnginesState('error');
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => { onDocumentsChange?.(picked); }, [picked, onDocumentsChange]);

  const row = picked ? queue.find(r => r.id === `ocr:${picked}`) : undefined;
  const ready = !!picked && (onDisk[picked] || row?.status === 'ready');
  // The pick not on the disk, for the recap before awakening.
  const planEngine = engines.find(x => x.id === picked);
  const planId = planEngine && !onDisk[planEngine.id] ? planEngine.id : null;
  useEffect(() => {
    const e = engines.find(x => x.id === planId);
    planDownloads('ocr', e ? [{ id: `ocr:${e.id}`, label: e.label, kind: 'ocr', sizeLabel: e.gpu ? t('onboarding.vision.ocrGpuSize') : t('onboarding.vision.ocrLightSize'), engine: e.id }] : []);
  }, [planId]); // eslint-disable-line react-hooks/exhaustive-deps -- the pick decides; engines and texts follow it
  const size = (e: OcrEngine) => (e.gpu ? t('onboarding.vision.ocrGpuSize') : t('onboarding.vision.ocrLightSize'));

  const download = () => {
    const e = engines.find(x => x.id === picked);
    if (!e) return;
    enqueueModel({ id: `ocr:${e.id}`, label: e.label, kind: 'ocr', sizeLabel: size(e), engine: e.id });
  };
  /** A refusal is shown as it came, or as the generic line when it came empty. */
  const rowError = (err: string | undefined) => err ?? t('onboarding.vision.downloadFailed');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <p style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
          {t('onboarding.vision.eyebrow')}
        </p>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px' }}>
          {t('onboarding.documentsStep.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('onboarding.documentsStep.subtitle')}</p>
      </div>

      {/* What needs no engine at all, before the choice. */}
      <div data-testid="documents-builtin" style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--accent)', fontSize: '12px', lineHeight: 1.5, color: 'var(--text-primary)' }}>
        {t('onboarding.documentsStep.builtinNote')}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('onboarding.documentsStep.pickTitle')}</div>
        {enginesState === 'loading' && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('onboarding.vision.loading')}</div>}
        {enginesState === 'error' && <div role="alert" style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>⚠ {t('onboarding.vision.ocrUnreadable')}</div>}
        {enginesState === 'ready' && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, engines.length)}, 1fr)`, gap: '8px' }}>
            {engines.map(e => {
              const on = picked === e.id;
              return (
                <button
                  key={e.id}
                  type="button"
                  data-testid={`documents-ocr-${e.id}`}
                  aria-pressed={on}
                  onClick={() => setPicked(cur => (cur === e.id ? null : e.id))}
                  style={{
                    textAlign: 'left', padding: '10px 12px', borderRadius: '8px', cursor: 'pointer',
                    background: on ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    display: 'flex', flexDirection: 'column', gap: 3,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '12px', fontWeight: 650, color: 'var(--text-primary)' }}>
                    {e.label}
                    {onDisk[e.id] && <Check size={12} style={{ color: 'var(--accent-success-text)' }} />}
                  </span>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                    {`${e.gpu ? t('onboarding.vision.ocrGpu') : t('onboarding.vision.ocrCpu')} · ${size(e)}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {picked && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{engines.find(x => x.id === picked)?.label ?? picked}</span>
            {ready ? (
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-success-text)' }}>✓ {t('onboarding.queue.ready')}</span>
            ) : (
              <button
                type="button"
                data-testid="documents-ocr-download"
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
        {row?.status === 'error' && <div style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>⚠ {rowError(row.error)}</div>}
      </div>

      <button
        type="button"
        data-testid="documents-continue"
        onClick={() => onNext({})}
        style={{ width: '100%', padding: '13px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}
      >
        {t('onboarding.continue')}
      </button>
    </div>
  );
}
