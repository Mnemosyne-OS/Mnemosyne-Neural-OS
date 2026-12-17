// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QueueBar — the transcription line, in one sentence (doc 112 §13).
 *
 * Running: which file out of how many, and how much AUDIO is left — never a
 * percentage and never a time estimate, because neither is measured. Ended:
 * what happened, with the failures counted, until somebody closes it.
 *
 * @module widgets/recorder/QueueBar
 */
import { useState } from 'react';
import { Loader2, Square, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { queueProgress } from './batchModel';
import { formatDuration } from './recorderModel';

interface Props {
  queue: RecorderQueueState;
  job: TranscribeJob | null;
  /** The name a row shows for a session, for « 3/27 · <name> ». */
  nameOf: (sessionId: string) => string;
  onStop: () => void;
}

export default function QueueBar({ queue, job, nameOf, onStop }: Props) {
  const { t } = useI18n();
  /** The run this bar was closed for. A new run has a new `startedAt` and shows again. */
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (queue.ended && dismissed === queue.startedAt) return null;
  const p = queueProgress(queue, job);
  const running = queue.items.find(i => i.state === 'running');

  let line: string;
  if (!queue.ended) {
    line = running && p.position !== null
      ? t('recorder.queue.running', { pos: String(p.position), total: String(p.total), name: nameOf(running.sessionId) })
      : t('recorder.queue.starting');
  } else if (queue.ended.reason === 'fatal') {
    // The sentence when there is one, the raw code beside it either way: a
    // code nobody wrote a sentence for must still be readable.
    const code = queue.ended.error ?? '—';
    const why = code === 'MODEL_NOT_INSTALLED' || code === 'UNKNOWN_MODEL' ? `${t('recorder.modelMissing')} `
      : code === 'ALREADY_TRANSCRIBING' ? `${t('recorder.queue.engineTaken')} `
      : '';
    line = t('recorder.queue.fatal', { error: `${why}(${code})` });
  } else if (queue.ended.reason === 'stopped') {
    line = t('recorder.queue.stopped', { done: String(p.done), left: String(p.stopped) });
  } else {
    line = p.failed > 0
      ? t('recorder.queue.doneWithFailures', { done: String(p.done), failed: String(p.failed) })
      : t('recorder.queue.done', { done: String(p.done) });
  }

  /** Files past, out of all: a COUNT, measured, so a bar may show it. */
  const past = p.done + p.failed + p.stopped;
  return (
    <div data-testid="queue-bar" role="status" className="rec-status-card rec-glass">
      <div className="rec-status-row">
        {!queue.ended && <Loader2 size={13} className="mnemo-spin" style={{ color: 'var(--accent)', flexShrink: 0 }} />}
        <span
          className="rec-status-text"
          style={queue.ended?.reason === 'fatal' ? { color: 'var(--accent-danger-text)' } : undefined}
        >
          {line}
        </span>
        {!queue.ended ? (
          <button
            type="button"
            className="rec-glass"
            data-testid="queue-stop"
            disabled={queue.stopping}
            onClick={onStop}
          >
            <Square size={11} />
            {queue.stopping ? t('recorder.queue.stopping') : t('recorder.queue.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="rec-glass rec-icon-btn"
            aria-label={t('recorder.queue.dismiss')}
            title={t('recorder.queue.dismiss')}
            onClick={() => setDismissed(queue.startedAt)}
          >
            <X size={13} />
          </button>
        )}
      </div>
      {!queue.ended && p.total > 0 && (
        <div className="rec-progress" aria-hidden>
          <div className="rec-progress-fill" style={{ width: `${Math.round((past / p.total) * 100)}%` }} />
        </div>
      )}
      {!queue.ended && p.remainingMs !== null && (
        <span className="rec-lib-meta" data-testid="queue-remaining">
          {t('recorder.queue.remaining', { duration: formatDuration(p.remainingMs) })}
        </span>
      )}
      {p.unfiled > 0 && (
        <span className="rec-danger-text" style={{ fontSize: 11 }}>
          {t('recorder.queue.unfiled', { n: String(p.unfiled) })}
        </span>
      )}
    </div>
  );
}
