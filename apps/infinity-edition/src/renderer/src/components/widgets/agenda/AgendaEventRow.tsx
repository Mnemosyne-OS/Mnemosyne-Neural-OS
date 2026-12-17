// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaEventRow — one appointment (or one occurrence of a recurring one) in
 * the list view: its time, its title, and what it carries — a place, a
 * repeat, a reminder, prep tasks still open.
 *
 * An imported appointment (doc 153) also says WHERE it came from (Google), and
 * when it has a video link, a « Rejoindre » button that opens it through the
 * one external-open path (`urlGuard` in main). 🎭 A refusal to open is said
 * on the row: a button that did nothing reads as a broken one.
 *
 * Its participants (doc 154) are chips, each opening the person's sheet.
 */
import { useState } from 'react';
import { Bell, Check, Clock, MapPin, Pencil, Repeat, Trash2, Video } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { dayKey, isOccurrenceDone, isSeries, otherAttendees, type AgendaEvent } from './agendaShared';
import { setOccurrenceDone } from './agendaActions';
import { recurrenceText } from './agendaRecurrenceText';
import PeopleChips from './PeopleChips';
import { isFromGoogle } from './agendaGoogleSync';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

export interface AgendaEventRowProps {
  event: AgendaEvent;
  /** This occurrence's actual start — may differ from event.startAt for a
   *  recurring event. */
  occurrenceStart: number;
  openLinkedCount: number;
  totalLinkedCount: number;
  onEdit: (event: AgendaEvent) => void;
  onDelete: (eventId: string) => void;
  /** This appointment's reminder is ringing right now (useAgendaAlarms'
   *  published set) — the bell turns red and shakes, like a pinned To-do card. */
  ringing?: boolean;
}

function formatTime(at: number, allDay?: boolean): string {
  if (allDay) return '';
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function AgendaEventRow({
  event, occurrenceStart, openLinkedCount, totalLinkedCount, onEdit, onDelete, ringing = false,
}: AgendaEventRowProps) {
  const { t, lang } = useI18n();
  const time = formatTime(occurrenceStart, event.allDay);
  const [openError, setOpenError] = useState<string | null>(null);
  const fromGoogle = isFromGoogle(event);
  const done = isOccurrenceDone(event, occurrenceStart);

  const open = async (url: string) => {
    setOpenError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.openExternal(url), 'openExternal');
      // 🎭 A preload that answers nothing is an unknown, never a failure.
      if (res && res.success === false) setOpenError(res.error ?? 'OPEN_FAILED');
    } catch (err) {
      console.warn('[AgendaEventRow] open failed:', err instanceof Error ? err.message : 'error');
      setOpenError('OPEN_FAILED');
    }
  };

  return (
    <div
      data-testid="agenda-event-row"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 10,
        padding: '8px 10px', borderRadius: 6,
        background: 'rgba(255, 255, 255, 0.02)',
        border: '1px solid rgba(255, 255, 255, 0.05)',
      }}
    >
      <div style={{
        minWidth: 40, fontSize: 10, fontFamily: 'var(--font-mono)',
        color: event.color || 'var(--accent)', fontVariantNumeric: 'tabular-nums',
        paddingTop: 2,
      }}>
        {time || t('agenda.allDay').toUpperCase()}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          data-done={done ? 'true' : undefined}
          style={{
            fontSize: 11, wordBreak: 'break-word',
            color: done ? 'var(--text-muted)' : 'var(--text-primary)',
            textDecoration: done ? 'line-through' : undefined,
          }}
        >
          {event.title}
          {fromGoogle && (
            <button
              type="button"
              data-testid="agenda-row-source"
              disabled={!event.sourceUrl}
              onClick={() => { if (event.sourceUrl) void open(event.sourceUrl); }}
              title={event.sourceUrl ? t('agenda.row.openInGoogle') : undefined}
              style={{
                marginLeft: 6, fontSize: 8, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
                textTransform: 'uppercase', padding: '0 4px', borderRadius: 3,
                border: '1px solid var(--border-subtle)', background: 'none', color: 'var(--text-muted)',
                cursor: event.sourceUrl ? 'pointer' : 'default', verticalAlign: 'middle',
              }}
            >
              {t('agenda.row.fromGoogle')}
            </button>
          )}
        </div>
        {/* The people in it (doc 154): each chip opens what the memory knows of them. */}
        <PeopleChips people={otherAttendees(event)} />
        {event.upstreamMissingAt !== undefined && (
          <div data-testid="agenda-row-missing" style={{ marginTop: 3, fontSize: 9, color: 'var(--accent-danger)' }}>
            {t('agenda.row.missing', { date: new Date(event.upstreamMissingAt).toLocaleDateString(lang) })}
          </div>
        )}
        {/* Doc 168 lot 3: an edit made here that its source has not accepted yet. */}
        {event.syncPending !== undefined && (
          <div data-testid="agenda-row-pending" style={{ marginTop: 3, fontSize: 9, color: 'var(--text-muted)' }}>
            {t('agenda.source.pending')}
          </div>
        )}
        {event.meetUrl && (
          <button
            type="button"
            data-testid="agenda-row-join"
            onClick={() => { if (event.meetUrl) void open(event.meetUrl); }}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 5,
              fontSize: 10, padding: '2px 8px', borderRadius: 4, cursor: 'pointer',
              background: 'none', border: '1px solid var(--accent)', color: 'var(--accent)',
            }}
          >
            <Video size={11} /> {t('agenda.row.join')}
          </button>
        )}
        {openError && (
          <div role="alert" style={{ marginTop: 3, fontSize: 9, color: 'var(--accent-danger)' }}>
            {t('agenda.row.openFailed')} ({openError})
          </div>
        )}
        <RowMeta event={event} ringing={ringing} openLinkedCount={openLinkedCount} totalLinkedCount={totalLinkedCount} lang={lang} t={t} />
      </div>

      <div style={{ display: 'flex', gap: 4 }}>
        <button
          data-testid="agenda-row-done"
          aria-pressed={done}
          onClick={() => {
            setOccurrenceDone(event.id, dayKey(occurrenceStart), !done)
              .catch(err => console.warn('[AgendaEventRow] done mark failed:', err instanceof Error ? err.message : 'error'));
          }}
          title={t(done ? 'agenda.row.markNotDone' : 'agenda.row.markDone')}
          aria-label={t(done ? 'agenda.row.markNotDone' : 'agenda.row.markDone')}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: done ? 'var(--accent)' : 'var(--text-muted)', display: 'flex', padding: 3 }}
        >
          <Check size={11} strokeWidth={done ? 3 : 2} />
        </button>
        <button
          onClick={() => onEdit(event)}
          title={t('agenda.edit')}
          aria-label={t('agenda.edit')}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 3 }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
        >
          <Pencil size={11} />
        </button>
        <button
          onClick={() => onDelete(event.id)}
          title={t('agenda.delete')}
          aria-label={t('agenda.delete')}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 3 }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-danger)'; }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
        >
          <Trash2 size={11} />
        </button>
      </div>
    </div>
  );
}

/**
 * The facts under the title, in one mono line: where, that it repeats, that it
 * rings (and rings now), how many of its linked tasks are done. Nothing to say,
 * no line.
 */
function RowMeta({ event, ringing, openLinkedCount, totalLinkedCount, lang, t }: {
  event: AgendaEvent;
  ringing: boolean;
  openLinkedCount: number;
  totalLinkedCount: number;
  lang: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  if (!(event.location || isSeries(event) || event.alarm || totalLinkedCount > 0)) return null;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10, marginTop: 4,
      fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
    }}>
      {event.location && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 3 }} title={event.location}>
          <MapPin size={10} />
          <span style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {event.location}
          </span>
        </span>
      )}
      {isSeries(event) && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 3 }} title={recurrenceText(event, lang, t) ?? undefined}>
          <Repeat size={10} />
        </span>
      )}
      {event.alarm?.enabled && (
        <span
          data-testid={ringing ? 'agenda-row-ringing' : undefined}
          className={ringing ? 'todo-alert-bell' : undefined}
          title={ringing ? t('agenda.ringHeader') : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: 3, ...(ringing ? { color: 'var(--accent-danger)' } : {}) }}
        >
          <Bell size={10} />
        </span>
      )}
      {totalLinkedCount > 0 && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 3 }} title={t('agenda.linkedTasksHint')}>
          <Clock size={10} />
          {totalLinkedCount - openLinkedCount}/{totalLinkedCount}
        </span>
      )}
    </div>
  );
}
