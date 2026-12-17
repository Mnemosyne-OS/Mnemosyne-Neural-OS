// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoTaskDetail — everything a task can be given, in place of its row
 * (doc 170 §3): title and notes, where its work stands, how important, its
 * step, its due date, whether it is a note, its colour — and its files.
 *
 * Lazy: only a press on « details » opens it, so it stays out of the boot
 * graph (the To-do is the one eager widget, bootImportsDrift.test.ts).
 *
 * The text fields are a DRAFT saved in one write ({@link updateTaskFields});
 * attaching a file is an act of its own and lands at once — picking a file in
 * a system dialog and then losing it to « Cancel » would read as the app
 * forgetting what it was just given.
 *
 * Saving is a human touch: a task an agent filed leaves « À trier » here.
 */
import { useState } from 'react';
import { Inbox, StickyNote } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import TodoAttachments from './TodoAttachments';
import { updateTaskFields } from './todoActions';
import {
  TASK_COLORS, TASK_STATUSES, TASK_PRIORITIES, isNote, dayKey,
  type Task, type TaskPriority, type TaskStatus,
} from './todoShared';
import { dayKeyStart } from '@mnemosyne-workspace/widget-docs/agenda/agendaShared';

export interface TodoTaskDetailProps {
  task: Task;
  /** The steps that already exist in its list, offered as suggestions. */
  steps: string[];
  onClose: () => void;
}

const label: React.CSSProperties = {
  fontSize: 8, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted)',
};

const input: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 4,
  padding: '5px 8px', fontSize: 11, color: 'var(--text-primary)', outline: 'none', width: '100%', boxSizing: 'border-box',
};

function Segmented<T extends string>({ value, options, onChange, testid }: {
  value: T | null;
  options: Array<{ value: T | null; label: string }>;
  onChange: (v: T | null) => void;
  testid: string;
}) {
  return (
    <div role="radiogroup" data-testid={testid} style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value ?? 'none'}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            style={{
              background: on ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent',
              border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
              color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderRadius: 5, padding: '3px 7px', cursor: 'pointer',
              fontSize: 9, fontFamily: 'var(--font-mono)',
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function TodoTaskDetail({ task, steps, onClose }: TodoTaskDetailProps) {
  const { t, lang } = useI18n();
  const [text, setText] = useState(task.text);
  const [description, setDescription] = useState(task.description ?? '');
  const [color, setColor] = useState(task.color ?? '');
  const [group, setGroup] = useState(task.group ?? '');
  const [status, setStatus] = useState<TaskStatus | null>(task.status ?? null);
  const [priority, setPriority] = useState<TaskPriority | null>(task.priority ?? null);
  // The field holds a DAY. A due date an agent set with a time keeps its time
  // as long as the day is not changed here: saving the editor is not a reason
  // to move « 15:00 » to midnight.
  const initialDue = task.dueAt === undefined ? '' : dayKey(task.dueAt);
  const [due, setDue] = useState(initialDue);
  const [note, setNote] = useState(isNote(task));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const listId = `todo-steps-${task.id}`;

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    setFailed(false);
    const ok = await updateTaskFields(task.id, {
      text, description, color, group, status: note ? null : status, priority, note,
      dueAt: due === initialDue ? (task.dueAt ?? null) : (due ? dayKeyStart(due) : null),
    });
    setSaving(false);
    if (ok) onClose();
    else setFailed(true);
  };

  const origin = task.origin;
  const originLine = origin
    ? t(`todo.board.origin.${origin.by}`, { name: origin.name ?? t('todo.board.anAgent') })
      + (task.createdAt ? ` · ${new Date(task.createdAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })}` : '')
    : null;

  return (
    <div
      className="fade-in"
      data-testid="todo-detail"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      style={{
        display: 'flex', flexDirection: 'column', gap: 9, padding: '10px 12px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        borderLeft: color ? `3px solid ${color}` : '1px solid var(--border-subtle)', borderRadius: 8,
      }}
    >
      {task.triage && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 9, color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>
          <Inbox size={10} />{t('todo.board.detail.triageNotice')}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {task.num !== undefined && <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>#{task.num}</span>}
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }}
          placeholder={t('todo.editTitlePlaceholder')}
          aria-label={t('todo.editTitlePlaceholder')}
          data-testid="todo-detail-title"
          style={input}
        />
      </div>

      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder={t('todo.descPlaceholder')}
        aria-label={t('todo.descPlaceholder')}
        rows={3}
        style={{ ...input, resize: 'vertical', fontFamily: 'var(--font-mono)', fontSize: 10, lineHeight: 1.45 }}
      />

      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, color: 'var(--text-secondary)', cursor: 'pointer' }}>
        <input type="checkbox" checked={note} onChange={(e) => setNote(e.target.checked)} data-testid="todo-detail-note" />
        <StickyNote size={11} />{t('todo.board.detail.isNote')}
      </label>

      {!note && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={label}>{t('todo.board.detail.status')}</span>
          <Segmented
            testid="todo-detail-status"
            value={status}
            onChange={setStatus}
            options={[{ value: null, label: t('todo.board.status.todo') }, ...TASK_STATUSES.map(s => ({ value: s, label: t(`todo.board.status.${s}`) }))]}
          />
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={label}>{t('todo.board.detail.priority')}</span>
        <Segmented
          testid="todo-detail-priority"
          value={priority}
          onChange={setPriority}
          options={[
            { value: 'high', label: t('todo.board.priority.high') },
            { value: null, label: t('todo.board.priority.normal') },
            ...TASK_PRIORITIES.filter(p => p !== 'high').map(p => ({ value: p, label: t(`todo.board.priority.${p}`) })),
          ]}
        />
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
          <span style={label}>{t('todo.board.detail.step')}</span>
          <input list={listId} value={group} onChange={(e) => setGroup(e.target.value)} placeholder={t('todo.board.detail.stepNone')} style={input} />
          <datalist id={listId}>{steps.map(s => <option key={s} value={s} />)}</datalist>
        </div>
        <div style={{ width: 128, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={label}>{t('todo.board.detail.due')}</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} style={input} data-testid="todo-detail-due" />
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={label}>{t('todo.colorLabel')}</span>
        {TASK_COLORS.map(c => (
          <button
            key={c.name}
            type="button"
            onClick={() => setColor(c.value)}
            title={t(`todo.board.color.${c.name.toLowerCase()}`)}
            aria-label={t(`todo.board.color.${c.name.toLowerCase()}`)}
            aria-pressed={color === c.value}
            style={{
              width: 14, height: 14, borderRadius: '50%', cursor: 'pointer',
              background: c.value || 'transparent',
              border: color === c.value ? '2px solid var(--text-primary)' : '1px solid var(--border-subtle)',
            }}
          />
        ))}
      </div>

      <TodoAttachments task={task} />

      {originLine && (
        <div style={{ fontSize: 8, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }} data-testid="todo-detail-origin">{originLine}</div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
        {failed && <span role="alert" style={{ fontSize: 9, color: 'var(--accent-danger)', marginRight: 'auto' }}>{t('todo.error')}</span>}
        <button type="button" onClick={onClose} style={{
          background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          borderRadius: 5, padding: '4px 10px', cursor: 'pointer', fontSize: 10,
        }}>{t('todo.cancelBtn')}</button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!text.trim() || saving}
          data-testid="todo-detail-save"
          style={{
            background: 'color-mix(in srgb, var(--accent) 15%, transparent)', border: '1px solid var(--accent)',
            color: 'var(--accent)', borderRadius: 5, padding: '4px 10px', cursor: text.trim() ? 'pointer' : 'default', fontSize: 10,
            opacity: text.trim() ? 1 : 0.5,
          }}
        >{saving ? t('todo.saving') : t('todo.saveBtn')}</button>
      </div>
    </div>
  );
}
