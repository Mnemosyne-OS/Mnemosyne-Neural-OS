// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderWidget — record a conversation held on this machine, import audio,
 * and keep a library of transcripts.
 *
 * One button, two tracks: the microphone (you) and the system mix (everyone
 * else — Meet, WhatsApp, Telegram, Discord, a video). No per-app integration
 * exists or is needed: the loopback is the OS output, whatever produced it.
 *
 * ## What this surface must always say
 *
 * 🚨 A recording is running. There is a red pulse and a running clock the
 * whole time, and the window cannot be closed by accident while it records —
 * a capture the human has forgotten about is the failure that matters here.
 *
 * 🎭 Whether the other side is being captured, and when it is not, WHY. Three
 * refusals with three different next steps (this platform cannot, the request
 * was refused, the stream carried no audio) never collapse into one grey line.
 *
 * ⚖️ Recording people who are not at this keyboard is their data. The notice
 * says the one true thing — the other participants cannot see this indicator.
 *
 * ## The library (doc 112 §14)
 *
 * The list is a library: search, filters with their counts, a selection for
 * acting on many, a status pill per row, actions behind ⋯, and a way to give
 * the disk back once the words are safe (delete the WAV copy, keep the
 * transcript). The whole library is the drop target. Rule 11: it says
 * « loading », « could not read », « empty » and « no match » as four states.
 *
 * ## Folders (doc 112 §18)
 *
 * A folder is a batch made by hand (`batches.json`, one fact in one place).
 * Recordings move in and out by dragging them onto a folder, or with « Move
 * to ▾ » on a selection. A window wide enough lays the library out as tiles,
 * folders in a sidebar that stays in view while the grid scrolls; a narrow
 * one keeps the list, where a folder is a card that takes a drop.
 *
 * ## Two modes (doc 249 §6)
 *
 * A conversation, or a music take: the computer's sound alone, at the sound
 * card's rate, in stereo, one WAV. In music mode the library gives way to the
 * list of takes (MusicTakes), which plays a take and opens its folder and
 * offers no transcription: a music take never reaches the Whisper path.
 *
 * ## Two views, one widget
 *
 * The library, and one recording read as a conversation (TranscriptPanel).
 * Not a second window: a transcript belongs to the recording it came from.
 */
import { type ReactNode, type RefObject, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import WidgetShell from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import {
  CheckSquare, FilePlus2, FileAudio, FolderPlus, Loader2, RotateCcw, Search, Square as SquareIcon, Trash2, Upload, VolumeX, X,
} from 'lucide-react';
import { RenameField } from './recorder/RenameField';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import { useRecorder, type UseRecorder } from './recorder/useRecorder';
import { useAudioImport } from './recorder/useAudioImport';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { OPEN_RECORDER_EVENT, consumeRecordRequest } from '../../lib/recorderDeepLink';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import {
  VOICEPRINT_CHANGED_EVENT, formatSize, formatStartedAt, musicFormatLabel, pickTranscribeModel, readTranscribeModelPref,
  sessionBytes,
} from './recorder/recorderModel';
import {
  ROOT_FOLDER, folderOf, folderTarget, folderTitle, groupSessions, idsThatMove, queueItemFor, sortFoldersByTitle,
} from './recorder/batchModel';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import { useFolderDrag } from './recorder/useFolderDrag';
import {
  LIBRARY_FILTERS, audioOnDisk, canDeleteAudio, canTranscribe, filterCounts, matchesFilter, matchesQuery,
  rowStatus, type LibraryFilter, type RowStatus,
} from './recorder/libraryModel';
import { documentLabels, threadMarkdown, threadOf } from './recorder/transcriptDocument';
import { RECORDER_CSS } from './recorder/recorderCss';
import QueueBar from './recorder/QueueBar';
import BatchGroup from './recorder/BatchGroup';
import CaptureCard from './recorder/CaptureCard';
import SessionRow from './recorder/SessionRow';
import RecorderFar from './recorder/RecorderFar';
import type { FarOpenTarget } from './recorder/farModel';
import LibraryTiles from './recorder/LibraryTiles';
import FolderMoveMenu from './recorder/FolderMoveMenu';
import MusicTakes from './recorder/MusicTakes';

/** Lazy: reading a transcript is a second gesture, and its search, highlight
 *  and excerpt player have no business in the bundle of a REC button. */
const TranscriptPanel = lazyWithRetry(() => import('./recorder/TranscriptPanel'), { name: 'TranscriptPanel' });

/** The filter chip last chosen, a comfort and nothing more (try/catch). */
const FILTER_KEY = 'mnemo:recorder_filter';

/**
 * From this width of the library, tiles and a sidebar of folders (doc 112 §18).
 * The window's own width decides, never a full-screen flag (§17): a sidebar of
 * 220 px and two tiles of 240 px is the narrowest grid that is still a grid.
 */
const TILES_MIN_PX = 820;

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

function readFilter(): LibraryFilter {
  try {
    const v = localStorage.getItem(FILTER_KEY);
    return (LIBRARY_FILTERS as readonly string[]).includes(v ?? '') ? v as LibraryFilter : 'all';
  } catch (err) {
    console.warn('[recorder] remembered filter unreadable:', err);
    return 'all';
  }
}

/**
 * How long a folder gesture may wait for main. A move can file transcripts
 * into a vault on the way, one file per recording, hence its longer wait.
 */
const FOLDER_CREATE_MS = 15_000;
const FOLDER_DELETE_MS = 30_000;
const FOLDER_MOVE_MS = 60_000;

type T = ReturnType<typeof useI18n>['t'];
type SysLine = { text: string; warn: boolean };
type AudioImport = ReturnType<typeof useAudioImport>;
type Notice = { text: string; bad: boolean };
type WithStatus = { s: RecordingSession; status: RowStatus };

/**
 * What the line says in music mode: what is captured and in which format,
 * or why nothing can be. Three states at rest (asking, cannot, ready), and
 * the three refusals of a start stay three sentences.
 */
function musicLineOf(r: UseRecorder, running: boolean, t: T, lang: string): SysLine {
  if (running) {
    if (r.systemAudioLive) {
      const format = musicFormatLabel(r.musicFormat, t, lang);
      return { text: format ? `${t('recorder.music.live')} · ${format}` : t('recorder.music.live'), warn: false };
    }
    // Opened is not recording: the stream exists and has carried nothing yet.
    // Not drawn as a refusal: every take passes through this state for its
    // first second (a chunk is a second long), and the flat meter beside it
    // already says nothing has arrived.
    return { text: t('recorder.music.waiting'), warn: false };
  }
  if (r.musicFailure === 'denied') return { text: t('recorder.music.denied'), warn: true };
  if (r.musicFailure === 'no-audio-track') return { text: t('recorder.music.noTrack'), warn: true };
  if (r.musicFailure === 'unsupported') return { text: t('recorder.music.unsupported'), warn: true };
  if (r.musicNothingCaptured) return { text: t('recorder.music.nothingCaptured'), warn: true };
  // 🎭 `caps === null` is « asking », never « cannot ».
  if (r.caps === null) return { text: t('recorder.probing'), warn: false };
  if (!r.caps.systemAudio) {
    return {
      text: t(r.caps.systemAudioReason === 'needs-macos-13' ? 'recorder.music.needsMacos13' : 'recorder.music.unsupported'),
      warn: true,
    };
  }
  return { text: t('recorder.music.ready'), warn: false };
}

/** What the system-audio line says right now. Never a bare "off". */
function systemAudioLineOf(r: UseRecorder, running: boolean, music: boolean, t: T, lang: string): SysLine {
  if (music) return musicLineOf(r, running, t, lang);
  if (running) {
    if (r.systemAudioLive) return { text: t('recorder.systemAudioLive'), warn: false };
    // 🚨 Opened is not the same fact as recording. A stream whose backend is
    // not there (every Linux is told "yes" by platformSupportsLoopback,
    // without anything being asked) hands back a track that never delivers —
    // and both other sentences here would be wrong about it: one claims the
    // other side is being recorded, the other blames a choice nobody made.
    if (r.systemAudioSilent) return { text: t('recorder.systemAudioNoSound'), warn: true };
    if (r.systemAudioFailure === 'denied') return { text: t('recorder.systemAudioDenied'), warn: true };
    if (r.systemAudioFailure === 'no-audio-track') return { text: t('recorder.systemAudioNoTrack'), warn: true };
    if (r.systemAudioFailure === 'unsupported') return { text: t('recorder.systemAudioUnsupported'), warn: true };
    return { text: t('recorder.systemAudioSkipped'), warn: false };
  }
  if (r.caps === null) return { text: t('recorder.probing'), warn: false };
  if (!r.caps.systemAudio) {
    // An old Mac has an answer it can act on; another platform does not.
    return {
      text: t(r.caps.systemAudioReason === 'needs-macos-13'
        ? 'recorder.systemAudioNeedsMacos13'
        : 'recorder.systemAudioUnsupported'),
      warn: true,
    };
  }
  return { text: t('recorder.systemAudioReady'), warn: false };
}

/** The import in flight, said with its name (and its rank when there are several). */
function importLabelOf(imp: AudioImport, t: T): string | null {
  return imp.busyName
  ? (imp.progress && imp.progress.total > 1
    ? t('recorder.importProgress', { done: String(imp.progress.done + 1), total: String(imp.progress.total), name: imp.busyName })
    : t('recorder.importing', { name: imp.busyName }))
  : null;
}

/** Closing while recording: keep it, or stop and close. */
function CloseConfirm({ setConfirmClose, onStopAndClose, t }: {
  setConfirmClose: (v: boolean) => void; onStopAndClose: () => void; t: T;
}) {
  return (
    <div className="rec-bulk rec-glass" style={{ borderColor: 'var(--accent-danger)' }}>
      <span className="rec-bulk-count">{t('recorder.closeWhileRecording')}</span>
      <button type="button" className="rec-glass" onClick={() => setConfirmClose(false)}>{t('recorder.keepRecording')}</button>
      <button type="button" className="rec-glass rec-danger" onClick={onStopAndClose}>{t('recorder.stopAndClose')}</button>
    </div>
  );
}

/** The import: the drop hint, the file in flight, and the refusals per file. */
function ImportLines({ imp, importLabel, t }: { imp: AudioImport; importLabel: string | null; t: T }) {
  return (
    <>
      {imp.over && (
        <div className="rec-drop" aria-hidden>
          <Upload size={22} /> {t('recorder.ui.dropHere')}
        </div>
      )}

      {importLabel && (
        <div className="rec-status-card rec-glass" role="status" data-testid="import-status">
          <div className="rec-status-row">
            <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--accent)' }} />
            <span className="rec-status-text">{importLabel}</span>
          </div>
          <div className={`rec-progress${imp.progress && imp.progress.total > 1 ? '' : ' rec-progress-indeterminate'}`} aria-hidden>
            <div className="rec-progress-fill" style={imp.progress && imp.progress.total > 1
              ? { width: `${Math.round((imp.progress.done / imp.progress.total) * 100)}%` } : undefined} />
          </div>
        </div>
      )}
      {/* 🎭 Per FILE, with the reason main gave: a batch where one file
          failed still imported the others. */}
      {imp.failed.length > 0 && (
        <div className="rec-line rec-line-warn" data-testid="import-failed" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          {imp.failed.map((f, i) => (
            <div key={`${f.name}-${i}`}>{t('recorder.importFailed', { name: f.name })} <code>{f.error}</code></div>
          ))}
        </div>
      )}
      {imp.truncated.length > 0 && (
        <div className="rec-line rec-line-warn" data-testid="import-truncated" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          {imp.truncated.map(f => (
            <div key={f.name}>{t('recorder.importTruncated', { name: f.name, kept: String(f.kept), found: String(f.found) })}</div>
          ))}
        </div>
      )}
      {imp.batchError && (
        <div className="rec-line rec-line-warn" data-testid="import-batch-error">
          {t('recorder.importBatchError')} <code>{imp.batchError}</code>
        </div>
      )}
    </>
  );
}

/** The outcome of the last library gesture, dismissable. */
function LibraryNotice({ notice, setNotice, t }: {
  notice: Notice; setNotice: (v: Notice | null) => void; t: T;
}) {
  return (
    <div className={`rec-status-card rec-glass`} role="status" data-testid="library-notice">
      <div className="rec-status-row">
        <span className="rec-status-text" style={{ whiteSpace: 'normal', color: notice.bad ? 'var(--accent-danger-text)' : undefined }}>
          {notice.text}
        </span>
        <button type="button" className="rec-glass rec-icon-btn" aria-label={t('recorder.queue.dismiss')}
          title={t('recorder.queue.dismiss')} onClick={() => setNotice(null)}>
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

/** The library title, its count and size on disk, new folder, select. */
function LibraryHead({ r, disk, tilesShown, setCreating, selecting, endSelection, setSelecting, t }: {
  r: UseRecorder; disk: ReturnType<typeof audioOnDisk>; tilesShown: boolean; setCreating: (v: boolean) => void;
  selecting: boolean; endSelection: () => void; setSelecting: (v: boolean) => void; t: T;
}) {
  return (
    <div className="rec-lib-head">
      <span className="rec-lib-title">{t('recorder.sessions')}</span>
      {r.listState === 'ready' && r.sessions.length > 0 && (
        <span className="rec-lib-meta" data-testid="library-meta">
          {r.sessions.length}
          {disk && disk.bytes > 0 && ` · ${disk.partial ? '≥ ' : ''}${t('recorder.ui.onDisk', { size: formatSize(disk.bytes) })}`}
        </span>
      )}
      <span className="rec-spacer" />
      {/* The tiles' sidebar has its own « New folder »; wherever the list is drawn, this one. */}
      {!tilesShown && r.listState === 'ready' && (
        <button
          type="button"
          className="rec-glass rec-icon-btn"
          aria-label={t('recorder.folder.new')}
          title={t('recorder.folder.new')}
          data-testid="folder-create"
          onClick={() => setCreating(true)}
        >
          <FolderPlus size={15} />
        </button>
      )}
      {r.sessions.length > 0 && (
        <button
          type="button"
          className={`rec-glass rec-icon-btn${selecting ? ' rec-chosen' : ''}`}
          aria-pressed={selecting}
          aria-label={t('recorder.ui.select')}
          title={t('recorder.ui.select')}
          data-testid="select-toggle"
          onClick={() => (selecting ? endSelection() : setSelecting(true))}
        >
          <CheckSquare size={15} />
        </button>
      )}
    </div>
  );
}

/** Search and the filter chips. */
function LibraryToolbar({ query, setQuery, filter, setFilter, counts, t }: {
  query: string; setQuery: (v: string) => void; filter: LibraryFilter; setFilter: (f: LibraryFilter) => void;
  counts: ReturnType<typeof filterCounts>; t: T;
}) {
  return (
    <div className="rec-toolbar">
      <label className="rec-search rec-glass">
        <Search size={13} style={{ color: 'var(--text-muted)' }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('recorder.ui.search')}
          aria-label={t('recorder.ui.search')}
          data-testid="library-search"
        />
        {query && (
          <button type="button" aria-label={t('recorder.queue.dismiss')} onClick={() => setQuery('')}
            style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
            <X size={12} />
          </button>
        )}
      </label>
      <div className="rec-chips" role="radiogroup" aria-label={t('recorder.ui.filter')}>
        {LIBRARY_FILTERS.filter(f => f === 'all' || counts[f] > 0 || filter === f).map(f => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={filter === f}
            data-testid={`filter-${f}`}
            className={`rec-glass rec-chip${filter === f ? ' rec-chosen' : ''}`}
            onClick={() => setFilter(f)}
          >
            {t(`recorder.ui.filters.${f}`)} <span className="rec-chip-count">{counts[f]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** What can be done to the selection: move, transcribe, free, delete (each armed once). */
function BulkBar({
  selected, visible, setSelected, bulkDelete, foldersByTitle, titleOf, working, endSelection, moveTo, bulkTranscribe, engineFree,
  transcribeMany, bulkAudio, bulkArmed, setBulkArmed, deleteAudio, bulkAudioBytes, deleteSessions, t,
}: {
  selected: Set<string>; visible: WithStatus[]; setSelected: (v: Set<string>) => void; bulkDelete: string[];
  foldersByTitle: RecorderBatch[]; titleOf: (b: RecorderBatch) => string; working: boolean; endSelection: () => void;
  moveTo: (ids: string[], folderId: string | null) => Promise<void>; bulkTranscribe: string[]; engineFree: boolean;
  transcribeMany: (ids: string[]) => Promise<void>; bulkAudio: WithStatus[]; bulkArmed: 'audio' | 'delete' | null;
  setBulkArmed: (v: 'audio' | 'delete' | null) => void; deleteAudio: (ids: string[]) => Promise<void>;
  bulkAudioBytes: number; deleteSessions: (ids: string[]) => Promise<void>; t: T;
}) {
  return (
    <div className="rec-bulk rec-glass" data-testid="bulk-bar">
      <span className="rec-bulk-count">{t('recorder.ui.selected', { n: String(selected.size) })}</span>
      <button type="button" className="rec-glass"
        onClick={() => setSelected(new Set(visible.filter(({ s }) => !s.broken).map(({ s }) => s.id)))}>
        <SquareIcon size={12} /> {t('recorder.ui.selectAll')}
      </button>
      {bulkDelete.length > 0 && (
        <FolderMoveMenu
          folders={foldersByTitle}
          titleOf={titleOf}
          disabled={working}
          onMove={(folderId) => { const ids = [...bulkDelete]; endSelection(); void moveTo(ids, folderId); }}
        />
      )}
      {bulkTranscribe.length > 0 && (
        <button type="button" className="rec-glass rec-primary" data-testid="bulk-transcribe"
          disabled={working || !engineFree} title={!engineFree ? t('recorder.transcribingOther') : undefined}
          onClick={() => { void transcribeMany(bulkTranscribe); endSelection(); }}>
          {t('recorder.ui.transcribeN', { n: String(bulkTranscribe.length) })}
        </button>
      )}
      {bulkAudio.length > 0 && (
        <button type="button" data-testid="bulk-delete-audio" disabled={working}
          className={`rec-glass${bulkArmed === 'audio' ? ' rec-danger' : ''}`}
          onClick={() => {
            if (bulkArmed !== 'audio') { setBulkArmed('audio'); return; }
            const ids = bulkAudio.map(({ s }) => s.id);
            endSelection();
            void deleteAudio(ids);
          }}>
          <VolumeX size={12} />
          {bulkArmed === 'audio' ? t('recorder.ui.confirmFree', { size: formatSize(bulkAudioBytes) })
            : t('recorder.ui.deleteAudioN', { n: String(bulkAudio.length) })}
        </button>
      )}
      {bulkDelete.length > 0 && (
        <button type="button" data-testid="bulk-delete" disabled={working}
          className={`rec-glass${bulkArmed === 'delete' ? ' rec-danger' : ''}`}
          onClick={() => {
            if (bulkArmed !== 'delete') { setBulkArmed('delete'); return; }
            const ids = [...bulkDelete];
            endSelection();
            void deleteSessions(ids);
          }}>
          <Trash2 size={12} />
          {bulkArmed === 'delete' ? t('recorder.ui.confirmDeleteN', { n: String(bulkDelete.length) })
            : t('recorder.ui.deleteN', { n: String(bulkDelete.length) })}
        </button>
      )}
      <button type="button" className="rec-glass rec-icon-btn" aria-label={t('recorder.ui.cancel')}
        title={t('recorder.ui.cancel')} onClick={endSelection}>
        <X size={13} />
      </button>
    </div>
  );
}

/** A new folder, named in place. */
function FolderCreateRow({ createFolder, t }: { createFolder: (name: string | null) => Promise<void>; t: T }) {
  return (
    <div className="rec-row" data-testid="folder-create-row">
      <FolderPlus size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <RenameField
          initial=""
          placeholder={t('recorder.folder.namePlaceholder')}
          label={t('recorder.folder.new')}
          testId="folder-create-input"
          onDone={(name) => void createFolder(name)}
        />
      </div>
    </div>
  );
}

/** The list: loading, failed, empty, nothing matches, folded by folder, or flat. */
function LibraryList({
  rootLit, tilesShown, drag, narrowed, r, imp, visible, groupedRows, renderRow, renderBatch, folderNameOf, t,
}: {
  rootLit: boolean; tilesShown: boolean; drag: ReturnType<typeof useFolderDrag>; narrowed: boolean; r: UseRecorder;
  imp: AudioImport; visible: WithStatus[]; groupedRows: ReturnType<typeof groupSessions> | null;
  renderRow: (s: RecordingSession, variant?: 'row' | 'tile', folderName?: string) => ReactNode;
  renderBatch: (batch: RecorderBatch, sessions: RecordingSession[], asHeader?: boolean) => ReactNode;
  folderNameOf: (s: RecordingSession) => string | undefined; t: T;
}) {
  return (
    <div
      className={`rec-list${rootLit ? ' rec-drop-over' : ''}`}
      data-testid="library-list"
      ref={tilesShown ? undefined : drag.zoneRef}
      // 🚨 A flat search result carries an EMPTY target: a drop between two
      // results must not take a recording out of its folder.
      {...folderTarget(narrowed ? '' : ROOT_FOLDER)}
    >
      {r.listState === 'loading' ? (
        <div data-testid="library-loading" aria-busy="true" aria-label={t('recorder.ui.loading')}
          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="rec-skeleton" /><div className="rec-skeleton" /><div className="rec-skeleton" />
        </div>
      ) : r.listState === 'failed' ? (
        <div className="rec-empty" data-testid="library-failed">
          <span>{t('recorder.ui.loadFailed')}</span>
          <button type="button" className="rec-glass" onClick={() => void r.refresh()}>
            <RotateCcw size={12} /> {t('recorder.ui.retry')}
          </button>
        </div>
      ) : r.sessions.length === 0 && r.batches.length === 0 ? (
        <div className="rec-empty" data-testid="library-empty">
          <div className="rec-empty-icon"><FileAudio size={20} /></div>
          <strong style={{ color: 'var(--text-primary)', fontSize: 13 }}>{t('recorder.noSessions')}</strong>
          <span>{t('recorder.importDrop')}</span>
          <div className="rec-toolbar" style={{ justifyContent: 'center' }}>
            <button type="button" className="rec-glass" onClick={imp.browse} disabled={imp.busyName !== null}>
              <FilePlus2 size={13} /> {t('recorder.ui.importFiles')}
            </button>
            <button type="button" className="rec-glass" onClick={imp.browseFolder} disabled={imp.busyName !== null}>
              <FolderPlus size={13} /> {t('recorder.importFolder')}
            </button>
          </div>
          <span style={{ fontSize: 10.5 }}>{t('recorder.importFormats')}</span>
        </div>
      ) : narrowed && visible.length === 0 ? (
        <div className="rec-empty" data-testid="library-no-match">
          <span>{t('recorder.noMatch')}</span>
        </div>
      ) : groupedRows ? (
        groupedRows.map(row => (row.kind === 'session' ? renderRow(row.session) : renderBatch(row.batch, row.sessions)))
      ) : (
        visible.map(({ s }) => renderRow(s, 'row', folderNameOf(s)))
      )}
    </div>
  );
}

/** The open recording, if it is still in the list. */
function openSessionOf(openId: string | null, sessions: RecordingSession[]): RecordingSession | null {
  return openId === null ? null : sessions.find(s => s.id === openId) ?? null;
}

/** What the window shows: the kind of the recording in flight, else the mode chosen. */
function isMusic(running: boolean, activeKind: UseRecorder['activeKind'], mode: UseRecorder['mode']): boolean {
  return (running ? activeKind : mode) === 'music';
}

function isQueueLive(queue: RecorderQueueState | null): boolean {
  return !!queue && !queue.ended;
}

/** Batches fold the list only when nothing narrows it: a search result is a flat list. */
function isNarrowed(filter: LibraryFilter, query: string): boolean {
  return filter !== 'all' || query.trim() !== '';
}

/**
 * The tiles are drawn: a wide window, a library that has something, and a
 * search that found something. Everywhere else the list is drawn, and with
 * it the header's « New folder » — a wide EMPTY library must still offer one.
 */
function showsTiles(
  listState: UseRecorder['listState'], wide: boolean, sessions: number, batches: number, narrowed: boolean, visible: number,
): boolean {
  return listState === 'ready' && wide && (sessions > 0 || batches > 0) && !(narrowed && visible === 0);
}

/** Transcribing from a row: the engine is free and a model is installed. */
function isEngineFree(modelId: string, transcribing: UseRecorder['transcribing'], queueLive: boolean): boolean {
  return !!modelId && !transcribing && !queueLive;
}

/** What the selection allows: transcribe, free the audio (and how much), delete. */
function bulkOf(chosen: WithStatus[]) {
  const bulkTranscribe = chosen.filter(({ s, status }) => canTranscribe(s, status) && !s.transcript).map(({ s }) => s.id);
  const bulkAudio = chosen.filter(({ s, status }) => canDeleteAudio(s, status));
  const bulkAudioBytes = bulkAudio.reduce((n, { s }) => n + (sessionBytes(s) ?? 0), 0);
  const bulkDelete = chosen.filter(({ status }) => status !== 'recording').map(({ s }) => s.id);
  return { bulkTranscribe, bulkAudio, bulkAudioBytes, bulkDelete };
}

/** The library: the whole of it is the drop target. */
type LibraryProps = Parameters<typeof BulkBar>[0] & Parameters<typeof LibraryList>[0] & {
  libraryRef: (el: HTMLElement | null) => void; importLabel: string | null; nameOf: (sessionId: string) => string;
  stopQueue: () => Promise<void>; notice: Notice | null; setNotice: (v: Notice | null) => void;
  disk: ReturnType<typeof audioOnDisk>; setCreating: (v: boolean) => void; selecting: boolean; setSelecting: (v: boolean) => void;
  query: string; setQuery: (v: string) => void; filter: LibraryFilter; setFilter: (f: LibraryFilter) => void;
  counts: ReturnType<typeof filterCounts>; creating: boolean; createFolder: (name: string | null) => Promise<void>;
  folder: string | null; setFolder: (id: string | null) => void;
};
function Library({
  libraryRef, imp, importLabel, r, nameOf, stopQueue, notice, setNotice, disk, tilesShown, setCreating,
  selecting, endSelection, setSelecting, query, setQuery, filter, setFilter, counts, selected, visible,
  setSelected, bulkDelete, foldersByTitle, titleOf, working, moveTo, bulkTranscribe, engineFree,
  transcribeMany, bulkAudio, bulkArmed, setBulkArmed, deleteAudio, bulkAudioBytes, deleteSessions, creating,
  createFolder, narrowed, folder, setFolder, renderRow, renderBatch, drag, rootLit, groupedRows,
  folderNameOf, t,
}: LibraryProps) {
  return (
    <div className="rec-library" ref={libraryRef} data-testid="import-zone">
      <ImportLines imp={imp} importLabel={importLabel} t={t} />

      {r.queue && (
        <QueueBar queue={r.queue} job={r.transcribing} nameOf={nameOf} onStop={() => void stopQueue()} />
      )}

      {notice && <LibraryNotice notice={notice} setNotice={setNotice} t={t} />}

      <LibraryHead
        r={r} disk={disk} tilesShown={tilesShown} setCreating={setCreating} selecting={selecting}
        endSelection={endSelection} setSelecting={setSelecting} t={t}
      />

      {r.batchesUnreadable && (
        <div className="rec-line rec-line-warn" data-testid="batches-unreadable">{t('recorder.batchesUnreadable')}</div>
      )}

      {r.sessions.length > 0 && (
        <LibraryToolbar query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} counts={counts} t={t} />
      )}

      {selecting && (
        <BulkBar
          selected={selected} visible={visible} setSelected={setSelected} bulkDelete={bulkDelete} foldersByTitle={foldersByTitle}
          titleOf={titleOf} working={working} endSelection={endSelection} moveTo={moveTo} bulkTranscribe={bulkTranscribe}
          engineFree={engineFree} transcribeMany={transcribeMany} bulkAudio={bulkAudio} bulkArmed={bulkArmed}
          setBulkArmed={setBulkArmed} deleteAudio={deleteAudio} bulkAudioBytes={bulkAudioBytes} deleteSessions={deleteSessions} t={t}
        />
      )}

      {creating && !tilesShown && <FolderCreateRow createFolder={createFolder} t={t} />}

      {tilesShown ? (
        <LibraryTiles
          sessions={r.sessions}
          visible={visible.map(({ s }) => s)}
          narrowed={narrowed}
          folders={foldersByTitle}
          folder={folder}
          onFolder={(id) => { setFolder(id); if (narrowed) { setQuery(''); setFilter('all'); } }}
          titleOf={titleOf}
          renderTile={(s, folderName) => renderRow(s, 'tile', folderName)}
          renderHeader={(batch, members) => renderBatch(batch, members, true)}
          over={drag.over}
          rootLit={rootLit}
          zoneRef={drag.zoneRef}
          creating={creating}
          onCreateStart={() => setCreating(true)}
          onCreateDone={(name) => void createFolder(name)}
        />
      ) : (
      <LibraryList
        rootLit={rootLit} tilesShown={tilesShown} drag={drag} narrowed={narrowed} r={r} imp={imp} visible={visible}
        groupedRows={groupedRows} renderRow={renderRow} renderBatch={renderBatch} folderNameOf={folderNameOf} t={t}
      />
      )}

      {/* The cost of an import, said where the gesture is made (§7.5e). */}
      <div className="rec-line" data-testid="import-note">{t('recorder.importNote')}</div>
    </div>
  );
}

export default function RecorderWidget({
  id, initialX, initialY, zIndex, canvasRef, others,
  onFocus, onClose, onDragEnd, onResizeEnd, onGuide,
}: Props) {
  const { t, lang } = useI18n();
  const r = useRecorder();
  const imp = useAudioImport(r.refresh);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /**
   * A meeting card asked to record ITS appointment (doc 154 lot 1). Read on
   * mount (the card opened this window) and on the event (it was already
   * open). Waits for the capabilities: starting before them would record
   * without the other side's audio on a machine that has it.
   */
  const startRef = useRef(r.start);
  startRef.current = r.start;
  const activeRef = useRef(r.active);
  activeRef.current = r.active;
  const capsKnown = r.caps !== null || r.error !== null;
  /** A card asked while a recording was already running: said on screen, never silently dropped. */
  const [alreadyRecording, setAlreadyRecording] = useState(false);
  useEffect(() => { if (!r.active) setAlreadyRecording(false); }, [r.active]);
  useEffect(() => {
    if (!capsKnown) return;
    const take = () => {
      const req = consumeRecordRequest();
      if (!req) return;
      if (activeRef.current) {
        console.info('[Recorder] a meeting card asked to record while a recording runs: the running one is kept');
        setAlreadyRecording(true);
        return;
      }
      void startRef.current(req);
    };
    take();
    window.addEventListener(OPEN_RECORDER_EVENT, take);
    return () => window.removeEventListener(OPEN_RECORDER_EVENT, take);
  }, [capsKnown]);
  const [now, setNow] = useState(() => Date.now());

  const [confirmClose, setConfirmClose] = useState(false);
  /** Which row is being named. One at a time: two open fields are two
   *  answers to the same question. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The recording being read, if any. An id and not the row itself: the list
   *  is refreshed from main, and holding the object would show a stale copy. */
  const [openId, setOpenId] = useState<string | null>(null);
  /**
   * Where that recording opens: its thread, or straight on its summary page or
   * its tasks button, when the press came from afar (doc 112 §17.2). `n` keys
   * the panel, so a press from afar on the recording already open still lands
   * on the view pressed instead of the one left on screen.
   */
  const [openAt, setOpenAt] = useState<{ where: FarOpenTarget; n: number }>({ where: 'thread', n: 0 });
  const openSession = useCallback((sessionId: string, where: FarOpenTarget = 'thread') => {
    setOpenId(sessionId);
    setOpenAt(prev => ({ where, n: prev.n + 1 }));
  }, []);
  /** Bumped when the « Ma voix » panel (Settings › Voice) changed the enrolled
   *  voice: the button below asks main again. Kept in the slot the inline
   *  panel's open flag held, so the hook order of a mounted recorder does not
   *  move under a hot reload. */
  const [voiceStamp, setVoiceStamp] = useState(0);
  /**
   * Whether a voice is enrolled AND calibrated.
   *
   * 🎭 null while the question is still out. Until it comes back the button is
   * not drawn at all — offering to set up something that may already be set up
   * is how an onboarding step becomes furniture nobody reads.
   */
  const [voiceReady, setVoiceReady] = useState<boolean | null>(null);
  const [voiceSamples, setVoiceSamples] = useState(0);
  /** The status could not be read. The entrance is still drawn (the panel says
   *  what failed); hiding it made the feature vanish without a word
   *  (verifier pass, 2026-09-25). */
  const [voiceUnread, setVoiceUnread] = useState(false);
  // Asked once, and again each time the « Ma voix » panel changes the enrolled
  // voice: the panel lives in Settings › Voice now, and the count on this
  // button would otherwise stay at the value read when the window opened.
  useEffect(function readVoiceCountAndFollowIt() {
    let live = true;
    const bump = () => setVoiceStamp(n => n + 1);
    window.addEventListener(VOICEPRINT_CHANGED_EVENT, bump);
    void window.mnemo.voiceprint.status().then((res) => {
      if (!live) return;
      if (!res.success || !res.data) {
        console.warn('[recorder] voiceprint status unreadable:', res.error ?? 'no data');
        setVoiceUnread(true);
        return;
      }
      setVoiceUnread(false);
      setVoiceReady(res.data.calibration.measured);
      setVoiceSamples(res.data.calibration.samples);
    }, (err: unknown) => {
      if (!live) return;
      console.warn('[recorder] voiceprint status failed:', err);
      setVoiceUnread(true);
    });
    return () => { live = false; window.removeEventListener(VOICEPRINT_CHANGED_EVENT, bump); };
  }, [voiceStamp]);
  const open = openSessionOf(openId, r.sessions);

  /** A recording that is no longer in the list cannot be read. Deleting the
   *  one on screen (from here or from another window) closes the panel rather
   *  than leaving a transcript of something that is gone. */
  useEffect(function closeAGoneTranscript() {
    if (openId !== null && !r.sessions.some(s => s.id === openId)) setOpenId(null);
  }, [openId, r.sessions]);

  // A clock only while something is counting.
  useEffect(() => {
    if (!r.active) return;
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [r.active]);

  const running = r.active !== null;
  const music = isMusic(running, r.activeKind, r.mode);

  /** Closing while recording asks first — the audio kept so far is safe either
   *  way, but a meeting cut short by a misclick is still a meeting lost. */
  const handleClose = () => {
    if (running && !confirmClose) { setConfirmClose(true); return; }
    onClose();
  };

  const sysLine = systemAudioLineOf(r, running, music, t, lang);

  // ── The library: search, filter, selection ─────────────────────────────
  const [query, setQuery] = useState('');
  const [filter, setFilterState] = useState<LibraryFilter>(readFilter);
  const setFilter = (f: LibraryFilter) => {
    setFilterState(f);
    try { localStorage.setItem(FILTER_KEY, f); } catch (err) {
      console.warn('[recorder] filter not remembered:', err);
    }
  };
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkArmed, setBulkArmed] = useState<'audio' | 'delete' | null>(null);
  const [working, setWorking] = useState(false);
  /** What the last library gesture did, or why not: one line, closable. */
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  /** The folder the wide view shows; null = the library. */
  const [folder, setFolder] = useState<string | null>(null);
  /** A folder name is being typed (one field, in whichever view is drawn). */
  const [creating, setCreating] = useState(false);
  /** The library's measured width: it decides tiles or list. 0 until measured = the list. */
  const [libEl, setLibEl] = useState<HTMLElement | null>(null);
  const [libWidth, setLibWidth] = useState(0);
  useEffect(function measureLibraryWidth() {
    if (!libEl) return undefined;
    // Read once now, so a window opened full screen draws its tiles at once.
    // 🪤 The LAYOUT width, never getBoundingClientRect: the window sits on a
    // zoomed board, and a measure in screen pixels would switch views on zoom.
    setLibWidth(libEl.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number') setLibWidth(w);
    });
    ro.observe(libEl);
    return () => ro.disconnect();
  }, [libEl]);
  const importZoneRef = imp.zoneRef;
  const libraryRef = useCallback((el: HTMLElement | null) => { importZoneRef(el); setLibEl(el); }, [importZoneRef]);
  const wide = libWidth >= TILES_MIN_PX;

  useEffect(() => {
    if (!bulkArmed) return undefined;
    const h = window.setTimeout(() => setBulkArmed(null), 5_000);
    return () => window.clearTimeout(h);
  }, [bulkArmed]);

  const queueLive = isQueueLive(r.queue);
  const batchName = useMemo(() => new Map(r.batches.map(b => [b.id, b.name ?? ''])), [r.batches]);
  const knownFolders = useMemo(() => new Set(r.batches.map(b => b.id)), [r.batches]);
  const titleOf = useCallback((b: RecorderBatch): string => folderTitle(b, t, lang), [t, lang]);
  const foldersByTitle = useMemo(() => sortFoldersByTitle(r.batches, titleOf), [r.batches, titleOf]);
  const folderById = useMemo(() => new Map(r.batches.map(b => [b.id, b])), [r.batches]);
  /** The folder a recording is in, named, for a flat result list. */
  const folderNameOf = (s: RecordingSession): string | undefined => {
    const b = s.batch ? folderById.get(s.batch) : undefined;
    return b ? titleOf(b) : undefined;
  };
  /** A folder that is gone (deleted here or elsewhere) is not shown: back to the library. */
  useEffect(function leaveAGoneFolder() {
    if (folder !== null && r.listState === 'ready' && !knownFolders.has(folder)) setFolder(null);
  }, [folder, knownFolders, r.listState]);
  const statusOf = useCallback((s: RecordingSession): RowStatus => rowStatus(s, {
    activeId: r.active?.id ?? null,
    transcribingId: r.transcribing?.sessionId ?? null,
    queueItem: queueItemFor(r.queue, s.id),
    queueLive,
  }), [r.active, r.transcribing, r.queue, queueLive]);

  const withStatus = useMemo(() => r.sessions.map(s => ({ s, status: statusOf(s) })), [r.sessions, statusOf]);
  const counts = useMemo(() => filterCounts(withStatus), [withStatus]);
  const visible = useMemo(() => withStatus.filter(({ s, status }) =>
    matchesFilter(s, status, filter) && matchesQuery(s, query, s.batch ? batchName.get(s.batch) : undefined)),
  [withStatus, filter, query, batchName]);
  const narrowed = isNarrowed(filter, query);
  const tilesShown = showsTiles(r.listState, wide, r.sessions.length, r.batches.length, narrowed, visible.length);
  const disk = useMemo(() => audioOnDisk(r.sessions), [r.sessions]);

  const models = r.readiness?.models ?? [];
  const modelId = pickTranscribeModel(models, readTranscribeModelPref());
  const engineFree = isEngineFree(modelId, r.transcribing, queueLive);

  const toggleSelect = (sid: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(sid)) next.delete(sid); else next.add(sid);
    return next;
  });
  const endSelection = () => { setSelecting(false); setSelected(new Set()); setBulkArmed(null); };
  const chosen = withStatus.filter(({ s }) => selected.has(s.id));
  const { bulkTranscribe, bulkAudio, bulkAudioBytes, bulkDelete } = bulkOf(chosen);

  /** Delete the WAV copy of these sessions and say what came of it. */
  const deleteAudio = useCallback(async function deleteAudioImpl(ids: string[]) {
    if (ids.length === 0) return;
    setWorking(true);
    setNotice(null);
    try {
      const res = await window.mnemo.recorder.deleteAudio(ids);
      if (!alive.current) return;
      if (!res.success || !res.data) { setNotice({ text: `${t('recorder.ui.removalFailed')} ${res.error ?? ''}`, bad: true }); return; }
      const failed = res.data.results.filter(x => !x.ok);
      const done = res.data.results.length - failed.length;
      const parts: string[] = [];
      if (done > 0) parts.push(t('recorder.ui.freed', { size: formatSize(res.data.freedBytes) }));
      const firstFailure = failed[0];
      if (firstFailure) parts.push(t('recorder.ui.notRemoved', { n: String(failed.length), error: firstFailure.error ?? '' }));
      setNotice({ text: parts.join(' '), bad: failed.length > 0 });
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setWorking(false);
      await r.refresh();
    }
  }, [r, t]);

  /** Delete whole sessions, one after another, then read the list once. */
  const deleteSessions = useCallback(async function deleteSessionsImpl(ids: string[]) {
    setWorking(true);
    setNotice(null);
    let failed = 0; let firstError = '';
    for (const sid of ids) {
      try {
        const res = await window.mnemo.recorder.delete(sid);
        if (!res.success) { failed++; firstError ||= res.error ?? 'DELETE_FAILED'; }
      } catch (err) {
        failed++; firstError ||= err instanceof Error ? err.message : String(err);
      }
    }
    if (alive.current) {
      setWorking(false);
      if (failed > 0) setNotice({ text: t('recorder.ui.notDeleted', { n: String(failed), error: firstError }), bad: true });
    }
    await r.refresh();
  }, [r, t]);

  /** The transcript as the export button writes it, saved where the person chooses. */
  const exportSession = useCallback(async function exportSessionImpl(s: RecordingSession) {
    try {
      const res = await window.mnemo.recorder.transcript(s.id);
      if (!alive.current) return;
      if (!res.success || res.data?.state !== 'ok') {
        setNotice({ text: `${t('recorder.transcriptUnreadable')} ${res.error ?? ''}`, bad: true });
        return;
      }
      const title = s.label || formatStartedAt(s.startedAt, lang);
      const words = documentLabels(t);
      const md = threadMarkdown(threadOf(res.data.transcript.lines), { me: words.me, them: words.them, solo: words.solo },
        title, { owner: words.owner, other: words.other });
      const path = await window.mnemo.dialog.showSaveDialog({
        defaultPath: `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      // Cancelling the picker is an answer, not a failure: nothing is said.
      if (!path || !alive.current) return;
      const saved = await window.mnemo.dialog.writeFile(path, md);
      if (!alive.current) return;
      setNotice(saved.success ? { text: `${t('recorder.exported')} ${path}`, bad: false }
        : { text: `${saved.error ?? 'EXPORT_FAILED'}`, bad: true });
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    }
  }, [lang, t]);

  /** Start the line on these sessions with the remembered model. */
  const transcribeMany = useCallback(async function transcribeManyImpl(ids: string[]) {
    if (!modelId || ids.length === 0) return;
    setWorking(true);
    try {
      const res = await window.mnemo.recorder.queueStart(ids, modelId);
      if (alive.current && !res.success) {
        setNotice({ text: res.error === 'ALREADY_TRANSCRIBING' ? t('recorder.transcribingOther')
          : `${t('recorder.transcribeFailed')} ${res.error ?? ''}`, bad: true });
      }
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setWorking(false);
    }
  }, [modelId, t]);

  /**
   * Move recordings into a folder, or out of every folder (`null`), and say
   * what came of it: how many moved, how many were filed into the folder's
   * vault on the way, and the first reason one could not.
   */
  const moveTo = useCallback(async function moveToImpl(ids: string[], folderId: string | null) {
    const moving = idsThatMove(ids, r.sessions, folderId, knownFolders);
    if (moving.length === 0) return;
    setWorking(true);
    setNotice(null);
    try {
      const res = await withDeadlineCode(
        window.mnemo.recorder.folders({ op: 'move', ids: moving, folderId }), 'FOLDERS_TIMEOUT', FOLDER_MOVE_MS);
      if (!alive.current) return;
      if (!res.success || !res.data) {
        setNotice({ text: t('recorder.folder.moveFailed', { error: res.error ?? '' }), bad: true });
        return;
      }
      const results = res.data.results ?? [];
      const failed = results.filter(x => !x.ok);
      const done = results.length - failed.length;
      const fileFailed = res.data.fileFailed ?? [];
      const target = folderId === null ? null : r.batches.find(b => b.id === folderId);
      const parts: string[] = [];
      if (done > 0) {
        parts.push(target ? t('recorder.folder.movedTo', { n: String(done), name: titleOf(target) })
          : t('recorder.folder.movedOut', { n: String(done) }));
      }
      if (res.data.filed) parts.push(t('recorder.folder.filedOnMove', { n: String(res.data.filed) }));
      const firstFileFailure = fileFailed[0];
      if (firstFileFailure) parts.push(`${t('recorder.batch.fileFailed')} ${firstFileFailure.error}`);
      const firstFailure = failed[0];
      if (firstFailure) parts.push(t('recorder.folder.notMoved', { n: String(failed.length), error: firstFailure.error ?? '' }));
      setNotice({ text: parts.join(' '), bad: failed.length > 0 || fileFailed.length > 0 });
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setWorking(false);
      await r.refresh();
    }
  }, [r, knownFolders, t, titleOf]);

  /** A folder named by a human. Nothing typed = nothing created (the field answers null). */
  const createFolder = useCallback(async function createFolderImpl(name: string | null) {
    setCreating(false);
    if (name === null || !name.trim()) return;
    try {
      const res = await withDeadlineCode(
        window.mnemo.recorder.folders({ op: 'create', name }), 'FOLDERS_TIMEOUT', FOLDER_CREATE_MS);
      if (alive.current && !res.success) setNotice({ text: t('recorder.folder.createFailed', { error: res.error ?? '' }), bad: true });
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      await r.refresh();
    }
  }, [r, t]);

  /** Delete a folder, keep its recordings. 🎭 PARTIAL is said with the count that could not leave. */
  const deleteFolder = useCallback(async function deleteFolderImpl(id: string) {
    setNotice(null);
    try {
      const res = await withDeadlineCode(
        window.mnemo.recorder.folders({ op: 'delete', id }), 'FOLDERS_TIMEOUT', FOLDER_DELETE_MS);
      if (!alive.current) return;
      if (!res.success) {
        const failed = res.data?.failed ?? [];
        setNotice({
          text: res.error === 'PARTIAL'
            ? t('recorder.folder.deletePartial', { n: String(failed.length), error: failed[0]?.error ?? '' })
            : t('recorder.folder.deleteFailed', { error: res.error ?? '' }),
          bad: true,
        });
      }
    } catch (err) {
      if (alive.current) setNotice({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      await r.refresh();
    }
  }, [r, t]);

  const drag = useFolderDrag(selected, (ids, folderId) => void moveTo(ids, folderId), !tilesShown);
  /** The library itself lights up as a target only for recordings that ARE in a folder. */
  const rootLit = drag.over === ROOT_FOLDER && !!drag.dragging?.some((id) => {
    const s = r.sessions.find(x => x.id === id);
    return !!s && folderOf(s, knownFolders) !== null;
  });

  /** The name a row shows, for the line's « 3/27 · <name> ». */
  const nameOf = (sessionId: string): string => {
    const s = r.sessions.find(x => x.id === sessionId);
    return s ? (s.label || formatStartedAt(s.startedAt, lang)) : sessionId;
  };
  const stopQueue = async () => {
    const res = await window.mnemo.recorder.queueStop();
    if (!res.success) console.warn('[recorder] queue stop refused:', res.error);
  };

  const renderRow = (s: RecordingSession, variant: 'row' | 'tile' = 'row', folderName?: string) => {
    const status = statusOf(s);
    // The recording in flight and an unreadable one cannot be moved: main would refuse both.
    const movable = status !== 'recording' && !s.broken;
    return (
      <SessionRow
        key={s.id}
        variant={variant}
        folderName={folderName}
        onDragStart={movable ? (e) => drag.start(e, s.id) : undefined}
        dragging={!!drag.dragging?.includes(s.id)}
        session={s}
        status={status}
        queueItem={queueItemFor(r.queue, s.id)}
        job={r.transcribing}
        selecting={selecting}
        selected={selected.has(s.id)}
        onToggleSelect={toggleSelect}
        renaming={renaming === s.id}
        onRenameStart={() => setRenaming(s.id)}
        onRenameDone={(next) => {
          setRenaming(null);
          if (next !== null) void r.rename(s.id, next);
        }}
        onOpen={() => openSession(s.id)}
        onTranscribe={engineFree && canTranscribe(s, status) ? () => void r.transcribe(s.id, modelId) : null}
        onExport={s.transcript ? () => void exportSession(s) : null}
        onReveal={() => void r.reveal(s.id)}
        onDelete={() => void deleteSessions([s.id])}
        onDeleteAudio={() => void deleteAudio([s.id])}
        listenBlocked={r.active !== null}
        onCancelTranscribe={status === 'transcribing' ? () => void r.cancelTranscribe() : null}
      />
    );
  };

  const groupedRows = narrowed ? null : groupSessions(r.sessions, r.batches);
  const renderBatch = (batch: RecorderBatch, sessions: RecordingSession[], asHeader = false) => (
    <BatchGroup
      key={`batch-${batch.id}`}
      batch={batch}
      sessions={sessions}
      r={r}
      renderRow={(s) => renderRow(s)}
      onDeleteAudio={(ids) => void deleteAudio(ids)}
      onDelete={() => void deleteFolder(batch.id)}
      over={drag.over === batch.id}
      asHeader={asHeader}
    />
  );

  const importLabel = importLabelOf(imp, t);

  return (
    <WidgetShell
      id={id}
      title={t('recorder.widgetTitle')}
      icon="◉"
      initialX={initialX}
      initialY={initialY}
      initW={420}
      initH={620}
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onFocus={onFocus}
      onClose={handleClose}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
      hasFarView
    >
      <style>{RECORDER_CSS}</style>
      <div className="rec-root">
      {/* From across the board: one state at a time, drawn over the body so
          the panel underneath keeps its place (doc 112 §17). */}
      <RecorderFar id={id} r={r} onOpen={openSession} />

      {open ? (
        <Suspense fallback={<div className="rec-line"><Loader2 size={12} className="mnemo-spin" /> {t('recorder.transcriptLoading')}</div>}>
          {/* A chunk that fails to load must not take the recorder with it:
              the REC button is the part of this window that cannot afford to
              disappear, and a recording may be running behind this panel. */}
          <ErrorBoundary fallbackLabel="TranscriptPanel" surface="recorder:TranscriptPanel">
            <TranscriptPanel
              key={`${open.id}:${openAt.n}`}
              session={open}
              r={r}
              initialView={openAt.where}
              onBack={() => setOpenId(null)}
            />
          </ErrorBoundary>
        </Suspense>
      ) : (
      <>
        <CaptureCard
          r={r}
          now={now}
          sysLine={sysLine}
          importBusy={imp.busyName !== null}
          onBrowseFiles={imp.browse}
          onBrowseFolder={imp.browseFolder}
          voice={voiceReady !== null || voiceUnread ? { ready: voiceReady !== false, samples: voiceSamples } : null}
          // The enrolled voice is a machine-wide setting: its one home is
          // Settings › Voice › Ma voix, this button is the shortcut to it.
          onOpenVoice={() => openSettingsAt({ page: 'voice', tab: 'voiceprint' })}
        />

        {alreadyRecording && (
          <div role="status" data-testid="recorder-already" className="rec-line">{t('recorder.alreadyRecording')}</div>
        )}
        {r.error && (
          <div className="rec-line rec-line-warn" data-testid="recorder-error">
            {t('recorder.error')} <code>{r.error}</code>
          </div>
        )}
        {confirmClose && <CloseConfirm setConfirmClose={setConfirmClose} onStopAndClose={onClose} t={t} />}

        {/* A music take is listed apart, and offered no transcription (doc 249 §6). */}
        {music ? <MusicTakes r={r} /> : (
        /* ── The library: the whole of it is the drop target ─────────────── */
        <Library
          libraryRef={libraryRef} imp={imp} importLabel={importLabel} r={r} nameOf={nameOf} stopQueue={stopQueue}
          notice={notice} setNotice={setNotice} disk={disk} tilesShown={tilesShown} setCreating={setCreating}
          selecting={selecting} endSelection={endSelection} setSelecting={setSelecting} query={query}
          setQuery={setQuery} filter={filter} setFilter={setFilter} counts={counts} selected={selected}
          visible={visible} setSelected={setSelected} bulkDelete={bulkDelete} foldersByTitle={foldersByTitle}
          titleOf={titleOf} working={working} moveTo={moveTo} bulkTranscribe={bulkTranscribe} engineFree={engineFree}
          transcribeMany={transcribeMany} bulkAudio={bulkAudio} bulkArmed={bulkArmed} setBulkArmed={setBulkArmed}
          deleteAudio={deleteAudio} bulkAudioBytes={bulkAudioBytes} deleteSessions={deleteSessions}
          creating={creating} createFolder={createFolder} narrowed={narrowed} folder={folder} setFolder={setFolder}
          renderRow={renderRow} renderBatch={renderBatch} drag={drag} rootLit={rootLit} groupedRows={groupedRows}
          folderNameOf={folderNameOf} t={t}
        />
        )}
      </>
      )}
      </div>
    </WidgetShell>
  );
}
