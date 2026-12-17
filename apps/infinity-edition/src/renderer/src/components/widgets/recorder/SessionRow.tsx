// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SessionRow — one recording in the library (doc 112 §14).
 *
 * The row says one status (a pill, decided by `libraryModel.rowStatus`), its
 * facts on one line (date, length, size, where it came from), and keeps its
 * actions behind ⋯ so the list reads as a list and not as a wall of icons.
 *
 * 🚨 The two destructive actions ask twice, in place: the first press arms
 * the item and says what will happen (« frees 109 MB »), the second does it.
 * The arm lapses after a few seconds, so a press left armed cannot be
 * completed by accident a minute later.
 *
 * The same row is also a TILE for the wide grid (doc 112 §18.1): a press
 * anywhere on it that is not another control opens it, a right-click opens the
 * ⋯ menu, and a tile still to transcribe carries its own Transcribe button.
 *
 * @module widgets/recorder/SessionRow
 */
import { type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type MutableRefObject, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Check, Download, FileAudio, FileText, Folder, FolderOpen, Loader2, Mic, MoreHorizontal, Pencil, Square, Trash2, Vault, VolumeX,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { RenameField } from './RenameField';
import { formatDuration, formatSize, formatStartedAt, sessionBytes, sessionDurationMs } from './recorderModel';
import { jobFraction } from './transcriptModel';
import { canDeleteAudio, hasAudio, type RowStatus } from './libraryModel';
import SessionPlayerBar from './SessionPlayerBar';

/** How long an armed destructive item waits for its second press. */
const ARM_MS = 5_000;

const PILL_CLASS: Record<RowStatus, string> = {
  recording: 'rec-pill rec-pill-warn',
  transcribing: 'rec-pill rec-pill-work',
  queued: 'rec-pill rec-pill-work',
  failed: 'rec-pill rec-pill-warn',
  transcribed: 'rec-pill rec-pill-ok',
  pending: 'rec-pill',
  interrupted: 'rec-pill rec-pill-warn',
  broken: 'rec-pill rec-pill-warn',
};

type T = ReturnType<typeof useI18n>['t'];

export interface SessionRowProps {
  session: RecordingSession;
  status: RowStatus;
  queueItem: RecorderQueueItem | null;
  /** The job in flight, for this row's progress when it is the one transcribing. */
  job: TranscribeJob | null;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  renaming: boolean;
  onRenameStart: () => void;
  onRenameDone: (next: string | null) => void;
  onOpen: () => void;
  /** Null when this row cannot be transcribed from here (no model, no audio, busy). */
  onTranscribe: (() => void) | null;
  onExport: (() => void) | null;
  onReveal: () => void;
  onDelete: () => void;
  onDeleteAudio: () => void;
  /**
   * A recording is running somewhere: nothing plays from the list. The other
   * side is captured from the system's OUTPUT, so a recording heard now would
   * land on that track as if the other person had said it (doc 112 §15.4).
   */
  listenBlocked?: boolean;
  /**
   * Stops the transcription of this row, drawn only while it is the one
   * transcribing. While the line runs, main stops the line with it: the next
   * file starting a second later would read as the button not working.
   */
  onCancelTranscribe?: (() => void) | null;
  /**
   * `tile` lays the same row out as a card for the wide grid (doc 112 §18).
   * One component and two stylesheets: the ⋯ menu, the pill, the player and
   * the rename live once, so a row and a tile can never disagree.
   */
  variant?: 'row' | 'tile';
  /** Starts a drag towards a folder. Absent = this row cannot be moved (recording, unreadable). */
  onDragStart?: (e: ReactDragEvent) => void;
  /** This row is in the air (alone or with the selection): drawn faded. */
  dragging?: boolean;
  /** The folder it is in, said on the row when the list is flat (a search across folders). */
  folderName?: string;
}

type Armed = 'audio' | 'delete' | null;

/** The row's facts, each one element, laid out by the variant. */
interface Facts {
  pillEl: ReactNode; dateEl: ReactNode; folderEl: ReactNode; durationEl: ReactNode;
  sizeEl: ReactNode; transcriptEl: ReactNode; filedEl: ReactNode; sourceEl: ReactNode;
}

function pillTextOf(t: T, status: RowStatus, fraction: number | null): string {
  return status === 'transcribing' && fraction !== null
    ? `${t('recorder.ui.status.transcribing')} ${Math.round(fraction * 100)} %`
    : t(`recorder.ui.status.${status}`);
}

function sizeElOf(t: T, s: RecordingSession, audio: boolean, bytes: number | null): ReactNode {
  return audio
    ? <span>{formatSize(bytes)}</span>
    : !s.broken ? (
      <span className="rec-badge" data-testid={`no-audio-${s.id}`}>
        <VolumeX size={11} /> {t('recorder.ui.audioRemoved')}
      </span>
    ) : null;
}

// The facts, written once and laid out by the variant: a row keeps them on
// one line, a tile splits them into what it IS (date, length, size) and
// what state it is in (status, folder, transcript, vault, where it came from).
function factsOf(p: SessionRowProps, t: T, lang: string, fraction: number | null, audio: boolean, bytes: number | null): Facts {
  const s = p.session;
  return {
    pillEl: <span className={PILL_CLASS[p.status]} data-testid={`status-${s.id}`}>{pillTextOf(t, p.status, fraction)}</span>,
    // 🚨 A named recording keeps its date: it tells two « Point équipe » apart.
    // Not printed when the title IS the date.
    dateEl: s.label ? <span>{formatStartedAt(s.startedAt, lang)}</span> : null,
    folderEl: p.folderName ? (
      <span className="rec-badge" data-testid={`folder-of-${s.id}`}>
        <Folder size={11} /> {p.folderName}
      </span>
    ) : null,
    durationEl: <span>{formatDuration(sessionDurationMs(s))}</span>,
    sizeEl: sizeElOf(t, s, audio, bytes),
    transcriptEl: s.transcript ? <span className="rec-badge"><FileText size={11} /></span> : null,
    filedEl: s.filed ? <span className="rec-badge" title={t('recorder.batch.filed')}><Vault size={11} /></span> : null,
    sourceEl: (
      <span>
        {s.imported ? t('recorder.importedBadge')
          : s.systemAudio ? t('recorder.twoTracks') : t('recorder.oneTrack')}
      </span>
    ),
  };
}

function rowClass(p: SessionRowProps, tile: boolean, menuOpen: boolean): string {
  return `rec-row${tile ? ' rec-tile' : ''}${p.selected ? ' rec-selected' : ''}${p.dragging ? ' rec-dragging' : ''}${menuOpen ? ' rec-row-menu-open' : ''}`;
}

function SelectBox({ p, t }: { p: SessionRowProps; t: T }) {
  const s = p.session;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={p.selected}
      aria-label={t('recorder.ui.select')}
      data-testid={`select-${s.id}`}
      disabled={s.broken}
      className={`rec-check${p.selected ? ' rec-on' : ''}`}
      onClick={() => p.onToggleSelect(s.id)}
    >
      {p.selected && <Check size={12} strokeWidth={3} />}
    </button>
  );
}

function RowIcon({ status, imported }: { status: RowStatus; imported: boolean }) {
  return (
    <div className="rec-row-icon" aria-hidden>
      {status === 'transcribing'
        ? <Loader2 size={15} className="mnemo-spin" />
        : imported ? <FileAudio size={15} /> : <Mic size={15} />}
    </div>
  );
}

/** The line's verdict and main's own reason, on the row it is about. */
function QueueNotes({ p, t }: { p: SessionRowProps; t: T }) {
  const s = p.session;
  return (
    <>
      {p.status === 'failed' && p.queueItem?.error && (
        <div className="rec-row-note" data-testid={`queue-failed-${s.id}`}>
          {t('recorder.batch.failed')} <code>{p.queueItem.error}</code>
        </div>
      )}
      {p.queueItem?.fileError && (
        <div className="rec-row-note" data-testid={`file-failed-${s.id}`}>
          {t('recorder.batch.fileFailed')} <code>{p.queueItem.fileError}</code>
        </div>
      )}
    </>
  );
}

function OpenButton({ p, t, title, tile, facts, fraction }: {
  p: SessionRowProps; t: T; title: string; tile: boolean; facts: Facts; fraction: number | null;
}) {
  const s = p.session;
  const { pillEl, dateEl, folderEl, durationEl, sizeEl, transcriptEl, filedEl, sourceEl } = facts;
  return (
    <button
      type="button"
      className="rec-row-main"
      data-testid={`open-${s.id}`}
      disabled={s.broken}
      onClick={() => (p.selecting ? p.onToggleSelect(s.id) : p.onOpen())}
    >
      <div className="rec-row-title" title={title}>{title}</div>
      {tile ? (
        <>
          <div className="rec-row-meta rec-facts rec-tile-facts">{dateEl}{durationEl}{sizeEl}</div>
          <div className="rec-row-meta">{pillEl}{folderEl}{transcriptEl}{filedEl}{sourceEl}</div>
        </>
      ) : (
        // The status leads the meta line, never the right edge: a pill
        // beside the ⋯ left the title 39 px in a narrow window.
        <div className="rec-row-meta">
          {pillEl}{dateEl}{folderEl}{durationEl}{sizeEl}{transcriptEl}{filedEl}{sourceEl}
        </div>
      )}
      {p.status === 'transcribing' && (
        <div
          className={`rec-progress${fraction === null ? ' rec-progress-indeterminate' : ''}`}
          style={{ marginTop: 6 }}
          aria-hidden
        >
          <div className="rec-progress-fill" style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }} />
        </div>
      )}
      <QueueNotes p={p} t={t} />
    </button>
  );
}

function CancelButton({ id, onCancel, t }: { id: string; onCancel: () => void; t: T }) {
  return (
    <button
      type="button"
      className="rec-glass rec-icon-btn rec-danger-text"
      aria-label={t('recorder.cancelTranscribe')}
      title={t('recorder.cancelTranscribe')}
      data-testid={`cancel-${id}`}
      onClick={onCancel}
    >
      <Square size={13} />
    </button>
  );
}

interface RowMenuProps {
  p: SessionRowProps;
  t: T;
  bytes: number | null;
  armed: Armed;
  setArmed: (a: Armed) => void;
  closeMenu: () => void;
  menuRef: MutableRefObject<HTMLDivElement | null>;
}

/** The two destructive items: the first press arms, the second does it. */
function DangerItems({ p, t, bytes, armed, setArmed, closeMenu }: Omit<RowMenuProps, 'menuRef'>) {
  const s = p.session;
  return (
    <>
      {canDeleteAudio(s, p.status) && (
        <button
          type="button" role="menuitem" data-testid={`delete-audio-${s.id}`}
          className="rec-menu-item rec-danger-text"
          onClick={() => {
            if (armed !== 'audio') { setArmed('audio'); return; }
            closeMenu();
            p.onDeleteAudio();
          }}
        >
          <VolumeX size={13} />
          {armed === 'audio'
            ? t('recorder.ui.confirmFree', { size: formatSize(bytes) })
            : t('recorder.ui.deleteAudio')}
          {armed !== 'audio' && <span className="rec-menu-hint">{t('recorder.ui.keepsWords')}</span>}
        </button>
      )}
      {p.status !== 'recording' && (
        <button
          type="button" role="menuitem" data-testid={`delete-${s.id}`}
          className="rec-menu-item rec-danger-text"
          onClick={() => {
            if (armed !== 'delete') { setArmed('delete'); return; }
            closeMenu();
            p.onDelete();
          }}
        >
          <Trash2 size={13} />
          {armed === 'delete' ? t('recorder.confirmDelete') : t('recorder.delete')}
        </button>
      )}
    </>
  );
}

function RowMenu({ p, t, bytes, armed, setArmed, closeMenu, menuRef }: RowMenuProps) {
  const s = p.session;
  return (
    <div ref={menuRef} className="rec-menu rec-glass" role="menu" data-testid={`menu-panel-${s.id}`}>
      {!s.broken && (
        <button type="button" role="menuitem" className="rec-menu-item" onClick={() => { closeMenu(); p.onOpen(); }}>
          <FileText size={13} /> {t('recorder.ui.open')}
        </button>
      )}
      {!s.broken && p.status !== 'recording' && (
        <button type="button" role="menuitem" className="rec-menu-item" data-testid={`rename-${s.id}`}
          onClick={() => { closeMenu(); p.onRenameStart(); }}>
          <Pencil size={13} /> {t('recorder.rename')}
        </button>
      )}
      {p.onTranscribe && (
        <button type="button" role="menuitem" className="rec-menu-item" data-testid={`transcribe-${s.id}`}
          onClick={() => { closeMenu(); p.onTranscribe?.(); }}>
          <Mic size={13} /> {t(s.transcript ? 'recorder.retranscribe' : 'recorder.transcribe')}
        </button>
      )}
      {p.onExport && (
        <button type="button" role="menuitem" className="rec-menu-item" data-testid={`export-${s.id}`}
          onClick={() => { closeMenu(); p.onExport?.(); }}>
          <Download size={13} /> {t('recorder.exportMd')}
        </button>
      )}
      <button type="button" role="menuitem" className="rec-menu-item" onClick={() => { closeMenu(); p.onReveal(); }}>
        <FolderOpen size={13} /> {t('recorder.reveal')}
      </button>
      <div className="rec-menu-sep" />
      <DangerItems p={p} t={t} bytes={bytes} armed={armed} setArmed={setArmed} closeMenu={closeMenu} />
    </div>
  );
}

/** Whether this row's own player is drawn: never while selecting, recording, broken, without audio or while any recording runs. */
function listenable(p: SessionRowProps): boolean {
  const s = p.session;
  return !p.selecting && !p.listenBlocked && !s.broken && p.status !== 'recording' && hasAudio(s);
}

export default function SessionRow(p: SessionRowProps) {
  const { t, lang } = useI18n();
  const s = p.session;
  const [menuOpen, setMenuOpen] = useState(false);
  const [armed, setArmed] = useState<Armed>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useDismissOnOutside(menuOpen, () => { setMenuOpen(false); setArmed(null); }, [menuRef, triggerRef]);

  // An armed item lapses on its own (rule 10: the timer is cleared).
  useEffect(() => {
    if (!armed) return undefined;
    const h = window.setTimeout(() => setArmed(null), ARM_MS);
    return () => window.clearTimeout(h);
  }, [armed]);

  const title = s.label || formatStartedAt(s.startedAt, lang);
  const bytes = sessionBytes(s);
  const audio = hasAudio(s);
  const fraction = p.status === 'transcribing' ? jobFraction(p.job) : null;
  const closeMenu = () => { setMenuOpen(false); setArmed(null); };
  const tile = p.variant === 'tile';
  const facts = factsOf(p, t, lang, fraction, audio, bytes);

  // A right-click opens the same menu as ⋯: one menu, two ways in. Not
  // while a name is typed (the field's own menu is where paste lives), and
  // not while selecting (no menu is drawn then).
  const onContextMenu = (e: ReactMouseEvent) => {
    if (p.renaming || p.selecting) return;
    e.preventDefault();
    e.stopPropagation();
    setArmed(null);
    setMenuOpen(true);
  };

  return (
    <div
      data-testid={`session-${s.id}`}
      className={rowClass(p, tile, menuOpen)}
      // 🚨 Not while a name is being typed: a draggable ancestor takes the
      // pointer from the text field, and the caret could not be placed.
      draggable={!!p.onDragStart && !p.renaming}
      onDragStart={p.onDragStart && !p.renaming ? p.onDragStart : undefined}
      onContextMenu={onContextMenu}
    >
      {p.selecting && <SelectBox p={p} t={t} />}

      <RowIcon status={p.status} imported={!!s.imported} />

      {/* 🚨 The field REPLACES the open button rather than sitting inside it:
          an input nested in a button is invalid, and the click that puts the
          caret where somebody wants it would open the recording instead. */}
      {p.renaming ? (
        <div className="rec-row-rename" style={{ flex: 1, minWidth: 0 }}>
          <RenameField
            initial={s.label ?? ''}
            placeholder={formatStartedAt(s.startedAt, lang)}
            label={t('recorder.rename')}
            testId={`rename-input-${s.id}`}
            onDone={p.onRenameDone}
          />
        </div>
      ) : (
        <OpenButton p={p} t={t} title={title} tile={tile} facts={facts} fraction={fraction} />
      )}

      {/* On a tile, transcribing is a button you can hit, not an entry two
          clicks deep: what is left to do is what the tile is for. */}
      {tile && !p.selecting && !p.renaming && p.onTranscribe && !s.transcript && (
        <button
          type="button"
          className="rec-glass rec-primary rec-tile-go"
          data-testid={`tile-transcribe-${s.id}`}
          onClick={() => p.onTranscribe?.()}
        >
          <Mic size={14} /> {t('recorder.transcribe')}
        </button>
      )}

      <div className="rec-row-actions">
        {!p.selecting && p.status === 'transcribing' && p.onCancelTranscribe && (
          <CancelButton id={s.id} onCancel={p.onCancelTranscribe} t={t} />
        )}
        {/* Listen without opening it. Not while it is still being written,
            not once its audio was removed: a play that can only fail is a
            dead control. */}
        {listenable(p) && (
          <SessionPlayerBar session={s} compact />
        )}
        {!p.selecting && (
          <div className="rec-menu-anchor">
            <button
              ref={triggerRef}
              type="button"
              className="rec-glass rec-icon-btn"
              aria-label={t('recorder.ui.actions')}
              title={t('recorder.ui.actions')}
              aria-expanded={menuOpen}
              data-testid={`menu-${s.id}`}
              onClick={() => { setMenuOpen(o => !o); setArmed(null); }}
            >
              <MoreHorizontal size={15} />
            </button>
            {menuOpen && (
              <RowMenu p={p} t={t} bytes={bytes} armed={armed} setArmed={setArmed} closeMenu={closeMenu} menuRef={menuRef} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
