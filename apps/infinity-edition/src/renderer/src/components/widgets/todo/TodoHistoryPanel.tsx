// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoHistoryPanel — everything that was tidied away, and the way back.
 *
 * The old "clear the finished ones" button deleted them: the only way to keep a
 * record of the week was to leave the list cluttered. Archiving keeps them, and
 * this is where they are read — newest first, each one saying which list it came
 * from and when it left.
 *
 * 🚨 A DATE NOBODY WROTE IS A DASH. Entries archived by an older build (or hand
 * edited) carry no timestamp, and today's date printed under one of them would
 * be the most convincing kind of wrong.
 *
 * 🚨 RESTORING SAYS WHERE IT LANDS. When the list an entry came from is gone,
 * it goes back to the first one — and the button names it, because a task that
 * reappears somewhere unexpected is a task the person will think was lost.
 *
 * ⚖️ Emptying the history is the one gesture here nothing can undo, so it asks
 * first, in place, with the count in the question.
 */
import { useState } from 'react';
import { Undo2, Trash2, X, Archive } from 'lucide-react';
import type { ArchivedTask } from './todoShared';

export interface TodoHistoryPanelProps {
  /** Newest first, as stored. */
  entries: ArchivedTask[];
  /** The name of the list an entry came from, or null when it no longer
   *  exists — the caller knows the strip, this panel does not. */
  listLabel: (key: string) => string | null;
  /** Where an entry with a vanished list would land. */
  fallbackLabel: string;
  onRestore: (taskId: string) => void;
  onDelete: (taskId: string) => void;
  onClear: () => void;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const ICON_BTN: React.CSSProperties = {
  background: 'transparent', border: 'none', padding: 3,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: 'var(--text-muted)', cursor: 'pointer',
};

/** Local date, or a dash when the record does not say. */
function stamp(at: number | undefined): string {
  if (typeof at !== 'number' || !Number.isFinite(at)) return '—';
  try {
    return new Date(at).toLocaleDateString(undefined, {
      day: '2-digit', month: '2-digit', year: '2-digit',
    });
  } catch (err) {
    // A date the runtime cannot format renders the dash, like one never written.
    console.info('[TodoHistory] date not formattable:', at, err);
    return '—';
  }
}

export default function TodoHistoryPanel({
  entries, listLabel, fallbackLabel, onRestore, onDelete, onClear, onClose, t,
}: TodoHistoryPanelProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div style={{
      flex: 1, overflowY: 'auto', padding: 12,
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{
          flex: 1,
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.history.title')} · {t('todo.history.count', { count: entries.length })}
        </span>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirming(v => !v)}
            title={t('todo.history.clear')}
            aria-label={t('todo.history.clear')}
            style={ICON_BTN}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-danger)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
          >
            <Trash2 size={12} />
          </button>
        )}
        <button type="button" onClick={onClose} style={ICON_BTN}
          title={t('todo.lists.back')} aria-label={t('todo.lists.back')}>
          <X size={13} />
        </button>
      </div>

      {confirming && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
          padding: '8px 10px', borderRadius: 8,
          border: '1px solid var(--accent-danger)',
          background: 'var(--accent-danger-bg)',
          fontSize: 10, lineHeight: 1.4, color: 'var(--text-primary)',
        }}>
          <span style={{ flex: 1, minWidth: 120 }}>
            {t('todo.history.clearConfirm', { count: entries.length })}
          </span>
          <button
            type="button"
            onClick={() => { onClear(); setConfirming(false); }}
            style={{
              background: 'transparent', border: '1px solid var(--accent-danger)',
              color: 'var(--accent-danger)', borderRadius: 6, cursor: 'pointer',
              fontSize: 9, fontFamily: 'var(--font-mono)', padding: '4px 8px',
            }}
          >
            {t('todo.history.clearYes').toUpperCase()}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            style={{
              background: 'transparent', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)', borderRadius: 6, cursor: 'pointer',
              fontSize: 9, fontFamily: 'var(--font-mono)', padding: '4px 8px',
            }}
          >
            {t('todo.cancelBtn').toUpperCase()}
          </button>
        </div>
      )}

      {entries.length === 0 ? (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', gap: 6, padding: '32px 12px',
          textAlign: 'center', fontSize: 10, fontFamily: 'var(--font-mono)',
          color: 'var(--text-muted)',
        }}>
          <Archive size={20} style={{ opacity: 0.3 }} />
          <div>{t('todo.history.empty').toUpperCase()}</div>
        </div>
      ) : entries.map(entry => {
        const from = listLabel(entry.cat);
        const restoreTitle = from
          ? t('todo.history.restore', { list: from })
          : t('todo.history.restoreElsewhere', { list: fallbackLabel });
        return (
          <div
            key={entry.task.id}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 8,
              padding: '7px 9px', borderRadius: 8,
              background: 'var(--hint-bg)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontSize: 11, lineHeight: 1.35, color: 'var(--text-secondary)',
                wordBreak: 'break-word', textDecoration: 'line-through',
              }}>
                {entry.task.text}
              </div>
              <div style={{
                marginTop: 3, fontSize: 9, fontFamily: 'var(--font-mono)',
                color: 'var(--text-muted)', display: 'flex', gap: 6, flexWrap: 'wrap',
              }}>
                <span>{from ?? t('todo.history.unknownList')}</span>
                <span>{stamp(entry.at)}</span>
                {/* Set aside unfinished on purpose, not tidied away done (doc 170). */}
                {entry.reason === 'dropped' && <span data-testid="todo-history-dropped">{t('todo.board.archiveDropped')}</span>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRestore(entry.task.id)}
              title={restoreTitle}
              aria-label={restoreTitle}
              style={ICON_BTN}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent)'; }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
            >
              <Undo2 size={12} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(entry.task.id)}
              title={t('todo.history.delete')}
              aria-label={t('todo.history.delete')}
              style={ICON_BTN}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent-danger)'; }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
            >
              <Trash2 size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
