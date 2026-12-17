// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineSetupPanel — the type-aware « a motor is missing » panel (doc 87).
 *
 * A capture (or a gallery one-shot) can land files whose READING needs an
 * engine that is not installed. The panel shows only the sections the caller's
 * items concern, and each section tells its own truth:
 *  - images ride Theia: runtime + pinned SigLIP 2 weights — ONE engine by
 *    design (doc 86), so the section is an install chain, never a fake
 *    selector with a single option;
 *  - PDFs ride the OCR subsystem — a REAL choice (RapidOCR / MinerU…), each
 *    with its own download, and only SCANNED PDFs need it at all;
 *  - either way the files are already SAVED — the panel is about making them
 *    readable, never a gate on the capture itself.
 *
 * Downloads stream progress (theia:progress / ocr:downloadProgress pushes);
 * the enable flip stays an explicit human click — image ingestion is opt-in
 * (doc 86) and a modal that asks IS the consent surface.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, Cpu, FileText, Images, Loader2 } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { downloadLine } from '../../lib/downloadLine';

interface TheiaProbe {
  engineReady: boolean;
  modelReady: boolean;
  enabled: boolean;
  device: string;
  modelId: string;
}
interface OcrEngineRow { id: string; label: string; gpu: boolean; ready: boolean }
interface OcrProbe { engines: OcrEngineRow[]; active: string }

interface Props {
  needImages?: boolean;
  needPdf?: boolean;
  /** Fires once everything the panel was asked about is green. */
  onAllReady?: () => void;
}

export default function EngineSetupPanel({ needImages = false, needPdf = false, onAllReady }: Props) {
  const { t } = useI18n();
  const [theia, setTheia] = useState<TheiaProbe | 'error' | null>(null);
  const [ocr, setOcr] = useState<OcrProbe | 'error' | null>(null);
  /** `startedAt` feeds the elapsed clock — a percentage on a 1.5 GB download
   *  can be honest and still look frozen for a minute (field 2026-09-03). */
  const [job, setJob] = useState<
    { kind: 'theia' | 'ocr'; id?: string; pct: number; stage?: string; startedAt: number; bytes?: number; total?: number; bps?: number | null } | null
  >(null);
  const [, setClockTick] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const probe = useCallback(() => probeEngines(needImages, needPdf, setTheia, setOcr), [needImages, needPdf]);

  useEffect(() => { void probe(); }, [probe]);

  // Live progress from the pushes; the invokes resolve at completion, so the
  // stream only decorates — losing it degrades to a spinner, never a hang.
  useEffect(() => followProgress(setJob), []);

  // One-second heartbeat while a job runs, so the elapsed clock advances
  // between progress pushes. Keyed on WHETHER one runs, not on the job object
  // (replaced by every push — the timer would never get to tick). Rule 10.
  const jobActive = job !== null;
  useEffect(() => {
    if (!jobActive) return;
    const timer = setInterval(() => setClockTick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [jobActive]);

  const { imagesOk, pdfOk, probed } = readiness(needImages, needPdf, theia, ocr);

  const readyFiredRef = useRef(false);
  useEffect(() => {
    if (probed && imagesOk && pdfOk && !readyFiredRef.current) {
      readyFiredRef.current = true;
      onAllReady?.();
    }
  }, [probed, imagesOk, pdfOk, onAllReady]);

  const runTheia = async () => {
    if (job || theia === null || theia === 'error') return;
    await installTheia(theia, { setErr, setJob, probe, t });
  };

  const runOcr = async (id: string) => {
    if (job || ocr === null || ocr === 'error') return;
    await installOcr(id, ocr, { setErr, setJob, probe, t });
  };

  const readyChip = (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, flexShrink: 0, color: 'var(--accent-success-text, #7dd3a0)' }}>
      <Check size={13} /> {t('theia.ready')}
    </span>
  );
  const progressLine = (active: boolean) => progressLineOf(job, t, active);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!probed && <Loader2 size={14} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}

      {needImages && theia === 'error' && retryLine(t, probe)}
      {needImages && theia !== null && theia !== 'error' && imagesSection({ t, section, imagesOk, theia, progressLine, job, readyChip, runTheia, actionBtn })}

      {needPdf && ocr === 'error' && retryLine(t, probe)}
      {needPdf && ocr !== null && ocr !== 'error' && ocr.engines.length > 0 && pdfSection({ t, section, pdfOk, readyChip, ocr, job, progressLine, runOcr, actionBtn })}

      {probed && imagesOk && pdfOk && (
        <div style={{ fontSize: 11.5, color: 'var(--accent-success-text, #7dd3a0)' }}>{t('engineSetup.allReady')}</div>
      )}
      {err && <div style={{ fontSize: 11, color: 'var(--accent-danger-text, #e58b8b)' }}>{err}</div>}
    </div>
  );
}


type Translate = ReturnType<typeof useI18n>['t'];
const section: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};
const actionBtn = (disabled: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0,
  cursor: disabled ? 'wait' : 'pointer', fontSize: 11.5, whiteSpace: 'nowrap',
  background: disabled ? 'var(--bg-surface)' : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 18%, transparent)',
  border: `1px solid ${disabled ? 'var(--border-subtle)' : 'var(--accent-violet, #7c4dff)'}`,
  color: disabled ? 'var(--text-muted)' : 'var(--text-primary)',
});

type Job = { kind: 'theia' | 'ocr'; id?: string; pct: number; stage?: string; startedAt: number; bytes?: number; total?: number; bps?: number | null };

/** What an install run reads and sets. */
interface RunDeps {
  setErr: (v: string | null) => void;
  setJob: (v: Job | null) => void;
  probe: () => Promise<void>;
  t: Translate;
}

/** What both sections read. */
interface SectionCtx {
  t: Translate;
  section: React.CSSProperties;
  readyChip: JSX.Element;
  job: Job | null;
  progressLine: (active: boolean) => JSX.Element | null;
  actionBtn: (disabled: boolean) => React.CSSProperties;
}

interface ImagesCtx extends SectionCtx {
  imagesOk: boolean;
  theia: TheiaProbe;
  runTheia: () => Promise<void>;
}

interface PdfCtx extends SectionCtx {
  pdfOk: boolean;
  ocr: OcrProbe;
  runOcr: (id: string) => Promise<void>;
}

/** Asks each engine the caller needs whether it is installed; a failed probe is said, not hidden. */
async function probeEngines(
  needImages: boolean,
  needPdf: boolean,
  setTheia: (v: TheiaProbe | 'error' | null) => void,
  setOcr: (v: OcrProbe | 'error' | null) => void,
): Promise<void> {
  if (needImages) {
    try {
      const r = await withIpcTimeout(window.mnemo.theia.status(), 'theia.status');
      setTheia(r?.success && r.data
        ? {
            engineReady: r.data.engineReady, modelReady: r.data.modelReady,
            enabled: r.data.config.enabled, device: r.data.device, modelId: r.data.modelId,
          }
        : 'error');
    } catch (e) {
      console.warn('[EngineSetup] theia probe failed:', e);
      setTheia('error');
    }
  }
  if (needPdf) {
    try {
      const r = await withIpcTimeout(window.mnemo.ocr.engines(), 'ocr.engines');
      if (!r?.success || !r.data) { setOcr('error'); return; }
      // An engine this machine cannot run (GLM-OCR off Windows) gets no install row.
      const runnable = r.data.engines.filter(e => e.available !== false);
      const withReady = await Promise.all(runnable.map(async e => {
        const s = await withIpcTimeout(window.mnemo.ocr.status(e.id), 'ocr.status');
        return { ...e, ready: !!(s?.success && s.data?.ready) };
      }));
      setOcr({ engines: withReady, active: r.data.active });
    } catch (e) {
      console.warn('[EngineSetup] ocr probe failed:', e);
      setOcr('error');
    }
  }
}

/** Live progress from the pushes; the invokes resolve at completion, so the stream only decorates. */
function followProgress(setJob: Dispatch<SetStateAction<Job | null>>): () => void {
  const offTheia = window.mnemo.theia.onProgress((p) => {
    setJob(prev => prev?.kind === 'theia'
      ? { ...prev, pct: p.pct, stage: p.stage, bytes: p.bytes, total: p.total, bps: p.bps }
      : prev);
  });
  const offOcr = window.mnemo.ocr.onDownloadProgress((p) => {
    setJob(prev => prev?.kind === 'ocr' && prev.id === p.engine ? { ...prev, pct: p.pct, stage: p.stage } : prev);
  });
  return () => { offTheia(); offOcr(); };
}

/** Whether each thing the caller asked about is ready, and whether every probe answered. */
function readiness(needImages: boolean, needPdf: boolean, theia: TheiaProbe | 'error' | null, ocr: OcrProbe | 'error' | null) {
  const imagesOk = !needImages || (theia !== null && theia !== 'error' && theia.engineReady && theia.modelReady && theia.enabled);
  const pdfOk = !needPdf || (ocr !== null && ocr !== 'error' && ocr.engines.some(e => e.id === ocr.active && e.ready));
  const probed = (!needImages || theia !== null) && (!needPdf || ocr !== null);
  return { imagesOk, pdfOk, probed };
}

/** The percentage, the stage, and bytes with a running clock: a slow link must not read as a hang. */
function progressLineOf(job: Job | null, t: Translate, active: boolean): JSX.Element | null {
  if (!active || !job) return null;
  // Bytes and a running clock beside the percentage: on a slow link the
  // percentage alone spends minutes inside one integer, which reads as a
  // hang rather than as a download.
  const detail = downloadLine(job, Date.now() - job.startedAt, t);
  return (
    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3, fontVariantNumeric: 'tabular-nums' }}>
      {job.pct > 0 ? `${Math.round(job.pct)}%` : ''} {job.stage ?? ''}
      {detail && <><br />{detail}</>}
    </div>
  );
}

/** Runtime, then weights, then the opt-in: each step only when missing; the panel reads again after. */
async function installTheia(theia: TheiaProbe, d: RunDeps): Promise<void> {
  const { setErr, setJob, probe, t } = d;
  setErr(null);
  setJob({ kind: 'theia', pct: 0, startedAt: Date.now() });
  try {
    if (!theia.engineReady) {
      const r = await window.mnemo.theia.install();
      if (!r?.success) throw new Error(r?.error === 'ALREADY_RUNNING' ? t('theia.busy') : (r?.error ?? 'install failed'));
    }
    if (!theia.modelReady) {
      const r = await window.mnemo.theia.downloadModel();
      if (!r?.success) throw new Error(r?.error === 'ALREADY_RUNNING' ? t('theia.busy') : (r?.error ?? 'download failed'));
    }
    // The explicit click on THIS button is the opt-in (doc 86) — ingestion
    // never flips on silently.
    const en = await window.mnemo.theia.setEnabled(true);
    if (!en?.success) throw new Error(en?.error ?? 'enable failed');
  } catch (e) {
    setErr(e instanceof Error ? e.message : String(e));
  } finally {
    setJob(null);
    await probe();
  }
}

/** Downloads the engine when it is not there, then makes it the active one; the panel reads again after. */
async function installOcr(id: string, ocr: OcrProbe, d: RunDeps): Promise<void> {
  const { setErr, setJob, probe } = d;
  setErr(null);
  setJob({ kind: 'ocr', id, pct: 0, startedAt: Date.now() });
  try {
    const row = ocr.engines.find(e => e.id === id);
    if (row && !row.ready) {
      const r = await window.mnemo.ocr.download(id);
      if (!r?.success) throw new Error(r?.error ?? 'download failed');
    }
    const a = await window.mnemo.ocr.setActive(id);
    if (!a?.success) throw new Error(a?.error ?? 'setActive failed');
  } catch (e) {
    setErr(e instanceof Error ? e.message : String(e));
  } finally {
    setJob(null);
    await probe();
  }
}

/** A probe that failed, and its retry. */
function retryLine(t: Translate, probe: () => Promise<void>): JSX.Element {
  return (
    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
      {t('engineSetup.probeFailed')}{' '}
      <button onClick={() => { void probe(); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', textDecoration: 'underline', fontSize: 11.5, padding: 0 }}>
        {t('theia.retry')}
      </button>
    </div>
  );
}

/** The image section: one install chain, never a selector with a single option. */
function imagesSection(c: ImagesCtx): JSX.Element {
  const { t, section, imagesOk, theia, progressLine, job, readyChip, runTheia, actionBtn } = c;
  return (
    <div style={section}>
      <Images size={15} style={{ flexShrink: 0, color: imagesOk ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>{t('engineSetup.imagesTitle')}</div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.4 }}>
          {theia.engineReady && theia.modelReady && !theia.enabled
            ? t('engineSetup.imagesEnableOnly')
            : t('engineSetup.imagesSub')}
        </div>
        {progressLine(job?.kind === 'theia')}
      </div>
      {imagesOk ? readyChip : (
        <button onClick={() => { void runTheia(); }} disabled={job !== null} style={actionBtn(job !== null)}>
          {job?.kind === 'theia' && <Loader2 size={12} className="mnemo-spin" />}
          {theia.engineReady && theia.modelReady ? t('theia.enableLabel') : t('theia.install')}
        </button>
      )}
    </div>
  );
}

/** The PDF section: a real choice of OCR engine, each with its own download. */
function pdfSection(c: PdfCtx): JSX.Element {
  const { t, section, pdfOk, readyChip, ocr, job, progressLine, runOcr, actionBtn } = c;
  return (
    <div style={{ ...section, alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
        <FileText size={15} style={{ flexShrink: 0, color: pdfOk ? 'var(--accent-success-text, #7dd3a0)' : 'var(--text-muted)' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)' }}>{t('engineSetup.pdfTitle')}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.4 }}>{t('engineSetup.pdfSub')}</div>
        </div>
        {pdfOk && readyChip}
      </div>
      {!pdfOk && ocr.engines.map(e => {
        const active = job?.kind === 'ocr' && job.id === e.id;
        return (
          <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', paddingLeft: 25 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, color: 'var(--text-primary)' }}>
              {e.label}
              {e.gpu && <span style={{ marginLeft: 6, fontSize: 9, color: 'var(--text-muted)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: '1px 4px' }}><Cpu size={8} style={{ verticalAlign: -1 }} /> GPU</span>}
              {progressLine(active)}
            </span>
            <button onClick={() => { void runOcr(e.id); }} disabled={job !== null} style={actionBtn(job !== null)}>
              {active && <Loader2 size={12} className="mnemo-spin" />}
              {e.ready ? t('engineSetup.use') : t('theia.download')}
            </button>
          </div>
        );
      })}
    </div>
  );
}
