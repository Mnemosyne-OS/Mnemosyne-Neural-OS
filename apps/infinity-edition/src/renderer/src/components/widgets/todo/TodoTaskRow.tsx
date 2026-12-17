// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoTaskRow — a task at rest: its number, the box and its title, the pin /
 * alarm / details / expand controls, and one line of facts underneath.
 *
 * The facts line (doc 170 §3) only says things that are TRUE and only when
 * there is something to say: where its work stands, how important, when it is
 * due, what is attached, who filed it, that it waits to be triaged, that it
 * has been asleep for N days. A row with none of these is a title and nothing
 * else — the first real backlog had 129 rows, and a badge on each of them that
 * says nothing would have been 129 more things to read.
 *
 * A NOTE draws no box: it is context, nothing to tick (todoShared `isNote`).
 *
 * The rarer moves (send to another list, reorder, archive, delete) live in the
 * right-click menu: a row is a task, not a toolbar.
 */
import {
  CheckSquare, Square, ChevronDown, ChevronUp, SlidersHorizontal, Pin, Bell, BellRing,
  Flag, ArrowDown, Paperclip, Bot, Moon, StickyNote, CalendarClock, Inbox,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { msUntilRing, formatDelay } from './todoAlarm';
import { isNote, staleDays, type Task } from './todoShared';
import { daysUntilDue } from './todoViews';

export interface TodoTaskRowProps {
  task: Task;
  isExpanded: boolean;
  /** This task's alarm is going off right now. */
  ringing: boolean;
  /** Shared tick, so the row's countdown and the engine agree. */
  now: number;
  /** The list it lives in, shown where rows from several lists meet (Today, search). */
  list?: { label: string; color: string };
  onToggleComplete: (id: string, at: { x: number; y: number }) => void;
  /** Opens the detail editor (title, status, step, due date, attachments). */
  onStartEdit: (task: Task) => void;
  onToggleExpand: (id: string) => void;
  onTogglePin: (id: string) => void;
  /**
   * `trigger` is the button itself, and it is not decoration: the editor's
   * dismiss-on-outside must count its own trigger as INSIDE, or pressing the
   * bell a second time closes the panel on the press and the click that follows
   * re-opens it, so it can never be dismissed from the control that opened it.
   */
  onOpenAlarm: (task: Task, anchor: { x: number; y: number }, trigger: HTMLElement) => void;
  onContextMenu: (task: Task, at: { x: number; y: number }) => void;
  /** This row is the one being dragged right now. */
  dragging?: boolean;
  /** The drop would land in the gap above or below this row. */
  dropEdge?: 'top' | 'bottom' | null;
  /** Present = the row can be dragged (a project's list); absent elsewhere. */
  onDragStart?: (task: Task, e: React.DragEvent) => void;
  onDragEnd?: () => void;
}

const iconButton: React.CSSProperties = {
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  display: 'flex',
  padding: '2px',
};

const fact: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' };

export default function TodoTaskRow({
  task, isExpanded, ringing, now, list,
  onToggleComplete, onStartEdit, onToggleExpand,
  onTogglePin, onOpenAlarm, onContextMenu,
  dragging = false, dropEdge = null, onDragStart, onDragEnd,
}: TodoTaskRowProps) {
  const { t } = useI18n();
  const note = isNote(task);
  const hasDescription = !!task.description;
  const pinned = !!task.pin;
  const remaining = msUntilRing(task.alarm, now);
  const units = {
    d: t('todo.unitShort.d'), h: t('todo.unitShort.h'),
    m: t('todo.unitShort.m'), s: t('todo.unitShort.s'),
  };

  // An alarm that is off says "off" rather than a countdown, and a task with
  // no alarm says nothing.
  const alarmLabel = rowAlarmLabel(task, ringing, remaining, units, t);

  const due = task.completed ? null : daysUntilDue(task, now);
  const dueLabel = dueLabelOf(due, t);
  const asleep = staleDays(task, now);
  const attachments = task.attachments?.length ?? 0;
  const agent = task.origin?.by === 'agent' ? (task.origin.name ?? t('todo.board.anAgent')) : null;

  const facts = rowFacts({ task, list, note, due, dueLabel, attachments, agent, asleep, pinned, alarmLabel, ringing, onStartEdit, t }).filter(Boolean);

  // The gap a drop would land in, drawn as an edge on the row it is next to.
  // An inset shadow rather than a border: a border would move the row by two
  // pixels every time the pointer crosses it, which reads as the list twitching.
  const edge = dropEdge === 'top'
    ? { boxShadow: 'inset 0 2px 0 var(--accent)' }
    : dropEdge === 'bottom'
      ? { boxShadow: 'inset 0 -2px 0 var(--accent)' }
      : {};

  return (
    <div
      data-todo-id={task.id}
      data-testid="todo-row"
      draggable={!!onDragStart}
      onDragStart={e => onDragStart?.(task, e)}
      onDragEnd={() => onDragEnd?.()}
      onContextMenu={e => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(task, { x: e.clientX, y: e.clientY });
      }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        opacity: dragging ? 0.4 : 1,
        ...edge,
        padding: '7px 10px 7px 12px',
        background: note ? 'transparent' : 'var(--hint-bg)',
        borderTop: '1px solid var(--bg-surface)',
        borderRight: '1px solid var(--bg-surface)',
        borderBottom: '1px solid var(--bg-surface)',
        borderLeft: ringing
          ? '3px solid var(--accent-danger)'
          : task.color ? `3px solid ${task.color}` : '1px solid var(--bg-surface)',
        borderStyle: note ? 'dashed' : 'solid',
        borderRadius: '8px',
        gap: '3px',
        transition: 'background 0.15s ease',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-surface)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = note ? 'transparent' : 'var(--hint-bg)'; }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
        <RowTitle task={task} note={note} onToggleComplete={onToggleComplete} />

        <RowButtons task={task} note={note} pinned={pinned} ringing={ringing} hasDescription={hasDescription} isExpanded={isExpanded}
          onTogglePin={onTogglePin} onOpenAlarm={onOpenAlarm} onStartEdit={onStartEdit} onToggleExpand={onToggleExpand} t={t} />
      </div>

      {facts.length > 0 && (
        <div
          data-testid="todo-row-facts"
          style={{
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '3px 9px', paddingLeft: 22,
            fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {facts}
        </div>
      )}

      {hasDescription && isExpanded && (
        <div
          className="fade-in"
          style={{
            fontSize: '10px',
            color: 'var(--text-secondary)',
            fontFamily: 'var(--font-mono)',
            lineHeight: '1.45',
            paddingLeft: '22px',
            paddingTop: '4px',
            borderTop: '1px dashed var(--bg-surface)',
            marginTop: '3px',
            whiteSpace: 'pre-wrap',
          }}
        >
          {task.description}
        </div>
      )}
    </div>
  );
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The alarm, said short: due while it rings, off, no next ring (a dash), or the delay to it. No alarm, nothing. */
function rowAlarmLabel(
  task: Task,
  ringing: boolean,
  remaining: number | null,
  units: Parameters<typeof formatDelay>[1],
  t: Translate,
): string | null {
  if (!task.alarm) return null;
  if (ringing) return t('todo.alarmDue');
  if (!task.alarm.enabled) return t('todo.alarmOff');
  if (remaining === null) return '—';
  return formatDelay(Math.max(0, remaining), units);
}

/** The deadline in words: late by n days, today, tomorrow, in n days; none when there is no deadline. */
function dueLabelOf(due: number | null, t: Translate): string | null {
  return due === null ? null
    : due < 0 ? t('todo.board.due.late', { count: -due })
      : due === 0 ? t('todo.board.due.today')
        : due === 1 ? t('todo.board.due.tomorrow')
          : t('todo.board.due.inDays', { count: due });
}

interface RowFactsInput {
  task: Task;
  list: TodoTaskRowProps['list'];
  note: boolean;
  due: number | null;
  dueLabel: string | null;
  attachments: number;
  agent: string | null;
  asleep: number | null;
  pinned: boolean;
  alarmLabel: string | null;
  ringing: boolean;
  onStartEdit: TodoTaskRowProps['onStartEdit'];
  t: Translate;
}

/**
 * The facts under the title, one slot each, null where there is nothing to
 * say: its list, triage, where its work stands, priority, deadline,
 * attachments, the agent that wrote it, how long it slept, pinned, its alarm.
 */
function rowFacts({ task, list, note, due, dueLabel, attachments, agent, asleep, pinned, alarmLabel, ringing, onStartEdit, t }: RowFactsInput) {
  return [
    list ? (
      <span key="list" style={{ ...fact, color: list.color }}>
        <span aria-hidden style={{ width: 5, height: 5, borderRadius: 2, background: list.color }} />
        {list.label}
      </span>
    ) : null,
    task.triage ? (
      <span key="triage" data-testid="todo-row-triage" style={{ ...fact, color: 'var(--accent)' }}>
        <Inbox size={9} />{t('todo.board.triageTag').toUpperCase()}
      </span>
    ) : null,
    task.status && !note ? (
      <span key="status" data-testid="todo-row-status" style={{ ...fact, color: task.status === 'doing' ? 'var(--accent)' : 'var(--text-secondary)' }}>
        {t(`todo.board.status.${task.status}`).toUpperCase()}
      </span>
    ) : null,
    task.priority === 'high' ? (
      <span key="prio" style={{ ...fact, color: 'var(--accent-danger)' }}><Flag size={9} fill="currentColor" />{t('todo.board.priority.high')}</span>
    ) : task.priority === 'low' ? (
      <span key="prio" style={fact}><ArrowDown size={9} />{t('todo.board.priority.low')}</span>
    ) : null,
    dueLabel ? (
      <span key="due" style={{ ...fact, color: due !== null && due < 0 ? 'var(--accent-danger)' : due === 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
        <CalendarClock size={9} />{dueLabel}
      </span>
    ) : null,
    attachments ? (
      <button
        key="att" type="button" onClick={() => onStartEdit(task)}
        title={t('todo.board.attachments', { count: attachments })}
        style={{ ...fact, ...iconButton, padding: 0, color: 'var(--text-secondary)', font: 'inherit' }}
      >
        <Paperclip size={9} />{attachments}
      </button>
    ) : null,
    agent ? (
      <span key="agent" style={fact} title={t('todo.board.byAgent', { name: agent })}><Bot size={9} />{agent}</span>
    ) : null,
    asleep !== null ? (
      <span key="stale" data-testid="todo-row-stale" style={{ ...fact, color: 'var(--text-secondary)' }} title={t('todo.board.staleHint', { count: asleep })}>
        <Moon size={9} />{t('todo.board.staleDays', { count: asleep })}
      </span>
    ) : null,
    pinned ? (
      <span key="pin" style={{ ...fact, color: 'var(--accent)' }}><Pin size={9} fill="currentColor" />{t('todo.pinnedTag').toUpperCase()}</span>
    ) : null,
    alarmLabel ? (
      <span key="alarm" style={{ ...fact, color: ringing ? 'var(--accent-danger)' : 'var(--text-muted)' }}><Bell size={9} />{alarmLabel}</span>
    ) : null,
  ];
}

/** The row's buttons: pin, the alarm (not on a note), the detail, and the description's fold when there is one. */
function RowButtons({ task, note, pinned, ringing, hasDescription, isExpanded, onTogglePin, onOpenAlarm, onStartEdit, onToggleExpand, t }: {
  task: Task;
  note: boolean;
  pinned: boolean;
  ringing: boolean;
  hasDescription: boolean;
  isExpanded: boolean;
  onTogglePin: TodoTaskRowProps['onTogglePin'];
  onOpenAlarm: TodoTaskRowProps['onOpenAlarm'];
  onStartEdit: TodoTaskRowProps['onStartEdit'];
  onToggleExpand: TodoTaskRowProps['onToggleExpand'];
  t: Translate;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
      <button
        onClick={() => onTogglePin(task.id)}
        title={pinned ? t('todo.unpin') : t('todo.pin')}
        aria-label={pinned ? t('todo.unpin') : t('todo.pin')}
        aria-pressed={pinned}
        style={{ ...iconButton, color: pinned ? 'var(--accent)' : 'var(--border-active)' }}
      >
        <Pin size={12} fill={pinned ? 'currentColor' : 'none'} />
      </button>
      {!note && (
        <button
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect();
            onOpenAlarm(task, { x: r.left - 200, y: r.bottom + 6 }, e.currentTarget);
          }}
          title={task.alarm ? t('todo.alarmEdit') : t('todo.alarmAdd')}
          aria-label={task.alarm ? t('todo.alarmEdit') : t('todo.alarmAdd')}
          style={{
            ...iconButton,
            color: ringing
              ? 'var(--accent-danger)'
              : task.alarm?.enabled ? 'var(--accent)' : 'var(--border-active)',
          }}
        >
          {ringing ? <BellRing size={12} /> : <Bell size={12} />}
        </button>
      )}
      <button
        onClick={() => onStartEdit(task)}
        title={t('todo.board.openDetail')}
        aria-label={t('todo.board.openDetail')}
        data-testid="todo-row-detail"
        style={{ ...iconButton, color: 'var(--border-active)' }}
        onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent)'; }}
        onMouseLeave={e => { e.currentTarget.style.color = 'var(--border-active)'; }}
      >
        <SlidersHorizontal size={12} />
      </button>
      {hasDescription && (
        <button
          onClick={() => onToggleExpand(task.id)}
          title={isExpanded ? t('todo.collapse') : t('todo.expand')}
          aria-label={isExpanded ? t('todo.collapse') : t('todo.expand')}
          style={{ ...iconButton, color: 'var(--text-muted)' }}
        >
          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      )}
    </div>
  );
}

/** The box that ticks the task (a note has none, and a pad instead) and its text, its number first. */
function RowTitle({ task, note, onToggleComplete }: {
  task: Task;
  note: boolean;
  onToggleComplete: TodoTaskRowProps['onToggleComplete'];
}) {
  return (
    <div
      onClick={e => { if (!note) onToggleComplete(task.id, { x: e.clientX, y: e.clientY }); }}
      role={note ? undefined : 'checkbox'}
      aria-checked={note ? undefined : task.completed}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '8px',
        cursor: note ? 'default' : 'pointer',
        flex: 1,
        minWidth: 0,
      }}
    >
      <span style={{
        color: note ? 'var(--text-secondary)' : task.completed ? 'var(--accent)' : 'var(--text-muted)',
        marginTop: '2px',
        display: 'flex',
      }}>
        {note ? <StickyNote size={13} /> : task.completed ? <CheckSquare size={14} /> : <Square size={14} />}
      </span>
      <span style={{
        fontSize: '11px',
        lineHeight: '1.4',
        textDecoration: task.completed ? 'line-through' : 'none',
        color: task.completed || note ? 'var(--text-secondary)' : 'var(--text-primary)',
        fontStyle: note ? 'italic' : 'normal',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontWeight: 500,
        wordBreak: 'break-word',
      }}>
        {task.num !== undefined && (
          <span
            data-testid="todo-row-num"
            style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--text-muted)', marginRight: 6, fontStyle: 'normal' }}
          >
            #{task.num}
          </span>
        )}
        {task.text}
      </span>
    </div>
  );
}
