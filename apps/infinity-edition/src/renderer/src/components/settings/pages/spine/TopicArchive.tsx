// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicArchive — the offer to put away the model's empty topics, and the list
 * of what was put away (doc 161 §15).
 *
 * The offer names what was counted: the topics are per user, so "empty" is
 * only said of a topic no vault READ refers to, and the vaults that could not
 * be read are said too. Archiving hides, never deletes; the gesture is undone
 * as one (restore by batch), and an archived topic is restored one by one or
 * all at once from the Advanced view.
 *
 * Strings via t(); colors are CSS variables. Lives inside `.ts-root`, whose
 * stylesheet the panel injects.
 */
import { useState } from 'react';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';

type T = (k: string, p?: Record<string, string | number>) => string;

/** Archiving re-counts every vault first (it may wait for a pass under way, then count again). */
const ARCHIVE_MS = 120_000;

/** One archive gesture, as its Undo needs it. */
export interface ArchiveDone { batch: string; archived: number; skipped: number }

/**
 * The offer itself, then the gesture's receipt with its Undo. The receipt is
 * held by the caller (`done` / `onDone`): kept here, a look at another tab
 * unmounted it and the gesture could only be undone with "restore all".
 */
export function ArchiveOffer({ t, say, census, done, onDone, onChanged }: {
  t: T;
  say: (code: string | undefined) => string;
  census: SpineTopicCensus;
  done: ArchiveDone | null;
  onDone: (done: ArchiveDone | null) => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = census.candidates.length;

  const archive = async () => {
    if (busy || n === 0) return;
    setBusy(true); setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.archive({ op: 'archive', ids: census.candidates.map(c => c.id) }), 'TOPIC_TIMEOUT', ARCHIVE_MS);
      if (!res?.success || !res.data?.batch) { setError(say(res?.error)); return; }
      onDone({ batch: res.data.batch, archived: res.data.archived ?? 0, skipped: res.data.skipped ?? 0 });
      setOpen(false);
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (busy || !done) return;
    setBusy(true); setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.archive({ op: 'restore', batch: done.batch }), 'TOPIC_TIMEOUT', ARCHIVE_MS);
      if (!res?.success) { setError(say(res?.error)); return; }
      onDone(null);
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="ts-glass ts-archive" role="status" data-testid="topic-archive-done">
        <span>{t('spineTopics.archive.done', { n: done.archived })}</span>
        {done.skipped > 0 && <span className="ts-muted">{t('spineTopics.archive.skipped', { n: done.skipped })}</span>}
        <span style={{ flex: 1 }} />
        <button className="ts-glass" disabled={busy} onClick={() => void undo()}>{t('spineTopics.done.undo')}</button>
        {error && <div className="ts-error" role="alert">{error}</div>}
      </div>
    );
  }
  if (n === 0) return null;
  return (
    <div className="ts-glass ts-archive" data-testid="topic-archive-offer">
      <div className="ts-archive-text">
        <div>{t('spineTopics.archive.offer', { n })}</div>
        <div className="ts-muted">
          {t('spineTopics.archive.scope', { read: census.vaults.length })}
          {census.unread.length > 0 ? ` · ${t('spineTopics.archive.unread', { n: census.unread.length })}` : ''}
          {` · ${t('spineTopics.archive.safe')}`}
        </div>
      </div>
      <button className="ts-glass" aria-expanded={open} onClick={() => setOpen(o => !o)}>{t(open ? 'spineTopics.archive.hide' : 'spineTopics.archive.show')}</button>
      <button className="ts-glass ts-primary" disabled={busy} onClick={() => void archive()}>{t('spineTopics.archive.do', { n })}</button>
      {open && (
        <div className="ts-archive-list" data-testid="topic-archive-list">
          {census.candidates.map(c => <span key={c.id} className="ts-chip ts-glass">{c.label}</span>)}
          {census.unread.length > 0 && (
            <div className="ts-muted" style={{ width: '100%' }}>{t('spineTopics.archive.unreadNames', { names: census.unread.map(u => u.name).join(', ') })}</div>
          )}
        </div>
      )}
      {error && <div className="ts-error" role="alert">{error}</div>}
    </div>
  );
}

/** What was archived, newest first, restorable one by one or all at once. */
export function ArchivedTopics({ t, say, archived, onChanged }: {
  t: T;
  say: (code: string | undefined) => string;
  archived: SpineTopicCensus['archived'];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restore = async (ids: string[]) => {
    if (busy || ids.length === 0) return;
    setBusy(true); setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.archive({ op: 'restore', ids }), 'TOPIC_TIMEOUT', ARCHIVE_MS);
      if (!res?.success) { setError(say(res?.error)); return; }
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };
  if (archived.length === 0) return null;
  return (
    <details className="ts-rules" data-testid="topic-archived">
      <summary>{t('spineTopics.archived.title', { n: archived.length })}</summary>
      <div className="ts-tiles">
        {archived.map(a => (
          <span key={a.id} className="ts-glass ts-chip">
            {a.label}
            <button className="ts-x" disabled={busy} onClick={() => void restore([a.id])} aria-label={t('spineTopics.archived.restoreOne', { label: a.label })} title={t('spineTopics.archived.restore')}>↺</button>
          </span>
        ))}
      </div>
      <div className="ts-row" style={{ marginTop: '8px' }}>
        <button className="ts-glass" disabled={busy} onClick={() => void restore(archived.map(a => a.id))}>{t('spineTopics.archived.restoreAll')}</button>
      </div>
      {error && <div className="ts-error" role="alert">{error}</div>}
    </details>
  );
}
