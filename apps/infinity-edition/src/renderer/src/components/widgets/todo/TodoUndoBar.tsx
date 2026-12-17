// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoUndoBar — « ticked: <task> · Undo · History », right after the gesture.
 *
 * The bar is the visible half of todoUndo: it says what just happened, offers
 * the way back while the mistake is still on screen, and points at the
 * History view, the durable place a tidied task is put back from. It fades
 * after a few seconds; Ctrl+Z keeps working after it is gone (todoUndo's own
 * age limit).
 */
import { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { UndoEntry } from './todoUndo';

/** Over the confirm dialog's spot is never needed: the bar follows a tick the
 *  dialog has already answered. Same layer as the pin offer. */
const BAR_Z = 9655;
/** How long the bar stays up. Not exported: a .tsx that exports a value next
 *  to its component is the pair Fast Refresh refuses. */
const UNDO_BAR_MS = 8_000;

export interface TodoUndoBarProps {
  entry: UndoEntry;
  onUndo: () => void;
  onHistory: () => void;
}

export default function TodoUndoBar({ entry, onUndo, onHistory }: TodoUndoBarProps) {
  const { t } = useI18n();
  const [shown, setShown] = useState(true);

  // One bar per gesture: a new entry remounts it (keyed by id) and restarts
  // the clock.
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(false), UNDO_BAR_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!shown) return null;

  const what = entry.kind === 'complete'
    ? t('todo.undo.completed', { task: entry.text })
    : entry.items.length === 1
      ? t('todo.undo.archivedOne', { task: entry.text })
      : t('todo.undo.archivedMany', { count: entry.items.length });

  const action: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 5,
    background: 'transparent', border: '1px solid var(--border-subtle)',
    color: 'var(--text-secondary)',
    fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.06em',
    padding: '5px 9px', borderRadius: 7, cursor: 'pointer', flexShrink: 0,
  };

  return (
    <div
      role="status"
      data-testid="todo-undo-bar"
      className="todo-alert-in"
      style={{
        position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        zIndex: BAR_Z,
        width: 'min(460px, calc(100vw - 32px))',
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '8px 10px 8px 14px', borderRadius: 12,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
      }}
    >
      <span style={{
        flex: 1, minWidth: 0, fontSize: 11, color: 'var(--text-primary)',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {what}
      </span>
      <button
        type="button"
        data-testid="todo-undo-button"
        onClick={onUndo}
        title={t('todo.undo.hint')}
        style={{ ...action, border: '1px solid var(--accent)', color: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 14%, transparent)' }}
      >
        <RotateCcw size={11} />{t('todo.undo.action').toUpperCase()}
      </button>
      <button type="button" data-testid="todo-undo-history" onClick={onHistory} title={t('todo.undo.history')} aria-label={t('todo.undo.history')} style={action}>
        <History size={11} />
      </button>
      <button
        type="button"
        // Hides the bar only: Ctrl+Z still reaches the entry.
        onClick={() => setShown(false)}
        title={t('todo.undo.dismiss')}
        aria-label={t('todo.undo.dismiss')}
        style={{ background: 'transparent', border: 'none', padding: 2, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
      >
        <X size={13} />
      </button>
    </div>
  );
}
