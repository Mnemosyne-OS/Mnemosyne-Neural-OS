// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PersonSheet — what YOUR memory knows about one person (doc 154 lot 1).
 *
 * Opened from a meeting card or an Agenda row (`openPersonSheet`), portalled
 * to the body: anything drawn inside the plane is painted at the board's
 * zoom (doc 59 §6.7).
 *
 * Two sections, each with its own three states (loading, error, data):
 *   - what the memory holds: `memory.recallLocal` on the name and the email.
 *     Local retrieval only — no model, no web, never a MAXIMUM vault (main
 *     decides that). 🚨 Every line names its source (vault · file · date).
 *     🎭 An empty answer is the STATE « nothing in your memory about this
 *     person », drawn, never a blank.
 *   - the past meetings with them: appointments that list them, each with the
 *     recordings linked to it (`meeting.eventId`, doc 153 §5).
 *
 * ⛔ Never the web, never a social network: the sheet says what this machine
 * remembers, and nothing else.
 *
 * Between the two, the person's OPEN promises, both ways (doc 154 lot 2): the
 * To-do tasks that carry a promise made to or by them. Each line starts with
 * where it was heard (« Enregistrement 12 oct. — titre »); ticking it ticks the
 * task, which is how a promise is kept, and the line leaves. 🎭 No open promise
 * is told by silence (the section is not drawn); an unreadable To-do is said.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { PersonLink } from '../../../lib/personDeepLink';
import { useTodoStore } from '../todo/todoStore';
import { toggleComplete } from '../todo/todoActions';
import { openPromisesWith, type OpenPromise } from '@mnemosyne-workspace/widget-docs/todo/todoPromises';
import { useAgendaStore } from './agendaStore';
import { pastMeetingsWith, recallSource, type RecallLine, type RecordingRef } from './meetingPrep';
import { readRecordings } from './meetingPrepPublish';

type Recall = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; lines: RecallLine[] };
type Recs = { status: 'loading' } | { status: 'ready'; recordings: RecordingRef[] };

/** Who the sheet is about, and how it closes. */
export interface PersonSheetProps {
  person: PersonLink;
  onClose: () => void;
}

/** Refusals with a sentence of their own; any other code is shown raw beside a generic one. */
const NAMED_RECALL_ERRORS = new Set(['EMAIL_ONLY_REMOTE_EMBEDDER', 'EMBED_UNAVAILABLE', 'TIMEOUT']);

const SECTION: React.CSSProperties = {
  fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase',
  color: 'var(--text-muted)', marginTop: 4,
};

/** The sheet of one person: memory lines with their sources, then past meetings. */
export default function PersonSheet({ person, onClose }: PersonSheetProps) {
  const { t, lang } = useI18n();
  const agenda = useAgendaStore();
  const todo = useTodoStore();
  const [recall, setRecall] = useState<Recall>({ status: 'loading' });
  const [recs, setRecs] = useState<Recs>({ status: 'loading' });

  useEffect(function readMemoryAndRecordings() {
    let alive = true;
    setRecall({ status: 'loading' });
    void withIpcTimeout(
      window.mnemo.memory.recallLocal({ kind: 'person', ...(person.name ? { name: person.name } : {}), ...(person.email ? { email: person.email } : {}), limit: 8 }),
      'memory.recallLocal',
    ).then(
      (res) => {
        if (!alive) return;
        if (res?.success && res.data) setRecall({ status: 'ready', lines: res.data.lines });
        else setRecall({ status: 'error', error: res?.error ?? 'NO_DATA' });
      },
      (err: unknown) => {
        if (!alive) return;
        setRecall({ status: 'error', error: err instanceof Error ? err.message : 'RECALL_FAILED' });
      },
    );
    void readRecordings().then((recordings) => { if (alive) setRecs({ status: 'ready', recordings }); });
    return () => { alive = false; };
  }, [person.name, person.email]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const agendaUnreadable = agenda.status === 'error' || agenda.status === 'noVault';
  const meetings = agenda.status === 'ready' && recs.status === 'ready'
    ? pastMeetingsWith(person, agenda.data.events, recs.recordings, Date.now())
    : null;
  const fmtDay = (at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  const todoUnreadable = todo.status === 'error';
  const promises = todo.status === 'ready' ? openPromisesWith(todo.data, person) : null;
  const promisesLoading = todo.status === 'idle' || todo.status === 'loading';

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-testid="person-sheet-backdrop"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9400, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'color-mix(in srgb, var(--bg-void) 55%, transparent)',
      }}
    >
      <div
        role="dialog"
        aria-label={t('person.title')}
        data-testid="person-sheet"
        style={{
          width: 'min(440px, calc(100vw - 32px))', maxHeight: 'min(560px, calc(100vh - 48px))', overflowY: 'auto',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 10,
          padding: 16, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{person.name ?? person.email}</div>
            {person.name && person.email && (
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{person.email}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('person.close')}
            title={t('person.close')}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 2 }}
          >
            <X size={14} />
          </button>
        </div>

        <div style={SECTION}>{t('person.memoryTitle')}</div>
        <MemorySection recall={recall} t={t} lang={lang} />

        {/* Lot 2 (doc 154 §2): the person's open promises, both ways. */}
        {(promisesLoading || todoUnreadable || (promises?.length ?? 0) > 0) && (
          <div style={SECTION}>{t('promises.sheetTitle')}</div>
        )}
        {promisesLoading && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('promises.sheetLoading')}</div>
        )}
        {todoUnreadable && (
          <div role="alert" data-testid="person-promises-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
            {t('promises.sheetUnreadable')}
          </div>
        )}
        {promises?.map((p) => (
          <PromiseRow key={p.task.id} p={p} t={t} fmtDay={fmtDay} />
        ))}

        {/* 🎭 No past meeting together is TOLD by silence: the section is not drawn. */}
        {(meetings === null || meetings.length > 0) && <div style={SECTION}>{t('person.meetingsTitle')}</div>}
        {meetings === null && agendaUnreadable === false && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('person.meetingsLoading')}</div>
        )}
        {agendaUnreadable && (
          <div role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('person.agendaUnreadable')}</div>
        )}
        {meetings?.map((m) => (
          <div key={m.eventId} data-testid="person-meeting" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--text-muted)' }}>
              {m.recordingIds.length > 0 ? t('prep.src.recording', { date: fmtDay(m.startAt) }) : t('prep.src.agendaOn', { date: fmtDay(m.startAt) })}
            </span>{' '}
            {m.title}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}

/** What the local memory holds about the person: loading, a refusal said, nothing, or the lines. */
function MemorySection({ recall, t, lang }: {
  recall: Recall;
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string;
}) {
  return (
    <>
      {recall.status === 'loading' && (
        <div data-testid="person-memory-loading" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('person.memoryLoading')}</div>
      )}
      {recall.status === 'error' && (
        <div role="alert" data-testid="person-memory-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
          {NAMED_RECALL_ERRORS.has(recall.error)
            ? t(`person.recallError.${recall.error}`)
            : t('person.memoryError', { code: recall.error })}
        </div>
      )}
      {recall.status === 'ready' && recall.lines.length === 0 && (
        <div data-testid="person-memory-nothing" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t('person.memoryNothing')}</div>
      )}
      {recall.status === 'ready' && recall.lines.map((l, i) => (
        <div key={i} data-testid="person-memory-line" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div data-testid="person-memory-source" style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
            {recallSource(l, lang)}
          </div>
          <div style={{ fontSize: 11, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{l.excerpt}</div>
        </div>
      ))}
    </>
  );
}

/**
 * One open promise: where it was heard first (so a cut never loses it), which
 * way it goes, what, and by when when a deadline was said. The box ticks the
 * To-do task; the store's change makes the line leave.
 */
function PromiseRow({ p, t, fmtDay }: {
  p: OpenPromise;
  t: (key: string, params?: Record<string, string | number>) => string;
  fmtDay: (at: number) => string;
}) {
  const src = p.promise.source;
  const source = !src
    ? t('promises.srcTodo')
    : `${src.at !== undefined ? t('prep.src.recording', { date: fmtDay(src.at) }) : t('promises.srcRecording')}${src.title ? ` — ${src.title}` : ''}`;
  return (
    <label data-testid="person-promise" style={{ display: 'flex', alignItems: 'flex-start', gap: 6, cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={false}
        aria-label={t('promises.keep')}
        data-testid="person-promise-done"
        onChange={() => {
          void toggleComplete(p.task.id).catch((err: unknown) => {
            console.error('[PersonSheet] promise not ticked:', err instanceof Error ? err.message : err);
          });
        }}
        style={{ accentColor: 'var(--accent)', margin: '2px 0 0' }}
      />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span data-testid="person-promise-source" style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {source}
        </span>
        <span style={{ fontSize: 11, lineHeight: 1.45, color: 'var(--text-secondary)' }}>
          <span style={{ color: 'var(--accent)' }}>{t(p.promise.direction === 'mine' ? 'promises.sheetMine' : 'promises.sheetTheirs')}</span>
          {' '}{p.task.text}
          {p.task.dueAt !== undefined && (
            <span style={{ color: 'var(--text-muted)' }}> · {t('promises.sheetDue', { date: fmtDay(p.task.dueAt) })}</span>
          )}
        </span>
      </span>
    </label>
  );
}
