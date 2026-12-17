// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoRowMenu — the right-click menu of a task: the moves that are real but
 * rare, kept off the row so the five everyday controls stay legible.
 *
 * Built on ContextMenuShell, like every other menu in the app: it inherits the
 * portal, the viewport clamp and the dismiss-on-outside rule (pointerdown in
 * capture, never mousedown — the canvas pan eats the compatibility events).
 */
import { Pin, PinOff, ArrowUp, ArrowDown, Copy, Trash2, FolderInput, Archive, StickyNote, ListChecks, Ban } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ContextMenuShell, { menuItemStyle } from '../../ui/ContextMenuShell';
import { isNote, type Task, type TabKey } from './todoShared';

export interface TodoRowMenuProps {
  task: Task;
  /** The lists this task can be sent to — every list but its own, already
   *  named. The menu no longer knows the three original keys: there can be any
   *  number of lists now, and their names are the person's. */
  moveTargets: Array<{ key: TabKey; label: string }>;
  x: number;
  y: number;
  /** false at the top of the list — the entry is shown disabled rather than
   *  hidden, so the menu does not change shape from one row to the next. */
  canMoveUp: boolean;
  canMoveDown: boolean;
  onTogglePin: () => void;
  onReorder: (dir: -1 | 1) => void;
  onMoveTo: (tab: TabKey) => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onDelete: () => void;
  /** Set aside unfinished, on purpose (« not planned »): archived, marked. */
  onDrop?: () => void;
  /** Turn the task into a note, or the note back into a task. */
  onToggleNote?: () => void;
  onClose: () => void;
}

export default function TodoRowMenu({
  task, moveTargets, x, y, canMoveUp, canMoveDown,
  onTogglePin, onReorder, onMoveTo, onDuplicate, onArchive, onDelete, onDrop, onToggleNote, onClose,
}: TodoRowMenuProps) {
  const { t } = useI18n();
  const pinned = !!task.pin;

  const row = (
    key: string,
    icon: React.ReactNode,
    label: string,
    onClick: () => void,
    opts: { disabled?: boolean; danger?: boolean } = {},
  ) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      disabled={opts.disabled}
      onClick={() => { if (!opts.disabled) { onClick(); onClose(); } }}
      style={{
        ...menuItemStyle,
        color: opts.disabled
          ? 'var(--text-muted)'
          : opts.danger ? 'var(--accent-danger)' : 'var(--text-primary)',
        opacity: opts.disabled ? 0.45 : 1,
        cursor: opts.disabled ? 'default' : 'pointer',
      }}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <ContextMenuShell x={x} y={y} title={task.text} onClose={onClose}>
      {row('pin',
        pinned ? <PinOff size={14} /> : <Pin size={14} />,
        pinned ? t('todo.unpin') : t('todo.pin'),
        onTogglePin)}
      {row('up', <ArrowUp size={14} />, t('todo.moveUp'), () => onReorder(-1), { disabled: !canMoveUp })}
      {row('down', <ArrowDown size={14} />, t('todo.moveDown'), () => onReorder(1), { disabled: !canMoveDown })}
      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />
      {moveTargets.map(target =>
        row(`to-${target.key}`, <FolderInput size={14} />,
          t('todo.moveTo', { list: target.label }),
          () => onMoveTo(target.key)))}
      {row('dup', <Copy size={14} />, t('todo.duplicate'), onDuplicate)}
      {onToggleNote && row('note',
        isNote(task) ? <ListChecks size={14} /> : <StickyNote size={14} />,
        isNote(task) ? t('todo.board.menu.toTask') : t('todo.board.menu.toNote'),
        onToggleNote)}
      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />
      {/* Archiving sits above the divider that separates it from deleting, on
          purpose: they read alike and one of them cannot be undone. */}
      {row('archive', <Archive size={14} />, t('todo.archiveOne'), onArchive)}
      {onDrop && !task.completed && !isNote(task) && row('drop', <Ban size={14} />, t('todo.board.menu.drop'), onDrop)}
      {row('del', <Trash2 size={14} />, t('todo.delete'), onDelete, { danger: true })}
    </ContextMenuShell>
  );
}
