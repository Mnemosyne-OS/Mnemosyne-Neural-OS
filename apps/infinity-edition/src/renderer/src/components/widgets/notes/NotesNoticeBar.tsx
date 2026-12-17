// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesNoticeBar — the notices, stacked in a corner of the notes app.
 *
 * Deliberately NOT a dialog: it does not take the focus, does not cover the
 * text, and the note stays editable underneath. An error keeps its ×, because
 * it is the only one that waits to be read.
 *
 * @module components/widgets/notes/NotesNoticeBar
 */
import { AlertTriangle, Info, X } from 'lucide-react';
import type { NotesNotice } from './useNotesNotices';

interface NotesNoticeBarProps {
  notices: NotesNotice[];
  onDismiss: (id: number) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function NotesNoticeBar({ notices, onDismiss, t }: NotesNoticeBarProps) {
  if (notices.length === 0) return null;
  return (
    <div
      // The container lets clicks through; only the notices themselves catch
      // them, so nothing under it becomes unreachable.
      style={{
        position: 'absolute', right: '16px', bottom: '16px', zIndex: 500,
        display: 'flex', flexDirection: 'column', gap: '8px',
        pointerEvents: 'none', maxWidth: '380px',
      }}
    >
      {notices.map(notice => {
        const isError = notice.kind === 'error';
        return (
          <div
            key={notice.id}
            data-notice={notice.kind}
            style={{
              pointerEvents: 'auto',
              display: 'flex', alignItems: 'flex-start', gap: '8px',
              padding: '9px 11px', borderRadius: '9px',
              background: 'var(--bg-panel, #1c1c22)',
              border: `1px solid ${isError
                ? 'var(--accent-danger-border, rgba(220,80,80,0.45))'
                : 'var(--border-subtle)'}`,
              boxShadow: '0 8px 24px rgba(0,0,0,0.38)',
              color: 'var(--text-secondary)', fontSize: '11.5px', lineHeight: 1.45,
            }}
          >
            {isError
              ? <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--accent-danger-text, hsla(0,70%,68%,1))' }} />
              : <Info size={13} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--text-muted)' }} />}
            <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>{notice.message}</span>
            <button
              onClick={() => onDismiss(notice.id)}
              title={t('notes.dismissNotice')}
              aria-label={t('notes.dismissNotice')}
              data-notice-dismiss={notice.id}
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: 'var(--text-muted)', padding: '1px', display: 'flex', flexShrink: 0,
              }}
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
