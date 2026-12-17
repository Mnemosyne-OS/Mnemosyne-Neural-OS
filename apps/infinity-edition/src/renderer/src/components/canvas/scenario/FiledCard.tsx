// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FiledCard — the receipt of the evening, with its undo (doc 164 §5.1, lot 2).
 *
 * What moved (by subject), what stayed and why, the subjects created, and
 * whether OneDrive files could be checked. « Annuler le rangement » puts every
 * file back and takes it out of its subject's memory; its own result is said
 * line by line (back, gone since, blocked), and a partial undo can be finished
 * by a second press. The subjects created stay, empty.
 *
 * The undo is offered whenever the receipt may hold a move (`canUndoFiling`):
 * a chunk that passed its deadline is « unknown », and main may have moved it
 * under that receipt. An undo that finds nothing says so.
 *
 * @module components/canvas/scenario/FiledCard
 */
import { useState, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { CHOSEN_GREEN } from '../../ui/planDialogStyles';
import { canUndoFiling, UNDO_TIMEOUT_MS, type FileJobResult, type FileLeftReason } from '../../../lib/scenarios/fileJob';
import { leafName, memoryReads } from '../../../lib/scenarios/scenarioFiles';

const LEFT_KEY: Record<FileLeftReason, string> = {
  missing: 'scenario.filed.left.missing',
  'not-a-file': 'scenario.filed.left.notAFile',
  cloud: 'scenario.filed.left.cloud',
  failed: 'scenario.filed.left.failed',
  'subject-failed': 'scenario.filed.left.subjectFailed',
  stopped: 'scenario.filed.left.stopped',
  unknown: 'scenario.filed.left.unknown',
};

/** The bridge's codes she can act on, in words; any other error is shown as it came. */
const CODE_KEY: Record<string, string> = {
  DEST_NOT_WATCHED: 'scenario.filed.code.destNotWatched',
  RECEIPT_NOT_WRITTEN: 'scenario.filed.code.receiptNotWritten',
  RECEIPTS_UNREADABLE: 'scenario.plan.receiptsUnreadable',
};

type UndoState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; data: Partial<ScenarioFilingUndone>; error?: string }
  | { status: 'nothing' }
  | { status: 'failed'; error: string };

interface Props {
  filed: FileJobResult;
  root: string | null;
  chipStyle: CSSProperties;
  glassStyle: CSSProperties;
  disabledStyle: CSSProperties;
}

type T = (k: string, v?: Record<string, string | number>) => string;

/** A subject error in words: another vault reading the folder is named. */
function subjectErrorText(error: string, subject: string, t: T): string {
  const vault = /^READ_BY_ANOTHER:(.+)$/.exec(error)?.[1];
  return vault ? t('scenario.filed.subjectReadByAnother', { subject, vault }) : t('scenario.filed.subjectFailed', { subject, error });
}

/** An error code in words when she can act on it, else as it came. */
function errorWords(error: string, t: T): string {
  const key = CODE_KEY[error];
  return key ? t(key) : error;
}

/** The closing card of a scenario that filed files. */
export default function FiledCard({ filed, root, chipStyle, glassStyle, disabledStyle }: Props) {
  const { t } = useI18n();
  const [undo, setUndo] = useState<UndoState>({ status: 'idle' });
  const [openError, setOpenError] = useState<string | null>(null);
  // « Filed » is not « in memory »: a type memory never reads is said, by name.
  const notRead = filed.moved.filter(m => memoryReads(m.to) === 'no').map(m => leafName(m.to));
  const images = filed.moved.some(m => memoryReads(m.to) === 'images');

  const bySubject = new Map<string, number>();
  for (const m of filed.moved) bySubject.set(m.subject, (bySubject.get(m.subject) ?? 0) + 1);

  const runUndo = async () => {
    if (!filed.receiptId || undo.status === 'running') return;
    setUndo({ status: 'running' });
    try {
      const res = await withIpcTimeout(window.mnemo.scenario.filing({ op: 'undo', receiptId: filed.receiptId }), 'scenario.filing.undo', UNDO_TIMEOUT_MS);
      if (res.success) setUndo({ status: 'done', data: res.data });
      // Nothing was ever written on the receipt: no file moved, nothing to put back.
      else if (res.error === 'UNKNOWN_RECEIPT') setUndo({ status: 'nothing' });
      // Files came back but the receipt was not updated: what came back is said, with the error.
      else if (res.data) setUndo({ status: 'done', data: res.data, error: res.error });
      else {
        console.error('[scenario] the undo was refused:', res.error);
        setUndo({ status: 'failed', error: res.error });
      }
    } catch (err) {
      console.error('[scenario] the undo failed:', err);
      setUndo({ status: 'failed', error: err instanceof Error ? err.message : String(err) });
    }
  };

  // Opened by main: `dialog:openInOS` only REVEALS a folder in its parent (doc 170), this opens the folder itself.
  const openFolder = async () => {
    if (!root) return;
    try {
      const res = await withIpcTimeout(window.mnemo.scenario.filing({ op: 'openRoot', path: root }), 'scenario.filing.openRoot');
      if (res.success) setOpenError(null);
      else {
        console.warn('[scenario] could not open the course folder:', res.error);
        setOpenError(res.error);
      }
    } catch (err) {
      console.warn('[scenario] could not open the course folder:', err);
      setOpenError(err instanceof Error ? err.message : String(err));
    }
  };

  const undone = undo.status === 'done' ? undo.data : null;
  const back = undone?.back ?? [];
  const canUndo = canUndoFiling(filed) && undo.status !== 'nothing' && (undone === null || undone.complete !== true);

  return (
    <div data-testid="scenario-filed" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', color: CHOSEN_GREEN }}>
        <Check size={16} aria-hidden />{filed.moved.length > 0 ? t('scenario.filed.title') : t('scenario.filed.nothing')}
      </strong>
      <span>{t('scenario.filed.summary', { moved: filed.moved.length, left: filed.left.length, unplaced: filed.unplaced })}</span>
      {bySubject.size > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {[...bySubject].map(([subject, n]) => <span key={subject} style={chipStyle}>{subject} · {n}</span>)}
        </div>
      )}
      {filed.created.length > 0 && <span style={{ fontSize: '12px' }}>{t('scenario.filed.created', { names: filed.created.join(', ') })}</span>}
      {filed.subjectErrors.map(e => (
        <span key={e.subject} style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{subjectErrorText(e.error, e.subject, t)}</span>
      ))}
      {filed.stopped && <span style={{ fontSize: '12px' }}>{t('scenario.filed.stopped')}</span>}
      {notRead.length > 0 && (
        <span data-testid="scenario-filed-not-read" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('scenario.filed.notRead', { names: notRead.join(', ') })}</span>
      )}
      {images && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('scenario.filed.imagesNote')}</span>}
      {filed.cloud === 'unchecked' && filed.moved.length > 0 && (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('scenario.filed.cloudUnchecked')}</span>
      )}
      {filed.left.length > 0 && (
        <ul data-testid="scenario-filed-left" style={{ listStyle: 'none', margin: 0, padding: 0, color: 'var(--text-muted)', fontSize: '12px' }}>
          {filed.left.map(l => (
            <li key={l.path} title={l.path}>
              {leafName(l.path)} · {t(LEFT_KEY[l.reason])}{l.error && l.reason === 'failed' ? ` (${errorWords(l.error, t)})` : ''}
            </li>
          ))}
        </ul>
      )}
      {undone && (
        <span data-testid="scenario-undone" style={{ fontSize: '12px' }}>
          {t('scenario.filed.undone', { back: back.length, gone: undone.gone?.length ?? 0, failed: undone.failed?.length ?? 0 })}
          {back.some(b => b.renamed) && ` ${t('scenario.filed.undoRenamed', { count: back.filter(b => b.renamed).length })}`}
          {back.some(b => b.forgotten === null) && ` ${t('scenario.filed.undoMemory', { count: back.filter(b => b.forgotten === null).length })}`}
        </span>
      )}
      {undo.status === 'done' && undo.error && (
        <span style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{errorWords(undo.error, t)}</span>
      )}
      {undo.status === 'nothing' && <span data-testid="scenario-undo-nothing" style={{ fontSize: '12px' }}>{t('scenario.filed.undoNothing')}</span>}
      {undo.status === 'failed' && (
        <span style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{t('scenario.filed.undoFailed', { error: errorWords(undo.error, t) })}</span>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {canUndo && (
          <button
            type="button"
            disabled={undo.status === 'running'}
            onClick={() => { void runUndo(); }}
            title={t('scenario.filed.undoHint')}
            style={{ ...glassStyle, ...(undo.status === 'running' ? disabledStyle : {}) }}
          >
            {undo.status === 'running' ? t('scenario.filed.undoing') : undone ? t('scenario.filed.undoAgain') : t('scenario.filed.undo')}
          </button>
        )}
        {root && <button type="button" onClick={() => { void openFolder(); }} style={glassStyle}>{t('scenario.filed.open')}</button>}
      </div>
      {openError && <span style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>{t('scenario.filed.openFailed', { error: openError })}</span>}
      {canUndo && undo.status === 'idle' && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('scenario.filed.undoHint')}</span>}
    </div>
  );
}
