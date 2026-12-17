// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BatchGroup — one batch of imported files, as one card that opens (doc 112 §13).
 *
 * The header says what the batch is (files, length, size, how many are
 * transcribed), where its transcripts go (the vault), and offers the gestures
 * that matter for thirty files: transcribe the rest on the line, and once they
 * are transcribed, give the disk back (§14). The files themselves are the
 * ordinary rows, drawn by the widget.
 *
 * A batch is also a FOLDER (doc 112 §18): one made by hand, or one that came
 * from an import. The card is a drop target (`data-rec-folder`), an empty one
 * says so instead of offering to transcribe nothing, and the folder can be
 * deleted — its recordings stay, outside any folder. In the wide grid the same
 * card is the header of the folder being shown (`asHeader`): its own rows are
 * then the grid's tiles.
 *
 * @module widgets/recorder/BatchGroup
 */
import { type ReactNode, Suspense, useCallback, useMemo, useRef, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileAudio, Folder, FolderX, Loader2, Play, Vault, VolumeX } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { RenameField, RenamePencil } from './RenameField';
import { batchStats, folderTarget, folderTitle, queueItemFor } from './batchModel';
import {
  formatDuration, formatSize, pickTranscribeModel, readTranscribeModelPref, sessionBytes,
} from './recorderModel';
import { hasAudio } from './libraryModel';
import type { UseRecorder } from './useRecorder';

/** Lazy: choosing a vault is a second gesture, with its own list to read. */
const BatchVaultPicker = lazyWithRetry(() => import('./BatchVaultPicker'), { name: 'BatchVaultPicker' });

/** Up to this many files, a batch opens unfolded: a short list reads at a glance. */
const OPEN_UP_TO = 8;
/** How long « free the space » waits for its second press. */
const ARM_MS = 5_000;

interface Props {
  batch: RecorderBatch;
  sessions: RecordingSession[];
  r: UseRecorder;
  /** The widget's own row for one session, so a file in a batch looks like any other. */
  renderRow: (session: RecordingSession) => ReactNode;
  /** Delete the WAV copy of these sessions (all transcribed); the widget says the outcome. */
  onDeleteAudio: (ids: string[]) => void;
  /** Delete the folder, keep its recordings. The widget says the outcome. */
  onDelete?: () => void;
  /** A dragged recording is over this folder. */
  over?: boolean;
  /** The header of the folder shown in the wide grid: no fold, no rows of its own. */
  asHeader?: boolean;
}

type T = ReturnType<typeof useI18n>['t'];
type Stats = ReturnType<typeof batchStats>;

/** Why the button is off, said where the person looks. Null = it is on. */
function blockedReason(t: T, readiness: UseRecorder['readiness'], models: readonly string[]): string | null {
  return readiness === null ? t('recorder.engineChecking')
    : !readiness.engineReady ? t('recorder.engineMissing')
    : models.length === 0 ? t('recorder.modelMissing')
    : null;
}

/** Files still to do that the line is not already holding. */
function toQueueOf(remaining: readonly string[], queue: UseRecorder['queue']): string[] {
  return remaining.filter((id) => {
    const item = queueItemFor(queue && !queue.ended ? queue : null, id);
    return !item || (item.state !== 'waiting' && item.state !== 'running');
  });
}

/** Transcribed files whose WAV is still on disk, and not in use: what « free the space » would delete. */
function freeableOf(sessions: RecordingSession[], transcribing: UseRecorder['transcribing'], active: UseRecorder['active']): RecordingSession[] {
  return sessions.filter(s => s.transcript && hasAudio(s)
    && transcribing?.sessionId !== s.id && active?.id !== s.id);
}

function bytesOf(sessions: readonly RecordingSession[]): number {
  return sessions.reduce((n, s) => n + (sessionBytes(s) ?? 0), 0);
}

function BatchHeader({ asHeader, files, open, setOpen, renaming, setRenaming, batch, title, rename, t }: {
  asHeader?: boolean; files: number; open: boolean; setOpen: (f: (o: boolean) => boolean) => void;
  renaming: boolean; setRenaming: (v: boolean) => void; batch: RecorderBatch; title: string;
  rename: (next: string) => Promise<void>; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {!asHeader && files > 0 && (
        <button
          type="button"
          className="rec-glass rec-icon-btn"
          aria-expanded={open}
          aria-label={open ? t('recorder.batch.collapse') : t('recorder.batch.expand')}
          title={open ? t('recorder.batch.collapse') : t('recorder.batch.expand')}
          onClick={() => setOpen(o => !o)}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      )}
      <Folder size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
      {renaming ? (
        <div style={{ flex: 1, minWidth: 0 }}>
          <RenameField
            initial={batch.name ?? ''}
            placeholder={title}
            label={t('recorder.batch.rename')}
            testId={`batch-rename-input-${batch.id}`}
            onDone={(next) => {
              setRenaming(false);
              if (next !== null) void rename(next);
            }}
          />
        </div>
      ) : (
        <>
          <span className="rec-row-title" style={{ flex: 1, minWidth: 0, fontWeight: 600 }} title={title}>{title}</span>
          <RenamePencil label={t('recorder.batch.rename')} testId={`batch-rename-${batch.id}`} onClick={() => setRenaming(true)} size={13} />
        </>
      )}
    </div>
  );
}

/** 🎭 An empty folder is said as one, never as « 0 files · — · — » with a
 *  button that offers to transcribe nothing. */
function BatchMeta({ batchId, stats, t }: { batchId: string; stats: Stats; t: T }) {
  return stats.files === 0 ? (
    <div className="rec-line" data-testid={`batch-empty-${batchId}`}>{t('recorder.folder.dropHere')}</div>
  ) : (
    <div className="rec-row-meta" data-testid={`batch-meta-${batchId}`}>
      {/* A count with an icon, never « 1 fichiers »: there is no plural
          rule here, and a number needs none. */}
      <span className="rec-facts">
        <span className="rec-badge"><FileAudio size={11} /> {stats.files}</span>
        <span>{formatDuration(stats.durationMs)}</span>
        <span>{formatSize(stats.bytes)}</span>
      </span>
      <span className={stats.transcribed === stats.files ? 'rec-pill rec-pill-ok' : 'rec-pill'}>
        {t('recorder.batch.transcribed', { done: String(stats.transcribed), n: String(stats.files) })}
      </span>
    </div>
  );
}

function TranscribeRest({ batchId, toQueue, blocked, starting, onGo, t }: {
  batchId: string; toQueue: number; blocked: string | null; starting: boolean; onGo: () => Promise<void>; t: T;
}) {
  return (
    <button
      type="button"
      data-testid={`batch-transcribe-${batchId}`}
      className={`rec-glass${toQueue > 0 && !blocked ? ' rec-primary' : ''}`}
      disabled={starting || blocked !== null || toQueue === 0}
      title={blocked ?? undefined}
      onClick={() => void onGo()}
    >
      {starting ? <Loader2 size={12} className="mnemo-spin" /> : <Play size={12} />}
      {toQueue === 0
        ? t('recorder.batch.allQueued')
        : t('recorder.batch.transcribeRemaining', { n: String(toQueue) })}
    </button>
  );
}

function FreeButton({ batchId, armed, setArmed, freeable, freeableBytes, onDeleteAudio, t }: {
  batchId: string; armed: boolean; setArmed: (v: boolean) => void; freeable: RecordingSession[];
  freeableBytes: number; onDeleteAudio: (ids: string[]) => void; t: T;
}) {
  return (
    <button
      type="button"
      data-testid={`batch-free-${batchId}`}
      className={`rec-glass${armed ? ' rec-danger' : ''}`}
      onClick={() => {
        if (!armed) { setArmed(true); return; }
        setArmed(false);
        onDeleteAudio(freeable.map(s => s.id));
      }}
    >
      <VolumeX size={12} />
      {armed
        ? t('recorder.ui.confirmFree', { size: formatSize(freeableBytes) })
        : t('recorder.ui.deleteAudioN', { n: String(freeable.length) })}
    </button>
  );
}

function DeleteFolderButton({ batchId, armed, setArmed, files, onDelete, t }: {
  batchId: string; armed: boolean; setArmed: (v: boolean) => void; files: number; onDelete: () => void; t: T;
}) {
  return (
    <button
      type="button"
      data-testid={`batch-delete-${batchId}`}
      className={`rec-glass${armed ? ' rec-danger' : ''}`}
      onClick={() => {
        if (!armed) { setArmed(true); return; }
        setArmed(false);
        onDelete();
      }}
    >
      <FolderX size={12} />
      {!armed ? t('recorder.folder.delete')
        : files > 0 ? t('recorder.folder.confirmDelete')
        : t('recorder.folder.confirmDeleteEmpty')}
    </button>
  );
}

export default function BatchGroup({ batch, sessions, r, renderRow, onDeleteAudio, onDelete, over, asHeader }: Props) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(sessions.length <= OPEN_UP_TO);
  const [renaming, setRenaming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [armed, setArmed] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (!armed) return undefined;
    const h = window.setTimeout(() => setArmed(false), ARM_MS);
    return () => window.clearTimeout(h);
  }, [armed]);
  useEffect(() => {
    if (!deleteArmed) return undefined;
    const h = window.setTimeout(() => setDeleteArmed(false), ARM_MS);
    return () => window.clearTimeout(h);
  }, [deleteArmed]);

  const stats = useMemo(() => batchStats(sessions), [sessions]);
  /** 🎭 The date when nobody named it: never an invented name. */
  const title = folderTitle(batch, t, lang);
  /** Files still to do that the line is not already holding. */
  const toQueue = useMemo(() => toQueueOf(stats.remaining, r.queue), [stats.remaining, r.queue]);
  /** Transcribed files whose WAV is still on disk: what « free the space » would delete. */
  const freeable = useMemo(() => freeableOf(sessions, r.transcribing, r.active), [sessions, r.transcribing, r.active]);
  const freeableBytes = useMemo(() => bytesOf(freeable), [freeable]);

  const models = r.readiness?.models ?? [];
  const modelId = pickTranscribeModel(models, readTranscribeModelPref());

  const transcribeAll = useCallback(async function transcribeAllImpl() {
    if (!modelId || toQueue.length === 0) return;
    setStarting(true);
    setMessage(null);
    try {
      const res = await window.mnemo.recorder.queueStart(toQueue, modelId);
      if (!alive.current) return;
      if (!res.success) {
        const code = res.error ?? 'QUEUE_FAILED';
        setMessage({
          text: code === 'ALREADY_TRANSCRIBING' ? t('recorder.transcribingOther') : `${t('recorder.transcribeFailed')} ${code}`,
          bad: true,
        });
      }
    } catch (err) {
      if (alive.current) setMessage({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setStarting(false);
    }
  }, [modelId, toQueue, t]);

  const rename = useCallback(async function renameImpl(next: string) {
    const res = await window.mnemo.recorder.batchUpdate({ id: batch.id, name: next });
    if (!alive.current) return;
    if (!res.success) setMessage({ text: `${t('recorder.batch.renameFailed')} ${res.error ?? ''}`, bad: true });
    await r.refresh();
  }, [batch.id, r, t]);

  const blocked = blockedReason(t, r.readiness, models);

  return (
    <div
      data-testid={`batch-${batch.id}`}
      {...folderTarget(batch.id)}
      className={`rec-card rec-glass${over ? ' rec-drop-over' : ''}`}
      style={{ gap: 8 }}
    >
      <BatchHeader
        asHeader={asHeader} files={stats.files} open={open} setOpen={setOpen} renaming={renaming} setRenaming={setRenaming}
        batch={batch} title={title} rename={rename} t={t}
      />

      <BatchMeta batchId={batch.id} stats={stats} t={t} />

      <div className="rec-toolbar">
        <button
          type="button"
          data-testid={`batch-vault-${batch.id}`}
          className={`rec-glass${batch.vault ? ' rec-chosen' : ''}`}
          onClick={() => setPicking(p => !p)}
          style={{ maxWidth: '100%' }}
        >
          <Vault size={13} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {batch.vault ? t('recorder.batch.vault', { name: batch.vault.name }) : t('recorder.batch.chooseVault')}
          </span>
        </button>
        {/* Nothing left to transcribe: no button. The pill already says
            « 3/3 », and a greyed « all transcribed » button is a control that
            does nothing. */}
        {stats.remaining.length > 0 && (
          <TranscribeRest batchId={batch.id} toQueue={toQueue.length} blocked={blocked} starting={starting} onGo={transcribeAll} t={t} />
        )}
        {freeable.length > 0 && (
          <FreeButton batchId={batch.id} armed={armed} setArmed={setArmed} freeable={freeable} freeableBytes={freeableBytes} onDeleteAudio={onDeleteAudio} t={t} />
        )}
        {onDelete && (
          <DeleteFolderButton batchId={batch.id} armed={deleteArmed} setArmed={setDeleteArmed} files={stats.files} onDelete={onDelete} t={t} />
        )}
      </div>
      {blocked && stats.remaining.length > 0 && (
        <div className="rec-line">
          {blocked} {r.readiness && (!r.readiness.engineReady || models.length === 0) ? t('recorder.engineWhere') : ''}
        </div>
      )}
      {message && (
        <div
          data-testid={`batch-message-${batch.id}`}
          className={message.bad ? 'rec-line rec-line-warn' : 'rec-line'}
        >
          {message.text}
        </div>
      )}

      {picking && (
        <ErrorBoundary fallbackLabel="BatchVaultPicker" surface="recorder:BatchVaultPicker">
          <Suspense fallback={<Loader2 size={12} className="mnemo-spin" />}>
            <BatchVaultPicker
              batch={batch}
              displayName={title}
              files={stats.files}
              onClose={() => setPicking(false)}
              onDone={(text) => {
                setPicking(false);
                setMessage({ text, bad: false });
                void r.refresh();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {!asHeader && open && stats.files > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{sessions.map(s => renderRow(s))}</div>
      )}
    </div>
  );
}
