// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MusicTakes — the list of music takes, drawn in place of the library while
 * the Recorder is in music mode (doc 249 §6).
 *
 * A take is a file to listen to and to hand to a loop studio. Its row says its
 * date, its length, its size and its format (« 48 kHz · stereo »), plays it
 * with the Recorder's own player, opens its folder, and deletes it.
 *
 * 🚨 What a row does NOT offer is the point: no transcription, no summary, no
 * tasks, no export of words, and no way to open the transcript panel. A music
 * take never reaches the Whisper path (main refuses it with MUSIC_TAKE at
 * every door); this list is where the window stops offering it.
 *
 * Rule 11: « loading », « could not read », « no take yet » and the takes are
 * four states, the same way the library says them.
 *
 * @module widgets/recorder/MusicTakes
 */
import { useEffect, useState } from 'react';
import { FolderOpen, Music, RotateCcw, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  formatDuration, formatSize, formatStartedAt, musicFormatLabel, sessionBytes, sessionDurationMs, sessionStatus,
} from './recorderModel';
import { hasAudio } from './libraryModel';
import SessionPlayerBar from './SessionPlayerBar';
import type { UseRecorder } from './useRecorder';

/** How long an armed delete waits for its second press (the rows of the library wait as long). */
const ARM_MS = 5_000;

interface RowProps {
  take: RecordingSession;
  /** A recording runs: nothing plays. What is heard now would be recorded (doc 112 §15.4). */
  listenBlocked: boolean;
  /** This take is the one being recorded: it cannot be played or deleted yet. */
  recording: boolean;
  onReveal: () => void;
  onDelete: () => void;
}

function MusicTakeRow({ take, listenBlocked, recording, onReveal, onDelete }: RowProps) {
  const { t, lang } = useI18n();
  const [armed, setArmed] = useState(false);
  // An armed delete lapses on its own (rule 10: the timer is cleared).
  useEffect(() => {
    if (!armed) return undefined;
    const h = window.setTimeout(() => setArmed(false), ARM_MS);
    return () => window.clearTimeout(h);
  }, [armed]);

  const title = take.label || formatStartedAt(take.startedAt, lang);
  const format = musicFormatLabel(take, t, lang);
  const interrupted = !recording && sessionStatus(take) === 'interrupted';
  const audio = hasAudio(take);

  return (
    <div className="rec-row" data-testid={`take-${take.id}`}>
      <div className="rec-row-icon" aria-hidden><Music size={15} /></div>
      <div className="rec-take-main">
        <div className="rec-row-title" title={title}>{title}</div>
        <div className="rec-row-meta">
          {recording && <span className="rec-pill rec-pill-warn">{t('recorder.ui.status.recording')}</span>}
          {interrupted && <span className="rec-pill rec-pill-warn">{t('recorder.ui.status.interrupted')}</span>}
          {take.label ? <span>{formatStartedAt(take.startedAt, lang)}</span> : null}
          <span data-testid={`take-duration-${take.id}`}>{formatDuration(sessionDurationMs(take))}</span>
          {audio && <span>{formatSize(sessionBytes(take))}</span>}
          {/* 🎭 Only a format that was measured: an empty string draws nothing. */}
          {format && <span data-testid={`take-format-${take.id}`}>{format}</span>}
        </div>
      </div>
      <div className="rec-row-actions">
        {!listenBlocked && !recording && audio && <SessionPlayerBar session={take} compact />}
        <button
          type="button"
          className="rec-glass rec-icon-btn"
          aria-label={t('recorder.reveal')}
          title={t('recorder.reveal')}
          data-testid={`take-reveal-${take.id}`}
          onClick={onReveal}
        >
          <FolderOpen size={14} />
        </button>
        {!recording && (
          <button
            type="button"
            className={`rec-glass rec-icon-btn${armed ? ' rec-danger' : ''}`}
            aria-label={armed ? t('recorder.confirmDelete') : t('recorder.delete')}
            title={armed ? t('recorder.confirmDelete') : t('recorder.delete')}
            data-testid={`take-delete-${take.id}`}
            onClick={() => {
              // 🚨 Asked twice, in place, like every delete of this window.
              if (!armed) { setArmed(true); return; }
              setArmed(false);
              onDelete();
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function MusicTakes({ r }: { r: UseRecorder }) {
  const { t } = useI18n();
  const takes = r.musicTakes ?? [];
  return (
    <div className="rec-takes" data-testid="music-takes">
      <div className="rec-lib-head">
        <span className="rec-lib-title">{t('recorder.music.takes')}</span>
        {r.listState === 'ready' && takes.length > 0 && <span className="rec-lib-meta">{takes.length}</span>}
      </div>
      <div className="rec-list" data-testid="music-takes-list">
        {r.listState === 'loading' ? (
          <div data-testid="music-takes-loading" aria-busy="true" aria-label={t('recorder.ui.loading')}
            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="rec-skeleton" /><div className="rec-skeleton" />
          </div>
        ) : r.listState === 'failed' ? (
          <div className="rec-empty" data-testid="music-takes-failed">
            <span>{t('recorder.ui.loadFailed')}</span>
            <button type="button" className="rec-glass" onClick={() => void r.refresh()}>
              <RotateCcw size={12} /> {t('recorder.ui.retry')}
            </button>
          </div>
        ) : takes.length === 0 ? (
          <div className="rec-empty" data-testid="music-takes-empty">
            <div className="rec-empty-icon"><Music size={20} /></div>
            <span>{t('recorder.music.noTakes')}</span>
          </div>
        ) : takes.map(take => (
          <MusicTakeRow
            key={take.id}
            take={take}
            listenBlocked={r.active !== null}
            recording={r.active?.id === take.id}
            onReveal={() => void r.reveal(take.id)}
            onDelete={() => void r.remove(take.id)}
          />
        ))}
      </div>
    </div>
  );
}
