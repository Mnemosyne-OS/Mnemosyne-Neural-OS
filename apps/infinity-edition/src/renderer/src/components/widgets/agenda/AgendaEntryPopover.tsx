// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaEntryPopover — what a chip in the month grid opens when pressed.
 *
 * Field 2026-09-26: « pense aux interactions clic sur les éléments qui
 * affichent la tâche, les rdv ». Before this, a press on an appointment chip
 * loaded it into the composer at the FOOT of the window — on a maximized
 * grid, a screen away from the chip, with nothing near the press to say
 * anything happened — and a press on a task chip COMPLETED the task, one
 * click, no confirmation, no undo on screen. A chip is a thing you look at;
 * it must open, not act.
 *
 * So a press opens this card, anchored to the chip: the whole appointment
 * (when, where, note, repeat, reminder, prep tasks) or the whole task (text,
 * due time, its list), and the acts as NAMED buttons — edit, delete, mark
 * done, open the day, open the backlog. Nothing happens on the press but
 * showing.
 *
 * Portalled to the body and placed from the chip's SCREEN rect: the grid is
 * painted inside the plane, at the board's zoom, and a card drawn inside it
 * would be too; `getBoundingClientRect` already accounts for the transform,
 * so the card lands beside the chip whatever the zoom (TodoFar's menu).
 *
 * 🚨 Nothing is written from here. Every act is a callback the widget owns,
 * so the same `handleDelete` / `toggleComplete` / `setEditing` run whichever
 * surface asked. Pure and `t`-injected, like the other agenda pieces.
 */
import { useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, ClipboardList, ExternalLink, MapPin, Pencil, Repeat, Trash2, X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import MiniMarkdown from '../MiniMarkdown';
import { placePopover, PEEK_WIDTH as WIDTH, PEEK_MAX_HEIGHT as MAX_HEIGHT, PEEK_SCREEN_MARGIN as SCREEN_MARGIN } from './agendaPeekModel';
import { isOccurrenceDone, isSeries, type AgendaEvent } from './agendaShared';
import { recurrenceText } from './agendaRecurrenceText';
import type { Task, TodoCategory } from '../todo/todoShared';

/** Same layer as the far view's list menu: over the app, under the dialogs. */
const POPOVER_Z = 12000;

export type AgendaPeekEntry =
  | { kind: 'event'; event: AgendaEvent; start: number; openLinked: number; totalLinked: number }
  | { kind: 'task'; task: Task; dueAt: number; list: { cat: TodoCategory; label: string } | null };

export interface AgendaEntryPopoverProps {
  entry: AgendaPeekEntry;
  /** The chip's screen rect at the press. */
  anchor: { left: number; top: number; bottom: number; width: number };
  lang: string;
  onEdit: (event: AgendaEvent) => void;
  onDelete: (eventId: string) => void;
  /** A series only: this occurrence goes, the rest stays (doc 168 lot 2). */
  onDeleteOccurrence?: (eventId: string, occStart: number) => void;
  /**
   * An imported appointment whose source takes deletions (doc 168 lot 3):
   * « Supprimer aussi dans Google ». Absent = the delete stays here.
   */
  onDeleteUpstream?: (event: AgendaEvent) => void;
  /**
   * Marks THIS occurrence as done, or takes the mark back (`done` is the new
   * state). The grid then strikes the title through. Absent = no button.
   */
  onToggleOccurrenceDone?: (eventId: string, occStart: number, done: boolean) => void;
  /** The source's name for that button (« Google », « iCloud »…), when there is one. */
  upstreamName?: string | null;
  onCompleteTask: (taskId: string) => void;
  onOpenBacklog: (listKey: string | null) => void;
  onOpenDay: (dayKey: string) => void;
  /** YYYY-MM-DD of the day the chip sits on. */
  dayKey: string;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The reminder as the settings gear already words it. */
function alarmLabel(minutes: number, t: AgendaEntryPopoverProps['t']): string {
  if (minutes === 0) return t('agenda.alarm.atTime');
  if (minutes === 60) return t('agenda.alarm.hourBefore');
  if (minutes === 1440) return t('agenda.alarm.dayBefore');
  return t('agenda.alarm.minutesBefore', { n: minutes });
}

/** « ven. 16 oct. · 09:00 – 10:30 », or the day alone with the all-day word. */
function whenLine(entry: Extract<AgendaPeekEntry, { kind: 'event' }>, lang: string, t: AgendaEntryPopoverProps['t']): string {
  const day = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(entry.start));
  if (entry.event.allDay) return `${day} · ${t('agenda.allDay')}`;
  const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
  const from = time.format(new Date(entry.start));
  if (entry.event.endAt == null) return `${day} · ${from}`;
  // The occurrence's end keeps the event's own duration.
  const end = entry.start + (entry.event.endAt - entry.event.startAt);
  return `${day} · ${from} – ${time.format(new Date(end))}`;
}

export default function AgendaEntryPopover({
  entry, anchor, lang, onEdit, onDelete, onDeleteOccurrence, onDeleteUpstream, onToggleOccurrenceDone, upstreamName = null, onCompleteTask, onOpenBacklog, onOpenDay, dayKey, onClose, t,
}: AgendaEntryPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDismissOnOutside(true, onClose, [panelRef]);

  // The height is not measured before the first paint; the cap is the honest
  // upper bound, and a shorter card simply leaves room under itself.
  const screen = { w: window.innerWidth || 1280, h: window.innerHeight || 800 };
  const { left, top } = placePopover(anchor, screen, Math.min(MAX_HEIGHT, screen.h - SCREEN_MARGIN * 2));

  const eventDone = entry.kind === 'event' && isOccurrenceDone(entry.event, entry.start);

  const accent = entry.kind === 'event'
    ? (entry.event.color || 'var(--accent)')
    : (entry.list?.cat.color || 'var(--accent)');

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={entry.kind === 'event' ? entry.event.title : entry.task.text}
      data-testid="agenda-peek"
      // The canvas pan would otherwise take this press as the start of a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', left, top, width: WIDTH, zIndex: POPOVER_Z,
        maxHeight: Math.min(MAX_HEIGHT, screen.h - SCREEN_MARGIN * 2), overflowY: 'auto',
        boxSizing: 'border-box', padding: '14px 16px 12px',
        display: 'flex', flexDirection: 'column', gap: 10,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        borderTop: `3px solid ${accent}`, borderRadius: 12,
        boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        color: 'var(--text-primary)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div data-testid="agenda-peek-title" data-done={eventDone ? 'true' : undefined} style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, wordBreak: 'break-word', ...(eventDone ? { textDecoration: 'line-through', opacity: 0.6 } : {}) }}>
            {entry.kind === 'event' ? entry.event.title : entry.task.text}
          </div>
          <div data-testid="agenda-peek-when" style={{
            fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, fontVariantNumeric: 'tabular-nums',
          }}>
            {entry.kind === 'event'
              ? whenLine(entry, lang, t)
              : `${new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(entry.dueAt))} · ${t('agenda.taskDueBadge')}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title={t('agenda.far.close')}
          aria-label={t('agenda.far.close')}
          style={{ background: 'transparent', border: 'none', padding: 2, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
        >
          <X size={15} />
        </button>
      </div>

      {/* ── The facts ────────────────────────────────────────────────────── */}
      {entry.kind === 'event' ? (
        <EventFacts entry={entry} lang={lang} t={t} />
      ) : (
        entry.list && (
          <Fact
            testId="agenda-peek-list"
            icon={<span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: entry.list.cat.color, display: 'inline-block' }} />}
          >
            {entry.list.label}
          </Fact>
        )
      )}

      {/* ── The acts, named ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
        {entry.kind === 'event' ? (
          <>
            {onToggleOccurrenceDone && (
              <Act testId="agenda-peek-event-done" icon={<Check size={12} />} accent={accent} onClick={() => { onClose(); onToggleOccurrenceDone(entry.event.id, entry.start, !eventDone); }}>
                {t(eventDone ? 'agenda.row.markNotDone' : 'agenda.row.markDone')}
              </Act>
            )}
            <Act testId="agenda-peek-edit" icon={<Pencil size={12} />} accent={accent} onClick={() => { onClose(); onEdit(entry.event); }}>
              {t('agenda.edit')}
            </Act>
            {isSeries(entry.event) && onDeleteOccurrence && (
              <Act testId="agenda-peek-delete-one" icon={<Trash2 size={12} />} danger onClick={() => { onClose(); onDeleteOccurrence(entry.event.id, entry.start); }}>
                {t('agenda.series.deleteOne')}
              </Act>
            )}
            <Act testId="agenda-peek-delete" icon={<Trash2 size={12} />} danger onClick={() => { onClose(); onDelete(entry.event.id); }}>
              {isSeries(entry.event)
                ? t('agenda.series.deleteAll')
                : entry.event.sourceId ? t('agenda.source.deleteHere') : t('agenda.delete')}
            </Act>
            {onDeleteUpstream && upstreamName && entry.event.sourceId && (
              <Act testId="agenda-peek-delete-upstream" icon={<Trash2 size={12} />} danger onClick={() => { onClose(); onDeleteUpstream(entry.event); }}>
                {t('agenda.source.deleteUpstream', { name: upstreamName })}
              </Act>
            )}
          </>
        ) : (
          <>
            <Act testId="agenda-peek-done" icon={<Check size={12} />} accent={accent} onClick={() => { onClose(); onCompleteTask(entry.task.id); }}>
              {t('agenda.peek.markDone')}
            </Act>
            <Act testId="agenda-peek-backlog" icon={<ExternalLink size={12} />} onClick={() => { onClose(); onOpenBacklog(entry.list?.cat.key ?? null); }}>
              {t('agenda.peek.openBacklog')}
            </Act>
          </>
        )}
        <Act testId="agenda-peek-day" icon={<ExternalLink size={12} />} onClick={() => { onClose(); onOpenDay(dayKey); }}>
          {t('agenda.far.openDay')}
        </Act>
      </div>
    </div>,
    document.body,
  );
}

/** An appointment's facts: where, its notes, that it repeats, its alarm, its linked tasks. */
function EventFacts({ entry, lang, t }: {
  entry: Extract<AgendaPeekEntry, { kind: 'event' }>;
  lang: string;
  t: AgendaEntryPopoverProps['t'];
}) {
  return (
    <>
      {entry.event.location && (
        <Fact icon={<MapPin size={12} />} testId="agenda-peek-location">{entry.event.location}</Fact>
      )}
      {entry.event.description && (
        // Markdown, as the Notes editor in the dialog writes it.
        <div data-testid="agenda-peek-description" style={{
          fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)', wordBreak: 'break-word',
        }}>
          <MiniMarkdown text={entry.event.description} />
        </div>
      )}
      {isSeries(entry.event) && (
        <Fact icon={<Repeat size={12} />} testId="agenda-peek-recurrence">{recurrenceText(entry.event, lang, t)}</Fact>
      )}
      {entry.event.alarm && (
        <Fact icon={<Bell size={12} />}>{alarmLabel(entry.event.alarm.minutesBefore, t)}</Fact>
      )}
      {entry.totalLinked > 0 && (
        <Fact icon={<ClipboardList size={12} />} testId="agenda-peek-linked">
          {t('agenda.linkedTasksHint')} · {entry.totalLinked - entry.openLinked}/{entry.totalLinked}
        </Fact>
      )}
    </>
  );
}

function Fact({ icon, children, testId }: { icon: React.ReactNode; children: React.ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 }}>
      <span style={{ display: 'inline-flex', color: 'var(--text-muted)', flex: '0 0 auto' }}>{icon}</span>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</span>
    </div>
  );
}

function Act({
  icon, children, onClick, accent, danger = false, testId,
}: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; accent?: string; danger?: boolean; testId: string }) {
  const tone = danger ? 'var(--accent-danger)' : (accent ?? 'var(--text-secondary)');
  const style: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '6px 10px', borderRadius: 8,
    background: accent && !danger ? `color-mix(in srgb, ${accent} 14%, transparent)` : 'transparent',
    border: `1px solid ${danger || accent ? `color-mix(in srgb, ${tone} 45%, transparent)` : 'var(--border-subtle)'}`,
    color: tone, fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
  };
  return (
    <button type="button" data-testid={testId} onClick={onClick} style={style}>
      {icon}
      {children}
    </button>
  );
}
